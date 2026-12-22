// คิวเรียก TA (Vercel): ฟังก์ชันเดียวรับทุกเส้นทาง /api/* (ดู vercel.json)
// เขียนรวมไว้ไฟล์เดียวโดยไม่ import ไฟล์อื่นของโปรเจกต์ เพื่อให้ Vercel รวมไฟล์ได้แน่นอน
// ที่เก็บข้อมูล = Upstash Redis (ผ่าน REST) ถ้าไม่ได้ตั้งค่า จะใช้หน่วยความจำของ instance (ใช้ตอนพัฒนา/ทดสอบเท่านั้น)
//
// ตัวแปร environment
//   QUEUE_SHEET_URL    ลิงก์ Google Sheet รายชื่อ (รหัส, ชื่อ, กลุ่ม A/B/C) -- "ทุกคนที่มีลิงก์ดูได้" หรือ publish เป็น CSV
//   TA_USERS           บัญชี TA: user:password:ชื่อ,user2:password2:ชื่อ2
//   AUTH_SECRET        สตริงสุ่มยาว ๆ ใช้เซ็น token ของ TA และสร้างรหัสอ้างอิงนักศึกษา
//   CLASS_CODE         (ไม่บังคับ และไม่จำเป็นแล้ว) ถ้าตั้ง นักศึกษาต้องกรอกรหัสห้องก่อนใช้ ปกติให้ใช้รหัสนักศึกษายืนยันตัวแทน
//   KV_REST_API_URL / KV_REST_API_TOKEN (หรือ UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN)
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

