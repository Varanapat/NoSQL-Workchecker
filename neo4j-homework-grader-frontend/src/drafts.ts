// เก็บร่างฟอร์มที่ยังไม่ได้บันทึกไว้ใน localStorage ของเครื่องนี้ (เช่น หน้าต่างสร้าง/แก้การบ้าน)
// ปิดหน้าต่างหรือรีเฟรชโดยไม่ตั้งใจแล้วเปิดฟอร์มเดิมอีกครั้ง จะได้ค่าที่กรอกค้างไว้กลับมา; บันทึกสำเร็จแล้วเรียก clear() เพื่อลบร่าง
import { useEffect, useState } from 'react';

const PREFIX = 'graphwork-ta-draft:';

export function useDraft<T extends object>(key: string, initial: T) {
  const [state, setState] = useState<{ v: T; restored: boolean }>(() => {
    try {
      const raw = localStorage.getItem(PREFIX + key);
      if (raw) return { v: { ...initial, ...JSON.parse(raw) }, restored: true };
    } catch { /* ร่างเสียหาย: ใช้ค่าเริ่มต้น */ }
    return { v: initial, restored: false };
  });
  useEffect(() => {
    try {
      if (JSON.stringify(state.v) !== JSON.stringify(initial)) localStorage.setItem(PREFIX + key, JSON.stringify(state.v));
      else localStorage.removeItem(PREFIX + key);
    } catch { /* เต็ม/ปิดใช้งาน localStorage: ข้าม */ }
  }, [state.v]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (patch: Partial<T>) => setState(s => ({ ...s, v: { ...s.v, ...patch } }));
  const clear = () => { try { localStorage.removeItem(PREFIX + key); } catch { /* ignore */ } };
  const discard = () => { clear(); setState({ v: initial, restored: false }); };
  return { values: state.v, set, restored: state.restored, clear, discard };
}
