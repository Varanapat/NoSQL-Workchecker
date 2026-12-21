// สิ่งที่จำไว้ในเบราว์เซอร์ของนักศึกษาเท่านั้น (ไม่ส่งไปที่ไหน): ร่างคำตอบ และผลตรวจล่าสุดของแต่ละข้อ
import { useEffect, useState } from 'react';

export interface Saved { grade: 'Correct' | 'Incorrect' | 'Needs Review'; at: string }
interface State { drafts: Record<string, string>; results: Record<string, Saved> }
const KEY = 'graphwork-static-v1';
const read = (): State => { try { return { drafts: {}, results: {}, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { return { drafts: {}, results: {} }; } };

export function useStore() {
  const [s, setS] = useState<State>(read);
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* เต็ม/ปิดไว้ ก็ข้าม */ } }, [s]);
  return {
    draft: (k: string) => s.drafts[k] ?? '',
    setDraft: (k: string, v: string) => setS(p => ({ ...p, drafts: { ...p.drafts, [k]: v } })),
    result: (k: string) => s.results[k],
    setResult: (k: string, r: Saved) => setS(p => ({ ...p, results: { ...p.results, [k]: r } })),
    clear: () => setS({ drafts: {}, results: {} }),
  };
}
