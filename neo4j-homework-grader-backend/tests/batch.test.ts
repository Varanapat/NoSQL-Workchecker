process.env.DB_PATH = ':memory:';
process.env.QUEUE_SHEET_URL = '';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import type { AddressInfo } from 'node:net';
const { run, get } = await import('../src/db.js');
const { createApp } = await import('../src/app.js');

run("insert into assignments (id, title, status, created_at) values ('HW-B', 'Batch', 'Open', '2026-01-01')");
run("insert into assignments (id, title, status, created_at) values ('HW-C', 'Closed', 'Closed', '2026-01-01')");
run("insert into datasets (id, name, setup_cypher, updated_at) values ('d', 'D', 'CREATE (:P {n:1}), (:P {n:2});', '2026-01-01')");
run("insert into questions (assignment_id, id, position, title, dataset_id, reference_query) values ('HW-B','q1',1,'Count','d','MATCH (p:P) RETURN count(p) AS c')");
run("insert into questions (assignment_id, id, position, title, dataset_id, reference_query) values ('HW-B','q2',2,'Names','d','MATCH (p:P) RETURN p.n AS n')");

const server = createApp().listen(0);
after(() => { server.close(); });
const base = () => `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
const post = async (path: string, body: unknown) => { const r = await fetch(base() + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: (await r.json()) as any }; };

test('batch upload: one row per question, case-insensitive ids, skips/errors reported per row, graded by the normal queue', async () => {
  const r = await post('/submissions/batch', { studentId: '660001', assignmentId: 'HW-B', answers: [
    { questionId: 'Q1', query: 'MATCH (p:P) RETURN count(p) AS c' },
    { questionId: 'q2', query: '   ' },
    { questionId: 'q9', query: 'MATCH (n) RETURN n' },
    { questionId: 'q1', query: 'MATCH (n) RETURN n' },
  ] });
  assert.equal(r.status, 202);
  assert.deepEqual(r.json.results.map((x: any) => [x.questionId, x.status]), [['q1', 'submitted'], ['q2', 'skipped'], ['q9', 'error'], ['q1', 'error']]);
  const id = r.json.results[0].submission.id;
  let grade = '';
  for (let i = 0; i < 40 && grade !== 'Correct'; i++) { await new Promise((s) => setTimeout(s, 250)); grade = get('select grade from submissions where id = ?', id)!.grade; }
  assert.equal(grade, 'Correct');
  const again = await post('/submissions/batch', { studentId: '660001', assignmentId: 'HW-B', answers: [{ questionId: 'q1', query: 'MATCH (p:P) RETURN count(p) AS c' }] });
  assert.equal(get('select attempt from submissions where id = ?', again.json.results[0].submission.id)!.attempt, 2);
});

test('batch upload: closed assignment 404, bad student id 400, too many uploads 429', async () => {
  assert.equal((await post('/submissions/batch', { studentId: '660002', assignmentId: 'HW-C', answers: [{ questionId: 'q1', query: 'x' }] })).status, 404);
  assert.equal((await post('/submissions/batch', { studentId: '!', assignmentId: 'HW-B', answers: [{ questionId: 'q1', query: 'x' }] })).status, 400);
  const codes: number[] = [];
  for (let i = 0; i < 8; i++) codes.push((await post('/submissions/batch', { studentId: '660003', assignmentId: 'HW-B', answers: [{ questionId: 'q1', query: 'MATCH (p:P) RETURN p' }] })).status);
  assert.equal(codes.filter((c) => c === 429).length, 2);
});
