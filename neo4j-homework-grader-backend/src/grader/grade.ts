import { config } from '../config.js';
import { get, run, type Row } from '../db.js';
import { runReadQuery, type QueryRun } from '../engine.js';
import { joinSetup, parseParams, parseTests, testLabel, toTable, type TestCase, type TestResult } from './tests.js';
import { compareResults, resultFromObjects, type Json, type ResultSet } from './compare.js';
import { hasOrderBy, missingOperators, usedOperators } from './logic.js';
import { parseJson, nowIso } from '../util.js';

export type Grade = 'Correct' | 'Incorrect' | 'Needs Review';
export type ErrorType = '' | 'query' | 'timeout' | 'system';
export interface Outcome { grade: Grade; score: number; feedback: string; error?: string; errorType?: ErrorType; actual?: unknown; durationMs?: number; tests?: TestResult[] }

/** จัดประเภท error จาก engine (รหัส error ใช้ชุดเดียวกับ Neo4j): ความผิดของ query นักศึกษา vs. ปัญหาของระบบ (ระบบล้ม → Needs Review ไม่ตัดสินผิด) */
export function classifyError(e: any): { type: ErrorType; message: string } {
  const code: string = e?.code ?? '';
  const message: string = String(e?.message ?? e).slice(0, 500);
  if (/TransactionTimedOut|Timeout/i.test(code) || /timed out|terminated|too much memory|safety limit/i.test(message)) return { type: 'timeout', message: 'Query took too long to run or used too much memory.' };
  if (code.startsWith('Neo.ClientError.Statement') || code.startsWith('Neo.ClientError.Procedure') || code === 'Neo.ClientError.Request.Invalid') return { type: 'query', message };
  return { type: 'system', message };
}

async function expectedFor(q: Row, setup: string, params: Record<string, unknown>, expectedText: string): Promise<{ result: ResultSet; orderMatters: boolean }> {
  const orderMatters = hasOrderBy(q.reference_query);
  if (expectedText?.trim()) {
    const objs = parseJson<Record<string, Json>[] | null>(expectedText, null);
    if (!Array.isArray(objs)) throw new Error('Expected output is not a valid JSON array');
    // expected ว่าง [] ไม่รู้ชื่อ column -- ดึงชื่อจาก reference query ถ้ามี
    if (objs.length === 0 && !q.reference_query?.trim()) throw new Error('Expected output is empty and the question has no reference query');
    if (objs.length === 0) return { result: { ...(await runReadQuery(q.reference_query, setup, params)), rows: [] }, orderMatters };
    return { result: resultFromObjects(objs), orderMatters };
  }
  if (!q.reference_query?.trim()) throw new Error('Question has neither expected output nor reference query');
  return { result: await runReadQuery(q.reference_query, setup, params), orderMatters };
}

interface TestRun { status: 'pass' | 'fail' | 'review'; feedback: string; message: string; error?: string; errorType?: ErrorType; actual?: QueryRun; expectedResult?: ResultSet }

/** รัน 1 test: query นักศึกษา + เฉลยของ test นั้น บนกราฟ `setup` ด้วย `params` แล้วเทียบกัน */
async function runTest(sub: Row, q: Row, setup: string, params: Record<string, unknown>, expectedText: string): Promise<TestRun> {
  let actual: QueryRun;
  try {
    actual = await runReadQuery(sub.query, setup, params);
  } catch (e) {
    const { type, message } = classifyError(e);
    if (type === 'query') return { status: 'fail', feedback: 'The query could not be executed.', message, error: message, errorType: type };
    // timeout / ระบบล้ม → TA ตัดสิน
    return { status: 'review', feedback: type === 'timeout' ? 'The query timed out. A TA will review it.' : 'The grading service had a problem. A TA will review it.', message, error: message, errorType: type };
  }
  let expected;
  try {
    expected = await expectedFor(q, setup, params, expectedText);
  } catch (e) {
    const message = String((e as Error).message);
    return { status: 'review', feedback: 'This question could not be checked automatically.', message, error: message, errorType: 'system', actual };
  }
  const cmp = compareResults(expected.result, actual, { orderMatters: expected.orderMatters, columnOrderMatters: true, tolerance: config.grading.numericTolerance, ignoreColumnNames: !!q.ignore_column_names });
  if (!cmp.match) return { status: 'fail', feedback: `The result did not match the expected output. ${cmp.reasons.join('; ')}.`, message: `${cmp.reasons.join('; ')}.`, actual, expectedResult: expected.result };
  return { status: 'pass', feedback: 'Query executed successfully. Expected result matched.', message: '', actual, expectedResult: expected.result };
}

