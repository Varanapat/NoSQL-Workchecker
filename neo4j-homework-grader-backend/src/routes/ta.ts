// เส้นทางของ TA (ต้อง login ทุกเส้นทาง) -- ตั้งค่างาน, ดู/ปรับผลตรวจ, verification, attendance, รายงาน
import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireTa } from '../auth.js';
import { all, audit, get, run, tx } from '../db.js';
import { assignmentDto, datasetDto, questionDto, submissionDetailDto, submissionDto, SUBMISSION_SELECT } from '../dto.js';
import { enqueue } from '../grader/queue.js';
import { compareResults, resultFromObjects, resultToObjects } from '../grader/compare.js';
import { hasOrderBy } from '../grader/logic.js';
import { runReadQuery, runSetupScript } from '../engine.js';
import { csvCell, nowIso, parseJson } from '../util.js';
import { applyImport, ImportBody, planImport } from '../importQuestions.js';
import { joinSetup, ParamsSchema, stringifyParams, stringifyTests, TestsSchema } from '../grader/tests.js';

export const taRouter = Router();
taRouter.use(requireTa);
const who = (res: Response): string => res.locals.user.username;
const notFound = (res: Response, what: string) => res.status(404).json({ error: `${what} not found` });

const GRADES = ['Correct', 'Incorrect', 'Pending', 'Needs Review'] as const;
const VERIFY = ['Pending', 'Under Review', 'Verified', 'Needs Explanation', 'Further Review'] as const;
const ATTENDANCE = ['Not Checked', 'Present', 'Absent', 'Late'] as const;
const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,32}$/);

// ======================= Datasets =======================
const datasetBody = z.object({
  id: idSchema.optional(), name: z.string().min(1).max(200), description: z.string().default(''), graphType: z.string().default(''),
  nodes: z.number().int().min(0).default(0), relationships: z.number().int().min(0).default(0),
  neo4jDatabase: z.string().default(''), setupCypher: z.string().default(''),
});
taRouter.get('/datasets', (_req, res) => res.json(all('select * from datasets order by name').map((r) => datasetDto(r, true))));
taRouter.post('/datasets', (req, res) => {
  const b = datasetBody.parse(req.body);
  const id = b.id ?? `ds-${Date.now()}`;
  if (get('select 1 from datasets where id = ?', id)) return res.status(409).json({ error: 'Dataset id already exists' });
  run('insert into datasets values (?,?,?,?,?,?,?,?,?)', id, b.name, b.description, b.graphType, b.nodes, b.relationships, b.neo4jDatabase, b.setupCypher, nowIso());
  audit(who(res), 'create', 'dataset', id);
  res.status(201).json(datasetDto(get('select * from datasets where id = ?', id)!, true));
});
taRouter.put('/datasets/:id', (req, res) => {
  const cur = get('select * from datasets where id = ?', req.params.id);
  if (!cur) return notFound(res, 'Dataset');
  const p = datasetBody.partial().parse(req.body); // ส่งมาเฉพาะ field ที่แก้ได้ ที่เหลือคงค่าเดิม
  run(`update datasets set name=?, description=?, graph_type=?, nodes=?, relationships=?, neo4j_database=?, setup_cypher=?, updated_at=? where id=?`,
    p.name ?? cur.name, p.description ?? cur.description, p.graphType ?? cur.graph_type, p.nodes ?? cur.nodes, p.relationships ?? cur.relationships,
    p.neo4jDatabase ?? cur.neo4j_database, p.setupCypher ?? cur.setup_cypher, nowIso(), req.params.id);
  audit(who(res), 'update', 'dataset', req.params.id);
  res.json(datasetDto(get('select * from datasets where id = ?', req.params.id)!, true));
});
// ลองโหลด setupCypher ในกราฟใหม่ (ไม่มีข้อมูลค้างในระบบ: ทุกการตรวจสร้างกราฟสดจาก setupCypher) แล้วอัปเดตจำนวน node/relationship; (reset=true จะลบข้อมูลทั้งหมดใน database นั้นก่อน -- ใช้กับ DB ที่เตรียมไว้ตรวจเท่านั้น)
taRouter.post('/datasets/:id/load', async (req, res) => {
  const { reset } = z.object({ reset: z.boolean().default(false) }).parse(req.body ?? {}); // reset ไม่มีผลแล้ว (รับไว้เพื่อให้ front-end เดิมใช้ได้)
  const ds = get('select * from datasets where id = ?', req.params.id);
  if (!ds) return notFound(res, 'Dataset');
  if (!ds.setup_cypher.trim()) return res.status(400).json({ error: 'Dataset has no setup Cypher' });
  let r;
  try { r = await runSetupScript(ds.setup_cypher); }
  catch (e: any) { return res.status(422).json({ error: String(e?.message ?? e).replace(/^(?!Setup Cypher failed)/, 'Setup Cypher failed: ').slice(0, 300) }); }
  run('update datasets set nodes=?, relationships=?, updated_at=? where id=?', r.nodes, r.relationships, nowIso(), ds.id);
  audit(who(res), reset ? 'load-reset' : 'load', 'dataset', ds.id, r);
  res.json(r);
});

