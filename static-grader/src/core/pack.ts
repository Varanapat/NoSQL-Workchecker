// รูปแบบ "ชุดโจทย์" (pack) ที่ export จากระบบตรวจหลัก แล้วเอาขึ้น GitHub Pages
// ไม่มี reference query และไม่มีเฉลยเป็นแถวข้อมูล (ยกเว้นข้อที่ TA เปิด "Show expected output") มีแค่ลายนิ้วมือ (hash) ของผลลัพธ์ที่ถูกต้อง
import type { Json } from '../../../neo4j-homework-grader-backend/src/grader/compare';

export interface Expect {
  columns: string[];
  rowCount: number;
  hash: string;     // sha-256 ของ (ผลลัพธ์ที่ถูกต้อง) รูปแบบมาตรฐาน ดู fingerprint.ts
  rows?: Json[][];  // มีเฉพาะ test ที่ไม่ซ่อนของข้อที่เปิด showExpected
  keyHash?: string; // (เฉพาะข้อที่มี orderKeys) hash ของลำดับค่าในคอลัมน์ที่ใช้เรียง
}
export interface PackTest { name: string; hidden: boolean; setup: string; params: Record<string, unknown>; expect: Expect }
export interface PackQuestion {
  id: string; title: string; description: string; points: number; datasetId: string;
  operators: string;       // คำสั่งที่โจทย์บังคับใช้ (ไม่ใช้ = ผลตรงแต่ขอให้ TA ดู)
  forbidden: string;       // คำสั่งที่ห้ามใช้
  ignoreColumnNames: boolean; orderMatters: boolean; showExpected: boolean;
  orderKeys?: number[];      // (ถ้า orderMatters) ลำดับต้องถูกเฉพาะตามคอลัมน์เหล่านี้ (เลข 0 เริ่มที่คอลัมน์แรก) แถวที่ค่าเท่ากันสลับที่กันได้
  unorderedLists?: boolean;  // true = เทียบค่า list ในช่องโดยไม่สนลำดับสมาชิก (เช่น collect() ที่ลำดับขึ้นกับรูปแบบ pattern)
  yearly?: { columns: number[]; builtYear: number }; // เฉลยขึ้นกับปีปัจจุบัน: คอลัมน์ (เริ่มที่ 0) ที่ต้องบวกจำนวนปีที่ผ่านไปตั้งแต่สร้างชุดโจทย์
  tests: PackTest[];       // [0] = test หลัก ตามด้วย test เพิ่มเติม
}
export interface PackDataset { id: string; name: string; description: string; graphType: string; setup: string }
export interface Pack {
  version: 1; exportedAt: string; engine: string;
  assignment: { id: string; title: string; description: string; instructions: string; opens: string; deadline: string; status: string };
  datasets: PackDataset[]; questions: PackQuestion[];
}
export interface PackIndexItem { id: string; title: string; description: string; questions: number; deadline: string; status: string; file: string; source?: 'labs' }
export interface PackIndex { generatedAt: string; packs: PackIndexItem[] }
