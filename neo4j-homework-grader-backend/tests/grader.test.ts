import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareResults, resultFromObjects } from '../src/grader/compare.js';
import { hasOrderBy, missingOperators, usedOperators } from '../src/grader/logic.js';
import { classifyError } from '../src/grader/grade.js';
import { csvCell } from '../src/util.js';

const exp = resultFromObjects([{ name: 'Anya', n: 2 }, { name: 'Ben', n: 1 }]);
const opts = { orderMatters: false, columnOrderMatters: true, tolerance: 1e-6 };

test('same rows in a different order match when order does not matter', () => {
  const act = { columns: ['name', 'n'], rows: [['Ben', 1], ['Anya', 2]] };
  assert.equal(compareResults(exp, act, opts).match, true);
  assert.equal(compareResults(exp, act, { ...opts, orderMatters: true }).match, false);
});
test('column names and order are checked', () => {
  assert.match(compareResults(exp, { columns: ['name', 'x'], rows: [] }, opts).reasons[0], /Missing columns: n/);
  assert.match(compareResults(exp, { columns: ['n', 'name'], rows: [[2, 'Anya'], [1, 'Ben']] }, opts).reasons[0], /Column order/);
  assert.equal(compareResults(exp, { columns: ['n', 'name'], rows: [[2, 'Anya'], [1, 'Ben']] }, { ...opts, columnOrderMatters: false }).match, true);
});
test('ignoreColumnNames compares by position', () => {
  const act = { columns: ['m.name', 'count'], rows: [['Anya', 2], ['Ben', 1]] };
  assert.equal(compareResults(exp, act, opts).match, false);
  assert.equal(compareResults(exp, act, { ...opts, ignoreColumnNames: true }).match, true);
  // ลำดับ column ผิด -> ค่าไม่ตรงตามตำแหน่ง
  assert.equal(compareResults(exp, { columns: ['n', 'name'], rows: [[2, 'Anya'], [1, 'Ben']] }, { ...opts, ignoreColumnNames: true }).match, false);
  // จำนวน column ไม่เท่ากัน
  assert.match(compareResults(exp, { columns: ['x'], rows: [] }, { ...opts, ignoreColumnNames: true }).reasons[0], /Expected 2 column\(s\), got 1/);
});
test('duplicate rows and counts matter', () => {
  const act = { columns: ['name', 'n'], rows: [['Anya', 2], ['Anya', 2]] };
  assert.equal(compareResults(exp, act, opts).match, false);
  assert.match(compareResults(exp, { columns: ['name', 'n'], rows: [['Anya', 2]] }, opts).reasons[0], /Row count differs: expected 2, got 1/);
});
test('numeric tolerance, null vs value, string vs number', () => {
  const e = resultFromObjects([{ v: 0.3 }]);
  assert.equal(compareResults(e, { columns: ['v'], rows: [[0.1 + 0.2]] }, opts).match, true);
  assert.equal(compareResults(e, { columns: ['v'], rows: [[null]] }, opts).match, false);
  assert.equal(compareResults(resultFromObjects([{ v: 1 }]), { columns: ['v'], rows: [['1']] }, opts).match, false);
});
test('operators: ignores strings/comments, multi-word, case-insensitive', () => {
  assert.deepEqual(missingOperators('match (p) optional match (p)-[:F]->(f) return count(f)', 'OPTIONAL MATCH, COUNT'), []);
  assert.deepEqual(missingOperators('MATCH (p) WHERE p.name = "OPTIONAL MATCH" RETURN p // COUNT', 'OPTIONAL MATCH, COUNT'), ['OPTIONAL MATCH', 'COUNT']);
  assert.equal(hasOrderBy('MATCH (n) RETURN n ORDER   BY n.name'), true);
  assert.equal(hasOrderBy('MATCH (n {t:"order by"}) RETURN n'), false);
});
test('forbidden operators: detects use, ignores comments/strings', () => {
  assert.deepEqual(usedOperators('MATCH (p) WHERE p.age > 25 RETURN p', 'WHERE, OPTIONAL MATCH'), ['WHERE']);
  assert.deepEqual(usedOperators('MATCH (p) RETURN p // WHERE', 'WHERE'), []);
  assert.deepEqual(usedOperators("MATCH (p {note:'where'}) RETURN p", 'WHERE'), []);
  assert.deepEqual(usedOperators('match (p) optional   match (p)-->(q) return q', 'OPTIONAL MATCH'), ['OPTIONAL MATCH']);
  assert.deepEqual(usedOperators('MATCH (p) RETURN p', ''), []);
});
test('neo4j errors: query mistakes vs system problems', () => {
  assert.equal(classifyError({ code: 'Neo.ClientError.Statement.SyntaxError', message: 'x' }).type, 'query');
  assert.equal(classifyError({ code: 'Neo.ClientError.Transaction.TransactionTimedOut', message: 'x' }).type, 'timeout');
  assert.equal(classifyError({ code: 'ServiceUnavailable', message: 'down' }).type, 'system');
  assert.equal(classifyError({ code: '', message: 'Query used too much memory.' }).type, 'timeout');
});
test('csv escapes quotes and formula injection', () => {
  assert.equal(csvCell('a,"b"'), '"a,""b"""');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
});
