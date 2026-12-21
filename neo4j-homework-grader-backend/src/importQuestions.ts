// นำเข้าโจทย์หลายข้อจากไฟล์ (CSV/Excel/PDF ถูกอ่านที่ front-end แล้วส่งมาเป็นแถว) -- ตรวจก่อน (dry run) แล้วค่อยบันทึก
import { z } from 'zod';
import { all, get, run, tx } from './db.js';
import { runReadQuery } from './engine.js';
import { compareResults, resultFromObjects } from './grader/compare.js';
import { hasOrderBy } from './grader/logic.js';
import { parseJson } from './util.js';
import { stringifyParams, stringifyTests, TestsSchema, ParamsSchema, joinSetup } from './grader/tests.js';

export const ImportRowSchema = z.object({
  id: z.string().trim().max(64).default(''), title: z.string().trim().max(300).default(''), description: z.string().max(20_000).default(''),
  points: z.number().min(0).max(1000).optional(), dataset: z.string().trim().default(''),
  query: z.string().max(20_000).default(''), expected: z.string().max(200_000).default(''),
  operators: z.string().default(''), forbidden: z.string().default(''), hidden: z.string().default(''), criteria: z.string().default(''),
  ignoreColumnNames: z.boolean().default(false),
  params: z.string().max(10_000).default(''), // พารามิเตอร์ของ test หลัก เป็น JSON object เช่น {"name":"Ann"}
  tests: z.string().max(200_000).default(''), // test เพิ่มเติม เป็น JSON array เช่น [{"name":"..","hidden":true,"setup":"CREATE ..","params":{"name":"Ann"}}]
});
export const ImportBody = z.object({ rows: z.array(ImportRowSchema).min(1).max(200), replace: z.boolean().default(false), dryRun: z.boolean().default(false) });
export type ImportRow = z.infer<typeof ImportRowSchema>;

export interface RowPlan { params?: Record<string, unknown>; tests?: ReturnType<typeof TestsSchema.parse>; index: number; id: string; action: 'create' | 'update' | 'skip' | 'error'; datasetId: string; messages: string[]; warnings: string[]; row: ImportRow }

const ID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const MAX_VALIDATED = 60; // ตรวจ query เฉลยด้วยการรันจริงสูงสุดกี่แถวต่อครั้ง (แต่ละแถวใช้เวลาไม่กี่ร้อย ms)
const listText = (s: string) => s.split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).join(', ');

