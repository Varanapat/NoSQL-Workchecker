// Web Worker: โหลด relate (WebAssembly) แล้วรันงานทีละชิ้น -- ถ้าค้างเกินเวลา ฝั่งหลักจะ terminate worker นี้แล้วสร้างใหม่
import init, { RelateDb } from '@relate/relate-wasm';
import { parseEnvelope } from '@relate/relate-wasm/envelope.js';
import wasmUrl from '@relate/relate-wasm/relate_bg.wasm?url';
import { EngineError, runJob, type DbCtor, type RunJob } from '../core/runner';

const ready = init({ module_or_path: wasmUrl }).then(() => self.postMessage({ type: 'ready' }));

self.onmessage = async (e: MessageEvent<{ id: number; job: RunJob }>) => {
  const { id, job } = e.data;
  try {
    await ready;
    const result = runJob(RelateDb as unknown as DbCtor, (t) => parseEnvelope(t), job);
    self.postMessage({ type: 'done', id, ok: true, result });
  } catch (err: any) {
    self.postMessage({ type: 'done', id, ok: false, error: { message: String(err?.message ?? err).slice(0, 500), code: err instanceof EngineError ? err.code : '' } });
  }
};