// ======================= Assignments & Questions =======================
const assignmentBody = z.object({
  id: idSchema.optional(), title: z.string().min(1).max(200), description: z.string().default(''), instructions: z.string().default(''),
  opens: z.string().default(''), deadline: z.string().default(''), status: z.enum(['Open', 'Draft', 'Closed']).default('Draft'),
});
const loadAssignment = (id: string) => {
  const a = get('select * from assignments where id = ?', id);
  return a && assignmentDto(a, all('select * from questions where assignment_id = ? order by position', id));
};
taRouter.get('/assignments', (_req, res) => res.json(all('select id from assignments order by opens, id').map((r) => loadAssignment(r.id))));
taRouter.post('/assignments', (req, res) => {
  const b = assignmentBody.parse(req.body);
  let id = b.id;
  if (!id) { let n = all('select id from assignments').length + 1; do id = `HW-${String(n++).padStart(2, '0')}`; while (get('select 1 from assignments where id = ?', id)); }
  if (get('select 1 from assignments where id = ?', id)) return res.status(409).json({ error: 'Assignment id already exists' });
  run('insert into assignments values (?,?,?,?,?,?,?,?)', id, b.title, b.description, b.instructions, b.opens, b.deadline, b.status, nowIso());
  audit(who(res), 'create', 'assignment', id);
  res.status(201).json(loadAssignment(id));
});
taRouter.put('/assignments/:id', (req, res) => {
  const b = assignmentBody.parse(req.body);
  if (!get('select 1 from assignments where id = ?', req.params.id)) return notFound(res, 'Assignment');
  run('update assignments set title=?, description=?, instructions=?, opens=?, deadline=?, status=? where id=?',
    b.title, b.description, b.instructions, b.opens, b.deadline, b.status, req.params.id);
  audit(who(res), 'update', 'assignment', req.params.id, { status: b.status });
  res.json(loadAssignment(req.params.id));
});
taRouter.delete('/assignments/:id', (req, res) => {
  const id = req.params.id;
  if (!get('select 1 from assignments where id = ?', id)) return notFound(res, 'Assignment');
  const n = get('select count(*) as c from submissions where assignment_id = ?', id)!.c;
  tx(() => {
    run('delete from submissions where assignment_id = ?', id);
    run('delete from verifications where assignment_id = ?', id);
    run('delete from assignments where id = ?', id); // questions ถูกลบตาม (cascade)
  });
  audit(who(res), 'delete', 'assignment', id, { submissionsDeleted: n });
  res.status(204).end();
});

const questionBody = z.object({
  id: idSchema.optional(), title: z.string().min(1).max(200), description: z.string().default(''), points: z.number().min(0).default(1),
  datasetId: z.string().default(''), query: z.string().default(''), operators: z.string().default(''), hidden: z.string().default(''), criteria: z.string().default(''),
  forbidden: z.string().optional(), // คำสั่งที่ห้ามใช้ คั่นด้วย comma (ไม่ส่งมาตอนแก้ = คงค่าเดิม)
  showExpected: z.boolean().optional(), // true = นักศึกษาเห็นผลที่คาดหวังของ test ที่ไม่ซ่อน (ไม่ส่งมาตอนแก้ = คงค่าเดิม)
  params: ParamsSchema.optional(), // พารามิเตอร์ $name ของ test หลัก
  tests: TestsSchema.optional(), // test เพิ่มเติม (หลายชุด/hidden/พารามิเตอร์) ไม่ส่งมาตอนแก้ = คงค่าเดิม
  ignoreColumnNames: z.boolean().optional(), // true = เทียบ column ตามตำแหน่ง ไม่ตรวจชื่อ (ไม่ส่งมาตอนแก้ = คงค่าเดิม)
  expected: z.string().default('').refine((s) => !s.trim() || Array.isArray(parseJson(s, null)), 'expected must be a JSON array of row objects'),
});
const questionCols = (b: z.infer<typeof questionBody>) => [b.title, b.description, b.points, b.datasetId, b.query, b.expected, b.operators, b.hidden, b.criteria];

