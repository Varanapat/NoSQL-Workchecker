import { config } from '../config.js';
import { get, run, type Row } from '../db.js';
import { runReadQuery } from '../neo4j.js';
import { compareResults, resultFromObjects, type Json, type ResultSet } from './compare.js';
import { hasOrderBy, missingOperators, usedOperators } from './logic.js';
import { parseJson, nowIso } from '../util.js';

export type Grade = 'Correct' | 'Incorrect' | 'Needs Review';
export type ErrorType = '' | 'query' | 'timeout' | 'system';
export interface Outcome { grade: Grade; score: number; feedback: string; error?: string; errorType?: ErrorType; actual?: unknown; durationMs?: number }

/** จัดประเภท error จาก Neo4j: ความผิดของ query นักศึกษา vs. ปัญหาของระบบ (ระบบล้ม → Needs Review ไม่ตัดสินผิด) */
export function classifyError(e: any): { type: ErrorType; message: string } {
  const code: string = e?.code ?? '';
  const message: string = String(e?.message ?? e).slice(0, 500);
  if (/TransactionTimedOut|Timeout/i.test(code) || /timed out|terminated/i.test(message)) return { type: 'timeout', message: 'Query took too long to run.' };
  if (code.startsWith('Neo.ClientError.Statement') || code.startsWith('Neo.ClientError.Procedure') || code === 'Neo.ClientError.Request.Invalid') return { type: 'query', message };
  return { type: 'system', message };
}

async function expectedFor(q: Row, database: string): Promise<{ result: ResultSet; orderMatters: boolean }> {
  const orderMatters = hasOrderBy(q.reference_query);
  if (q.expected?.trim()) {
    const objs = parseJson<Record<string, Json>[] | null>(q.expected, null);
    if (!Array.isArray(objs)) throw new Error('Expected output is not a valid JSON array');
    // expected ว่าง [] ไม่รู้ชื่อ column -- ดึงชื่อจาก reference query ถ้ามี
    if (objs.length === 0 && !q.reference_query?.trim()) throw new Error('Expected output is empty and the question has no reference query');
    if (objs.length === 0) return { result: { ...(await runReadQuery(q.reference_query, database)), rows: [] }, orderMatters };
    return { result: resultFromObjects(objs), orderMatters };
  }
  if (!q.reference_query?.trim()) throw new Error('Question has neither expected output nor reference query');
  return { result: await runReadQuery(q.reference_query, database), orderMatters };
}

export async function evaluate(sub: Row, q: Row, database: string): Promise<Outcome> {
  // กติกา "ห้ามใช้" ตรวจก่อนรัน: ฝ่าฝืน = Incorrect ทันที (TA ปรับผลได้ภายหลังถ้าเป็นการจับผิดพลาด)
  const banned = usedOperators(sub.query, q.forbidden ?? '');
  if (banned.length) return { grade: 'Incorrect', score: 0, feedback: `This question does not allow: ${banned.join(', ')}. Rewrite the query without it.` };

  let actual;
  try {
    actual = await runReadQuery(sub.query, database);
  } catch (e) {
    const { type, message } = classifyError(e);
    if (type === 'query') return { grade: 'Incorrect', score: 0, feedback: 'The query could not be executed.', error: message, errorType: type };
    // timeout / ระบบล้ม → TA ตัดสิน
    return { grade: 'Needs Review', score: 0, feedback: type === 'timeout' ? 'The query timed out. A TA will review it.' : 'The grading service had a problem. A TA will review it.', error: message, errorType: type };
  }

  let expected;
  try {
    expected = await expectedFor(q, database);
  } catch (e) {
    return { grade: 'Needs Review', score: 0, feedback: 'This question could not be checked automatically.', error: String((e as Error).message), errorType: 'system', actual, durationMs: actual.durationMs };
  }

  const cmp = compareResults(expected.result, actual, { orderMatters: expected.orderMatters, columnOrderMatters: true, tolerance: config.grading.numericTolerance, ignoreColumnNames: !!q.ignore_column_names });
  const base = { actual, durationMs: actual.durationMs };
  if (!cmp.match) return { ...base, grade: 'Incorrect', score: 0, feedback: `The result did not match the expected output. ${cmp.reasons.join('; ')}.` };

  const missing = missingOperators(sub.query, q.operators ?? '');
  if (missing.length) return { ...base, grade: 'Needs Review', score: 0, feedback: `The result matched, but the query does not use: ${missing.join(', ')}. A TA will review it.` };
  return { ...base, grade: 'Correct', score: q.points, feedback: 'Query executed successfully. Expected result matched.' };
}

export async function gradeSubmission(id: string): Promise<void> {
  const sub = get('select * from submissions where id = ?', id);
  if (!sub) return;
  const q = get('select * from questions where assignment_id = ? and id = ?', sub.assignment_id, sub.question_id);
  const ds = q ? get('select * from datasets where id = ?', q.dataset_id) : undefined;
  let o: Outcome;
  try {
    o = q ? await evaluate(sub, q, ds?.neo4j_database || config.neo4j.database)
          : { grade: 'Needs Review', score: 0, feedback: 'The question no longer exists.', errorType: 'system' };
  } catch (e) {
    o = { grade: 'Needs Review', score: 0, feedback: 'The grading service had a problem. A TA will review it.', error: String((e as Error).message), errorType: 'system' };
  }
  const actual = o.actual ? JSON.stringify(o.actual) : '';
  // ถ้า TA เคยปรับคะแนนแล้ว (adjusted_by) จะอัปเดตเฉพาะผล auto ไม่ทับค่าที่ TA ตั้ง
  run(`update submissions set auto_grade=?, auto_score=?, feedback=?, error=?, error_type=?, actual=?, duration_ms=?, graded_at=?,
        grade = case when adjusted_by is null then ? else grade end, score = case when adjusted_by is null then ? else score end
       where id=?`,
    o.grade, o.score, o.feedback, o.error ?? '', o.errorType ?? '', actual, o.durationMs ?? null, nowIso(), o.grade, o.score, id);
}
