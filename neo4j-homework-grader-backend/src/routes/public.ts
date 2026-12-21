// เส้นทางสำหรับนักศึกษา (ไม่ต้อง login) -- ไม่เปิดเผยเฉลย/expected/hidden
import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { config } from '../config.js';
import { all, get, run, tx } from '../db.js';
import { assignmentDto, publicDatasetDto, publicQuestionDto, studentSubmissionDto, SUBMISSION_SELECT } from '../dto.js';
import { enqueue } from '../grader/queue.js';
import { pingEngine } from '../engine.js';
import { getRoster } from '../queue/sheet.js';
import { allow, nowIso } from '../util.js';

export const publicRouter = Router();

publicRouter.get('/health', async (_req, res) => res.json({ ok: true, neo4j: await pingEngine(), engine: 'relate' }));

// รายการรหัสนักศึกษาสำหรับ dropdown หน้าเข้าใช้ -- ส่งเฉพาะ "รหัส" ไม่ส่งชื่อ/กลุ่ม (ว่าง = ยังไม่ตั้งชีท ให้พิมพ์เองได้)
publicRouter.get('/roster/ids', async (_req, res) => {
  const { students } = await getRoster();
  res.set('Cache-Control', 'no-store').json({ ids: [...students.keys()].sort() });
});

function openAssignment(id: string) {
  const a = get("select * from assignments where id = ? and status = 'Open'", id);
  return a && assignmentDto(a, all('select * from questions where assignment_id = ? order by position', id), publicQuestionDto);
}

publicRouter.get('/assignments', (_req, res) => {
  const list = all("select id from assignments where status = 'Open' order by opens, id").map((r) => openAssignment(r.id));
  res.json({ assignments: list, datasets: all('select * from datasets').map(publicDatasetDto) });
});
publicRouter.get('/assignments/:id', (req, res) => {
  const a = openAssignment(req.params.id);
  a ? res.json(a) : res.status(404).json({ error: 'Assignment not found or not open' });
});

const submissionBody = z.object({
  studentId: z.string().trim().regex(/^[A-Za-z0-9_-]{3,20}$/, 'Invalid student ID'),
  assignmentId: z.string().min(1),
  questionId: z.string().min(1),
  query: z.string().trim().min(1, 'Query is empty').max(config.grading.maxQueryLength, 'Query is too long'),
});

// ส่งงาน: บันทึก version ใหม่ทุกครั้ง แล้วเข้าคิวตรวจ (ตอบ 202 ทันที ให้ front-end poll GET /submissions/:id)
publicRouter.post('/submissions', async (req, res) => {
  const b = submissionBody.parse(req.body);
  // ถ้ามีรายชื่อนักศึกษา (ชีท) ให้รับเฉพาะรหัสที่อยู่ในรายชื่อ; ถ้ายังไม่ตั้งชีทหรืออ่านชีทไม่ได้ ไม่บล็อก
  const { students } = await getRoster();
  if (students.size && !students.has(b.studentId)) return res.status(403).json({ error: `Student ID ${b.studentId} is not in the class list. Check the ID or ask a TA.` });
  if (!allow(`submit:${b.studentId}`, 10, 60_000)) return res.status(429).json({ error: 'Too many submissions, please wait a minute' });
  if (!get("select 1 from assignments where id = ? and status = 'Open'", b.assignmentId)) return res.status(404).json({ error: 'Assignment not found or not open' });
  if (!get('select 1 from questions where assignment_id = ? and id = ?', b.assignmentId, b.questionId)) return res.status(404).json({ error: 'Question not found' });

  const id = `sub-${randomUUID()}`;
  tx(() => {
    run('insert into students (id, created_at) values (?, ?) on conflict(id) do nothing', b.studentId, nowIso());
    const prev = get('select max(attempt) as m from submissions where student_id = ? and assignment_id = ? and question_id = ?', b.studentId, b.assignmentId, b.questionId);
    run('insert into submissions (id, student_id, assignment_id, question_id, query, attempt, submitted_at) values (?,?,?,?,?,?,?)',
      id, b.studentId, b.assignmentId, b.questionId, b.query, (prev?.m ?? 0) + 1, nowIso());
  });
  enqueue(id);
  res.status(202).json(studentSubmissionDto(get(`${SUBMISSION_SELECT} where s.id = ?`, id)!));
});

