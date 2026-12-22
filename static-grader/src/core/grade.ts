// ตรวจคำตอบในเบราว์เซอร์: พอร์ตจาก evaluate() ของระบบหลัก (backend/src/grader/grade.ts) แต่เทียบกับลายนิ้วมือที่อยู่ในชุดโจทย์
import { hasOrderBy, missingOperators, usedOperators } from '../../../neo4j-homework-grader-backend/src/grader/logic';
import { compareToExpect } from './fingerprint';
import { toTable, type Outcome, type TestResult } from './result';
import type { QueryRun, RunJob } from './runner';
import type { PackQuestion, PackTest } from './pack';

export type RunFn = (job: Pick<RunJob, 'setup' | 'query' | 'params'>) => Promise<QueryRun>;
export const TOLERANCE = 1e-6;

type ErrType = 'query' | 'timeout' | 'system';
export function classifyError(e: any): { type: ErrType; message: string } {
  const code: string = e?.code ?? '';
  const message: string = String(e?.message ?? e).slice(0, 500);
  if (/TransactionTimedOut|Timeout/i.test(code) || /timed out|took too long|too much memory|stopped/i.test(message)) return { type: 'timeout', message: 'Query took too long to run or used too much memory.' };
  if (code.startsWith('Neo.ClientError.Statement')) return { type: 'query', message };
  return { type: 'system', message };
}

interface TestRun { status: 'pass' | 'fail' | 'review'; feedback: string; message: string; error?: string; errorType?: ErrType; actual?: QueryRun }

const joinSetup = (dataset: string, extra: string) => (extra.trim() ? `${dataset.trim()}${dataset.trim() ? ';\n' : ''}${extra.trim()}` : dataset);

async function runTest(q: PackQuestion, t: PackTest, setup: string, query: string, run: RunFn): Promise<TestRun> {
  let actual: QueryRun;
  try {
    actual = await run({ setup, query, params: t.params });
  } catch (e) {
    const { type, message } = classifyError(e);
    if (type === 'query') return { status: 'fail', feedback: 'The query could not be executed.', message, error: message, errorType: type };
    return { status: 'review', feedback: type === 'timeout' ? 'The query timed out. Try a simpler query, or ask a TA.' : 'The checker had a problem running this test. Ask a TA.', message, error: message, errorType: type };
  }
  const cmp = await compareToExpect(t.expect, actual, { orderMatters: q.orderMatters, tolerance: TOLERANCE, ignoreColumnNames: q.ignoreColumnNames, orderKeys: q.orderKeys, unorderedLists: q.unorderedLists });
  if (!cmp.match) return { status: 'fail', feedback: `The result did not match the expected output. ${cmp.reasons.join('; ')}.`, message: `${cmp.reasons.join('; ')}.`, actual };
  return { status: 'pass', feedback: 'Query executed successfully. Expected result matched.', message: '', actual };
}

// ข้อที่เฉลยขึ้นกับปีปัจจุบัน (เช่น date().year - m.released): เลื่อนตัวเลขในคอลัมน์เหล่านั้นตามปีที่ผ่านไปตั้งแต่สร้างชุดโจทย์
// ถามปีจาก engine ตัวเดียวกับที่รันคำตอบ และเทียบกับตารางแถว (ข้อแบบนี้ต้องมี expect.rows)
async function testsForThisYear(q: PackQuestion, run: RunFn): Promise<PackTest[]> {
  if (!q.yearly) return q.tests;
  const { columns, builtYear } = q.yearly;
  const passedYears = Number((await run({ setup: '', query: 'RETURN date().year AS year', params: {} })).rows[0][0]) - builtYear;
  return q.tests.map((t) => ({ ...t, expect: { ...t.expect, rows: t.expect.rows?.map((r) => r.map((v, i) => (columns.includes(i) ? Number(v) + passedYears : v))) } }));
}

/** ตรวจ 1 คำตอบ: รันทุก test ของข้อ (ไม่หยุดที่ test แรกที่ผิด) ผ่านครบจึงเป็น Correct */
export async function gradeAnswer(q: PackQuestion, datasetSetup: string, query: string, run: RunFn): Promise<Outcome> {
  const banned = usedOperators(query, q.forbidden ?? '');
  if (banned.length) return { grade: 'Incorrect', score: 0, feedback: `This question does not allow: ${banned.join(', ')}. Rewrite the query without it.`, tests: [] };

  const runs: { t: PackTest; r: TestRun }[] = [];
  for (const t of await testsForThisYear(q, run)) runs.push({ t, r: await runTest(q, t, joinSetup(datasetSetup, t.setup), query, run) });

  const tests: TestResult[] = runs.map(({ t, r }, i) => {
    if (t.hidden) return { name: `Hidden test ${i}`, hidden: true, passed: r.status === 'pass', message: '' };
    const shown = t.expect.rows ? toTable({ columns: t.expect.columns, rows: t.expect.rows }, t.expect.rowCount) : undefined;
    return {
      name: t.name, hidden: false, passed: r.status === 'pass',
      message: r.status === 'pass' ? '' : r.status === 'review' ? 'Could not be checked automatically.' : r.message,
      ...(Object.keys(t.params).length ? { params: t.params } : {}),
      ...(r.actual ? { actual: toTable(r.actual, r.actual.rows.length + (r.actual.truncated ? 1 : 0)) } : {}),
      ...(shown ? { expected: shown } : {}),
    };
  });
  const passed = tests.filter((x) => x.passed).length, total = tests.length;
  const missing = missingOperators(query, q.operators ?? '');

  if (total === 1) { // ข้อธรรมดา (test เดียว)
    const { r } = runs[0];
    if (r.status === 'fail') return { grade: 'Incorrect', score: 0, feedback: r.feedback, error: r.errorType === 'query' ? r.error : undefined, tests };
    if (r.status === 'review') return { grade: 'Needs Review', score: 0, feedback: r.feedback, tests };
    if (missing.length) return { grade: 'Needs Review', score: 0, feedback: `The result matched, but the query does not use: ${missing.join(', ')}. Check the question, or ask a TA.`, tests };
    return { grade: 'Correct', score: q.points, feedback: r.feedback, tests };
  }
  const firstFail = runs.find((x) => x.r.status === 'fail'), firstReview = runs.find((x) => x.r.status === 'review');
  if (firstFail) {
    const visible = runs.find((x) => x.r.status === 'fail' && !x.t.hidden);
    const why = visible ? `${visible.t.name}: ${visible.r.feedback}` : 'A hidden test failed. Your query may depend on the exact data (for example hard-coded values) instead of working for any data.';
    return { grade: 'Incorrect', score: 0, feedback: `Passed ${passed} of ${total} tests. ${why}`, error: visible?.r.errorType === 'query' ? visible.r.error : undefined, tests };
  }
  if (firstReview) return { grade: 'Needs Review', score: 0, feedback: firstReview.r.feedback, tests };
  if (missing.length) return { grade: 'Needs Review', score: 0, feedback: `All ${total} tests passed, but the query does not use: ${missing.join(', ')}. Check the question, or ask a TA.`, tests };
  return { grade: 'Correct', score: q.points, feedback: `Query executed successfully. All ${total} tests passed.`, tests };
}

export { hasOrderBy };
