import test from 'node:test';
import assert from 'node:assert/strict';
import { answerTemplate, parseAnswers, resolveQuestion, rowStates } from '../src/answers';

const qs = [{ id: 'Q1' }, { id: 'Q2' }, { id: 'Q3' }];

test('template round-trips', () => {
  const rows = parseAnswers(answerTemplate(qs).replace('"Q2",', '"Q2","MATCH (n) RETURN n"'), qs);
  assert.deepEqual(rows.map(r => [r.questionId, r.query]), [['Q1', ''], ['Q2', 'MATCH (n) RETURN n'], ['Q3', '']]);
});

test('quoted queries with commas, quotes and line breaks', () => {
  const csv = 'question_id,cypher\r\nQ1,"MATCH (m:Movie)\nWHERE m.title = ""X"", true\nRETURN m"\r\nQ2,RETURN 1\r\n';
  const rows = parseAnswers(csv, qs);
  assert.equal(rows[0].query, 'MATCH (m:Movie)\nWHERE m.title = "X", true\nRETURN m'); assert.equal(rows[1].questionId, 'Q2');
});

test('Neo4j Desktop "Saved Cypher" export: folders are skipped, name maps to the question', () => {
  const csv = 'name,description,query,id,parentId,isFolder,isStatic,lastExecuted\nEx 1,,RETURN 1,a1,,false,false,\nFolder,,,f1,,true,false,\n3,,"MATCH (n) RETURN n",a2,f1,false,false,\n';
  const rows = parseAnswers(csv, qs);
  assert.deepEqual(rows.map(r => [r.label, r.questionId]), [['Ex 1', 'Q1'], ['3', 'Q3']]);
});

test('semicolon files and BOM', () => {
  assert.equal(parseAnswers('\uFEFFquestion_id;cypher\nQ2;RETURN 2\n', qs)[0].questionId, 'Q2');
});

test('label matching: exact id, trailing number, unknown', () => {
  assert.equal(resolveQuestion('q2', qs), 'Q2'); assert.equal(resolveQuestion('EX2-3', qs), 'Q3'); assert.equal(resolveQuestion('hello', qs), ''); assert.equal(resolveQuestion('9', qs), '');
});

test('row states: unknown, empty, duplicate, ready', () => {
  const rows = [{ label: 'a', questionId: 'Q1', query: 'x' }, { label: 'b', questionId: 'Q1', query: 'y' }, { label: 'c', questionId: '', query: 'z' }, { label: 'd', questionId: 'Q2', query: '' }];
  assert.deepEqual(rowStates(rows, qs), ['ready', 'duplicate', 'unknown', 'empty']);
});

test('bad files give a clear error', () => {
  assert.throws(() => parseAnswers('foo,bar\n1,2\n', qs), /question_id and cypher/);
  assert.throws(() => parseAnswers('question_id,cypher\n', qs), /No answers/);
});
