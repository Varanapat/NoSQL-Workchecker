process.env.DB_PATH = ':memory:';
process.env.GRADE_TIMEOUT_MS = '3000';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const { evaluate } = await import('../src/grader/grade.js');
const { parseTests, stringifyTests, joinSetup } = await import('../src/grader/tests.js');
const { studentSubmissionDto, submissionDetailDto } = await import('../src/dto.js');

const SETUP = "CREATE (:Person {name:'Ann', age:30}), (:Person {name:'Ben', age:20});";
const q = (o: Record<string, unknown> = {}) => ({ points: 2, reference_query: 'MATCH (p:Person) RETURN count(p) AS c', expected: '', operators: '', forbidden: '', ignore_column_names: 0, tests: '', ...o });
const sub = (query: string) => ({ query });
const T = (o: object) => ({ name: '', hidden: false, setup: '', params: {}, expected: '', ...o });

test('no extra tests: behaves exactly as before (single test, same feedback)', async () => {
  const ok = await evaluate(sub('MATCH (p:Person) RETURN count(p) AS c'), q(), SETUP);
  assert.deepEqual([ok.grade, ok.score, ok.feedback], ['Correct', 2, 'Query executed successfully. Expected result matched.']);
  assert.equal(ok.tests!.length, 1); // ข้อธรรมดาก็เก็บผลตารางของ test เดียว (ไว้แสดงให้นักศึกษา)
  assert.deepEqual(ok.tests![0].actual, { columns: ['c'], rows: [[2]], total: 1, truncated: false });
  const bad = await evaluate(sub('RETURN 2 AS c'), q({ tests: '' }), SETUP);
  assert.equal(bad.grade, 'Correct'); // 2 คือคำตอบจริงของข้อมูลตั้งต้น -- test เดียวจับ hard-code ไม่ได้ (เหตุผลที่ต้องมี hidden test)
});

test('hidden test on changed data catches a hard-coded answer', async () => {
  const tests = stringifyTests([T({ hidden: true, setup: "CREATE (:Person {name:'Cy', age:40})" })]);
  const real = await evaluate(sub('MATCH (p:Person) RETURN count(p) AS c'), q({ tests }), SETUP);
  assert.equal(real.grade, 'Correct'); assert.equal(real.tests!.length, 2); assert.match(real.feedback, /All 2 tests passed/);
  const hard = await evaluate(sub('RETURN 2 AS c'), q({ tests }), SETUP);
  assert.equal(hard.grade, 'Incorrect');
  assert.match(hard.feedback, /Passed 1 of 2 tests\. A hidden test failed/);
  assert.deepEqual(hard.tests!.map((x) => [x.hidden, x.passed]), [[false, true], [true, false]]);
});

test('$name question: base test is only the plain query; parameter tests carry the values', async () => {
  const reference = 'MATCH (p:Person) WHERE p.name = $name RETURN p.age AS age';
  const tests = stringifyTests([T({ name: 'Ben', params: { name: 'Ben' } }), T({ hidden: true, params: { name: 'Zed' } })]);
  const stu = 'MATCH (p:Person) WHERE p.name = $name RETURN p.age AS age';
  const base = { reference_query: reference, tests, params: JSON.stringify({ name: 'Ann' }) };
  const good = await evaluate(sub(stu), q(base), SETUP);
  assert.equal(good.grade, 'Correct');
  const hard = await evaluate(sub('MATCH (p:Person {name:"Ann"}) RETURN p.age AS age'), q(base), SETUP);
  assert.equal(hard.grade, 'Incorrect');
  assert.match(hard.feedback, /Passed 1 of 3 tests\. Ben: The result did not match/);
  assert.deepEqual(hard.tests![0].params, { name: 'Ann' }); // test ที่เห็นได้โชว์พารามิเตอร์
  assert.deepEqual(hard.tests![1].params, { name: 'Ben' });
  assert.equal(hard.tests![2].params, undefined);           // test ที่ซ่อนไม่โชว์
});