taRouter.post('/assignments/:aid/questions', (req, res) => {
  const aid = req.params.aid, b = questionBody.parse(req.body);
  if (!get('select 1 from assignments where id = ?', aid)) return notFound(res, 'Assignment');
  const count = get('select count(*) as c, coalesce(max(position),0) as p from questions where assignment_id = ?', aid)!;
  let id = b.id;
  if (!id) { let n = count.c + 1; do id = `Q${n++}`; while (get('select 1 from questions where assignment_id = ? and id = ?', aid, id)); }
  if (get('select 1 from questions where assignment_id = ? and id = ?', aid, id)) return res.status(409).json({ error: 'Question id already exists' });
  run(`insert into questions (assignment_id, id, position, title, description, points, dataset_id, reference_query, expected, operators, hidden, criteria)
       values (?,?,?,?,?,?,?,?,?,?,?,?)`, aid, id, count.p + 1, ...questionCols(b));
  if (b.ignoreColumnNames) run('update questions set ignore_column_names = 1 where assignment_id = ? and id = ?', aid, id);
  if (b.showExpected) run('update questions set show_expected = 1 where assignment_id = ? and id = ?', aid, id);
  if (b.forbidden) run('update questions set forbidden = ? where assignment_id = ? and id = ?', b.forbidden, aid, id);
  if (b.tests?.length) run('update questions set tests = ? where assignment_id = ? and id = ?', stringifyTests(b.tests), aid, id);
  if (b.params && Object.keys(b.params).length) run('update questions set params = ? where assignment_id = ? and id = ?', stringifyParams(b.params), aid, id);
  audit(who(res), 'create', 'question', `${aid}/${id}`);
  res.status(201).json(questionDto(get('select * from questions where assignment_id = ? and id = ?', aid, id)!));
});
// นำเข้าโจทย์หลายข้อจากแถวที่ front-end อ่านจาก CSV/Excel/PDF: dryRun=true ตรวจและบอกผลรายแถวโดยไม่บันทึก
taRouter.post('/assignments/:aid/questions/import', async (req, res) => {
  const aid = req.params.aid, b = ImportBody.parse(req.body);
  if (!get('select 1 from assignments where id = ?', aid)) return notFound(res, 'Assignment');
  const plans = await planImport(aid, b.rows, { replace: b.replace });
  const done = b.dryRun ? { created: 0, updated: 0 } : applyImport(aid, plans);
  if (!b.dryRun) audit(who(res), 'import', 'question', aid, { ...done, skipped: plans.filter((p) => p.action === 'skip').length, errors: plans.filter((p) => p.action === 'error').length });
  res.json({
    dryRun: b.dryRun, ...done,
    counts: { create: plans.filter((p) => p.action === 'create').length, update: plans.filter((p) => p.action === 'update').length, skip: plans.filter((p) => p.action === 'skip').length, error: plans.filter((p) => p.action === 'error').length },
    results: plans.map((p) => ({ index: p.index, id: p.id, action: p.action, datasetId: p.datasetId, messages: p.messages, warnings: p.warnings })),
  });
});
taRouter.put('/assignments/:aid/questions/:qid', (req, res) => {
  const { aid, qid } = req.params, b = questionBody.parse(req.body);
  if (!get('select 1 from questions where assignment_id = ? and id = ?', aid, qid)) return notFound(res, 'Question');
  run(`update questions set title=?, description=?, points=?, dataset_id=?, reference_query=?, expected=?, operators=?, hidden=?, criteria=?
       where assignment_id=? and id=?`, ...questionCols(b), aid, qid);
  if (b.ignoreColumnNames !== undefined) run('update questions set ignore_column_names = ? where assignment_id = ? and id = ?', b.ignoreColumnNames ? 1 : 0, aid, qid);
  if (b.forbidden !== undefined) run('update questions set forbidden = ? where assignment_id = ? and id = ?', b.forbidden, aid, qid);
  if (b.showExpected !== undefined) run('update questions set show_expected = ? where assignment_id = ? and id = ?', b.showExpected ? 1 : 0, aid, qid);
  if (b.tests !== undefined) run('update questions set tests = ? where assignment_id = ? and id = ?', stringifyTests(b.tests), aid, qid);
  if (b.params !== undefined) run('update questions set params = ? where assignment_id = ? and id = ?', stringifyParams(b.params), aid, qid);
  audit(who(res), 'update', 'question', `${aid}/${qid}`);
  res.json(questionDto(get('select * from questions where assignment_id = ? and id = ?', aid, qid)!));
});
// เรียงลำดับโจทย์ใหม่: body = { order: ['Q2','Q1',...] } ต้องครบทุกข้อของงานนั้น
taRouter.put('/assignments/:aid/order', (req, res) => {
  const { order } = z.object({ order: z.array(z.string()) }).parse(req.body);
  const aid = req.params.aid;
  const ids = all('select id from questions where assignment_id = ?', aid).map((r) => r.id);
  if (!ids.length && !get('select 1 from assignments where id = ?', aid)) return notFound(res, 'Assignment');
  if (order.length !== ids.length || !order.every((id) => ids.includes(id)) || new Set(order).size !== ids.length)
    return res.status(400).json({ error: 'order must list every question id exactly once' });
  tx(() => order.forEach((id, i) => run('update questions set position = ? where assignment_id = ? and id = ?', i + 1, aid, id)));
  audit(who(res), 'reorder', 'assignment', aid, order);
  res.json(loadAssignment(aid));
});

