// test เพิ่มเติมของแต่ละข้อ: ข้อหนึ่งมี "test หลัก" (เฉลย/expected ของข้อเอง บนกราฟของ dataset) + test เพิ่มเติมกี่ชุดก็ได้
// แต่ละ test = รันทั้ง query นักศึกษาและเฉลยบนกราฟใหม่ (dataset + Setup เพิ่มเติมของ test) ด้วยพารามิเตอร์ $name ของ test แล้วเทียบกัน
// test ที่ hidden = นักศึกษาเห็นแค่ผ่าน/ไม่ผ่าน (กัน hard-code คำตอบ) ผ่านครบทุก test ถึงได้ Correct
import { z } from 'zod';
import { parseJson } from '../util.js';

export const MAX_TESTS = 10;
export interface TestCase { name: string; hidden: boolean; setup: string; params: Record<string, unknown>; expected: string }
/** ตารางผลลัพธ์ที่เก็บไว้แสดงผล (ตัดแถว/ขนาดให้พอดี) */
export interface ResultTable { columns: string[]; rows: unknown[][]; total: number; truncated: boolean }
export interface TestResult { name: string; hidden: boolean; passed: boolean; message: string; params?: Record<string, unknown>; actual?: ResultTable; expected?: ResultTable }

/** ตัดตารางให้ไม่เกิน maxRows แถว และไม่เกิน maxBytes ไบต์ (ผลที่ใหญ่มากไม่ควรถูกเก็บ/ส่งทั้งก้อน) */
export function toTable(rs: { columns: string[]; rows: unknown[][] }, maxRows = 20, maxBytes = 6000): ResultTable {
  let rows = rs.rows.slice(0, maxRows);
  while (rows.length > 1 && JSON.stringify(rows).length > maxBytes) rows = rows.slice(0, Math.ceil(rows.length / 2));
  return { columns: rs.columns, rows, total: rs.rows.length, truncated: rows.length < rs.rows.length };
}

const paramsSchema = z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Parameter names can only use letters, numbers and _'), z.any());
export const ParamsSchema = paramsSchema;
export const parseParams = (raw: string | null | undefined): Record<string, unknown> => { const r = paramsSchema.safeParse(parseJson(raw ?? '', {})); return r.success ? r.data : {}; };
export const stringifyParams = (p: Record<string, unknown>) => (Object.keys(p).length ? JSON.stringify(p) : '');
export const TestCaseSchema = z.object({
  name: z.string().trim().max(80).default(''),
  hidden: z.boolean().default(false),
  setup: z.string().max(20_000).default(''),
  params: paramsSchema.default({}),
  expected: z.string().max(200_000).default('').refine((s) => !s.trim() || Array.isArray(parseJson(s, null)), 'Expected output must be a JSON array of row objects'),
});
export const TestsSchema = z.array(TestCaseSchema).max(MAX_TESTS);

/** อ่านจาก column questions.tests (ผิดรูปแบบ = ไม่มี test เพิ่ม) */
export function parseTests(raw: string | null | undefined): TestCase[] {
  const r = TestsSchema.safeParse(parseJson(raw ?? '', []));
  return r.success ? r.data : [];
}
export const stringifyTests = (t: TestCase[]) => (t.length ? JSON.stringify(t) : '');

/** setup ของ dataset ต่อด้วย setup เพิ่มเติมของ test */
export const joinSetup = (dataset: string, extra: string) => (extra.trim() ? `${dataset.trim()}${dataset.trim() ? ';\n' : ''}${extra.trim()}` : dataset);

export const testLabel = (t: TestCase, i: number) => t.name.trim() || (t.hidden ? `Hidden test ${i}` : `Test ${i + 1}`);
