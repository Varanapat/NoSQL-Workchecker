// อ่านรายชื่อนักศึกษาจาก Google Sheet (CSV) หรือไฟล์ในเครื่อง แล้ว cache ไว้
import { readFile } from 'node:fs/promises';
import { config } from '../config.js';
import { isRoom, ROOM_IDS, ROOM_SCHEDULE, type RoomId } from './layout.js';

export interface Student { name: string; room: RoomId | null } // room = กลุ่ม/ห้อง A,B,C (null = ยังไม่กำหนดหรือกรอกผิด)
export interface RosterState {
  students: Map<string, Student>; // รหัส -> ข้อมูล
  warnings: string[];
  source: 'url' | 'file' | 'none';
  updatedAt: string | null; // ครั้งล่าสุดที่อ่านสำเร็จ
  error: string | null;     // ครั้งล่าสุดที่อ่านไม่สำเร็จ (ยังใช้ข้อมูลเดิมอยู่)
}

let state: RosterState = { students: new Map(), warnings: [], source: 'none', updatedAt: null, error: null };
let lastTry = 0;
let inflight: Promise<void> | null = null;

/** CSV ตาม RFC 4180 แบบย่อ: รองรับ "..." และ "" ในช่อง, \r\n */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) {
      if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '');
const ALIASES: Record<'seat' | 'studentId' | 'name' | 'group', string[]> = {
  group: ['group', 'room', 'section', 'sec', 'กลุ่ม', 'ห้อง', 'กลุ่มเรียน', 'เซค', 'เซก'],
  seat: ['seat', 'seatno', 'seatnumber', 'ที่นั่ง', 'เลขที่นั่ง'],
  studentId: ['studentid', 'id', 'sid', 'รหัส', 'รหัสนักศึกษา'],
  name: ['name', 'studentname', 'fullname', 'ชื่อ', 'ชื่อนามสกุล', 'ชื่อ-สกุล'],
};

/** "A", "a", "Group A", "กลุ่ม A", "ห้อง C" -> 'A' | 'B' | 'C'; อย่างอื่น null */
export function parseRoom(raw: string): RoomId | null {
  const t = raw.trim().replace(/^(group|room|section|sec|กลุ่ม|ห้อง)[\s:_-]*/i, '').toUpperCase();
  if (isRoom(t)) return t;
  // ชื่อเซกเป็นวัน+ช่วงเวลาแบบไทย เช่น "พ.เช้า", "อ.บ่าย", "พ.บ่าย" -> หาห้องที่ตารางสอน (ROOM_SCHEDULE) ตรงกัน
  const m = /^(อา|จ|อ|พฤ|พ|ศ|ส)\.?\s*(เช้า|บ่าย)$/.exec(raw.trim());
  if (!m) return null;
  const day = { 'อา': 0, 'จ': 1, 'อ': 2, 'พ': 3, 'พฤ': 4, 'ศ': 5, 'ส': 6 }[m[1] as 'อา'];
  const part = m[2] === 'เช้า' ? 'am' : 'pm';
  return ROOM_IDS.find((r) => ROOM_SCHEDULE[r].day === day && ROOM_SCHEDULE[r].part === part) ?? null;
}

/** ชีทไม่มีหัวตาราง: ดูจากข้อมูลว่าคอลัมน์ไหนเป็นรหัส (ตัวเลขล้วน) กลุ่ม (A/B/C) และชื่อ; เดาไม่ได้ใช้ลำดับ รหัส, ชื่อ, กลุ่ม */
function guessColumns(rows: string[][]): [number, number, number] {
  const width = Math.max(...rows.map((r) => r.length));
  const frac = (c: number, test: (v: string) => boolean) => rows.filter((r) => test((r[c] ?? '').trim())).length / rows.length;
  const idCol = Array.from({ length: width }, (_, c) => c).find((c) => frac(c, (v) => /^\d{5,}$/.test(v)) > 0.8);
  const roomCol = Array.from({ length: width }, (_, c) => c).filter((c) => c !== idCol && frac(c, (v) => parseRoom(v) !== null) > 0.3)
    .sort((a, b) => frac(b, (v) => parseRoom(v) !== null) - frac(a, (v) => parseRoom(v) !== null))[0]; // ยอมให้มีบางแถวกรอกผิด/ว่าง
  if (idCol === undefined) return [0, 1, 2];
  const nameCol = Array.from({ length: width }, (_, c) => c).find((c) => c !== idCol && c !== roomCol) ?? 1;
  return [idCol, nameCol, roomCol ?? -1];
}

/**
 * แปลง CSV เป็นรายชื่อนักศึกษา (รหัส -> ชื่อ + ห้อง)
 * มีหัวตารางหรือไม่ก็ได้: ถ้าไม่มี จะดูจากข้อมูลว่าคอลัมน์ไหนคือรหัส/ชื่อ/group (A/B/C) ลำดับคอลัมน์จึงไม่สำคัญ
 * คอลัมน์ seat (ถ้ามี) ไม่ใช้ เพราะนักศึกษาเลือกที่นั่งเองตอนเรียก
 */
