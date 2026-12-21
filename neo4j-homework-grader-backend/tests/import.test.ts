process.env.DB_PATH = ':memory:';
process.env.GRADE_TIMEOUT_MS = '3000';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const { all, get, run } = await import('../src/db.js');
const { applyImport, planImport, ImportRowSchema } = await import('../src/importQuestions.js');

run("insert into assignments (id, title, created_at) values ('HW-X', 'Test', '2026-01-01')");
run("insert into datasets (id, name, setup_cypher, updated_at) values ('ds-a', 'Social Network', 'CREATE (:Person {name:''Ana'', age:30}), (:Person {name:''Ben'', age:25});', '2026-01-01')");
run("insert into datasets (id, name, setup_cypher, updated_at) values ('ds-b', 'Movies', 'CREATE (:Movie {title:''X''});', '2026-01-01')");
const row = (o: Record<string, unknown>) => ImportRowSchema.parse(o);

test('import: new rows get Q-numbers, dataset matched by id or name, reference query is test-run', async () => {
  const plans = await planImport('HW-X', [
    row({ title: 'Names', dataset: 'Social Network', query: 'MATCH (p:Person) RETURN p.name AS name', expected: '[{"name":"Ana"},{"name":"Ben"}]', points: 2 }),
    row({ title: 'Count', dataset: 'ds-a', query: 'MATCH (p:Person) RETURN count(p) AS c' }),
  ], { replace: false });
  assert.deepEqual(plans.map((p) => [p.id, p.action, p.datasetId]), [['Q1', 'create', 'ds-a'], ['Q2', 'create', 'ds-a']]);
  assert.deepEqual(plans.map((p) => p.warnings), [[], []]);
  assert.deepEqual(applyImport('HW-X', plans), { created: 2, updated: 0 });
  const rows = all('select id, position, points, dataset_id from questions where assignment_id = ? order by position', 'HW-X');
  assert.deepEqual(rows.map((r) => [r.id, r.position, r.points, r.dataset_id]), [['Q1', 1, 2, 'ds-a'], ['Q2', 2, 0, 'ds-a']]);
});

test('import: errors are reported per row (missing title, unknown dataset, bad JSON, failing reference query)', async () => {
  const plans = await planImport('HW-X', [
    row({ title: '', dataset: 'ds-a' }),
    row({ title: 'A', dataset: 'nope' }),
    row({ title: 'B', dataset: 'ds-a', expected: '{"not":"an array"}' }),
    row({ title: 'C', dataset: 'ds-a', query: 'MATCH (p:Person RETURN p' }),
    row({ title: 'D', dataset: 'ds-a', query: 'CREATE (:X)' }),
  ], { replace: false });
  assert.deepEqual(plans.map((p) => p.action), ['error', 'error', 'error', 'error', 'error']);
  assert.match(plans[0].messages[0], /Title/); assert.match(plans[1].messages[0], /Unknown dataset/);
  assert.match(plans[2].messages[0], /JSON array/); assert.match(plans[3].messages[0], /Reference query failed/); assert.match(plans[4].messages[0], /read-only/i);
});

test('import: existing ids are skipped, or updated when replace is on (keeps position and points if blank)', async () => {
  const skip = await planImport('HW-X', [row({ id: 'Q1', title: 'Names v2', dataset: 'ds-a' })], { replace: false });
  assert.equal(skip[0].action, 'skip');
  const upd = await planImport('HW-X', [row({ id: 'Q1', title: 'Names v2', dataset: 'ds-a', query: 'MATCH (p:Person) RETURN p.name AS name' })], { replace: true });
  assert.equal(upd[0].action, 'update');
  applyImport('HW-X', upd);
  const q = get('select title, points, position from questions where assignment_id = ? and id = ?', 'HW-X', 'Q1')!;
  assert.deepEqual([q.title, q.points, q.position], ['Names v2', 2, 1]);
});

test('import: auto numbering avoids ids already used, duplicates inside one file are errors, warns on mismatch/no answer', async () => {
  const plans = await planImport('HW-X', [
    row({ title: 'N1', dataset: 'ds-a' }),
    row({ id: 'Q7', title: 'Seven', dataset: 'ds-a', query: 'MATCH (p:Person) RETURN count(p) AS c', expected: '[{"c":99}]' }),
    row({ id: 'Q7', title: 'Seven again', dataset: 'ds-a' }),
  ], { replace: false });
  assert.deepEqual(plans.map((p) => p.id), ['Q3', 'Q7', 'Q7']);
  const gap = await planImport('HW-X', [row({ title: '' }), row({ title: 'ok' })], { replace: false });
  assert.deepEqual(gap.map((p) => [p.action, p.id]), [['error', ''], ['create', 'Q3']]); // แถว error ไม่กินเลข
  assert.match(plans[0].warnings.join(), /No reference query/);
  assert.match(plans[1].warnings.join(), /differs from the expected/);
  assert.equal(plans[2].action, 'error');
});

test('import: a single dataset is used by default; operators lists are normalised', async () => {
  run("delete from datasets where id = 'ds-b'");
  const [p] = await planImport('HW-X', [row({ title: 'T', operators: 'MATCH; RETURN\nWHERE', forbidden: ' OPTIONAL MATCH ,' })], { replace: false });
  assert.equal(p.datasetId, 'ds-a');
  assert.equal(p.row.operators, 'MATCH, RETURN, WHERE'); assert.equal(p.row.forbidden, 'OPTIONAL MATCH');
});

test('import: tests and params columns are validated, test-run, and saved', async () => {
  const good = row({ title: 'Age of $name', dataset: 'ds-a', query: 'MATCH (p:Person) WHERE p.name = $name RETURN p.age AS age', params: '{"name":"Ana"}',
    tests: '[{"name":"Ben","params":{"name":"Ben"}},{"hidden":true,"setup":"CREATE (:Person {name:\'Cy\', age:9})","params":{"name":"Cy"}}]' });
  const bad = row({ title: 'Bad tests', dataset: 'ds-a', query: 'MATCH (p:Person) RETURN count(p) AS c', tests: '{"not":"array"}' });
  const badParam = row({ title: 'Bad params', dataset: 'ds-a', query: 'MATCH (p:Person) RETURN count(p) AS c', params: '[1]' });
  const missing = row({ title: 'Missing param', dataset: 'ds-a', query: 'MATCH (p:Person) WHERE p.name = $name RETURN p.age AS age' });
  const plans = await planImport('HW-X', [good, bad, badParam, missing], { replace: false });
  assert.deepEqual(plans.map((p) => p.action), ['create', 'error', 'error', 'error']);
  assert.match(plans[1].messages[0], /Tests must be a JSON array/);
  assert.match(plans[2].messages[0], /Parameters must be a JSON object/);
  applyImport('HW-X', [plans[0]]);
  const saved = get('select tests, params from questions where assignment_id = ? and title = ?', 'HW-X', 'Age of $name')!;
  assert.equal(JSON.parse(saved.tests).length, 2); assert.deepEqual(JSON.parse(saved.params), { name: 'Ana' });
});