taRouter.delete('/assignments/:aid/questions/:qid', (req, res) => {
  const { aid, qid } = req.params;
  if (!get('select 1 from questions where assignment_id = ? and id = ?', aid, qid)) return notFound(res, 'Question');
  tx(() => {
    run('delete from submissions where assignment_id = ? and question_id = ?', aid, qid);
    run('delete from verifications where assignment_id = ? and question_id = ?', aid, qid);
    run('delete from questions where assignment_id = ? and id = ?', aid, qid);
  });
  audit(who(res), 'delete', 'question', `${aid}/${qid}`);
  res.status(204).end();
});

// ทดลองรัน Cypher (เช่น Reference Query) บน dataset ก่อนเปิดใช้งาน -- คืนผลในรูปแบบเดียวกับช่อง expected
taRouter.post('/test-query', async (req, res) => {
  const b = z.object({ query: z.string().min(1), datasetId: z.string().default('') }).parse(req.body);
  const ds = b.datasetId ? get('select * from datasets where id = ?', b.datasetId) : undefined;
  try {
    const r = await runReadQuery(b.query, ds?.setup_cypher ?? '');
    res.json({ columns: r.columns, rows: r.rows, expected: JSON.stringify(resultToObjects(r)), truncated: r.truncated, durationMs: r.durationMs });
  } catch (e: any) {
    res.status(422).json({ error: String(e?.message ?? e).slice(0, 500) });
  }
});

// รันทุก test ของข้อ (ที่ยังไม่ได้บันทึกก็ได้) ด้วยเฉลย: บอกผลของแต่ละ test + ว่าตรงกับ expected ที่กรอกไว้หรือไม่ -- ให้ TA เช็กก่อนเปิดใช้
taRouter.post('/test-tests', async (req, res) => {
  const b = z.object({ query: z.string().min(1), datasetId: z.string().default(''), expected: z.string().default(''), params: ParamsSchema.default({}), tests: TestsSchema.default([]) }).parse(req.body);
  const ds = b.datasetId ? get('select * from datasets where id = ?', b.datasetId) : undefined;
  const base = ds?.setup_cypher ?? '';
  const all = [{ name: 'Main test', hidden: false, setup: '', params: b.params as Record<string, unknown>, expected: b.expected }, ...b.tests.map((t, i) => ({ ...t, name: t.name || (t.hidden ? `Hidden test ${i + 1}` : `Test ${i + 2}`) }))];
  const results = [];
  for (const t of all) {
    try {
      const r = await runReadQuery(b.query, joinSetup(base, t.setup), t.params);
      const rows = resultToObjects(r);
      let match: boolean | null = null, reasons: string[] = [];
      const exp = t.expected.trim() ? parseJson<Record<string, any>[] | null>(t.expected, null) : null;
      if (Array.isArray(exp)) { const c = compareResults(resultFromObjects(exp, exp[0] ? undefined : r.columns), r, { orderMatters: hasOrderBy(b.query), columnOrderMatters: true, tolerance: 1e-6 }); match = c.match; reasons = c.reasons; }
      results.push({ name: t.name, hidden: t.hidden, ok: true, columns: r.columns, rows: r.rows.slice(0, 20), rowCount: r.rows.length, expected: JSON.stringify(rows), match, reasons });
    } catch (e: any) {
      results.push({ name: t.name, hidden: t.hidden, ok: false, error: String(e?.message ?? e).slice(0, 300) });
    }
  }
  res.json({ results });
});

