// อ่านไฟล์โจทย์ (CSV / Excel .xlsx / PDF) เป็นแถวสำหรับนำเข้า -- ทำงานในเบราว์เซอร์ทั้งหมด; Excel และ PDF โหลดไลบรารีเมื่อเลือกไฟล์ชนิดนั้นเท่านั้น
export interface ImportRow {
  id: string; title: string; description: string; points?: number; dataset: string;
  query: string; expected: string; operators: string; forbidden: string; hidden: string; criteria: string; ignoreColumnNames: boolean;
  params: string; tests: string; // JSON: พารามิเตอร์ของ test หลัก / test เพิ่มเติม
}
export type FileKind = 'csv' | 'xlsx' | 'pdf';
export interface ParsedFile { kind: FileKind; rows: ImportRow[]; notes: string[] }

export const TEMPLATE_HEADERS = ['id', 'title', 'description', 'points', 'dataset', 'reference_query', 'expected_output', 'required_operators', 'forbidden_operators', 'ignore_column_names', 'params', 'tests'];

const norm = (s: unknown) => String(s ?? '').toLowerCase().replace(/[^a-z0-9฀-๿]/g, '');
const ALIASES: Record<keyof ImportRow, string[]> = {
  id: ['id', 'qid', 'questionid', 'no', 'number', 'ข้อ', 'ข้อที่', 'เลขข้อ'],
  title: ['title', 'name', 'questiontitle', 'ชื่อ', 'ชื่อโจทย์', 'หัวข้อ'],
  description: ['description', 'question', 'prompt', 'text', 'details', 'โจทย์', 'คำอธิบาย', 'รายละเอียด', 'คำถาม'],
  points: ['points', 'point', 'score', 'marks', 'pts', 'คะแนน'],
  dataset: ['dataset', 'data', 'graph', 'ชุดข้อมูล'],
  query: ['referencequery', 'query', 'reference', 'answer', 'solution', 'cypher', 'เฉลย', 'คำตอบ'],
  expected: ['expectedoutput', 'expected', 'output', 'ผลลัพธ์', 'ผลที่คาดหวัง'],
  operators: ['requiredoperators', 'operators', 'required', 'ต้องใช้'],
  forbidden: ['forbiddenoperators', 'forbidden', 'disallowed', 'banned', 'ห้ามใช้'],
  hidden: ['hidden', 'hiddentests', 'hiddennotes'],
  criteria: ['criteria', 'gradingcriteria', 'เกณฑ์'],
  ignoreColumnNames: ['ignorecolumnnames', 'ignorecolumns', 'ignorenames'],
  params: ['params', 'parameters', 'mainparams', 'พารามิเตอร์'],
  tests: ['tests', 'extratests', 'additionaltests', 'testcases'],
};

export function csvTemplate(datasetName = 'Social Network'): string {
  const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
  const rows = [
    TEMPLATE_HEADERS.join(','),
    ['', q('People older than 25'), q('Return the name and age of every person older than 25, oldest first.'), '2', q(datasetName), q('MATCH (p:Person) WHERE p.age > 25 RETURN p.name AS name, p.age AS age ORDER BY age DESC'), '', q('MATCH, WHERE, ORDER BY'), '', 'false', '', ''].join(','),
    ['', q('Friend counts'), q('For each person, return their name and how many friends they have.'), '2', q(datasetName), q('MATCH (p:Person)-[:FRIEND]->(f) RETURN p.name AS name, count(f) AS friends'), q('[{"name":"Maya","friends":3}]'), q('COUNT'), '', 'false', '', q('[{"name":"More data","hidden":true,"setup":"CREATE (:Person {name:\'Zed\'})-[:FRIEND]->(:Person {name:\'Yan\'})"}]')].join(','),
  ];
  return '﻿' + rows.join('\r\n') + '\r\n';
}

// ---------- CSV ----------
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, '');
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

const cellText = (v: unknown): string => (v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)).trim();
const normId = (s: string) => { const x = s.replace(/\s+/g, '').replace(/^ข้อ/, ''); return /^\d+$/.test(x) ? `Q${x}` : x; };
const truthy = (s: string) => /^(1|true|yes|y|ใช่|จริง)$/i.test(s.trim());

