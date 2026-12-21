// เทียบผลลัพธ์กับ "ลายนิ้วมือ" ของคำตอบที่ถูก โดยไม่ต้องส่งเฉลยไปให้เบราว์เซอร์
// รูปแบบมาตรฐานเดียวกับ compare.ts (ปัดทศนิยม 6 ตำแหน่ง, เรียงแถวถ้าลำดับไม่มีผล) แล้ว hash ด้วย sha-256
import { canon, compareResults, type CompareOutcome, type Json, type ResultSet } from '../../../neo4j-homework-grader-backend/src/grader/compare';
import type { Expect } from './pack';

export interface FingerprintOptions { orderMatters: boolean; ignoreColumnNames?: boolean; tolerance?: number; orderKeys?: number[]; unorderedLists?: boolean }

/** เรียงสมาชิกของ list ในแต่ละช่อง (ใช้กับข้อที่ลำดับใน list ไม่สำคัญ) */
export const normLists = (rows: Json[][]): Json[][] => rows.map((r) => r.map((c) => (Array.isArray(c) ? [...c].sort((x, y) => { const a = canon(x), b = canon(y); return a < b ? -1 : a > b ? 1 : 0; }) : c)));
const keySeq = (rows: Json[][], keys: number[]) => rows.map((r) => canon(keys.map((k) => r[k] ?? null))).join('\n');

async function sha256(text: string): Promise<string> {
  const d = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** ข้อความมาตรฐานของแถว: ถ้าลำดับไม่มีผล แถวจะถูกเรียงก่อน */
export function rowsDigestInput(rows: Json[][], orderMatters: boolean): string {
  const cs = rows.map((r) => canon(r));
  if (!orderMatters) cs.sort();
  return cs.join('\n');
}
export const fingerprintOf = (rs: ResultSet, orderMatters: boolean) => sha256(rowsDigestInput(rs.rows, orderMatters));

/** สร้างข้อมูลคำตอบที่ถูก (ใช้ตอน export) */
export async function makeExpect(rs: ResultSet, orderMatters: boolean, withRows: boolean, extra: { orderKeys?: number[]; unorderedLists?: boolean } = {}): Promise<Expect> {
  const rows = extra.unorderedLists ? normLists(rs.rows) : rs.rows;
  const keys = orderMatters && extra.orderKeys?.length ? extra.orderKeys : undefined;
  return {
    columns: rs.columns, rowCount: rs.rows.length, hash: await sha256(rowsDigestInput(rows, orderMatters && !keys)),
    ...(keys ? { keyHash: await sha256(keySeq(rs.rows, keys)) } : {}), ...(withRows ? { rows: rs.rows } : {}),
  };
}

/** เทียบผลของนักศึกษากับ Expect; ข้อความเหตุผลตรงกับ compareResults ของระบบหลัก */
export async function compareToExpect(expect: Expect, actual: ResultSet, opts: FingerprintOptions & { tolerance?: number }): Promise<CompareOutcome> {
  const raw = actual;
  if (opts.unorderedLists) { expect = { ...expect, ...(expect.rows ? { rows: normLists(expect.rows) } : {}) }; actual = { ...actual, rows: normLists(actual.rows) }; }
  // เรียงตามคอลัมน์ที่กำหนด: เทียบแบบไม่สนลำดับก่อน แล้วค่อยเช็กว่าลำดับของคอลัมน์ที่ใช้เรียงถูกต้อง (แถวที่ค่าเท่ากันสลับกันได้)
  if (opts.orderMatters && opts.orderKeys?.length && expect.keyHash) {
    const base = await compareToExpect(expect, raw, { ...opts, orderMatters: false, orderKeys: undefined });
    if (!base.match) return base;
    const cols = opts.ignoreColumnNames ? expect.columns : actual.columns;
    const idx = expect.columns.map((c) => cols.indexOf(c));
    const ordered = actual.rows.map((r) => idx.map((i) => r[i]));
    return (await sha256(keySeq(ordered, opts.orderKeys))) === expect.keyHash ? { match: true, reasons: [] } : { match: false, reasons: ['Row order differs (row order matters)'] };
  }
  if (expect.rows) return compareResults({ columns: expect.columns, rows: expect.rows }, actual, { orderMatters: opts.orderMatters, columnOrderMatters: true, tolerance: opts.tolerance ?? 1e-6, ignoreColumnNames: opts.ignoreColumnNames });
  const reasons: string[] = [];
  if (opts.ignoreColumnNames) {
    if (expect.columns.length !== actual.columns.length) return { match: false, reasons: [`Expected ${expect.columns.length} column(s), got ${actual.columns.length}`] };
    actual = { ...actual, columns: expect.columns };
  }
  const missing = expect.columns.filter((c) => !actual.columns.includes(c));
  const extra = actual.columns.filter((c) => !expect.columns.includes(c));
  if (missing.length) reasons.push(`Missing columns: ${missing.join(', ')}`);
  if (extra.length) reasons.push(`Unexpected columns: ${extra.join(', ')}`);
  if (missing.length || extra.length) return { match: false, reasons };
  if (expect.columns.some((c, i) => c !== actual.columns[i])) reasons.push('Column order differs');
  const idx = expect.columns.map((c) => actual.columns.indexOf(c));
  const rows = actual.rows.map((r) => idx.map((i) => r[i]));
  if (rows.length !== expect.rowCount) reasons.push(`Row count differs: expected ${expect.rowCount}, got ${rows.length}`);
  else if ((await sha256(rowsDigestInput(rows, opts.orderMatters))) !== expect.hash) reasons.push(opts.orderMatters ? 'Rows differ (row order matters)' : 'Row values differ');
  return { match: reasons.length === 0, reasons };
}
