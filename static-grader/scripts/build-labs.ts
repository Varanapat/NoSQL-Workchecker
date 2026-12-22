// สร้างชุดโจทย์จากไฟล์โจทย์ที่เขียนเอง (private/labs.json: มีโจทย์ + reference query) โดยไม่ต้องผ่านฐานข้อมูลของระบบหลัก
//   npm run build-labs                       (อ่าน private/labs.json)
//   npm run build-labs -- --src <ไฟล์.json>
// ผลลัพธ์: public/packs/<EX-xx>.json และเพิ่มรายการเข้า public/packs/index.json (ใส่ source:'labs' เพื่อไม่ให้ export-pack ลบทิ้ง)
// ข้อมูลกราฟ (dataset) ใช้ชุดเดียวกับที่มีอยู่ในชุดโจทย์ HW-02 (export-pack ต้องรันไว้ก่อน)
// ตรวจตัวเองทุกข้อ: reference ต้องผ่านตัวตรวจ, จำนวนแถวต้องตรงกับที่ระบุในโจทย์, คำตอบทางเลือก (alt) ต้องผ่าน, คำตอบที่ผิดโดยตั้งใจ (wrong) ต้องไม่ผ่าน
// ไฟล์ที่ได้ไม่มี reference query (เก็บเป็น hash + ตารางผลลัพธ์ที่ถูกต้อง)
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import { hasOrderBy } from '../../neo4j-homework-grader-backend/src/grader/logic';
import { makeExpect } from '../src/core/fingerprint';
import { gradeAnswer } from '../src/core/grade';
import { runJob, type DbCtor } from '../src/core/runner';
import type { Pack, PackIndex, PackQuestion } from '../src/core/pack';

interface LabQ { title: string; question: string; ref: string; rows?: number; cols?: boolean; keys?: number[]; ops?: string; alt?: string[]; wrong?: string[]; yearCols?: number[] }
interface LabEx { id: string; title: string; description: string; instructions: string; questions: LabQ[] }
interface LabFile { dataset: string; skipped?: { exercise: string; question: number; why: string }[]; exercises: LabEx[] }

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const src = resolve(args[args.indexOf('--src') + 1] || join(here, '../private/labs.json'));
const outDir = resolve(args[args.indexOf('--out') + 1] || join(here, '../public/packs'));
const MAX_SHOWN_ROWS = 200;

await init({ module_or_path: readFileSync(join(here, '../node_modules/@relate/relate-wasm/relate_bg.wasm')) });
const run = (job: { setup: string; query: string; params?: Record<string, unknown> }) => Promise.resolve(runJob(RelateDb as unknown as DbCtor, (t: string) => parseEnvelope(t), { ...job, timeoutMs: 20_000, maxRows: 5000 }));

const lab = JSON.parse(readFileSync(src, 'utf8')) as LabFile;
const hw02 = JSON.parse(readFileSync(join(outDir, 'HW-02.json'), 'utf8')) as Pack;
const dataset = hw02.datasets.find((d) => d.id === lab.dataset);
if (!dataset) { console.error(`Dataset ${lab.dataset} is not in HW-02.json. Run export-pack first.`); process.exit(1); }

mkdirSync(outDir, { recursive: true });
let index: PackIndex = { generatedAt: new Date().toISOString(), packs: [] };
try { index = JSON.parse(readFileSync(join(outDir, 'index.json'), 'utf8')) as PackIndex; } catch { /* ยังไม่มี index */ }
let problems = 0;
const bad = (msg: string) => { problems++; console.error(`  ✗ ${msg}`); };