/** แถวของตาราง (แถวแรกๆ เป็นหัวคอลัมน์) -> แถวโจทย์ */
export function tableToRows(table: unknown[][]): { rows: ImportRow[]; notes: string[] } {
  const hIdx = table.slice(0, 6).findIndex((r) => {
    const keys = r.map(norm);
    const hit = (f: keyof ImportRow) => keys.some((k) => ALIASES[f].includes(k));
    return (hit('title') || hit('description')) && [hit('title'), hit('description'), hit('points'), hit('query'), hit('dataset'), hit('expected')].filter(Boolean).length >= 2;
  });
  if (hIdx < 0) throw new Error('Could not find the header row. The first row must name the columns, e.g. title, description, points, dataset, reference_query (download the template).');
  const keys = table[hIdx].map(norm);
  const col = (f: keyof ImportRow) => keys.findIndex((k) => ALIASES[f].includes(k));
  const idx = Object.fromEntries((Object.keys(ALIASES) as (keyof ImportRow)[]).map((f) => [f, col(f)])) as Record<keyof ImportRow, number>;
  const notes: string[] = [];
  const known = new Set(Object.values(idx).filter((i) => i >= 0));
  const ignored = table[hIdx].map((h, i) => [cellText(h), i] as const).filter(([h, i]) => h && !known.has(i)).map(([h]) => h);
  if (ignored.length) notes.push(`Ignored columns: ${ignored.join(', ')}`);
  const get = (r: unknown[], f: keyof ImportRow) => (idx[f] >= 0 ? cellText(r[idx[f]]) : '');
  const rows: ImportRow[] = [];
  for (const r of table.slice(hIdx + 1)) {
    if (r.every((c) => cellText(c) === '')) continue;
    const description = get(r, 'description');
    let title = get(r, 'title');
    if (!title && description) { const line = description.split(/\r?\n/)[0]; title = line.length > 80 ? line.slice(0, 77).trimEnd() + '…' : line; }
    const pts = get(r, 'points').match(/\d+(?:\.\d+)?/);
    rows.push({
      id: normId(get(r, 'id')), title, description, points: pts ? Number(pts[0]) : undefined, dataset: get(r, 'dataset'),
      query: get(r, 'query'), expected: get(r, 'expected'), operators: get(r, 'operators'), forbidden: get(r, 'forbidden'), hidden: get(r, 'hidden'), criteria: get(r, 'criteria'),
      ignoreColumnNames: truthy(get(r, 'ignoreColumnNames')), params: get(r, 'params'), tests: get(r, 'tests'),
    });
  }
  if (!rows.length) throw new Error('No question rows found under the header.');
  return { rows, notes };
}

// ---------- PDF (ได้เฉพาะข้อความโจทย์: ชื่อ/คำอธิบาย/คะแนน) ----------
const Q_START = /^(?:(?:Question|Exercise|Q|Ex\.?|ข้อ|โจทย์ข้อ)\s*)?(\d{1,3})\s*(?:[.):]|\s[-–])\s*(.*)$/i;
const PTS = /[(\[]?\s*(\d+(?:\.\d+)?)\s*(?:points?|pts?|marks?|คะแนน)\s*[)\]]?/i;

export function splitQuestionsText(text: string): ImportRow[] {
  const lines = text.split(/\r?\n/).map((l) => l.trim());
  const blocks: { n: number; lines: string[] }[] = [];
  let last = 0;
  for (const line of lines) {
    const m = line.match(Q_START);
    if (m && Number(m[1]) === last + 1) { last = Number(m[1]); blocks.push({ n: last, lines: [m[2]] }); }
    else if (blocks.length && line) blocks[blocks.length - 1].lines.push(line);
  }
  return blocks.map((b) => {
    let body = b.lines.join('\n').trim();
    const pm = body.match(PTS);
    if (pm) body = body.replace(PTS, '').replace(/[ \t]+\n/g, '\n').trim();
    const firstLine = body.split('\n')[0].replace(/[\s:.]+$/, '');
    const title = firstLine.length > 80 ? firstLine.slice(0, 77).trimEnd() + '…' : firstLine || `Question ${b.n}`;
    return { id: '', title, description: body, points: pm ? Number(pm[1]) : undefined, dataset: '', query: '', expected: '', operators: '', forbidden: '', hidden: '', criteria: '', ignoreColumnNames: false, params: '', tests: '' };
  });
}

async function pdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const out: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items.filter((i: any) => typeof i.str === 'string') as { str: string; transform: number[] }[];
    const lines: { y: number; parts: { x: number; s: string }[] }[] = [];
    for (const it of items) {
      if (!it.str.trim()) continue;
      const y = it.transform[5], x = it.transform[4];
      const line = lines.find((l) => Math.abs(l.y - y) < 2.5);
      if (line) line.parts.push({ x, s: it.str }); else lines.push({ y, parts: [{ x, s: it.str }] });
    }
    lines.sort((a, b) => b.y - a.y).forEach((l) => out.push(l.parts.sort((a, b) => a.x - b.x).map((x) => x.s).join(' ').replace(/\s+/g, ' ')));
    out.push('');
  }
  return out.join('\n');
}

export const fileKind = (f: File): FileKind | null => (/\.csv$|\.tsv$|\.txt$/i.test(f.name) || f.type === 'text/csv' ? 'csv' : /\.xlsx$/i.test(f.name) ? 'xlsx' : /\.pdf$/i.test(f.name) || f.type === 'application/pdf' ? 'pdf' : null);

export async function parseQuestionFile(file: File): Promise<ParsedFile> {
  const kind = fileKind(file);
  if (!kind) throw new Error('Use a .csv, .xlsx or .pdf file. (Old .xls files: open in Excel and save as .xlsx.)');
  if (file.size > 20 * 1024 * 1024) throw new Error('File is too large (limit 20 MB).');
  if (kind === 'csv') {
    const text = await file.text();
    const notes = text.includes('�') ? ['Some characters look garbled. Save the file as "CSV UTF-8" so Thai and symbols are read correctly.'] : [];
    const r = tableToRows(parseCsv(text));
    return { kind, rows: r.rows, notes: [...notes, ...r.notes] };
  }
  if (kind === 'xlsx') {
    const { readSheet } = await import('read-excel-file/browser');
    const r = tableToRows(await readSheet(file));
    return { kind, rows: r.rows, notes: r.notes };
  }
  const rows = splitQuestionsText(await pdfText(file));
  if (!rows.length) throw new Error('No numbered questions found in this PDF. Questions should start with "1.", "Q1", "Question 1" or "ข้อ 1" and be numbered in order.');
  return { kind, rows, notes: ['A PDF only gives the question text and points. Reference queries and expected output are left empty: fill them in afterwards (or use a CSV/Excel file).'] };
}
