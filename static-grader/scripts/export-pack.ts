// ส่งออกงาน (assignment) จากฐานข้อมูลของระบบตรวจหลักเป็นไฟล์ JSON สำหรับหน้าเว็บบน GitHub Pages
//   npm run export-pack -- --db ../neo4j-homework-grader-backend/data/app.db --all-open
//   npm run export-pack -- --db <app.db> --assignment HW-01 --assignment HW-02
//   เพิ่ม --respect-setting ถ้าไม่อยากให้นักศึกษาเห็นผลที่คาดหวัง ยกเว้นข้อที่ TA เปิดสวิตช์ไว้
// ผลลัพธ์: public/packs/<id>.json และ public/packs/index.json
// ค่าที่ถูกต้องของแต่ละข้อคำนวณด้วย engine ตัวเดียวกับที่นักศึกษาใช้ในเบราว์เซอร์ (relate WebAssembly) และเก็บเป็นลายนิ้วมือ (hash)
// ไฟล์ที่ได้ไม่มี reference query และไม่มีรหัสนักศึกษา/ชื่อ/คำตอบของใครเลย
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, writeFileSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { resultFromObjects, type Json, type ResultSet } from '../../neo4j-homework-grader-backend/src/grader/compare';
import { hasOrderBy } from '../../neo4j-homework-grader-backend/src/grader/logic';
import { makeExpect } from '../src/core/fingerprint';
import { gradeAnswer } from '../src/core/grade';
import { runJob, type DbCtor } from '../src/core/runner';
import type { Pack, PackDataset, PackIndex, PackQuestion, PackTest } from '../src/core/pack';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const opt = (name: string) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : undefined; };
const many = (name: string) => args.flatMap((a, i) => (a === `--${name}` ? [args[i + 1]] : []));
const dbPath = resolve(opt('db') ?? '../neo4j-homework-grader-backend/data/app.db');
const outDir = resolve(opt('out') ?? join(here, '../public/packs'));
const wanted = many('assignment');
const allOpen = args.includes('--all-open');
// ค่าตั้งต้น: นักศึกษาเห็นผลที่คาดหวัง (EXPECTED) ของ test ที่ไม่ซ่อนทุกข้อ ใส่ --respect-setting เพื่อให้ทำตามสวิตช์ "Show expected output" ของแต่ละข้อในระบบหลัก (ปิด = เก็บเป็น hash)
const respectSetting = args.includes('--respect-setting');
const MAX_SHOWN_ROWS = 200; // ผลใหญ่กว่านี้ไม่ใส่แถวในไฟล์ (เทียบด้วย hash อย่างเดียว)
if (!wanted.length && !allOpen) { console.error('Choose what to export: --assignment HW-01 (repeatable) or --all-open'); process.exit(1); }

await init({ module_or_path: readFileSync(join(here, '../node_modules/@relate/relate-wasm/relate_bg.wasm')) });
const parse = (t: string) => parseEnvelope(t);
const run = (job: { setup: string; query: string; params?: Record<string, unknown> }) => Promise.resolve(runJob(RelateDb as unknown as DbCtor, parse, { ...job, timeoutMs: 20_000, maxRows: 5000 }));

const db = new DatabaseSync(dbPath, { readOnly: true });
const parseJson = <T>(s: string | null | undefined, fb: T): T => { if (!s) return fb; try { return JSON.parse(s) as T; } catch { return fb; } };
const joinSetup = (a: string, b: string) => (b.trim() ? `${a.trim()}${a.trim() ? ';\n' : ''}${b.trim()}` : a);

const assignments = (db.prepare('select * from assignments order by id').all() as any[])
  .filter((a) => (wanted.length ? wanted.includes(a.id) : a.status === 'Open'));
for (const id of wanted) if (!assignments.some((a) => a.id === id)) { console.error(`Assignment ${id} not found in ${dbPath}`); process.exit(1); }
if (!assignments.length) { console.error('No matching assignments'); process.exit(1); }

