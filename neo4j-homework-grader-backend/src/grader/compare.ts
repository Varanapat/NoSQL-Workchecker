// เปรียบเทียบผลลัพธ์ (pure functions -- ไม่ติด Neo4j จึงเทสต์ง่าย) ตามหัวข้อ 6.2 ของ System.md
export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export interface ResultSet { columns: string[]; rows: Json[][] }
export interface CompareOptions {
  orderMatters: boolean;       // true เมื่อโจทย์กำหนด ORDER BY
  columnOrderMatters: boolean; // ชื่อ column ต้องตรงเสมอ; ลำดับ column ตรวจเมื่อเปิดตัวเลือกนี้
  tolerance: number;           // ความคลาดเคลื่อนของจำนวนทศนิยม
  ignoreColumnNames?: boolean; // true = เทียบ column ตามตำแหน่ง ไม่สนชื่อ (ต้องมีจำนวน column เท่ากัน)
}
export interface CompareOutcome { match: boolean; reasons: string[] }

export const defaultOptions: CompareOptions = { orderMatters: false, columnOrderMatters: true, tolerance: 1e-6 };

/** แปลง expected ที่ TA เก็บเป็น JSON array of objects ให้เป็น ResultSet */
export function resultFromObjects(objs: Record<string, Json>[], columns?: string[]): ResultSet {
  const cols = columns ?? (objs[0] ? Object.keys(objs[0]) : []);
  return { columns: cols, rows: objs.map((o) => cols.map((c) => (c in o ? o[c] : null))) };
}
export function resultToObjects(r: ResultSet): Record<string, Json>[] {
  return r.rows.map((row) => Object.fromEntries(r.columns.map((c, i) => [c, row[i]])));
}

export function canon(v: Json): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(6);
  if (Array.isArray(v)) return `[${v.map(canon).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}`;
  }
  return JSON.stringify(v); // null, boolean, string (string "1" จึงไม่เท่ากับ number 1)
}

function approxEqual(a: Json, b: Json, tol: number): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => approxEqual(x, b[i], tol));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a), kb = Object.keys(b);
    return ka.length === kb.length && ka.every((k) => k in b && approxEqual(a[k], b[k], tol));
  }
  return a === b; // null กับค่าอื่น/property ที่ไม่มี ถือว่าต่างกัน
}

const sortRows = (rows: Json[][]) => rows.map((r) => [canon(r), r] as const).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)).map(([, r]) => r);

export function compareResults(expected: ResultSet, actual: ResultSet, opts: CompareOptions = defaultOptions): CompareOutcome {
  const reasons: string[] = [];
  if (opts.ignoreColumnNames) {
    if (expected.columns.length !== actual.columns.length) return { match: false, reasons: [`Expected ${expected.columns.length} column(s), got ${actual.columns.length}`] };
    actual = { ...actual, columns: expected.columns }; // ใช้ชื่อตาม expected แล้วเทียบตามตำแหน่ง
  }
  const missing = expected.columns.filter((c) => !actual.columns.includes(c));
  const extra = actual.columns.filter((c) => !expected.columns.includes(c));
  if (missing.length) reasons.push(`Missing columns: ${missing.join(', ')}`);
  if (extra.length) reasons.push(`Unexpected columns: ${extra.join(', ')}`);
  if (missing.length || extra.length) return { match: false, reasons };
  if (opts.columnOrderMatters && expected.columns.some((c, i) => c !== actual.columns[i])) reasons.push('Column order differs');

  // จัดคอลัมน์ของผลนักศึกษาให้เรียงตาม expected ก่อนเทียบแถว
  const idx = expected.columns.map((c) => actual.columns.indexOf(c));
  let a = actual.rows.map((r) => idx.map((i) => r[i]));
  let e = expected.rows;
  if (e.length !== a.length) {
    reasons.push(`Row count differs: expected ${e.length}, got ${a.length}`);
  } else {
    if (!opts.orderMatters) { a = sortRows(a); e = sortRows(e); }
    const bad = e.findIndex((row, i) => !approxEqual(row, a[i], opts.tolerance));
    if (bad >= 0) reasons.push(opts.orderMatters ? `Row ${bad + 1} differs (row order matters)` : 'Row values differ');
  }
  return { match: reasons.length === 0, reasons };
}
