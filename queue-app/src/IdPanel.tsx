// นักศึกษาพิมพ์รหัสนักศึกษา รายการด้านล่างกรองตามที่พิมพ์ (กดเลือกได้) -> ยืนยันชื่อ -> เรียก TA
// รหัสที่ไม่มีในรายการ (นักศึกษาใหม่ที่ชีทยังไม่อัปเดต) พิมพ์แล้วกดต่อได้เลย
import { useEffect, useState } from 'react';
import { ApiError, api, errorMessage, getClassCode, setClassCode } from './api';
import { Button } from './components';
import type { RoomId } from './Queue';

/** ref: นักศึกษาที่อยู่ในชีท / manual: รหัสที่กรอกเอง (ยังไม่อยู่ในชีท) */
export interface Person { name: string; ref?: string; id?: string; manual?: boolean }
interface Option { ref: string; id: string }
const ID_KEY = 'student-id';
const SHOW = 6;   // แสดงรายการที่ตรงสูงสุดกี่รายการ (พิมพ์เพิ่มเพื่อให้เหลือน้อยลง)
export const whoBody = (p: Person) => (p.manual ? { id: p.id } : { ref: p.ref });   // ส่งให้เซิร์ฟเวอร์

export function IdPanel({ seatLabel, room, roomName, needsCode, action, busyLabel, onConfirm, onClose }: {
  seatLabel: string; room: RoomId; roomName: string; needsCode: boolean;
  action: string; busyLabel: string;
  onConfirm: (p: Person) => Promise<void>; onClose: () => void;
}) {
  const [options, setOptions] = useState<Option[] | null>(null);
  const [text, setText] = useState(() => localStorage.getItem(ID_KEY) || '');
  const [used, setUsed] = useState('');
  const [person, setPerson] = useState<Person | null>(null);
  const [code, setCode] = useState(getClassCode());
  const [askCode, setAskCode] = useState(needsCode && !getClassCode());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const needCodeAgain = (e: unknown) => { if (e instanceof ApiError && e.extra.needCode) { setClassCode(''); setAskCode(true); return true; } return false; };

  const load = async () => {
    setErr('');
    try { setOptions((await api.get<{ people: Option[] }>(`/roster?room=${room}`)).people); }
    catch (e) { if (!needCodeAgain(e)) setErr(errorMessage(e)); }
  };
  useEffect(() => { if (!askCode) void load(); }, [askCode, room]);   // eslint-disable-line react-hooks/exhaustive-deps

  const q = text.trim().toLowerCase();
  const matches = options && q ? options.filter(o => o.id.toLowerCase().includes(q)) : [];
  const exact = options?.find(o => o.id.toLowerCase() === q);
  const numeric = !!options && options.every(o => /^\d+$/.test(o.id));

  const find = async (id: string) => {
    setBusy(true); setErr(''); setUsed(id);
    try { setPerson(await api.get<Person>(`/lookup?room=${room}&id=${encodeURIComponent(id)}`)); }
    catch (e) {
      if (e instanceof ApiError && e.status === 404) setPerson({ name: '', id, manual: true });   // ไม่อยู่ในชีท: ให้ยืนยันว่าจะใช้รหัสนี้เอง
      else if (!needCodeAgain(e)) setErr(errorMessage(e));
    } finally { setBusy(false); }
  };
  const submit = () => {
    const id = (exact ?? (matches.length === 1 ? matches[0] : null))?.id ?? text.trim();   // เหลือรายการเดียวแล้วกด Enter = เลือกอันนั้น
    if (id.length >= 3) void find(id);
  };
  const confirm = async () => {
    if (!person) return;
    setBusy(true); setErr('');
    try { localStorage.setItem(ID_KEY, used); await onConfirm(person); }
    catch (e) { if (!needCodeAgain(e)) { setErr(errorMessage(e)); if (e instanceof ApiError && (e.status === 409 || e.status === 403)) setPerson(null); } } finally { setBusy(false); }
  };

  return <div className="queue-confirm who" role="dialog" aria-label={seatLabel}>
    <div className="who-head"><strong>{roomName} · {seatLabel}</strong><Button variant="ghost" onClick={onClose}>Close</Button></div>
    {askCode ? <form className="who-row" onSubmit={e => { e.preventDefault(); setClassCode(code.trim()); setAskCode(false); setErr(''); }}>
      <input autoFocus placeholder="Class code (shown in class)" value={code} onChange={e => setCode(e.target.value)} aria-label="Class code"/>
      <Button variant="primary" type="submit" disabled={!code.trim()}>Continue</Button></form>
    : person ? <div className="who-row">
        {person.manual
          ? <span>Student ID <strong>{person.id}</strong> isn’t in the class list yet. Call a TA with this ID at {seatLabel}?</span>
          : <span>{action} as <strong>{person.name}</strong> at {seatLabel}?</span>}
        <Button variant="primary" disabled={busy} onClick={() => void confirm()}>{busy ? busyLabel : action}</Button>
        <button className="text-button" onClick={() => setPerson(null)}>{person.manual ? 'Back' : 'Not me'}</button></div>
    : <form onSubmit={e => { e.preventDefault(); submit(); }}>
      <label className="form-field who-search"><span>Your student ID</span>
        <div className="who-row">
          <input autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode={numeric ? 'numeric' : 'text'} role="combobox" aria-expanded={matches.length > 0} aria-controls="id-matches"
            value={text} onChange={e => setText(e.target.value)} placeholder="Type your student ID (any part of it)"/>
          <Button variant="primary" type="submit" disabled={busy || text.trim().length < 3}>{busy ? 'Checking…' : 'Continue'}</Button></div></label>
      {options && q && !exact && matches.length > 0 && <div className="id-list" id="id-matches" role="listbox" aria-label="Matching student IDs">
        {matches.slice(0, SHOW).map(o => <button type="button" role="option" aria-selected={false} key={o.ref} className="id-option" onClick={() => void find(o.id)}>{o.id}</button>)}
        {matches.length > SHOW && <small>{matches.length - SHOW} more — keep typing to narrow it down</small>}</div>}
      {options && q.length >= 3 && matches.length === 0 && <p className="inline-note">No ID in the list matches “{text.trim()}”. New to the class? Press Continue to use this ID anyway.</p>}
      {!q && <p className="inline-note">Type a few digits of your ID and tap it in the list. New to the class and not in the list yet? Just type your whole ID.</p>}
      {err && !options && <button type="button" className="text-button" onClick={() => void load()}>Try again</button>}</form>}
    {err && <div className="form-hint api-error-text">{err}</div>}
  </div>;
}