mkdirSync(outDir, { recursive: true });
const index: PackIndex = { generatedAt: new Date().toISOString(), packs: [] };
// งานที่สร้างจากไฟล์โจทย์ (npm run build-labs) ไม่ได้มาจากฐานข้อมูล: เก็บไว้ ไม่ลบทิ้งตอน export ใหม่
const labPacks = (() => { try { return (JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8')) as PackIndex).packs.filter((p) => p.source === 'labs'); } catch { return []; } })();
let problems = 0;

for (const a of assignments) {
  const qs = db.prepare('select * from questions where assignment_id = ? order by position').all(a.id) as any[];
  const dsIds = [...new Set(qs.map((q) => q.dataset_id))];
  const datasets: PackDataset[] = dsIds.map((id) => {
    const d = db.prepare('select * from datasets where id = ?').get(id) as any;
    if (!d) throw new Error(`${a.id}: dataset ${id} does not exist`);
    return { id: d.id, name: d.name, description: d.description, graphType: d.graph_type, setup: d.setup_cypher };
  });
  const questions: PackQuestion[] = [];
  for (const q of qs) {
    const setup = datasets.find((d) => d.id === q.dataset_id)!.setup;
    const orderMatters = hasOrderBy(q.reference_query ?? '');
    const showExpected = respectSetting ? !!q.show_expected : true;
    const mainParams = parseJson<Record<string, unknown>>(q.params, {});
    const extra = parseJson<{ name: string; hidden: boolean; setup: string; params: Record<string, unknown>; expected: string }[]>(q.tests, []);
    const tests: PackTest[] = [];
    const specs = [{ name: 'Main test', hidden: false, setup: '', params: mainParams, expected: q.expected as string }, ...extra.map((t, i) => ({ ...t, name: t.name.trim() || (t.hidden ? `Hidden test ${i + 1}` : `Test ${i + 2}`) }))];
    for (const t of specs) {
      let expected: ResultSet;
      try {
        const objs = parseJson<Record<string, Json>[] | null>(t.expected, null);
        if (t.expected?.trim() && Array.isArray(objs) && objs.length) expected = resultFromObjects(objs);
        else {
          if (!q.reference_query?.trim()) throw new Error('no expected output and no reference query');
          const r = await run({ setup: joinSetup(setup, t.setup), query: q.reference_query, params: t.params });
          expected = { columns: r.columns, rows: t.expected?.trim() && Array.isArray(objs) ? [] : r.rows };
        }
      } catch (e) { console.error(`✗ ${a.id}/${q.id} (${t.name}): ${(e as Error).message}`); problems++; continue; }
      tests.push({ name: t.name, hidden: t.hidden, setup: t.setup, params: t.params, expect: await makeExpect(expected, orderMatters, showExpected && !t.hidden && expected.rows.length <= MAX_SHOWN_ROWS) });
    }
    const pq: PackQuestion = {
      id: q.id, title: q.title, description: q.description, points: q.points, datasetId: q.dataset_id, operators: q.operators, forbidden: q.forbidden,
      ignoreColumnNames: !!q.ignore_column_names, orderMatters, showExpected, tests,
    };
    // ตรวจตัวเอง: reference query ต้องผ่านการตรวจของหน้าเว็บ (ถ้าไม่ผ่าน แปลว่า engine ในเบราว์เซอร์ให้ผลต่างจากเฉลย)
    if (q.reference_query?.trim() && tests.length === specs.length) {
      const o = await gradeAnswer(pq, setup, q.reference_query, run);
      const ok = o.grade === 'Correct' || (o.grade === 'Needs Review' && /does not use/.test(o.feedback));
      console.log(`${ok ? '✓' : '✗'} ${a.id}/${q.id}  ${q.title.slice(0, 60)}  [${tests.length} test${tests.length === 1 ? '' : 's'}${showExpected ? ', shows expected' : ''}]${ok ? '' : '  → reference query did NOT pass: ' + o.feedback}`);
      if (!ok) problems++;
    } else if (!q.reference_query?.trim()) console.log(`• ${a.id}/${q.id}  ${q.title.slice(0, 60)}  (no reference query: not self-checked)`);
    if (tests.length !== specs.length) { console.error(`  → ${a.id}/${q.id} is left out of the pack until its tests can be built`); continue; }
    questions.push(pq);
  }
  const pack: Pack = {
    version: 1, exportedAt: new Date().toISOString(), engine: '@relate/relate-wasm',
    assignment: { id: a.id, title: a.title, description: a.description, instructions: a.instructions, opens: a.opens, deadline: a.deadline, status: a.status },
    datasets, questions,
  };
  const file = `${a.id.replace(/[^A-Za-z0-9_-]/g, '_')}.json`;
  writeFileSync(join(outDir, file), JSON.stringify(pack));
  index.packs.push({ id: a.id, title: a.title, description: a.description, questions: questions.length, deadline: a.deadline, status: a.status, file: `packs/${file}` });
}
// ไฟล์ pack ที่เคยมีแต่ไม่ได้อยู่ในรอบนี้ ให้ลบออกเพื่อไม่ให้ค้าง (เฉพาะตอนใช้ --all-open)
index.packs.push(...labPacks.filter((l) => !index.packs.some((p) => p.id === l.id)));
if (allOpen && !wanted.length) for (const f of readdirSync(outDir)) if (f.endsWith('.json') && f !== 'index.json' && !index.packs.some((p) => p.file === `packs/${f}`)) rmSync(join(outDir, f));
writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 1));
console.log(`\nWrote ${index.packs.length} pack(s) to ${outDir}${problems ? `\n${problems} problem(s) above — fix them before publishing.` : ''}`);
process.exit(problems ? 2 : 0);
