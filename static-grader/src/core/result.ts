// รูปแบบผลตรวจที่ UI แสดง (ตรงกับ TestResult/ResultTable ของระบบหลัก เพื่อใช้ TestList หน้าตาเดียวกัน)
export interface ResultTable { columns: string[]; rows: unknown[][]; total: number; truncated: boolean }
export interface TestResult { name: string; hidden: boolean; passed: boolean; message: string; params?: Record<string, unknown>; actual?: ResultTable; expected?: ResultTable }
export type Grade = 'Correct' | 'Incorrect' | 'Needs Review';
export interface Outcome { grade: Grade; score: number; feedback: string; error?: string; tests: TestResult[] }

/** ตัดตารางให้ไม่เกิน maxRows แถว และไม่เกิน maxBytes ไบต์ */
export function toTable(rs: { columns: string[]; rows: unknown[][] }, total = rs.rows.length, maxRows = 10, maxBytes = 3000): ResultTable {
  let rows = rs.rows.slice(0, maxRows);
  while (rows.length > 1 && JSON.stringify(rows).length > maxBytes) rows = rows.slice(0, Math.ceil(rows.length / 2));
  return { columns: rs.columns, rows, total, truncated: rows.length < total };
}
