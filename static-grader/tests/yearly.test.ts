// ข้อที่เฉลยขึ้นกับปีปัจจุบัน และการย้ายผลที่จำไว้เมื่อ Exercise 8 เลื่อนเลขข้อ
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { gradeAnswer, type RunFn } from '../src/core/grade';
import { runJob, type DbCtor } from '../src/core/runner';
import { migrate } from '../src/store';
import type { Pack } from '../src/core/pack';

await init({ module_or_path: readFileSync(fileURLToPath(new URL('../node_modules/@relate/relate-wasm/relate_bg.wasm', import.meta.url))) });
const run: RunFn = (job) => Promise.resolve(runJob(RelateDb as unknown as DbCtor, parseEnvelope, { ...job, timeoutMs: 20_000, maxRows: 5000 }));

const pack = JSON.parse(readFileSync(fileURLToPath(new URL('../public/packs/EX-08.json', import.meta.url)), 'utf8')) as Pack;
const q9 = pack.questions[8], setup = pack.datasets[0].setup;
const ANSWER = "MATCH (p:Person {name:'Tom Hanks'})-[:ACTED_IN]->(m) RETURN m.title AS title, m.released AS released, date().year - m.released AS movieAge, m.released - p.born AS age";

test('Exercise 8 has the instructor\'s 9 questions, and only question 9 depends on the year', () => {
  assert.deepEqual(pack.questions.map((q) => q.id), ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9']);
  assert.deepEqual(pack.questions.filter((q) => q.yearly).map((q) => q.id), ['Q9']);
});

test('a date().year answer is still Correct when the pack was built in an earlier year', async () => {
  // จำลองว่าชุดโจทย์สร้างไว้ 3 ปีก่อน: เฉลยที่เก็บไว้ movieAge น้อยกว่าปัจจุบัน 3
  const old = structuredClone(q9);
  old.yearly!.builtYear -= 3;
  for (const t of old.tests) for (const row of t.expect.rows!) row[2] = Number(row[2]) - 3;
  assert.equal((await gradeAnswer(old, setup, ANSWER, run)).grade, 'Correct');
  assert.equal((await gradeAnswer({ ...old, yearly: undefined }, setup, ANSWER, run)).grade, 'Incorrect');
});

test('saved Exercise 8 work moves from Q1-Q6 to Q3-Q8 once', () => {
  const before = { drafts: { 'EX-08/Q1': 'a', 'EX-08/Q6': 'f', 'EX-03/Q1': 'x' }, results: { 'EX-08/Q2': 'ok' } };
  const after = migrate(before);
  assert.deepEqual(after.drafts, { 'EX-08/Q3': 'a', 'EX-08/Q8': 'f', 'EX-03/Q1': 'x' });
  assert.deepEqual(after.results, { 'EX-08/Q4': 'ok' });
  assert.deepEqual(migrate(after), after);
});