// ======================= Submissions =======================
// ?assignmentId&questionId&studentId&grade&verify&current=true|false (default: เฉพาะ attempt ล่าสุด)
taRouter.get('/submissions', (req, res) => {
  const q = req.query as Record<string, string | undefined>;
  const where: string[] = [], args: string[] = [];
  const add = (col: string, v?: string) => { if (v) { where.push(`${col} = ?`); args.push(v); } };
  add('s.assignment_id', q.assignmentId); add('s.question_id', q.questionId); add('s.student_id', q.studentId); add('s.grade', q.grade);
  if (q.verify) { where.push("coalesce(v.status,'Pending') = ?"); args.push(q.verify); }
  const sql = `${SUBMISSION_SELECT} ${where.length ? 'where ' + where.join(' and ') : ''} order by s.submitted_at desc`;
  const rows = all(sql, ...args);
  res.json(rows.filter((r) => q.current === 'false' || r.is_current).map(submissionDto));
});
taRouter.get('/submissions/:id', (req, res) => {
  const r = get(`${SUBMISSION_SELECT} where s.id = ?`, req.params.id);
  if (!r) return notFound(res, 'Submission');
  const question = get('select * from questions where assignment_id = ? and id = ?', r.assignment_id, r.question_id);
  const history = all('select id, attempt, submitted_at, auto_grade, grade, score from submissions where student_id=? and assignment_id=? and question_id=? order by attempt',
    r.student_id, r.assignment_id, r.question_id).map((h) => ({ id: h.id, attempt: h.attempt, submittedAt: h.submitted_at, grade: h.grade, score: h.score }));
  res.json({ ...submissionDetailDto(r), question: question ? questionDto(question) : null, history });
});

