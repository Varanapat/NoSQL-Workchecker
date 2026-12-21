// ตัวรัน Cypher สำหรับตรวจงาน: relate (embedded Cypher engine, https://relatedb.ai) ไม่ต้องมีฐานข้อมูลหรือเซิร์ฟเวอร์แยก
// ทุกครั้งที่รัน = สร้างกราฟใหม่ในหน่วยความจำจาก Setup Cypher ของ dataset (ใช้ ~30 ms) -> query ของนักศึกษาแก้ข้อมูลของคนอื่นไม่ได้
// รันในโปรเซสลูกที่ถูกตัดเมื่อเกินเวลา/หน่วยความจำ (ดู engine-worker.ts)
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { config } from './config.js';
import type { Json, ResultSet } from './grader/compare.js';
import type { Job } from './engine-worker.js';

export interface QueryRun extends ResultSet { truncated: boolean; durationMs: number }
export class EngineError extends Error {
  constructor(message: string, public code = '') { super(message); }
}

const workerFile = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './engine-worker.ts' : './engine-worker.js', import.meta.url));

function runJob<T>(job: Omit<Job, 'timeoutMs' | 'maxRows' | 'memLimitMb'>, timeoutMs = config.grading.timeoutMs): Promise<T> {
  return new Promise((resolve, reject) => {
    const full: Job = { ...job, timeoutMs, maxRows: config.grading.maxRows, memLimitMb: config.grading.memoryLimitMb };
    const child = fork(workerFile, [], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
    let done = false;
    const end = (fn: () => void) => { if (done) return; done = true; clearTimeout(hard); child.kill('SIGKILL'); fn(); };
    // กันค้าง: engine มี timeout ของตัวเอง แต่ถ้าไม่ตอบเกินนี้ให้ฆ่าโปรเซส
    const hard = setTimeout(() => end(() => reject(new EngineError('Query timed out and was stopped.'))), timeoutMs + 5000);
    child.once('message', (m: any) => end(() => (m.ok ? resolve(m.result as T) : reject(new EngineError(m.error.message, m.error.code)))));
    child.once('error', (e) => end(() => reject(new EngineError(`Engine failed to start: ${e.message}`))));
    child.once('exit', (code) => end(() => reject(new EngineError(`Engine stopped unexpectedly (exit ${code}).`))));
    child.send(full);
  });
}

/** รัน query อ่านอย่างเดียวบนกราฟที่สร้างจาก setupCypher */
export function runReadQuery(cypher: string, setupCypher = '', params: Record<string, unknown> = {}): Promise<QueryRun> {
  return runJob<QueryRun>({ kind: 'run', setup: setupCypher, query: cypher, params });
}

/** ลองโหลด Setup Cypher ในกราฟใหม่ เพื่อตรวจว่าใช้ได้ และนับ node/relationship */
export function runSetupScript(script: string) {
  return runJob<{ statements: number; nodes: number; relationships: number }>({ kind: 'setup', setup: script }, 30_000);
}

export async function pingEngine(): Promise<boolean> {
  try { await runJob({ kind: 'ping', setup: '' }, 5_000); return true; } catch { return false; }
}
export type { Json };
