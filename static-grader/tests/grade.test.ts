// ทดสอบตัวตรวจบนเบราว์เซอร์ด้วย engine ตัวจริง (relate WebAssembly รันใน Node)
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { makeExpect } from '../src/core/fingerprint';
import { gradeAnswer, type RunFn } from '../src/core/grade';
import { runJob, type DbCtor } from '../src/core/runner';
import type { PackQuestion, PackTest } from '../src/core/pack';

await init({ module_or_path: readFileSync(fileURLToPath(new URL('../node_modules/@relate/relate-wasm/relate_bg.wasm', import.meta.url))) });
const run: RunFn = (job) => Promise.resolve(runJob(RelateDb as unknown as DbCtor, parseEnvelope, { ...job, timeoutMs: 3000, maxRows: 1000 }));

const SETUP = `CREATE (:P {name:'Ann', age:30}), (:P {name:'Bo', age:25}), (:P {name:'Cy', age:41})`;
const REF = 'MATCH (p:P) WHERE p.age > $min RETURN p.name AS name ORDER BY name';

async function question(over: Partial<PackQuestion> = {}, showExpected = false): Promise<PackQuestion> {
  const mk = async (name: string, hidden: boolean, setup: string, params: Record<string, unknown>): Promise<PackTest> => {
    const r = await run({ setup: [SETUP, setup].filter(Boolean).join(';\n'), query: REF, params });
    return { name, hidden, setup, params, expect: await makeExpect(r, true, showExpected && !hidden) };
  };
  return {
    id: 'Q1', title: 't', description: '', points: 2, datasetId: 'd', operators: '', forbidden: '', ignoreColumnNames: false, orderMatters: true, showExpected,
    tests: [await mk('Main test', false, '', { min: 26 }), await mk('Hidden test 1', true, `CREATE (:P {name:'Dee', age:99})`, { min: 26 })], ...over,
  };
}

test('correct query passes every test (including hidden)', async () => {
  const q = await question();
  const o = await gradeAnswer(q, SETUP, 'MATCH (p:P) WHERE p.age > $min RETURN p.name AS name ORDER BY name', run);
  assert.equal(o.grade, 'Correct'); assert.equal(o.score, 2);
  assert.deepEqual(o.tests.map((t) => t.passed), [true, true]);
  assert.equal(o.tests[1].hidden, true); assert.equal(o.tests[1].actual, undefined); // test ที่ซ่อนไม่มีตาราง
});

test('hard-coded answer fails the hidden test', async () => {
  const q = await question();
  const o = await gradeAnswer(q, SETUP, "MATCH (p:P) WHERE p.name IN ['Ann','Cy'] RETURN p.name AS name ORDER BY name", run);
  assert.equal(o.grade, 'Incorrect'); assert.match(o.feedback, /Passed 1 of 2 tests.*hidden test failed/);
});

test('wrong result explains why without leaking the answer', async () => {
  const q = await question();
  const o = await gradeAnswer(q, SETUP, 'MATCH (p:P) WHERE p.age > $min RETURN p.name AS name ORDER BY name LIMIT 1', run);
  assert.equal(o.grade, 'Incorrect'); assert.match(o.feedback, /Row count differs: expected 2, got 1/);
  assert.ok(o.tests[0].actual); assert.equal(o.tests[0].expected, undefined);
  assert.equal(JSON.stringify(q).includes('Cy'), false, 'pack must not contain the expected rows');
});

test('column rename and row order are checked', async () => {
  const q = await question();
  assert.match((await gradeAnswer(q, SETUP, 'MATCH (p:P) WHERE p.age > $min RETURN p.name AS n ORDER BY n', run)).feedback, /Missing columns: name/);
  assert.match((await gradeAnswer(q, SETUP, 'MATCH (p:P) WHERE p.age > $min RETURN p.name AS name ORDER BY name DESC', run)).feedback, /order matters/);
});

test('showExpected ships rows and displays them', async () => {
  const q = await question({}, true);
  const o = await gradeAnswer(q, SETUP, 'MATCH (p:P) RETURN p.name AS name ORDER BY name', run);
  assert.equal(o.grade, 'Incorrect'); assert.deepEqual(o.tests[0].expected?.rows, [['Ann'], ['Cy']]);
});

test('write queries, syntax errors and forbidden words are rejected', async () => {
  const q = await question({ forbidden: 'LIMIT' });
  assert.match((await gradeAnswer(q, SETUP, 'CREATE (:X)', run)).feedback, /could not be executed/);
  const bad = await gradeAnswer(q, SETUP, 'MATCH (p) RETRUN p', run); assert.equal(bad.grade, 'Incorrect'); assert.ok(bad.error);
  assert.match((await gradeAnswer(q, SETUP, 'MATCH (p:P) RETURN p.name LIMIT 1', run)).feedback, /does not allow: LIMIT/);
});

test('missing required operator asks for a TA look instead of failing', async () => {
  const q = await question({ operators: 'ORDER BY', tests: (await question()).tests.slice(0, 1) });
  const o = await gradeAnswer(q, SETUP, 'MATCH (p:P) WHERE p.age > $min RETURN p.name AS name', run);
  assert.equal(o.grade, 'Needs Review'); assert.match(o.feedback, /does not use: ORDER BY/); // ผลตรงแต่ขาด operator ที่โจทย์บังคับ
});

test('runaway query is stopped by the timeout', async () => {
  const q = await question();
  const o = await gradeAnswer(q, SETUP, 'UNWIND range(1, 900000000) AS x RETURN count(x) AS name', run);
  assert.equal(o.grade, 'Needs Review'); assert.match(o.feedback, /timed out/);
});