export function buildRoster(rows: string[][]): { students: Map<string, Student>; warnings: string[] } {
  const warnings: string[] = [];
  const students = new Map<string, Student>();
  if (!rows.length) return { students, warnings: ['The sheet is empty'] };
  // หัวตารางอาจไม่ใช่แถวแรก (เช่นชีทคะแนนที่มีแถววันที่อยู่บนสุด): หาในไม่เกิน 10 แถวแรกที่มีทั้ง "รหัส" และ "ชื่อ/กลุ่ม"
  const findIn = (head: string[], k: keyof typeof ALIASES) => head.findIndex((h) => ALIASES[k].map(norm).includes(h));
  let hIdx = rows.slice(0, 10).findIndex((r) => { const h = r.map(norm); return findIn(h, 'studentId') >= 0 && (findIn(h, 'name') >= 0 || findIn(h, 'group') >= 0); });
  if (hIdx < 0) { const h = rows[0].map(norm); if (findIn(h, 'studentId') >= 0 || findIn(h, 'name') >= 0 || findIn(h, 'group') >= 0) hIdx = 0; }
  const hasHeader = hIdx >= 0;
  const head = hasHeader ? rows[hIdx].map(norm) : [];
  const find = (k: keyof typeof ALIASES) => findIn(head, k);
  let [ci, cn, cg] = hasHeader ? [0, 1, 2] : guessColumns(rows);
  if (hasHeader) {
    ci = find('studentId'); cn = find('name'); cg = find('group');
    if (ci < 0) return { students, warnings: [`Header row must include "student_id" (found: ${rows[hIdx].join(', ')})`] };
  }
  const first = hasHeader ? hIdx + 1 : 0;
  const noName: { id: string; line: number }[] = [], noRoom: { id: string; line: number; raw: string }[] = [];
  rows.slice(first).forEach((r, idx) => {
    const line = idx + first + 1;
    const id = (r[ci] ?? '').trim(), name = cn >= 0 ? (r[cn] ?? '').trim() : '';
    const rawRoom = cg >= 0 ? (r[cg] ?? '').trim() : '', room = parseRoom(rawRoom);
    if (!id || !/^[A-Za-z0-9_-]{3,20}$/.test(id)) return; // ข้ามแถวว่าง/แถวสรุปที่ไม่ใช่รหัส
    const prev = students.get(id);
    if (prev) {
      // รหัสซ้ำ: ใช้แถวแรก แต่เติมชื่อ/ห้องที่ว่างจากแถวนี้
      if (!prev.name && name) prev.name = name;
      if (!prev.room && room) prev.room = room;
      warnings.push(`Row ${line}: student ${id} is listed twice`);
      return;
    }
    students.set(id, { name, room });
    if (!name) noName.push({ id, line });
    if (!room) noRoom.push({ id, line, raw: rawRoom });
  });
  for (const b of noName) if (!students.get(b.id)?.name) warnings.push(`Row ${b.line}: student ${b.id} has no name`);
  const missing = noRoom.filter((b) => !students.get(b.id)?.room);
  if (missing.length > 5) warnings.push(`${missing.length} students have no valid group (${ROOM_IDS.join('/')}), e.g. rows ${missing.slice(0, 3).map((b) => b.line).join(', ')}. They can't join the queue yet.`);
  else for (const b of missing) warnings.push(b.raw ? `Row ${b.line}: student ${b.id} has group "${b.raw}" (use ${ROOM_IDS.join(', ')})` : `Row ${b.line}: student ${b.id} has no group (${ROOM_IDS.join('/')})`);
  return { students, warnings };
}

/** แปลงลิงก์ที่ผู้ใช้คัดลอกจาก Google Sheets ให้เป็นลิงก์ดาวน์โหลด CSV */
export function toCsvUrl(url: string): string {
  const m = url.match(/^(https:\/\/docs\.google\.com\/spreadsheets\/d\/)(?!e\/)([\w-]+)/);
  if (!m) return url; // published (/d/e/...) หรือลิงก์อื่น ใช้ตามที่ให้มา
  const gid = url.match(/[?#&]gid=(\d+)/)?.[1];
  return `${m[1]}${m[2]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

async function load(): Promise<void> {
  const { sheetUrl, sheetFile } = config.queue;
  try {
    let text: string, source: RosterState['source'];
    if (sheetUrl) {
      const res = await fetch(toCsvUrl(sheetUrl), { redirect: 'follow', signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Google Sheets returned ${res.status}. Check that the sheet is published or shared as "Anyone with the link".`);
      text = await res.text();
      if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('Got a web page instead of CSV. Share the sheet as "Anyone with the link: Viewer".');
      source = 'url';
    } else if (sheetFile) { text = await readFile(sheetFile, 'utf8'); source = 'file'; }
    else { state = { ...state, source: 'none', error: 'No roster configured (set QUEUE_SHEET_URL in .env)' }; return; }
    const { students, warnings } = buildRoster(parseCsv(text));
    state = { students, warnings, source, updatedAt: new Date().toISOString(), error: null };
  } catch (e) {
    state = { ...state, error: e instanceof Error ? e.message : String(e) }; // คงข้อมูลชุดเดิมไว้
  }
}

/** ดึงรายชื่อล่าสุด (cache ตาม refreshSec); force = ข้ามระยะรอ */
export async function getRoster(force = false): Promise<RosterState> {
  const stale = Date.now() - lastTry > config.queue.refreshSec * 1000;
  if ((force || stale) && !inflight) {
    lastTry = Date.now();
    inflight = load().finally(() => { inflight = null; });
  }
  if (inflight && (force || !state.updatedAt)) await inflight;
  return state;
}
