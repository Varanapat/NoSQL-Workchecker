// ตัวรัน Cypher บน relate (WebAssembly) ใช้ได้ทั้งใน Web Worker ของเบราว์เซอร์และใน Node (ตอน export)
// ทุกครั้งที่รัน = สร้างกราฟใหม่ในหน่วยความจำจาก Setup Cypher แล้วรันเฉพาะ query อ่านอย่างเดียว (เหมือนระบบตรวจหลัก)
import type { Json } from '../../../neo4j-homework-grader-backend/src/grader/compare';

export interface RunJob { setup: string; query: string; params?: Record<string, unknown>; timeoutMs: number; maxRows: number }
export interface QueryRun { columns: string[]; rows: Json[][]; truncated: boolean; durationMs: number }
export class EngineError extends Error {
  code: string;
  constructor(message: string, code = '') { super(message); this.code = code; }
}
interface Db { execute(q: string, params?: string | null): string; classify(q: string, params?: string | null): string; setStatementTimeout(ms?: number | null): void; free(): void }
export type DbCtor = new () => Db;
type Parse = (text: string) => any;

const statements = (s: string) => s.split(/;\s*(?:\r?\n|$)/).map((x) => x.trim()).filter(Boolean);

/** แปลงค่าจาก relate เป็น JSON ธรรมดา รูปแบบเดียวกับที่ระบบตรวจหลักใช้ (node/relationship ไม่ใช้ internal id) */
export function normalize(v: any): Json {
  if (v === null || v === undefined) return null;
  if (typeof v === 'bigint') return Number.isSafeInteger(Number(v)) ? Number(v) : v.toString();
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(normalize);
  const props = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o ?? {}).map(([k, x]) => [k, normalize(x)]));
  if (v.kind === 'node') return { _node: [...(v.labels ?? [])].sort().join(':'), ...props(v.properties) };
  if (v.kind === 'relationship') return { _rel: v.type, ...props(v.properties) };
  if (typeof v === 'object') return props(v);
  return String(v);
}

const firstLine = (s: unknown) => String(s ?? '').split('\n')[0];

export function runJob(Db: DbCtor, parse: Parse, job: RunJob): QueryRun {
  const started = Date.now();
  const db = new Db();
  try {
    for (const s of statements(job.setup)) {
      // Setup ผิด = ปัญหาฝั่งโจทย์ ไม่ใช่ความผิดของนักศึกษา
      let env: any;
      try { env = parse(db.execute(s, null)); } catch (e: any) { throw new EngineError(`Setup Cypher failed: ${firstLine(e?.message ?? e)}`, 'Grader.SetupFailed'); }
      if (env.error) throw new EngineError(`Setup Cypher failed: ${firstLine(env.error)}`, 'Grader.SetupFailed');
    }
    const params = job.params && Object.keys(job.params).length ? JSON.stringify(job.params) : null;
    const cls = parse(db.classify(job.query, params));
    if (cls.error) throw new EngineError(String(cls.error).slice(0, 500), 'Neo.ClientError.Statement.SyntaxError');
    if (cls.queryType !== 'r') throw new EngineError('Only read-only queries are allowed here (no CREATE, MERGE, SET, DELETE, LOAD CSV).', 'Neo.ClientError.Statement.AccessMode');
    db.setStatementTimeout(job.timeoutMs);
    const env = parse(db.execute(job.query, params));
    if (env.error) {
      const timedOut = /timed out/i.test(String(env.error));
      throw new EngineError(timedOut ? 'Query took too long to run.' : String(env.error).slice(0, 500), timedOut ? 'Neo.TransientError.Transaction.TransactionTimedOut' : 'Neo.ClientError.Statement.SemanticError');
    }
    const columns: string[] = (env.columns ?? []).map(String);
    const truncated = env.rows.length > job.maxRows;
    const rows = env.rows.slice(0, job.maxRows).map((row: any) => columns.map((c) => normalize(row[c])));
    return { columns, rows, truncated, durationMs: Date.now() - started };
  } finally { try { db.free(); } catch { /* ignore */ } }
}
