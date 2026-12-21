process.env.GRADE_TIMEOUT_MS = '1500';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const { runReadQuery, runSetupScript, pingEngine } = await import('../src/engine.js');
const { classifyError } = await import('../src/grader/grade.js');

const SETUP = `CREATE (a:Person {name:'Ana', age:30}), (b:Person {name:'Ben', age:25}), (a)-[:KNOWS {since:2020}]->(b);
UNWIND range(1, 150) AS i CREATE (:Filler {i: i});`;

test('engine: runs a read query on a graph built from the setup script', async () => {
  const r = await runReadQuery('MATCH (p:Person) RETURN p.name AS name, p.age AS age ORDER BY age', SETUP);
  assert.deepEqual(r.columns, ['name', 'age']);
  assert.deepEqual(r.rows, [['Ben', 25], ['Ana', 30]]);
  assert.equal(r.truncated, false);
});

test('engine: nodes, relationships and dates become plain JSON', async () => {
  const r = await runReadQuery("MATCH (a:Person {name:'Ana'})-[k:KNOWS]->(b) RETURN a, k, date('2024-03-15') AS d, 2^3 AS p", SETUP);
  assert.deepEqual(r.rows[0], [{ _node: 'Person', name: 'Ana', age: 30 }, { _rel: 'KNOWS', since: 2020 }, '2024-03-15', 8]);
});

test('engine: every run starts from a fresh graph (no leftovers between runs)', async () => {
  assert.equal((await runReadQuery('MATCH (n) RETURN count(n) AS c', SETUP)).rows[0][0], 152);
  assert.equal((await runReadQuery('MATCH (n) RETURN count(n) AS c', '')).rows[0][0], 0);
});

test('engine: writes, LOAD CSV and procedures that change data are refused', async () => {
  for (const q of ['CREATE (:X)', 'MATCH (n) DETACH DELETE n', "MATCH (p:Person) SET p.age = 1 RETURN p", "LOAD CSV FROM 'file:///etc/passwd' AS r RETURN r"]) {
    await assert.rejects(runReadQuery(q, SETUP), (e: any) => { assert.equal(classifyError(e).type, 'query'); assert.match(e.message, /read-only/i); return true; }, q);
  }
});

test('engine: syntax and semantic mistakes are query errors (Incorrect), not system errors', async () => {
  for (const q of ['MATCH (m RETURN m', 'RETURN undefinedFn(1)', 'RETURN nope']) {
    await assert.rejects(runReadQuery(q, SETUP), (e: any) => classifyError(e).type === 'query', q);
  }
});

test('engine: a runaway query is stopped (timeout) and the engine keeps working', async () => {
  const t0 = Date.now();
  await assert.rejects(runReadQuery('MATCH (a),(b),(c),(d),(e) RETURN count(*) AS n', SETUP), (e: any) => classifyError(e).type === 'timeout');
  assert.ok(Date.now() - t0 < 8000, `stopped in ${Date.now() - t0} ms`);
  assert.equal((await runReadQuery('RETURN 1 AS ok', '')).rows[0][0], 1);
});

test('engine: setup script check counts nodes and relationships; bad setup is reported', async () => {
  assert.deepEqual(await runSetupScript(SETUP), { statements: 2, nodes: 152, relationships: 1 });
  await assert.rejects(runSetupScript('CREATE (:X'), /./);
  assert.equal(await pingEngine(), true);
});
