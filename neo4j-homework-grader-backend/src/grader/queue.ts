// คิวตรวจในหน่วยความจำ จำกัดจำนวนที่รันพร้อมกัน (พอสำหรับ ~30 คน) -- ถ้าต้องขยาย ค่อยเปลี่ยนเป็น job queue จริง
import { config } from '../config.js';
import { all } from '../db.js';
import { gradeSubmission } from './grade.js';

const waiting: string[] = [];
let running = 0;

function pump() {
  while (running < config.grading.concurrency && waiting.length) {
    const id = waiting.shift()!;
    running++;
    gradeSubmission(id)
      .catch((e) => console.error('grading failed', id, e))
      .finally(() => { running--; pump(); });
  }
}
export function enqueue(id: string) { waiting.push(id); pump(); }

/** เริ่มระบบใหม่ → ตรวจ submission ที่ค้างสถานะ Pending ต่อ */
export function requeuePending() {
  for (const r of all("select id from submissions where auto_grade = 'Pending' order by submitted_at")) enqueue(r.id);
}
