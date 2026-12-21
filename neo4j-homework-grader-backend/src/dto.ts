// แปลง row ใน DB → JSON ที่ตรงกับ type ของ front-end (src/types.ts) ที่เดียว แก้ที่นี่ถ้า UI ต้องการ field เพิ่ม
import type { Row } from './db.js';
import { parseJson } from './util.js';
import { parseParams, parseTests, toTable, type ResultTable, type TestResult } from './grader/tests.js';

export const questionDto = (r: Row) => ({
  id: r.id, title: r.title, description: r.description, points: r.points, datasetId: r.dataset_id,
  query: r.reference_query, expected: r.expected, operators: r.operators, hidden: r.hidden, criteria: r.criteria,
  ignoreColumnNames: !!r.ignore_column_names, showExpected: !!r.show_expected, forbidden: r.forbidden, tests: parseTests(r.tests), params: parseParams(r.params),
});
/** สิ่งที่นักศึกษาเห็นได้ -- ไม่มีเฉลย/expected/hidden/เกณฑ์ */
// forbidden เป็นกติกาของข้อ ไม่ใช่เฉลย จึงให้นักศึกษาเห็นได้
export const publicQuestionDto = (r: Row) => ({ id: r.id, title: r.title, description: r.description, points: r.points, datasetId: r.dataset_id, forbidden: r.forbidden, testCount: 1 + parseTests(r.tests).length, hiddenTestCount: parseTests(r.tests).filter((t) => t.hidden).length });

export const assignmentDto = (a: Row, qs: Row[], q: (r: Row) => object = questionDto) => ({
  id: a.id, title: a.title, description: a.description, instructions: a.instructions,
  opens: a.opens, deadline: a.deadline, status: a.status, questions: qs.map(q),
});

export const datasetDto = (r: Row, withSetup = false) => ({
  id: r.id, name: r.name, description: r.description, graphType: r.graph_type,
  nodes: r.nodes, relationships: r.relationships, updated: r.updated_at, neo4jDatabase: r.neo4j_database,
  ...(withSetup ? { setupCypher: r.setup_cypher } : {}),
});
export const publicDatasetDto = (r: Row) => ({ id: r.id, name: r.name, description: r.description, graphType: r.graph_type });

/** SELECT ที่ join verification + attendance + บอกว่าเป็น submission ปัจจุบัน (attempt ล่าสุด) หรือไม่ */
export const SUBMISSION_SELECT = `
  select s.*, v.status as v_status, v.note as v_note, a.status as a_status, q.show_expected as q_show_expected,
    (s.attempt = (select max(attempt) from submissions x where x.student_id = s.student_id
                  and x.assignment_id = s.assignment_id and x.question_id = s.question_id)) as is_current
  from submissions s
  left join verifications v on v.student_id = s.student_id and v.assignment_id = s.assignment_id and v.question_id = s.question_id
  left join attendance a on a.student_id = s.student_id
  left join questions q on q.assignment_id = s.assignment_id and q.id = s.question_id`;

export const submissionDto = (r: Row) => ({
  id: r.id, studentId: r.student_id, assignmentId: r.assignment_id, questionId: r.question_id,
  query: r.query, submittedAt: r.submitted_at, attempt: r.attempt,
  grade: r.grade, score: r.score, feedback: r.feedback,
  verify: r.v_status ?? 'Pending', attendance: r.a_status ?? 'Not Checked', note: r.v_note ?? '',
  // field เพิ่มเติม (front-end เดิมไม่ต้องใช้)
  autoGrade: r.auto_grade, autoScore: r.auto_score, error: r.error, errorType: r.error_type,
  isCurrent: !!r.is_current, adjustedBy: r.adjusted_by, adjustedAt: r.adjusted_at, gradedAt: r.graded_at,
});
export const submissionDetailDto = (r: Row) => ({ ...submissionDto(r), actual: parseJson(r.actual, null), durationMs: r.duration_ms, testResults: parseJson<TestResult[]>(r.test_results, []) });

/** ผลรายtest สำหรับนักศึกษา: test ที่ซ่อนบอกแค่ผ่าน/ไม่ผ่าน (ไม่เปิดชื่อ ข้อความ หรือพารามิเตอร์) */
const small = (t?: ResultTable) => (t ? toTable(t, 10, 3000) : undefined);
const studentTests = (raw: string, showExpected: boolean): TestResult[] => parseJson<TestResult[]>(raw, []).map((t, i) =>
  t.hidden ? { name: `Hidden test ${i}`, hidden: true, passed: t.passed, message: '' } : { ...t, actual: small(t.actual), expected: showExpected ? small(t.expected) : undefined });

/** ที่นักศึกษาเห็นหลังส่งงาน -- แสดง error เฉพาะที่เกิดจาก query ของตัวเอง */
export const studentSubmissionDto = (r: Row) => ({
  id: r.id, assignmentId: r.assignment_id, questionId: r.question_id, attempt: r.attempt, submittedAt: r.submitted_at,
  status: r.auto_grade, grade: r.grade, score: r.score, feedback: r.feedback,
  error: r.error_type === 'query' ? r.error : '',
  tests: studentTests(r.test_results, !!r.q_show_expected),
});