export async function evaluate(sub: Row, q: Row, setup: string): Promise<Outcome> {
  // กติกา "ห้ามใช้" ตรวจก่อนรัน: ฝ่าฝืน = Incorrect ทันที (TA ปรับผลได้ภายหลังถ้าเป็นการจับผิดพลาด)
  const banned = usedOperators(sub.query, q.forbidden ?? '');
  if (banned.length) return { grade: 'Incorrect', score: 0, feedback: `This question does not allow: ${banned.join(', ')}. Rewrite the query without it.` };

  const extra = parseTests(q.tests);
  const baseParams = parseParams(q.params);
  const base = await runTest(sub, q, setup, baseParams, q.expected ?? '');
  const baseOut = { actual: base.actual, durationMs: base.actual?.durationMs };
  const missing = () => missingOperators(sub.query, q.operators ?? '');

  const mk = (name: string, hidden: boolean, params: Record<string, unknown>, r: TestRun): TestResult => ({
    name, hidden, passed: r.status === 'pass', message: r.status === 'pass' ? '' : r.status === 'review' ? 'Could not be checked automatically.' : r.message,
    ...(hidden || !Object.keys(params).length ? {} : { params }),
    ...(r.actual ? { actual: toTable(r.actual) } : {}), ...(r.expectedResult ? { expected: toTable(r.expectedResult) } : {}),
  });
  if (!extra.length) { // ข้อธรรมดา (test เดียว)
    const one = [mk('Main test', false, baseParams, base)];
    if (base.status === 'fail') return { ...baseOut, grade: 'Incorrect', score: 0, feedback: base.feedback, error: base.error, errorType: base.errorType, tests: one };
    if (base.status === 'review') return { ...baseOut, grade: 'Needs Review', score: 0, feedback: base.feedback, error: base.error, errorType: base.errorType, tests: one };
    const m = missing();
    if (m.length) return { ...baseOut, grade: 'Needs Review', score: 0, feedback: `The result matched, but the query does not use: ${m.join(', ')}. A TA will review it.`, tests: one };
    return { ...baseOut, grade: 'Correct', score: q.points, feedback: base.feedback, tests: one };
  }

  // หลาย test: รันทุก test (ไม่หยุดตอนแรกที่ผิด เพื่อสรุป "ผ่าน x จาก n")
  const runs: { t: Pick<TestCase, 'name' | 'hidden' | 'params'>; r: TestRun }[] = [{ t: { name: 'Main test', hidden: false, params: baseParams }, r: base }];
  for (const [i, t] of extra.entries()) runs.push({ t: { name: testLabel(t, i + 1), hidden: t.hidden, params: t.params }, r: await runTest(sub, q, joinSetup(setup, t.setup), t.params, t.expected) });
  const tests: TestResult[] = runs.map(({ t, r }) => mk(t.name, t.hidden, t.params, r));
  const passed = tests.filter((x) => x.passed).length, total = tests.length;
  const firstFail = runs.find((x) => x.r.status === 'fail'), firstReview = runs.find((x) => x.r.status === 'review');
  if (firstFail) {
    const visible = runs.find((x) => x.r.status === 'fail' && !x.t.hidden);
    const why = visible ? `${visible.t.name}: ${visible.r.feedback}` : 'A hidden test failed. Your query may depend on the exact data (for example hard-coded values) instead of working for any data.';
    return { ...baseOut, grade: 'Incorrect', score: 0, feedback: `Passed ${passed} of ${total} tests. ${why}`, tests, ...(visible?.r.errorType === 'query' ? { error: visible.r.error, errorType: 'query' as const } : {}) };
  }
  if (firstReview) return { ...baseOut, grade: 'Needs Review', score: 0, feedback: firstReview.r.feedback, error: firstReview.r.error, errorType: firstReview.r.errorType, tests };
  const m = missing();
  if (m.length) return { ...baseOut, grade: 'Needs Review', score: 0, feedback: `All ${total} tests passed, but the query does not use: ${m.join(', ')}. A TA will review it.`, tests };
  return { ...baseOut, grade: 'Correct', score: q.points, feedback: `Query executed successfully. All ${total} tests passed.`, tests };
}

export async function gradeSubmission(id: string): Promise<void> {
  const sub = get('select * from submissions where id = ?', id);
  if (!sub) return;
  const q = get('select * from questions where assignment_id = ? and id = ?', sub.assignment_id, sub.question_id);
  const ds = q ? get('select * from datasets where id = ?', q.dataset_id) : undefined;
  let o: Outcome;
  try {
    o = q ? await evaluate(sub, q, ds?.setup_cypher ?? '')
          : { grade: 'Needs Review', score: 0, feedback: 'The question no longer exists.', errorType: 'system' };
  } catch (e) {
    o = { grade: 'Needs Review', score: 0, feedback: 'The grading service had a problem. A TA will review it.', error: String((e as Error).message), errorType: 'system' };
  }
  const actual = o.actual ? JSON.stringify(o.actual) : '';
  const testResults = o.tests ? JSON.stringify(o.tests) : '';
  // ถ้า TA เคยปรับคะแนนแล้ว (adjusted_by) จะอัปเดตเฉพาะผล auto ไม่ทับค่าที่ TA ตั้ง
  run(`update submissions set auto_grade=?, auto_score=?, feedback=?, error=?, error_type=?, actual=?, duration_ms=?, graded_at=?,
        grade = case when adjusted_by is null then ? else grade end, score = case when adjusted_by is null then ? else score end,
        test_results=?
       where id=?`,
    o.grade, o.score, o.feedback, o.error ?? '', o.errorType ?? '', actual, o.durationMs ?? null, nowIso(), o.grade, o.score, testResults, id);
}