// ส่งทั้งการบ้านจากไฟล์ CSV (question_id, cypher): แต่ละแถวถูกบันทึกเป็นการส่งของข้อนั้นและเข้าคิวตรวจเหมือนส่งทีละข้อ
const batchBody = z.object({
  studentId: submissionBody.shape.studentId, assignmentId: z.string().min(1),
  answers: z.array(z.object({ questionId: z.string().trim().max(64), query: z.string().max(100_000) })).min(1).max(200),
});
publicRouter.post('/submissions/batch', async (req, res) => {
  const b = batchBody.parse(req.body);
  const { students } = await getRoster();
  if (students.size && !students.has(b.studentId)) return res.status(403).json({ error: `Student ID ${b.studentId} is not in the class list. Check the ID or ask a TA.` });
  if (!allow(`submit-batch:${b.studentId}`, 6, 60_000)) return res.status(429).json({ error: 'Too many uploads, please wait a minute' });
  if (!get("select 1 from assignments where id = ? and status = 'Open'", b.assignmentId)) return res.status(404).json({ error: 'Assignment not found or not open' });
  const known = new Set(all('select id from questions where assignment_id = ?', b.assignmentId).map((r) => r.id as string));
  const byLower = new Map([...known].map((id) => [id.toLowerCase(), id]));
  const seen = new Set<string>();
  const results: { questionId: string; status: 'submitted' | 'skipped' | 'error'; message?: string; submission?: ReturnType<typeof studentSubmissionDto> }[] = [];
  const ids: string[] = [];
  tx(() => {
    run('insert into students (id, created_at) values (?, ?) on conflict(id) do nothing', b.studentId, nowIso());
    for (const a of b.answers) {
      const qid = byLower.get(a.questionId.toLowerCase()) ?? a.questionId;
      const query = a.query.trim();
      if (!known.has(qid)) { results.push({ questionId: a.questionId, status: 'error', message: 'No such question in this assignment' }); continue; }
      if (seen.has(qid)) { results.push({ questionId: qid, status: 'error', message: 'Question appears more than once in the file (first row used)' }); continue; }
      seen.add(qid);
      if (!query) { results.push({ questionId: qid, status: 'skipped', message: 'Empty answer' }); continue; }
      if (query.length > config.grading.maxQueryLength) { results.push({ questionId: qid, status: 'error', message: 'Query is too long' }); continue; }
      const id = `sub-${randomUUID()}`;
      const prev = get('select max(attempt) as m from submissions where student_id = ? and assignment_id = ? and question_id = ?', b.studentId, b.assignmentId, qid);
      run('insert into submissions (id, student_id, assignment_id, question_id, query, attempt, submitted_at) values (?,?,?,?,?,?,?)', id, b.studentId, b.assignmentId, qid, query, (prev?.m ?? 0) + 1, nowIso());
      ids.push(id); results.push({ questionId: qid, status: 'submitted', submission: studentSubmissionDto(get(`${SUBMISSION_SELECT} where s.id = ?`, id)!) });
    }
  });
  ids.forEach(enqueue);
  res.status(202).json({ results });
});

// ไม่มี login → เข้าถึงผลได้ด้วย id ที่เดายาก (UUID) เท่านั้น; ยังไม่มี endpoint ดูประวัติรายคน
publicRouter.get('/submissions/:id', (req, res) => {
  const r = get(`${SUBMISSION_SELECT} where s.id = ?`, req.params.id);
  r ? res.json(studentSubmissionDto(r)) : res.status(404).json({ error: 'Submission not found' });
});
