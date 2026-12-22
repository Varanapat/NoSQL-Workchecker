// สิ่งที่จำไว้ในเบราว์เซอร์ของนักศึกษาเท่านั้น (ไม่ส่งไปที่ไหน): ร่างคำตอบ และผลตรวจล่าสุดของแต่ละข้อ
import { useEffect, useState } from 'react';

export interface Saved { grade: 'Correct' | 'Incorrect' | 'Needs Review'; at: string }
interface State { drafts: Record<string, string>; results: Record<string, Saved>; v?: number }
const KEY = 'graphwork-static-v1';
// Exercise 8 เพิ่มข้อ 1-2 ด้านหน้า: ย้ายร่างคำตอบ/ผลตรวจที่จำไว้ของ Q1-Q6 เดิมไปเป็น Q3-Q8 (ทำครั้งเดียว)
export function migrate<T extends { drafts: Record<string, unknown>; results: Record<string, unknown>; v?: number }>(s: T): T {
  if (s.v === 2) return s;
  const move = <V,>(o: Record<string, V>) => Object.fromEntries(Object.entries(o).map(([k, x]) => [k.replace(/^EX-08\/Q([1-6])$/, (_, n) => `EX-08/Q${Number(n) + 2}`), x]));
  return { ...s, drafts: move(s.drafts), results: move(s.results), v: 2 };
}
const read = (): State => { try { return migrate({ drafts: {}, results: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') }); } catch { return { drafts: {}, results: {}, v: 2 }; } };

export function useStore() {
  const [s, setS] = useState<State>(read);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* เต็ม/ปิดไว้ ก็ข้าม */ } }, [s]);
  return {
    draft: (k: string) => s.drafts[k] ?? '',
    setDraft: (k: string, v: string) => setS(p => ({ ...p, drafts: { ...p.drafts, [k]: v } })),
    result: (k: string) => s.results[k],
    setResult: (k: string, r: Saved) => setS(p => ({ ...p, results: { ...p.results, [k]: r } })),
    clear: () => setS({ drafts: {}, results: {}, v: 2 }),
  };
}