test('test with its own expected output; students never see hidden details', async () => {
  const tests = stringifyTests([T({ hidden: true, name: 'secret name', setup: "CREATE (:Person {name:'Zed', age:1})", expected: '[{"c":3}]' })]);
  const o = await evaluate(sub('MATCH (p:Person) RETURN count(p) AS c'), q({ tests }), SETUP);
  assert.equal(o.grade, 'Correct');
  const row = { id: 's', assignment_id: 'a', question_id: 'q', attempt: 1, submitted_at: 'x', auto_grade: 'Incorrect', grade: 'Incorrect', score: 0, feedback: 'f', error: '', error_type: '',
    test_results: JSON.stringify([{ name: 'Main test', hidden: false, passed: true, message: '' }, { name: 'secret name', hidden: true, passed: false, message: 'Row count differs: expected 3, got 2', params: { name: 'Ann' } }]) };
  const s = studentSubmissionDto(row);
  assert.deepEqual(s.tests[1], { name: 'Hidden test 1', hidden: true, passed: false, message: '' });
  assert.match(JSON.stringify(submissionDetailDto(row as any).testResults), /secret name/); // TA เห็นครบ
});

test('failing reference/setup on an extra test => Needs Review (cannot be checked), bad extra setup does not crash grading', async () => {
  const o = await evaluate(sub('MATCH (p:Person) RETURN count(p) AS c'), q({ tests: stringifyTests([T({ setup: 'CREATE (:' })]) }), SETUP);
  assert.equal(o.grade, 'Needs Review');
});

test('parse helpers: invalid JSON => no extra tests; joinSetup keeps statements separate', () => {
  assert.deepEqual(parseTests('not json'), []);
  assert.deepEqual(parseTests(stringifyTests([T({ params: { n: 1 } })])).map((t) => t.params), [{ n: 1 }]);
  assert.equal(stringifyTests([]), '');
  assert.equal(joinSetup('CREATE (:A)', 'CREATE (:B)'), 'CREATE (:A);\nCREATE (:B)');
  assert.equal(joinSetup('CREATE (:A);', ''), 'CREATE (:A);');
});

test('result tables: failed test keeps both tables; expected is shown to students only when the question allows it; hidden never', async () => {
  const hiddenTest = stringifyTests([T({ hidden: true, setup: "CREATE (:Person {name:'Cy', age:40})" })]);
  const o = await evaluate(sub('MATCH (p:Person) RETURN p.name AS name'), q({ reference_query: 'MATCH (p:Person) RETURN p.name AS name, p.age AS age', tests: hiddenTest }), SETUP);
  assert.equal(o.grade, 'Incorrect');
  const [main, hid] = o.tests!;
  assert.deepEqual(main.actual!.columns, ['name']); assert.deepEqual(main.expected!.columns, ['name', 'age']);
  assert.ok(hid.hidden && hid.actual && hid.expected); // TA เก็บครบ
  const row = (show: number) => ({ id: 's', assignment_id: 'a', question_id: 'q', attempt: 1, submitted_at: 'x', auto_grade: 'Incorrect', grade: 'Incorrect', score: 0, feedback: 'f', error: '', error_type: '', q_show_expected: show, test_results: JSON.stringify(o.tests) });
  const off = studentSubmissionDto(row(0)).tests, on = studentSubmissionDto(row(1)).tests;
  assert.ok(off[0].actual); assert.equal(off[0].expected, undefined);
  assert.ok(on[0].expected);
  for (const list of [off, on]) { assert.equal(list[1].actual, undefined); assert.equal(list[1].expected, undefined); assert.equal(list[1].name, 'Hidden test 1'); }
  assert.ok(submissionDetailDto(row(0) as any).testResults[1].actual); // TA เห็นของ hidden ด้วย
});

test('toTable caps rows and bytes', async () => {
  const { toTable } = await import('../src/grader/tests.js');
  const big = { columns: ['x'], rows: Array.from({ length: 50 }, (_, i) => [`row ${i} ` + 'y'.repeat(400)]) };
  const t1 = toTable(big);
  assert.ok(t1.rows.length < 50 && t1.truncated && t1.total === 50 && JSON.stringify(t1.rows).length <= 6000 + 500);
  assert.equal(toTable({ columns: ['a'], rows: [[1], [2]] }).truncated, false);
});