// ============================ ห้อง และ กลุ่มเรียน ============================
//  ห้องจริงมี 2 แบบ (ผังที่นั่งต่างกัน):
//    308 (แบบ IT)   3 บล็อก x 10 แถว: ซ้าย/ขวา = โต๊ะคอม ติดเลข 1-60 เรียงทีละแถว ซ้ายไปขวา, กลาง = โต๊ะเล็ก (ไม่มีเลข แต่กดเรียก TA ได้)
//                   (รหัสที่นั่งในระบบ "seat" ยังนับทุกช่อง 1-90; ส่วนเลขที่แสดงให้คนเห็นคือ label)
//    203 (แบบ DSBA) 4 โต๊ะคู่ x 10 แถว x 2 ที่นั่ง = 80
//  กลุ่มเรียน (ใน Google Sheet คอลัมน์ group = A/B/C) ใช้ห้องตามตาราง เวลาสอนไม่ชนกัน และเคลียร์ข้อมูลหมดในคาบ
//  จึงเลือก "ห้อง" แล้วใช้ผังนั้นได้เลย (ใครจะมาเรียนกลุ่มอื่นก็ได้)
export const ROOM_IDS = ['308', '203'] as const;
export type RoomId = (typeof ROOM_IDS)[number];
export const SECTION_IDS = ['A', 'B', 'C'] as const;
export type SectionId = (typeof SECTION_IDS)[number];
interface RoomLayout { room: RoomId; kind: 'blocks' | 'pairs'; groups: number; perGroup: number; rows: number; seatCount: number }
const LAYOUTS: Record<RoomId, RoomLayout> = {
  '308': { room: '308', kind: 'blocks', groups: 3, perGroup: 3, rows: 10, seatCount: 90 },
  '203': { room: '203', kind: 'pairs', groups: 4, perGroup: 2, rows: 10, seatCount: 80 },
};
export const ROOM_INFO: Record<RoomId, { name: string }> = { '308': { name: 'Room 308' }, '203': { name: 'Room 203' } };
export const SECTIONS: Record<SectionId, { name: string; day: number; part: 'am' | 'pm'; label: string; room: RoomId }> = {
  A: { name: 'IT (SEC 1)', day: 2, part: 'pm', label: 'Tuesday afternoon', room: '308' },
  B: { name: 'IT (SEC 2)', day: 3, part: 'pm', label: 'Wednesday afternoon', room: '308' },
  C: { name: 'DSBA', day: 3, part: 'am', label: 'Wednesday morning', room: '203' },
};
const isRoom = (r: unknown): r is RoomId => typeof r === 'string' && (ROOM_IDS as readonly string[]).includes(r);
const isSeat = (room: RoomId, n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= LAYOUTS[room].seatCount;
function seatInfo(room: RoomId, seat: number) {
  const l = LAYOUTS[room], perRow = l.groups * l.perGroup, i = seat - 1;
  const row = Math.floor(i / perRow) + 1, block = Math.floor((i % perRow) / l.perGroup) + 1, p = i % l.perGroup;
  // label = เลขที่แสดงให้คนเห็น: ห้อง 203 = เลขเดิม, ห้อง 308 นับเฉพาะโต๊ะคอม (ซ้าย/ขวา) ต่อเนื่อง 1,2,3,4... โต๊ะเล็กตรงกลางไม่มีเลข (null)
  if (l.kind === 'pairs') return { seat, label: seat as number | null, type: 'pc' as const, zone: `Row ${row}, desk ${block}, ${p === 0 ? 'left' : 'right'}` };
  const small = p === 1;
  return { seat, label: small ? null : (row - 1) * l.groups * 2 + (block - 1) * 2 + (p === 0 ? 1 : 2), type: (small ? 'desk' : 'pc') as 'pc' | 'desk', zone: `Row ${row}, block ${block}, ${small ? 'small desk' : ['left', 'middle', 'right'][p]}` };
}
/** ข้อความเรียกที่นั่งให้คนอ่าน: "seat 12" หรือ "the small desk (Row 2, block 1)" */
const seatText = (room: RoomId, seat: number) => { const i = seatInfo(room, seat); return i.label ? `seat ${i.label}` : `the small desk (${i.zone.replace(', small desk', '')})`; };
const allSeats = (room: RoomId) => Array.from({ length: LAYOUTS[room].seatCount }, (_, i) => seatInfo(room, i + 1));
const sectionsOf = (room: RoomId) => SECTION_IDS.filter((x) => SECTIONS[x].room === room);
const WEEKDAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const weekdayOf = (date: string) => WEEKDAY[new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Bangkok', weekday: 'short' }).format(new Date(`${date}T12:00:00+07:00`))];
/** กลุ่มที่ "ควรมา" ห้องนี้ในวันนั้น (ตามตารางสอน) ถ้าวันนั้นไม่มีกลุ่มไหนสอนในห้องนี้ (เช่นสอนชดเชย) ถือว่าทุกกลุ่มของห้องนี้ */
const expectedSections = (room: RoomId, date: string): SectionId[] => { const day = weekdayOf(date), sec = sectionsOf(room), today = sec.filter((x) => SECTIONS[x].day === day); return today.length ? today : sec; };

// ============================ รายชื่อนักศึกษาจาก Google Sheet ============================
export interface Student { id: string; name: string; section: SectionId | null }
export interface Roster { students: Map<string, Student>; warnings: string[]; source: 'url' | 'none'; updatedAt: string | null; error: string | null }

/** CSV ตาม RFC 4180 แบบย่อ */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = '', q = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (q) { if (ch === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}
const norm = (s: string) => s.trim().toLowerCase().replace(/[\s_-]+/g, '');
const ALIASES: Record<'studentId' | 'name' | 'group', string[]> = {
  group: ['group', 'room', 'section', 'sec', 'กลุ่ม', 'ห้อง', 'กลุ่มเรียน', 'เซค', 'เซก'],
  studentId: ['studentid', 'id', 'sid', 'รหัส', 'รหัสนักศึกษา'],
  name: ['name', 'studentname', 'fullname', 'ชื่อ', 'ชื่อนามสกุล', 'ชื่อ-สกุล'],
};
/** "A", "Group A", "กลุ่ม A", "พ.เช้า" -> 'A' | 'B' | 'C' | null (กลุ่มเรียนใน Google Sheet) */
export function parseSection(raw: string): SectionId | null {
  const t = raw.trim().replace(/^(group|room|section|sec|กลุ่ม|ห้อง)[\s:_-]*/i, '').toUpperCase();
  if ((SECTION_IDS as readonly string[]).includes(t)) return t as SectionId;
  const m = /^(อา|จ|อ|พฤ|พ|ศ|ส)\.?\s*(เช้า|บ่าย)$/.exec(raw.trim());
  if (!m) return null;
  const day = { 'อา': 0, 'จ': 1, 'อ': 2, 'พ': 3, 'พฤ': 4, 'ศ': 5, 'ส': 6 }[m[1] as 'อา'];
  const part = m[2] === 'เช้า' ? 'am' : 'pm';
  return SECTION_IDS.find((x) => SECTIONS[x].day === day && SECTIONS[x].part === part) ?? null;
}
function guessColumns(rows: string[][]): [number, number, number] {
  const width = Math.max(...rows.map((r) => r.length));
  const cols = Array.from({ length: width }, (_, c) => c);
  const frac = (c: number, test: (v: string) => boolean) => rows.filter((r) => test((r[c] ?? '').trim())).length / rows.length;
  const idCol = cols.find((c) => frac(c, (v) => /^\d{5,}$/.test(v)) > 0.8);
  const roomCol = cols.filter((c) => c !== idCol && frac(c, (v) => parseSection(v) !== null) > 0.3).sort((a, b) => frac(b, (v) => parseSection(v) !== null) - frac(a, (v) => parseSection(v) !== null))[0];
  if (idCol === undefined) return [0, 1, 2];
  return [idCol, cols.find((c) => c !== idCol && c !== roomCol) ?? 1, roomCol ?? -1];
}
/** แปลง CSV เป็นรายชื่อ (มีหัวตารางหรือไม่ก็ได้) */
export function buildRoster(rows: string[][]): { students: Map<string, Student>; warnings: string[] } {
  const warnings: string[] = [], students = new Map<string, Student>();
  if (!rows.length) return { students, warnings: ['The sheet is empty'] };
  const findIn = (head: string[], k: keyof typeof ALIASES) => head.findIndex((h) => ALIASES[k].map(norm).includes(h));
  let hIdx = rows.slice(0, 10).findIndex((r) => { const h = r.map(norm); return findIn(h, 'studentId') >= 0 && (findIn(h, 'name') >= 0 || findIn(h, 'group') >= 0); });
  if (hIdx < 0) { const h = rows[0].map(norm); if (findIn(h, 'studentId') >= 0 || findIn(h, 'name') >= 0 || findIn(h, 'group') >= 0) hIdx = 0; }
  const hasHeader = hIdx >= 0, head = hasHeader ? rows[hIdx].map(norm) : [];
  let [ci, cn, cg] = hasHeader ? [0, 1, 2] : guessColumns(rows);
  if (hasHeader) {
    ci = findIn(head, 'studentId'); cn = findIn(head, 'name'); cg = findIn(head, 'group');
    if (ci < 0) return { students, warnings: [`Header row must include "student_id" (found: ${rows[hIdx].join(', ')})`] };
  }
  const first = hasHeader ? hIdx + 1 : 0;
  let noName = 0, noSection = 0;
  rows.slice(first).forEach((r, idx) => {
    const line = idx + first + 1;
    const id = (r[ci] ?? '').trim(), name = cn >= 0 ? (r[cn] ?? '').trim() : '', section = parseSection(cg >= 0 ? (r[cg] ?? '').trim() : '');
    if (!id || !/^[A-Za-z0-9_-]{3,20}$/.test(id)) return;
    const prev = students.get(id);
    if (prev) { if (!prev.name && name) prev.name = name; if (!prev.section && section) prev.section = section; warnings.push(`Row ${line}: student ${id} is listed twice`); return; }
    students.set(id, { id, name, section });
  });
  for (const s of students.values()) { if (!s.name) noName++; if (!s.section) noSection++; }
  if (noName) warnings.push(`${noName} student(s) have no name, so they can't be found by name.`);
  if (noSection) warnings.push(`${noSection} student(s) have no valid group (${SECTION_IDS.join('/')}), so TAs can't see which section they belong to.`);
  return { students, warnings };
}
export function toCsvUrl(url: string): string {
  const m = url.match(/^(https:\/\/docs\.google\.com\/spreadsheets\/d\/)(?!e\/)([\w-]+)/);
  if (!m) return url;
  const gid = url.match(/[?#&]gid=(\d+)/)?.[1];
  return `${m[1]}${m[2]}/export?format=csv${gid ? `&gid=${gid}` : ''}`;
}

// ============================ ที่เก็บข้อมูล ============================
export interface Store {
  hsetnx(key: string, field: string, value: string): Promise<boolean>;
  hget(key: string, field: string): Promise<string | null>;
  hset(key: string, field: string, value: string): Promise<void>;
  hdel(key: string, ...fields: string[]): Promise<void>;
  hgetallMany(keys: string[]): Promise<Record<string, string>[]>;
  hincrby(key: string, field: string, n: number): Promise<void>;
  incr(key: string): Promise<number>;
  kind: 'upstash' | 'memory';
}
export class MemoryStore implements Store {
  kind = 'memory' as const;
  private h = new Map<string, Map<string, string>>();
  private n = new Map<string, number>();
  private m(key: string) { let x = this.h.get(key); if (!x) this.h.set(key, (x = new Map())); return x; }
  async hsetnx(k: string, f: string, v: string) { const m = this.m(k); if (m.has(f)) return false; m.set(f, v); return true; }
  async hget(k: string, f: string) { return this.m(k).get(f) ?? null; }
  async hset(k: string, f: string, v: string) { this.m(k).set(f, v); }
  async hdel(k: string, ...fs: string[]) { for (const f of fs) this.m(k).delete(f); }
  async hgetallMany(keys: string[]) { return keys.map((k) => Object.fromEntries(this.m(k))); }
  async hincrby(k: string, f: string, n: number) { const m = this.m(k); m.set(f, String((Number(m.get(f)) || 0) + n)); }
  async incr(k: string) { const v = (this.n.get(k) ?? 0) + 1; this.n.set(k, v); return v; }
}
export class UpstashStore implements Store {
  kind = 'upstash' as const;
  private url: string; private token: string;
  constructor(url: string, token: string) { this.url = url.replace(/\/+$/, ''); this.token = token; }
  private async exec(cmds: (string | number)[][]): Promise<any[]> {
    const res = await fetch(`${this.url}/pipeline`, {
      method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(cmds), signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) throw new Error(`The queue database answered ${res.status}. Check the Upstash connection in Vercel.`);
    const out = (await res.json()) as { result?: unknown; error?: string }[];
    const bad = out.find((o) => o.error);
    if (bad) throw new Error(`Queue database error: ${bad.error}`);
    return out.map((o) => o.result);
  }
  async hsetnx(k: string, f: string, v: string) { return (await this.exec([['HSETNX', k, f, v]]))[0] === 1; }
  async hget(k: string, f: string) { return ((await this.exec([['HGET', k, f]]))[0] as string | null) ?? null; }
  async hset(k: string, f: string, v: string) { await this.exec([['HSET', k, f, v]]); }
  async hdel(k: string, ...fs: string[]) { if (fs.length) await this.exec([['HDEL', k, ...fs]]); }
  async hgetallMany(keys: string[]) {
    const out = await this.exec(keys.map((k) => ['HGETALL', k]));
    return out.map((r) => {
      if (Array.isArray(r)) { const o: Record<string, string> = {}; for (let i = 0; i + 1 < r.length; i += 2) o[String(r[i])] = String(r[i + 1]); return o; }
      return (r ?? {}) as Record<string, string>;
    });
  }
  async hincrby(k: string, f: string, n: number) { await this.exec([['HINCRBY', k, f, n]]); }
  async incr(k: string) { return Number((await this.exec([['INCR', k]]))[0]); }
}
/** ชื่อตัวแปรมาตรฐาน หรือมี prefix ที่ Vercel ตั้งให้ตอนเชื่อมฐานข้อมูล (เช่น DB_WORK_KV_REST_API_URL); ไม่ใช้ token แบบ READ_ONLY */
function envBySuffix(env: NodeJS.ProcessEnv, suffix: string): string | undefined {
  const exact = env[suffix];
  if (exact) return exact;
  const k = Object.keys(env).find((n) => n.endsWith(`_${suffix}`) && !n.includes('READ_ONLY') && env[n]);
  return k ? env[k] : undefined;
}
export function storeFromEnv(env: NodeJS.ProcessEnv = process.env): Store {
  const url = env.UPSTASH_REDIS_REST_URL || envBySuffix(env, 'KV_REST_API_URL'), token = env.UPSTASH_REDIS_REST_TOKEN || envBySuffix(env, 'KV_REST_API_TOKEN');
  return url && token ? new UpstashStore(url, token) : new MemoryStore();
}

// ============================ ตัวช่วย: token, รหัสอ้างอิง ============================
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
const sameText = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const sign = (secret: string, text: string) => createHmac('sha256', secret).update(text).digest();
function signToken(payload: Record<string, unknown>, secret: string, ttlSec: number) {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${body}.${b64(sign(secret, body))}`;
}
function verifyToken<T>(token: string, secret: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig || !sameText(sig, b64(sign(secret, body)))) return null;
  try { const p = JSON.parse(Buffer.from(body, 'base64url').toString()) as { exp?: number }; return p.exp && p.exp > Date.now() / 1000 ? (p as T) : null; } catch { return null; }
}

// ============================ แอป ============================
export interface Req { method: string; path: string; query: URLSearchParams; headers: Record<string, string | undefined>; body: any; ip: string }
export interface Res { status: number; body: unknown; headers?: Record<string, string> }
export interface Deps { store: Store; roster: (force?: boolean) => Promise<Roster>; env: NodeJS.ProcessEnv; now?: () => number }
interface Entry { id: number; room: RoomId; seat: number; studentId: string; name: string; status: 'waiting' | 'checking'; createdAt: string; startedAt?: string; ta?: string; ticket: string }

class HttpError extends Error {
  status: number; extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra; }
}
const bad = (status: number, message: string, extra?: Record<string, unknown>) => new HttpError(status, message, extra);
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

const hits = new Map<string, number[]>(); // ตัวกันยิงถี่ (ต่อ instance; ใช้เป็นแค่ด่านแรก)
function allow(key: string, limit: number, windowMs: number, now: number) {
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) { hits.set(key, recent); return false; }
  recent.push(now); hits.set(key, recent); return true;
}

const qKey = (room: RoomId) => `wc:q:${room}`;
const WHO = 'wc:who';
const dayKey = (ms: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(ms); // YYYY-MM-DD ตามเวลาไทย


export function createApp(deps: Deps) {
  const { store, env } = deps;
  const now = () => (deps.now ? deps.now() : Date.now());
  const secret = () => {
    if (env.AUTH_SECRET) return env.AUTH_SECRET;
    if (env.VERCEL || env.NODE_ENV === 'production') throw bad(500, 'AUTH_SECRET is not set on the server.');
    return 'dev-secret-change-me';
  };
  const refOf = (studentId: string) => b64(sign(secret(), `ref:${studentId}`)).slice(0, 16);
  const classCode = () => (env.CLASS_CODE ?? '').trim();
  const needCode = (r: Req) => {
    const code = classCode();
    if (code && !sameText(String(r.headers['x-class-code'] ?? '').trim(), code)) throw bad(403, 'Enter the class code shown in class.', { needCode: true });
  };
  const taUsers = () => (env.TA_USERS ?? '').split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [u, p, ...n] = s.split(':'); return { username: u, password: p, name: n.join(':') || u }; }).filter((u) => u.username && u.password);
  const requireTa = (r: Req) => {
    const m = /^Bearer (.+)$/.exec(r.headers.authorization ?? '');
    const p = m ? verifyToken<{ sub: string; name: string }>(m[1], secret()) : null;
    if (!p) throw bad(401, 'TA login required');
    return p.sub;
  };

  async function readRoom(room: RoomId) {
    const [h] = await store.hgetallMany([qKey(room)]);
    return parseRoomHash(h);
  }
  function parseRoomHash(h: Record<string, string>) {
    const entries: Entry[] = [], stats: Record<string, number> = {};
    for (const [f, v] of Object.entries(h ?? {})) {
      if (f.startsWith('~')) { stats[f] = Number(v) || 0; continue; }
      try { entries.push(JSON.parse(v) as Entry); } catch { /* ข้ามข้อมูลเสีย */ }
    }
    entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id - b.id);
    const pos = new Map<number, number>();
    entries.filter((e) => e.status === 'waiting').forEach((e, i) => pos.set(e.seat, i + 1));
    return { entries, pos, stats };
  }

  /** ใส่คนเข้าคิวแบบ atomic: ที่นั่งเดียวไม่ซ้ำ และหนึ่งคนไม่อยู่สองที่ */
  async function enqueue(room: RoomId, seat: number, student: Student) {
    const entry: Entry = { id: await store.incr('wc:seq'), room, seat, studentId: student.id, name: student.name, status: 'waiting', createdAt: new Date(now()).toISOString(), ticket: randomBytes(12).toString('base64url') };
    if (!(await store.hsetnx(qKey(room), String(seat), JSON.stringify(entry)))) throw bad(409, `${cap(seatText(room, seat))} is already in the queue`);
    if (!(await store.hsetnx(WHO, student.id, `${room}:${seat}`))) {
      const [r, s] = ((await store.hget(WHO, student.id)) ?? '').split(':');
      const other = isRoom(r) ? await store.hget(qKey(r), s) : null;
      const alive = other && (JSON.parse(other) as Entry).studentId === student.id;
      if (alive) { await store.hdel(qKey(room), String(seat)); throw bad(409, `${student.name || student.id} is already in the queue (${isRoom(r) ? seatText(r, Number(s)) : 'another seat'})`); }
      await store.hset(WHO, student.id, `${room}:${seat}`); // ข้อมูลค้างจากคิวที่ถูกล้างไปแล้ว
    }
    return entry;
  }
  async function dequeue(e: Entry) { await store.hdel(qKey(e.room), String(e.seat)); await store.hdel(WHO, e.studentId); }

  // ---------------- นักศึกษา ----------------
  const roomInfo = (room: RoomId) => ({ room, name: ROOM_INFO[room].name, sections: sectionsOf(room).map((x) => ({ id: x, name: SECTIONS[x].name, day: SECTIONS[x].day, part: SECTIONS[x].part, label: SECTIONS[x].label })), layout: LAYOUTS[room] });
  const parseRoomParam = (v: unknown): RoomId => { if (!isRoom(v)) throw bad(400, 'Choose a room'); return v; };

  async function state(room: RoomId): Promise<Res> {
    const { entries, pos } = await readRoom(room);
    const by = new Map(entries.map((e) => [e.seat, e]));
    return {
      status: 200, headers: { 'cache-control': 'public, s-maxage=3, stale-while-revalidate=6' },
      body: {
        ...roomInfo(room),
        seats: allSeats(room).map((s) => { const e = by.get(s.seat); return { seat: s.seat, label: s.label, type: s.type, status: e?.status ?? 'free', position: pos.get(s.seat) ?? null, eid: e?.id ?? null }; }),
        waiting: pos.size, checking: entries.length - pos.size,
      },
    };
  }

  const ID_RE = /^[A-Za-z0-9_-]{3,20}$/;
  const findById = (students: Map<string, Student>, id: string) => students.get(id) ?? [...students.values()].find((x) => x.id.toLowerCase() === id.toLowerCase());

  /** รายการรหัสนักศึกษาให้เลือกจาก dropdown เรียงตามเลขรหัส -- ไม่ส่งชื่อ/กลุ่มออกไปในรายการ */
  async function rosterList(r: Req) {
    needCode(r);
    parseRoomParam(r.query.get('room'));
    if (!allow(`roster:${r.ip}`, 300, 60_000, now())) throw bad(429, 'Too many requests. Wait a moment.');
    const ids = [...(await deps.roster()).students.keys()].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return { status: 200, body: { people: ids.map((id) => ({ ref: refOf(id), id })) } };
  }

  /** ตรวจรหัสนักศึกษากับชีท -> ได้ชื่อไว้ให้ยืนยัน (ไม่เจอ = 404 นักศึกษาใหม่ที่ชีทยังไม่อัปเดตกรอกรหัสเองต่อได้) */
  async function lookup(r: Req) {
    needCode(r);
    parseRoomParam(r.query.get('room'));
    const id = (r.query.get('id') ?? '').trim();
    if (!ID_RE.test(id)) throw bad(400, 'Enter your student ID.');
    if (!allow(`lookup:${r.ip}`, 300, 60_000, now())) throw bad(429, 'Too many tries. Wait a moment.');
    const { students } = await deps.roster();
    if (!students.size) throw bad(503, "The class list isn't available right now. Ask a TA.");
    const s = findById(students, id);
    if (!s) throw bad(404, "That student ID isn't in the class list (yet).", { notInList: true });
    return { status: 200, body: { ref: refOf(s.id), name: s.name || 'Name missing in the sheet' } };
  }

  /** หานักศึกษาจาก ref (เลือกจากรายการ) หรือรหัสที่พิมพ์เอง; รหัสที่ไม่อยู่ในชีทยังเข้าคิวได้ (นักศึกษาใหม่) TA จะเห็นว่า "not in sheet" */
  async function whoIs(body: any): Promise<Student> {
    const { students } = await deps.roster();
    if (!students.size) throw bad(503, "The class list isn't available right now. Ask a TA.");
    const ref = String(body?.ref ?? ''), id = String(body?.id ?? '').trim();
    if (ref) {
      const s = [...students.values()].find((x) => sameText(refOf(x.id), ref));
      if (!s) throw bad(404, "We couldn't find that student ID. Pick it from the list, or ask a TA.");
      return s;
    }
    if (!ID_RE.test(id)) throw bad(400, 'Enter your student ID.');
    return findById(students, id) ?? { id, name: '(not in sheet)', section: null };
  }

  async function call(r: Req) {
    needCode(r);
    const room = parseRoomParam(r.body?.room), seat = r.body?.seat;
    if (!isSeat(room, seat)) throw bad(400, 'Invalid seat');
    if (!allow(`call:${r.ip}`, 300, 60_000, now())) throw bad(429, 'Too many requests. Wait a moment and try again.');
    const student = await whoIs(r.body);
    if (!allow(`call-id:${student.id}`, 6, 60_000, now())) throw bad(429, 'Too many requests. Wait a moment and try again.');
    const e = await enqueue(room, seat, student);
    const { pos } = await readRoom(room);
    return { status: 201, body: { eid: e.id, ticket: e.ticket, seat, name: student.name, position: pos.get(seat) ?? null } };
  }

  async function cancel(r: Req) {
    const room = parseRoomParam(r.body?.room), seat = r.body?.seat, ticket = String(r.body?.ticket ?? '');
    if (!isSeat(room, seat)) throw bad(400, 'Invalid seat');
    const raw = await store.hget(qKey(room), String(seat));
    const e = raw ? (JSON.parse(raw) as Entry) : null;
    if (!e || e.status !== 'waiting' || !ticket || !sameText(e.ticket, ticket)) throw bad(404, 'No waiting request found for you');
    await dequeue(e);
    return { status: 200, body: { ok: true } };
  }

  // ---------------- TA ----------------
  async function login(r: Req) {
    const username = String(r.body?.username ?? ''), password = String(r.body?.password ?? '');
    const key = `login:${r.ip}:${username}`;
    if (!allow(key, 8, 5 * 60_000, now())) throw bad(429, 'Too many attempts, try again later');
    const user = taUsers().find((u) => u.username === username);
    if (!user || !sameText(user.password, password)) { await new Promise((x) => setTimeout(x, 400)); throw bad(401, 'Invalid username or password'); }
    return { status: 200, body: { token: signToken({ sub: user.username, name: user.name }, secret(), 8 * 3600), user: { username: user.username, name: user.name } } };
  }

  const waitingSec = (iso: string) => Math.max(0, Math.round((now() - Date.parse(iso)) / 1000));
  async function taQueue() {
    const roster = await deps.roster();
    const hashes = await store.hgetallMany(ROOM_IDS.map(qKey));
    const today = dayKey(now());
    const bySection: Record<string, number> = { A: 0, B: 0, C: 0 };
    for (const s of roster.students.values()) if (s.section) bySection[s.section]++;
    const all: unknown[] = [];
    const rooms = ROOM_IDS.map((room, i) => {
      const { entries, pos, stats } = parseRoomHash(hashes[i]);
      const bySeat = new Map(entries.map((e) => [e.seat, e]));
      const n = stats[`~n:${today}`] ?? 0, w = stats[`~w:${today}`] ?? 0;
      for (const e of entries) all.push({ id: e.id, room, seat: e.seat, label: seatInfo(room, e.seat).label, zone: seatInfo(room, e.seat).zone, studentId: e.studentId, name: e.name, status: e.status, ta: e.ta ?? null, waitingSec: waitingSec(e.createdAt), position: pos.get(e.seat) ?? null });
      return {
        room, layout: LAYOUTS[room], info: roomInfo(room), stats: { servedToday: n, avgWaitSec: n ? Math.round(w / n) : null },
        seats: allSeats(room).map((s) => { const e = bySeat.get(s.seat); return { seat: s.seat, label: s.label, type: s.type, zone: s.zone, studentId: e?.studentId ?? '', name: e?.name ?? '', status: e?.status ?? 'free', position: pos.get(s.seat) ?? null }; }),
      };
    });
    return { status: 200, body: { sheet: { source: roster.source, updatedAt: roster.updatedAt, error: roster.error, warnings: roster.warnings, students: roster.students.size, bySection }, store: store.kind, rooms, entries: all } };
  }

  async function taCall(r: Req) {
    const room = parseRoomParam(r.body?.room), seat = r.body?.seat, studentId = String(r.body?.studentId ?? '').trim();
    if (!isSeat(room, seat) || !studentId) throw bad(400, 'Enter a room, a seat and a student ID');
    const s = (await deps.roster()).students.get(studentId);
    if (!s) throw bad(404, `Student ID ${studentId} is not in the roster sheet`);
    await enqueue(room, seat, s);
    return { status: 201, body: { ok: true } };
  }

  async function taEntry(r: Req, ta: string) {
    const room = parseRoomParam(r.body?.room), seat = r.body?.seat, id = Number(r.body?.id), action = r.body?.action;
    if (!isSeat(room, seat) || !['start', 'done', 'cancel'].includes(action)) throw bad(400, 'Invalid request');
    const raw = await store.hget(qKey(room), String(seat));
    const e = raw ? (JSON.parse(raw) as Entry) : null;
    if (!e || e.id !== id) throw bad(404, 'Queue entry not found or already finished');
    if (action === 'start') {
      if (e.status !== 'waiting') throw bad(409, `Already being checked by ${e.ta}`);
      await store.hset(qKey(room), String(seat), JSON.stringify({ ...e, status: 'checking', startedAt: new Date(now()).toISOString(), ta }));
    } else if (action === 'done') {
      if (e.status !== 'checking') throw bad(409, 'Start checking first');
      await dequeue(e);
      const day = dayKey(now());
      await store.hincrby(qKey(room), `~n:${day}`, 1);
      await store.hincrby(qKey(room), `~w:${day}`, Math.max(0, Math.round((Date.parse(e.startedAt ?? e.createdAt) - Date.parse(e.createdAt)) / 1000)));
    } else await dequeue(e);
    return { status: 200, body: { ok: true } };
  }

  async function taClear(r: Req) {
    const rooms = isRoom(r.body?.room) ? [r.body.room as RoomId] : [...ROOM_IDS];
    let cleared = 0;
    for (const room of rooms) { const { entries } = await readRoom(room); for (const e of entries) { await dequeue(e); cleared++; } }
    return { status: 200, body: { cleared } };
  }










  // ---------------- เส้นทาง ----------------
  async function route(r: Req): Promise<Res> {
    const p = r.path.replace(/\/+$/, '') || '/';
    const is = (m: string, path: string) => r.method === m && p === path;
    if (is('GET', '/api/health')) return { status: 200, body: { ok: true, store: store.kind, classCode: !!classCode() } };
    if (is('GET', '/api/rooms')) return { status: 200, headers: { 'cache-control': 'public, s-maxage=60' }, body: { classCode: !!classCode(), rooms: ROOM_IDS.map(roomInfo) } };
    if (is('GET', '/api/state')) return state(parseRoomParam(r.query.get('room')));
    if (is('GET', '/api/lookup')) return lookup(r);
    if (is('GET', '/api/roster')) return rosterList(r);
    if (is('POST', '/api/call')) return call(r);
    if (is('POST', '/api/cancel')) return cancel(r);
    if (is('POST', '/api/ta-login')) return login(r);
    if (p.startsWith('/api/ta-')) {
      const ta = requireTa(r);
      if (is('GET', '/api/ta-queue')) return taQueue();
      if (is('POST', '/api/ta-refresh')) { await deps.roster(true); return { status: 200, body: { ok: true } }; }
      if (is('POST', '/api/ta-call')) return taCall(r);
      if (is('POST', '/api/ta-entry')) return taEntry(r, ta);
      if (is('POST', '/api/ta-clear')) return taClear(r);
    }
    throw bad(404, 'Not found');
  }

  return async function handle(r: Req): Promise<Res> {
    try {
      const res = await route(r);
      return { ...res, headers: { 'cache-control': 'no-store', ...res.headers } };
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, body: { error: e.message, ...e.extra }, headers: { 'cache-control': 'no-store' } };
      console.error(e);
      return { status: 500, body: { error: e instanceof Error ? e.message : 'Server error' }, headers: { 'cache-control': 'no-store' } };
    }
  };
}

// ============================ รายชื่อ (cache ต่อ instance) ============================
export function rosterFromEnv(env: NodeJS.ProcessEnv = process.env, ttlMs = 60_000): (force?: boolean) => Promise<Roster> {
  let state: Roster = { students: new Map(), warnings: [], source: 'none', updatedAt: null, error: null };
  let last = 0, inflight: Promise<void> | null = null;
  const load = async () => {
    const url = (env.QUEUE_SHEET_URL ?? '').trim();
    if (!url) { state = { ...state, source: 'none', error: 'No roster configured (set QUEUE_SHEET_URL in Vercel → Settings → Environment Variables)' }; return; }
    try {
      const res = await fetch(toCsvUrl(url), { redirect: 'follow', signal: AbortSignal.timeout(8000) });
      if (!res.ok) throw new Error(`Google Sheets returned ${res.status}. Check that the sheet is shared as "Anyone with the link: Viewer".`);
      const text = await res.text();
      if (/^\s*<(!doctype|html)/i.test(text)) throw new Error('Got a web page instead of CSV. Share the sheet as "Anyone with the link: Viewer".');
      const { students, warnings } = buildRoster(parseCsv(text));
      state = { students, warnings, source: 'url', updatedAt: new Date().toISOString(), error: null };
    } catch (e) { state = { ...state, error: e instanceof Error ? e.message : String(e) }; } // คงข้อมูลเดิมไว้
  };
  return async (force = false) => {
    if ((force || Date.now() - last > ttlMs) && !inflight) { last = Date.now(); inflight = load().finally(() => { inflight = null; }); }
    if (inflight && (force || !state.updatedAt)) await inflight;
    return state;
  };
}

// ============================ ตัวเชื่อม Node (Vercel Function) ============================
let app: ReturnType<typeof createApp> | null = null;
const getApp = () => (app ??= createApp({ store: storeFromEnv(), roster: rosterFromEnv(), env: process.env }));

export async function readBody(req: IncomingMessage & { body?: unknown }): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) { if (typeof req.body === 'string') { try { return JSON.parse(req.body); } catch { return {}; } } return req.body; }
  const chunks: Buffer[] = [];
  for await (const c of req) { chunks.push(c as Buffer); if (chunks.reduce((n, b) => n + b.length, 0) > 100_000) break; }
  try { return JSON.parse(Buffer.concat(chunks).toString() || '{}'); } catch { return {}; }
}

export default async function handler(req: IncomingMessage & { body?: unknown }, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v[0] : v;
  const ip = (headers['x-forwarded-for'] ?? '').split(',')[0].trim() || req.socket?.remoteAddress || '';
  const out = await getApp()({ method: (req.method ?? 'GET').toUpperCase(), path: url.pathname, query: url.searchParams, headers, body: req.method === 'GET' ? {} : await readBody(req), ip });
  res.statusCode = out.status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(out.headers ?? {})) res.setHeader(k, v);
  res.end(JSON.stringify(out.body));
}
