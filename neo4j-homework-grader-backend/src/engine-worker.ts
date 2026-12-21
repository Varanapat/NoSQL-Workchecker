// โปรเซสลูก: รับงานเดียว (สร้างกราฟในหน่วยความจำ + โหลด dataset + รัน query) แล้วจบ
// แยกเป็นโปรเซสเพื่อให้ query ของนักศึกษาที่หนักเกินไปทำให้เซิร์ฟเวอร์หลักล้มไม่ได้ (ตัดด้วย timeout และเพดานหน่วยความจำ)
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { Database } = require('@relate/relate') as { Database: any };

export interface Job { kind: 'run' | 'setup' | 'ping'; setup: string; query?: string; params?: Record<string, unknown>; timeoutMs: number; maxRows: number; memLimitMb: number }
type J = null | boolean | number | string | J[] | { [k: string]: J };

const pad = (n: unknown, w = 2) => String(n).padStart(w, '0');
const frac = (ns: number) => (ns ? `.${pad(ns, 9).replace(/0+$/, '')}` : '');
const offset = (s: number) => (s === 0 ? 'Z' : `${s < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(s) / 3600))}:${pad(Math.floor((Math.abs(s) % 3600) / 60))}`);

/** แปลงค่าจาก relate เป็น JSON ธรรมดา รูปแบบเดียวกับที่เคยแปลงจาก Neo4j (node/relationship ไม่ใช้ internal id) */
function nz(v: any): J {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString();
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(nz);
  const props = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, nz(x)]));
  if (v.kind === 'node') return { _node: [...v.labels].sort().join(':'), ...props(v.properties) };
  if (v.kind === 'relationship') return { _rel: v.type, ...props(v.properties) };
  switch (v.constructor?.name) { // วันเวลา -> สตริง ISO เหมือนที่ Neo4j แสดง
    case 'CypherDate': return `${pad(v.year, 4)}-${pad(v.month)}-${pad(v.day)}`;
    case 'CypherLocalTime': return `${pad(v.hour)}:${pad(v.minute)}:${pad(v.second)}${frac(Number(v.nanosecond))}`;
    case 'CypherTime': return `${pad(v.hour)}:${pad(v.minute)}:${pad(v.second)}${frac(Number(v.nanosecond))}${offset(Number(v.offsetSeconds))}`;
    case 'CypherLocalDateTime': return `${pad(v.year, 4)}-${pad(v.month)}-${pad(v.day)}T${pad(v.hour)}:${pad(v.minute)}:${pad(v.second)}${frac(Number(v.nanosecond))}`;
    case 'CypherDateTime': return `${pad(v.year, 4)}-${pad(v.month)}-${pad(v.day)}T${pad(v.hour)}:${pad(v.minute)}:${pad(v.second)}${frac(Number(v.nanosecond))}${offset(Number(v.offsetSeconds))}`;
    case 'CypherDuration': return `P${v.months}M${v.days}DT${v.seconds}${frac(Number(v.nanos))}S`;
    case 'CypherPoint': return `point(srid=${v.srid}, x=${v.x}, y=${v.y}${v.z !== undefined ? `, z=${v.z}` : ''})`;
  }
  if (typeof v === 'object') return props(v);
  return String(v);
}

const statements = (s: string) => s.split(/;\s*(?:\r?\n|$)/).map((x) => x.trim()).filter(Boolean);

async function main(job: Job) {
  const started = Date.now();
  const db = Database.open(':memory:');
  const conn = db.connect();
  const setup = statements(job.setup);
  for (const s of setup) {
    // Setup ผิด = ปัญหาฝั่งโจทย์/ระบบ ไม่ใช่ความผิดของ query นักศึกษา (รหัสนี้จึงถูกจัดเป็น system -> Needs Review)
    try { conn.query(s); } catch (e: any) { throw Object.assign(new Error(`Setup Cypher failed: ${String(e?.message ?? e).split('\n')[0]}`), { code: 'Grader.SetupFailed' }); }
  }
  if (job.kind === 'ping') { conn.query('RETURN 1 AS ok'); return { ok: true }; }
  if (job.kind === 'setup') {
    const n = conn.query('MATCH (n) RETURN count(n) AS c').rows[0].c, r = conn.query('MATCH ()-[r]->() RETURN count(r) AS c').rows[0].c;
    return { statements: setup.length, nodes: Number(n), relationships: Number(r) };
  }
  const q = job.query ?? '';
  // นักศึกษาส่งได้เฉพาะ query อ่านอย่างเดียว (กัน LOAD CSV อ่านไฟล์/เรียก URL และการแก้กราฟ)
  const params = job.params && Object.keys(job.params).length ? (job.params as any) : undefined;
  const kind = (await conn.classifyAsync(q, params)).queryType;
  if (kind !== 'r') throw Object.assign(new Error('Only read-only queries are allowed here (no CREATE, MERGE, SET, DELETE, LOAD CSV).'), { code: 'Neo.ClientError.Statement.AccessMode' });
  conn.setStatementTimeout(job.timeoutMs);
  const res = await conn.queryAsync(q, params);
  const columns = res.columns.map(String);
  const truncated = res.rows.length > job.maxRows;
  const rows = res.rows.slice(0, job.maxRows).map((row: any) => columns.map((c: string) => nz(row[c])));
  return { columns, rows, truncated, durationMs: Date.now() - started };
}

process.once('message', (job: Job) => {
  const finish = (msg: unknown, code: number) => process.send!(msg, () => process.exit(code));
  // เฝ้าหน่วยความจำ: query หนักอาจกินหลาย GB ก่อนถึง timeout -- เกินเพดานให้จบงานทันที
  setInterval(() => { if (process.memoryUsage.rss() > job.memLimitMb * 1024 * 1024) finish({ ok: false, error: { code: '', message: 'Query used too much memory.' } }, 98); }, 100);
  main(job).then((result) => finish({ ok: true, result }, 0))
    .catch((e: any) => finish({ ok: false, error: { code: String(e?.code ?? ''), message: String(e?.message ?? e).slice(0, 500) } }, 0));
});
