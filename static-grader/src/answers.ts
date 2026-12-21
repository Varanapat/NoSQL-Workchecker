// อ่านไฟล์คำตอบ CSV ของนักศึกษา (พอร์ตจาก front-end ของระบบหลัก: UploadAnswers.tsx / importer.ts)
// รองรับไฟล์ template (question_id,cypher) และไฟล์ "Saved Cypher" ที่ export จาก Neo4j Desktop/Browser

/** CSV: ตัวคั่น , ; หรือ tab (ดูจากแถวแรก) รองรับ "..." และ "" ในช่อง และขึ้นบรรทัดใหม่ในช่อง */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const first = src.split(/\r?\n/, 1)[0] ?? '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0];
  const rows: string[][] = []; let row: string[] = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const QID = ['questionid', 'qid', 'question'], QRY = ['cypher', 'query', 'answer', 'solution'], KEY_FALLBACK = ['id', 'no', 'number', 'name', 'title'];
const csvCell = (s: string) => `"${s.replace(/"/g, '""')}"`;
const truthy = (s: string) => /^(1|true|yes)$/i.test(s.trim());

export const answerTemplate = (questions: { id: string }[]) => '\uFEFF' + ['question_id,cypher', ...questions.map((q) => `${csvCell(q.id)},`)].join('\r\n') + '\r\n';

export interface AnswerRow { label: string; questionId: string; query: string }

/** จับคู่ป้ายชื่อในไฟล์ (เช่น "Q3", "EX2-3", "3") กับข้อของการบ้าน: ตรงกับ id ก่อน ไม่ตรงก็ใช้เลขท้ายเป็นลำดับข้อ ไม่แน่ใจ = '' (ให้นักศึกษาเลือกเอง) */
export function resolveQuestion(label: string, questions: { id: string }[]): string {
  const l = label.trim();
  if (!l) return '';
  const exact = questions.find((q) => q.id.toLowerCase() === l.toLowerCase());
  if (exact) return exact.id;
  const n = l.match(/(\d+)\s*$/);
  return n ? questions[Number(n[1]) - 1]?.id ?? '' : '';
}

export function parseAnswers(text: string, questions: { id: string }[]): AnswerRow[] {
  const rows = parseCsv(text);
  const h = rows[0]?.map(norm) ?? [];
  const ci = h.findIndex((x) => QRY.includes(x));
  const neo4jExport = h.includes('isfolder') || (h.includes('name') && h.includes('parentid'));
  let ki = h.findIndex((x) => QID.includes(x));
  if (ki < 0 && neo4jExport) ki = h.indexOf('name');
  if (ki < 0) ki = h.findIndex((x) => KEY_FALLBACK.includes(x));
  if (ci < 0 || ki < 0) throw new Error('The first row must be the column names: question_id and cypher (download the template).');
  const fi = h.indexOf('isfolder');
  const out = rows.slice(1).filter((r) => !(fi >= 0 && truthy(r[fi] ?? ''))).map((r) => {
    const label = (r[ki] ?? '').trim();
    return { label, questionId: resolveQuestion(label, questions), query: (r[ci] ?? '').trim() };
  }).filter((r) => r.label || r.query);
  if (!out.length) throw new Error('No answers found in the file.');
  return out;
}

/** สถานะของแต่ละแถวก่อนตรวจ: ส่งได้ก็ต่อเมื่อเลือกข้อแล้ว มี query และไม่ซ้ำกับแถวก่อนหน้า */
export function rowStates(answers: AnswerRow[], questions: { id: string }[]): ('unknown' | 'empty' | 'duplicate' | 'ready')[] {
  const ids = new Set(questions.map((q) => q.id.toLowerCase()));
  return answers.map((a, i, all) => !ids.has(a.questionId.toLowerCase()) ? 'unknown' : !a.query ? 'empty' : all.findIndex((x) => x.questionId === a.questionId && x.query) !== i ? 'duplicate' : 'ready');
}
