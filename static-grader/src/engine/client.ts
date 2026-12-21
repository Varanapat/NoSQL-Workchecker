// ฝั่งหน้าเว็บ: คุยกับ Web Worker ที่รัน relate; ถ้างานเกินเวลาจะฆ่า worker แล้วสร้างใหม่ (query วนไม่รู้จบจึงไม่ทำให้หน้าเว็บค้าง)
import EngineWorker from './engine.worker?worker';
import { EngineError, type QueryRun, type RunJob } from '../core/runner';

export type EngineState = 'loading' | 'ready' | 'error';
const TIMEOUT_MS = 10_000, MAX_ROWS = 1000;

let worker: Worker | null = null;
let state: EngineState = 'loading';
let seq = 0;
const pending = new Map<number, { resolve: (r: QueryRun) => void; reject: (e: Error) => void; timer: number }>();
const listeners = new Set<(s: EngineState) => void>();
const setState = (s: EngineState) => { state = s; listeners.forEach((f) => f(s)); };

function spawn(): Worker {
  const w = new EngineWorker();
  w.onmessage = (e: MessageEvent<any>) => {
    const m = e.data;
    if (m.type === 'ready') { setState('ready'); return; }
    const p = pending.get(m.id);
    if (!p) return;
    pending.delete(m.id); clearTimeout(p.timer);
    if (m.ok) p.resolve(m.result); else p.reject(new EngineError(m.error.message, m.error.code));
  };
  w.onerror = () => { setState('error'); };
  return w;
}

export function onEngineState(f: (s: EngineState) => void): () => void { listeners.add(f); f(state); return () => { listeners.delete(f); }; }
export function startEngine() { if (!worker) worker = spawn(); }

export function runQuery(job: Pick<RunJob, 'setup' | 'query' | 'params'>): Promise<QueryRun> {
  startEngine();
  return new Promise((resolve, reject) => {
    const id = ++seq;
    // engine มี timeout ของตัวเอง; ถ้าไม่ตอบเกินนี้ให้ฆ่า worker ทิ้ง
    const timer = window.setTimeout(() => {
      pending.delete(id);
      worker?.terminate(); worker = null; setState('loading'); startEngine();
      reject(new EngineError('Query took too long to run and was stopped.', 'Neo.TransientError.Transaction.TransactionTimedOut'));
    }, TIMEOUT_MS + 4000);
    pending.set(id, { resolve, reject, timer });
    worker!.postMessage({ id, job: { ...job, timeoutMs: TIMEOUT_MS, maxRows: MAX_ROWS } });
  });
}
