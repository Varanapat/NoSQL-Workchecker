import neo4j, { type Driver } from 'neo4j-driver';
import { config } from './config.js';
import type { Json, ResultSet } from './grader/compare.js';

// อยู่ระหว่างการใช้งานจริงควรให้ NEO4J_USER เป็น user ที่อ่านได้อย่างเดียว
let reader: Driver | null = null;
let admin: Driver | null = null;
const opts = { connectionTimeout: 5000, maxTransactionRetryTime: 0 };
const readerDriver = () => (reader ??= neo4j.driver(config.neo4j.uri, neo4j.auth.basic(config.neo4j.user, config.neo4j.password), opts));
const adminDriver = () => (admin ??= neo4j.driver(config.neo4j.uri, neo4j.auth.basic(config.neo4j.adminUser, config.neo4j.adminPassword), opts));

export async function pingNeo4j(): Promise<boolean> {
  try { await readerDriver().getServerInfo(); return true; } catch { return false; }
}

/** แปลงค่าจาก Neo4j เป็น JSON ธรรมดา (ไม่ใช้ internal id เป็นตัวตัดสิน) */
export function normalize(v: unknown): Json {
  if (v === null || v === undefined) return null;
  if (neo4j.isInt(v)) return v.inSafeRange() ? v.toNumber() : v.toString();
  if (typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean') return v;
  if (Array.isArray(v)) return v.map(normalize);
  if (neo4j.isNode(v)) return { _node: [...v.labels].sort().join(':'), ...props(v.properties) };
  if (neo4j.isRelationship(v)) return { _rel: v.type, ...props(v.properties) };
  if (neo4j.isPath(v)) return { _path: v.segments.map((s) => [normalize(s.start), normalize(s.relationship), normalize(s.end)]) };
  if (typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return props(v as Record<string, unknown>);
  return String(v); // วันที่/เวลา/point
}
const props = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k, normalize(x)]));

export interface QueryRun extends ResultSet { truncated: boolean; durationMs: number }

/** รัน Cypher แบบ read-only (transaction โหมด READ + timeout + จำกัดจำนวนแถว) แล้ว rollback เสมอ */
export async function runReadQuery(cypher: string, database?: string): Promise<QueryRun> {
  const session = readerDriver().session({ database: database || config.neo4j.database, defaultAccessMode: neo4j.session.READ });
  const started = Date.now();
  const tx = session.beginTransaction({ timeout: config.grading.timeoutMs });
  try {
    const result = tx.run(cypher);
    const rows: Json[][] = [];
    const columns = (await result.keys()).map(String);
    let truncated = false;
    for await (const rec of result) {
      if (rows.length >= config.grading.maxRows) { truncated = true; break; }
      rows.push(rec.keys.map((k) => normalize(rec.get(k))));
    }
    return { columns, rows, truncated, durationMs: Date.now() - started };
  } finally {
    await tx.rollback().catch(() => {});
    await session.close();
  }
}

/** โหลด dataset (สคริปต์ Cypher หลายคำสั่ง คั่นด้วย ; ท้ายบรรทัด) -- ใช้โดย TA เท่านั้น */
export async function runSetupScript(script: string, database: string | undefined, reset: boolean) {
  const session = adminDriver().session({ database: database || config.neo4j.database });
  try {
    if (reset) await session.run('MATCH (n) DETACH DELETE n');
    const statements = script.split(/;\s*(?:\r?\n|$)/).map((s) => s.trim()).filter(Boolean);
    for (const s of statements) await session.run(s);
    const n = await session.run('MATCH (n) RETURN count(n) AS c');
    const r = await session.run('MATCH ()-[r]->() RETURN count(r) AS c');
    return { statements: statements.length, nodes: Number(normalize(n.records[0].get('c'))), relationships: Number(normalize(r.records[0].get('c'))) };
  } finally { await session.close(); }
}