export async function planImport(aid: string, rows: ImportRow[], opts: { replace: boolean; validate?: boolean }): Promise<RowPlan[]> {
  const datasets = all('select id, name, setup_cypher from datasets');
  const findDataset = (key: string) => { const k = key.toLowerCase(); return datasets.find((d) => d.id.toLowerCase() === k || d.name.toLowerCase() === k); };
  const existing = new Set(all('select id from questions where assignment_id = ?', aid).map((r) => r.id as string));
  const used = new Set(existing);
  let nextN = existing.size + 1;
  const seenInFile = new Set<string>();
  const plans: RowPlan[] = [];
  let validated = 0;

  for (const [index, row0] of rows.entries()) {
    const row: ImportRow = { ...row0, operators: listText(row0.operators), forbidden: listText(row0.forbidden) };
    const p: RowPlan = { index, id: row.id, action: 'create', datasetId: '', messages: [], warnings: [], row };
    const fail = (m: string) => { p.action = 'error'; p.messages.push(m); };

    if (!row.title) fail('Title is required');
    if (row.id) {
      if (!ID_RE.test(row.id)) fail(`ID "${row.id}" can only use letters, numbers, - and _`);
      else if (seenInFile.has(row.id)) fail(`ID ${row.id} appears more than once in the file`);
      else if (existing.has(row.id)) { if (opts.replace) p.action = 'update'; else { p.action = 'skip'; p.messages.push(`ID ${row.id} already exists (tick "Replace" to update it)`); } }
      seenInFile.add(row.id);
    }
    if (p.id) used.add(p.id);

    let setup = '';
    if (row.dataset) {
      const d = findDataset(row.dataset);
      if (!d) fail(`Unknown dataset "${row.dataset}" (use a dataset ID or name from the Datasets page)`); else { p.datasetId = d.id; setup = d.setup_cypher; }
    } else if (datasets.length === 1) { p.datasetId = datasets[0].id; setup = datasets[0].setup_cypher; }
    else p.warnings.push('No dataset set');

    let extraTests: ReturnType<typeof TestsSchema.parse> = [];
    if (row.tests.trim()) {
      const parsed = TestsSchema.safeParse(parseJson(row.tests, null));
      if (!parsed.success) fail(`Tests must be a JSON array like [{"name":"..","hidden":true,"setup":"CREATE ..","params":{"name":"Ann"}}] (${parsed.error.issues[0]?.message ?? 'invalid'})`);
      else extraTests = parsed.data;
    }
    let baseParams: Record<string, unknown> = {};
    if (row.params.trim()) {
      const pp = ParamsSchema.safeParse(parseJson(row.params, null));
      if (!pp.success) fail('Parameters must be a JSON object like {"name":"Ann"}'); else baseParams = pp.data;
    }
    p.tests = extraTests; p.params = baseParams;
    let expectedRows: Record<string, any>[] | null = null;
    if (row.expected.trim()) {
      const j = parseJson<unknown>(row.expected, null);
      if (Array.isArray(j) && j.every((x) => x && typeof x === 'object' && !Array.isArray(x))) expectedRows = j as Record<string, any>[];
      else fail('Expected output must be a JSON array of row objects, e.g. [{"name":"Ana"}]');
    }
    if (!row.query.trim() && !row.expected.trim()) p.warnings.push('No reference query or expected output: answers will go to TA review');

    // ตรวจ query เฉลยด้วยการรันจริง (กันพิมพ์ผิดก่อนนำเข้า) และเทียบกับ expected ถ้ามี
    if ((opts.validate ?? true) && p.action !== 'error' && p.action !== 'skip' && row.query.trim()) {
      if (validated++ >= MAX_VALIDATED) p.warnings.push('Reference query was not test-run (too many rows in one file)');
      else {
        try {
          const actual = await runReadQuery(row.query, setup, baseParams);
          for (const [ti, t] of extraTests.entries()) {
            try { await runReadQuery(row.query, joinSetup(setup, t.setup), t.params); } catch (e: any) { fail(`Reference query failed on test ${ti + 2}: ${String(e?.message ?? e).split('\n')[0].slice(0, 140)}`); }
          }
          if (expectedRows) {
            const cmp = compareResults(resultFromObjects(expectedRows), actual, { orderMatters: hasOrderBy(row.query), columnOrderMatters: true, tolerance: 1e-6 });
            if (!cmp.match) p.warnings.push(`Reference query output differs from the expected output (${cmp.reasons.join('; ')})`);
          }
        } catch (e: any) { fail(`Reference query failed: ${String(e?.message ?? e).split('\n')[0].slice(0, 160)}`); }
      }
    }
    plans.push(p);
  }
  // เลขข้ออัตโนมัติให้เฉพาะแถวที่จะนำเข้าจริง (แถวที่ error/ข้ามไม่กินเลข)
  for (const p of plans) if (!p.id && p.action === 'create') { let id: string; do id = `Q${nextN++}`; while (used.has(id)); p.id = id; used.add(id); }
  return plans;
}

/** บันทึกแถวที่ผ่าน (create/update) ใน transaction เดียว */
export function applyImport(aid: string, plans: RowPlan[]): { created: number; updated: number } {
  let created = 0, updated = 0;
  tx(() => {
    let pos = get('select coalesce(max(position),0) as p from questions where assignment_id = ?', aid)!.p as number;
    for (const p of plans) {
      const r = p.row;
      if (p.action === 'create') {
        run(`insert into questions (assignment_id, id, position, title, description, points, dataset_id, reference_query, expected, operators, hidden, criteria, ignore_column_names, forbidden, tests, params)
             values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, aid, p.id, ++pos, r.title, r.description, r.points ?? 0, p.datasetId, r.query, r.expected, r.operators, r.hidden, r.criteria, r.ignoreColumnNames ? 1 : 0, r.forbidden, stringifyTests(p.tests ?? []), stringifyParams(p.params ?? {}));
        created++;
      } else if (p.action === 'update') {
        run(`update questions set title=?, description=?, points=coalesce(?, points), dataset_id=?, reference_query=?, expected=?, operators=?, hidden=?, criteria=?, ignore_column_names=?, forbidden=?, tests=?, params=?
             where assignment_id=? and id=?`, r.title, r.description, r.points ?? null, p.datasetId, r.query, r.expected, r.operators, r.hidden, r.criteria, r.ignoreColumnNames ? 1 : 0, r.forbidden, stringifyTests(p.tests ?? []), stringifyParams(p.params ?? {}), aid, p.id);
        updated++;
      }
    }
  });
  return { created, updated };
}