// TA ปรับผล: grade/score/feedback (ผลสุดท้าย) และ verify/note (TA Verification) -- ทุกครั้งลง audit log
const patchBody = z.object({
  grade: z.enum(GRADES).optional(), score: z.number().min(0).optional(), feedback: z.string().optional(),
  verify: z.enum(VERIFY).optional(), note: z.string().optional(),
});
taRouter.patch('/submissions/:id', (req, res) => {
  const b = patchBody.parse(req.body);
  const r = get('select * from submissions where id = ?', req.params.id);
  if (!r) return notFound(res, 'Submission');
  const actor = who(res), now = nowIso();
  tx(() => {
    if (b.grade !== undefined || b.score !== undefined || b.feedback !== undefined) {
      run('update submissions set grade=?, score=?, feedback=?, adjusted_by=?, adjusted_at=? where id=?',
        b.grade ?? r.grade, b.score ?? r.score, b.feedback ?? r.feedback, actor, now, r.id);
    }
    if (b.verify !== undefined || b.note !== undefined) {
      run(`insert into verifications (student_id, assignment_id, question_id, status, note, updated_by, updated_at) values (?,?,?,?,?,?,?)
           on conflict(student_id, assignment_id, question_id) do update set
             status = coalesce(?, status), note = coalesce(?, note), updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        r.student_id, r.assignment_id, r.question_id, b.verify ?? 'Pending', b.note ?? '', actor, now, b.verify ?? null, b.note ?? null);
    }
    audit(actor, 'adjust', 'submission', r.id, { before: { grade: r.grade, score: r.score }, change: b });
  });
  res.json(submissionDto(get(`${SUBMISSION_SELECT} where s.id = ?`, r.id)!));
});
taRouter.post('/submissions/:id/regrade', (req, res) => {
  const r = get('select id from submissions where id = ?', req.params.id);
  if (!r) return notFound(res, 'Submission');
  run("update submissions set auto_grade='Pending' where id=?", r.id);
  enqueue(r.id);
  audit(who(res), 'regrade', 'submission', r.id);
  res.status(202).json({ id: r.id, status: 'Pending' });
});

// คิว Verification: submission ปัจจุบันที่ verify ยังไม่เสร็จ หรือ grade = Needs Review (เรียงรายการรอ TA ก่อน)
taRouter.get('/verification-queue', (_req, res) => {
  const rows = all(`select * from (${SUBMISSION_SELECT}) where is_current = 1
    and (grade = 'Needs Review' or coalesce(v_status,'Pending') in ('Pending','Under Review','Needs Explanation','Further Review'))
    order by (grade = 'Needs Review') desc, submitted_at`);
  res.json(rows.map(submissionDto));
});

// ======================= Students & Attendance =======================
taRouter.get('/students', (_req, res) => {
  res.json(all(`select s.id, s.name, s.email, coalesce(a.status,'Not Checked') as attendance, coalesce(a.note,'') as attendanceNote, a.updated_by as checkedBy, a.updated_at as checkedAt
                from students s left join attendance a on a.student_id = s.id order by s.id`));
});
// นำเข้ารายชื่อนักศึกษาทั้งห้อง (upsert)
taRouter.post('/students/import', (req, res) => {
  const list = z.array(z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{3,20}$/), name: z.string().default(''), email: z.string().default('') })).max(500).parse(req.body);
  tx(() => list.forEach((s) => run(`insert into students (id, name, email, created_at) values (?,?,?,?)
    on conflict(id) do update set name = excluded.name, email = excluded.email`, s.id, s.name, s.email, nowIso())));
  audit(who(res), 'import', 'students', String(list.length));
  res.json({ imported: list.length });
});
taRouter.put('/students/:id/attendance', (req, res) => {
  const b = z.object({ status: z.enum(ATTENDANCE), note: z.string().default('') }).parse(req.body);
  const id = req.params.id;
  tx(() => {
    run('insert into students (id, created_at) values (?, ?) on conflict(id) do nothing', id, nowIso());
    run(`insert into attendance (student_id, status, note, updated_by, updated_at) values (?,?,?,?,?)
         on conflict(student_id) do update set status=excluded.status, note=excluded.note, updated_by=excluded.updated_by, updated_at=excluded.updated_at`,
      id, b.status, b.note, who(res), nowIso());
  });
  audit(who(res), 'attendance', 'student', id, b);
  res.json({ studentId: id, ...b });
});

// ======================= Reports =======================
function currentRows(assignmentId?: string) {
  const rows = all(`select * from (${SUBMISSION_SELECT}) where is_current = 1 ${assignmentId ? 'and assignment_id = ?' : ''} order by student_id, assignment_id, question_id`, ...(assignmentId ? [assignmentId] : []));
  return rows.map(submissionDto);
}
taRouter.get('/reports/summary', (req, res) => {
  const subs = currentRows(req.query.assignmentId as string | undefined);
  const students = all(`select s.id, s.name, coalesce(a.status,'Not Checked') as attendance from students s left join attendance a on a.student_id = s.id order by s.id`);
  const count = (xs: typeof subs, g: string) => xs.filter((s) => s.grade === g).length;
  res.json({
    students: students.map((st) => {
      const mine = subs.filter((s) => s.studentId === st.id);
      return { studentId: st.id, name: st.name, attendance: st.attendance, submitted: mine.length, correct: count(mine, 'Correct'), incorrect: count(mine, 'Incorrect'),
        needsReview: count(mine, 'Needs Review'), pending: count(mine, 'Pending'), totalScore: mine.reduce((n, s) => n + s.score, 0), verified: mine.filter((s) => s.verify === 'Verified').length };
    }),
    questions: [...new Set(subs.map((s) => `${s.assignmentId}/${s.questionId}`))].map((k) => {
      const xs = subs.filter((s) => `${s.assignmentId}/${s.questionId}` === k);
      return { assignmentId: xs[0].assignmentId, questionId: xs[0].questionId, submitted: xs.length, correct: count(xs, 'Correct'), incorrect: count(xs, 'Incorrect'), needsReview: count(xs, 'Needs Review') };
    }),
  });
});
taRouter.get('/reports/export.csv', (req, res) => {
  const head = ['studentId', 'name', 'assignmentId', 'questionId', 'attempt', 'grade', 'autoScore', 'score', 'verify', 'verifyNote', 'attendance', 'submittedAt'];
  const names = new Map(all('select id, name from students').map((s) => [s.id, s.name]));
  const lines = currentRows(req.query.assignmentId as string | undefined).map((s) =>
    [s.studentId, names.get(s.studentId), s.assignmentId, s.questionId, s.attempt, s.grade, s.autoScore, s.score, s.verify, s.note, s.attendance, s.submittedAt].map(csvCell).join(','));
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="grades.csv"');
  res.send('﻿' + [head.join(','), ...lines].join('\r\n')); // BOM ให้ Excel อ่านภาษาไทยได้
});

taRouter.get('/audit', (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 100, 500);
  res.json(all('select * from audit_log order by id desc limit ?', limit));
});