for (const ex of lab.exercises) {
  const questions: PackQuestion[] = [];
  console.log(`\n${ex.id}  ${ex.title}`);
  for (const [i, q] of ex.questions.entries()) {
    const id = `Q${i + 1}`, label = `${ex.id}/${id}`;
    let expected;
    try { expected = await run({ setup: dataset.setup, query: q.ref }); } catch (e) { bad(`${label}: reference query failed: ${(e as Error).message}`); continue; }
    if (q.rows !== undefined && expected.rows.length !== q.rows) bad(`${label}: reference returns ${expected.rows.length} rows but the question says ${q.rows}`);
    const orderMatters = hasOrderBy(q.ref);
    const unorderedLists = /\bcollect\s*\(/i.test(q.ref);
    const builtYear = q.yearCols ? Number((await run({ setup: '', query: 'RETURN date().year' })).rows[0][0]) : 0;
    if (q.yearCols && expected.rows.length > MAX_SHOWN_ROWS) bad(`${label}: a year-dependent question needs at most ${MAX_SHOWN_ROWS} rows`);
    const pq: PackQuestion = {
      id, title: q.title, description: q.question, points: 0, datasetId: dataset.id, operators: q.ops ?? '', forbidden: '',
      ignoreColumnNames: !q.cols, orderMatters, showExpected: true,
      ...(q.keys?.length ? { orderKeys: q.keys } : {}), ...(unorderedLists ? { unorderedLists } : {}),
      ...(q.yearCols ? { yearly: { columns: q.yearCols, builtYear } } : {}),
      tests: [{ name: 'Main test', hidden: false, setup: '', params: {}, expect: await makeExpect(expected, orderMatters, expected.rows.length <= MAX_SHOWN_ROWS, { orderKeys: q.keys, unorderedLists }) }],
    };
    const o = await gradeAnswer(pq, dataset.setup, q.ref, run);
    let ok = o.grade === 'Correct';
    if (!ok) bad(`${label}: the reference query did not pass its own check: ${o.grade} — ${o.feedback}`);
    for (const [n, alt] of (q.alt ?? []).entries()) { const r = await gradeAnswer(pq, dataset.setup, alt, run); if (r.grade !== 'Correct') { ok = false; bad(`${label}: alternative answer ${n + 1} should be Correct but is ${r.grade} — ${r.feedback}`); } }
    for (const [n, w] of (q.wrong ?? []).entries()) { const r = await gradeAnswer(pq, dataset.setup, w, run); if (r.grade === 'Correct') { ok = false; bad(`${label}: wrong answer ${n + 1} was accepted`); } }
    console.log(`  ${ok ? '✓' : '✗'} ${id}  ${q.title.slice(0, 44).padEnd(44)} ${String(expected.rows.length).padStart(4)} rows${q.rows === undefined ? '' : q.rows === expected.rows.length ? ' (matches the question)' : ''}${orderMatters ? ', ordered' : ''}${q.keys ? ' by column ' + q.keys.join(',') : ''}${unorderedLists ? ', lists unordered' : ''}${q.alt?.length ? `, ${q.alt.length} alt` : ''}${q.wrong?.length ? `, ${q.wrong.length} wrong rejected` : ''}`);
    questions.push(pq);
  }
  const pack: Pack = {
    version: 1, exportedAt: new Date().toISOString(), engine: '@relate/relate-wasm',
    assignment: { id: ex.id, title: ex.title, description: ex.description, instructions: ex.instructions, opens: '', deadline: '', status: 'Open' },
    datasets: [dataset], questions,
  };
  writeFileSync(join(outDir, `${ex.id}.json`), JSON.stringify(pack));
  index.packs = index.packs.filter((p) => p.id !== ex.id);
  index.packs.push({ id: ex.id, title: ex.title, description: ex.description, questions: questions.length, deadline: '', status: 'Open', file: `packs/${ex.id}.json`, source: 'labs' });
}
index.generatedAt = new Date().toISOString();
writeFileSync(join(outDir, 'index.json'), JSON.stringify(index, null, 1));
for (const s of lab.skipped ?? []) console.log(`• left out ${s.exercise} question ${s.question}: ${s.why}`);
console.log(`\nWrote ${lab.exercises.length} pack(s) to ${outDir}${problems ? `\n${problems} problem(s) above.` : ''}`);
process.exit(problems ? 2 : 0);
