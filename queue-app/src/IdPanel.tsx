// นักศึกษาเลือกรหัสนักศึกษาจาก dropdown (หรือกรอกเลขเองถ้ายังไม่อยู่ในรายการ) -> ยืนยันชื่อ -> เรียก TA
import { useEffect, useState } from 'react';
import { ApiError, api, errorMessage, getClassCode, setClassCode } from './api';
import { Button } from './components';
import type { RoomId } from './Queue';

/** ref: นักศึกษาที่อยู่ในชีท / manual: รหัสที่กรอกเอง (ยังไม่อยู่ในชีท) */
export interface Person { name: string; section: string | null; ref?: string; id?: string; manual?: boolean }
interface Option { ref: string; id: string; home: boolean; section: string | null }
const ID_KEY = 'student-id';
const OTHER = '__other__';
export const whoBody = (p: Person) => (p.manual ? { id: p.id } : { ref: p.ref });   // ส่งให้เซิร์ฟเวอร์

export function IdPanel({ seat, room, roomName, needsCode, action, busyLabel, onConfirm, onClose }: {
  seat: number; room: RoomId; roomName: string; needsCode: boolean;
  action: string; busyLabel: string;
  onConfirm: (p: Person) => Promise<void>; onClose: () => void;
}) {
  const [options, setOptions] = useState<Option[] | null>(null);
  const [sel, setSel] = useState(() => localStorage.getItem(ID_KEY) || '');
  const [typed, setTyped] = useState('');
  const [person, setPerson] = useState<Person | null>(null);
  const [code, setCode] = useState(getClassCode());
  const [askCode, setAskCode] = useState(needsCode && !getClassCode());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const needCodeAgain = (e: unknown) => { if (e instanceof ApiError && e.extra.needCode) { setClassCode(''); setAskCode(true); return true; } return false; };

  const load = async () => {
    setErr('');
    try { const r = await api.get<{ people: Option[] }>(`/roster?room=${room}`); setOptions(r.people); setSel(cur => (cur === OTHER || r.people.some(p => p.id === cur) ? cur : '')); }
    catch (e) { if (!needCodeAgain(e)) setErr(errorMessage(e)); }
  };
  useEffect(() => { if (!askCode) void load(); }, [askCode, room]);   // eslint-disable-line react-hooks/exhaustive-deps

  const id = (sel === OTHER ? typed : sel).trim();
  const find = async () => {
    setBusy(true); setErr('');
    try { setPerson(await api.get<Person>(`/lookup?room=${room}&id=${encodeURIComponent(id)}`)); }
    catch (e) {
      if (e instanceof ApiError && e.status === 404) setPerson({ name: '', section: null, id, manual: true });   // ไม่อยู่ในชีท: ให้ยืนยันว่าจะใช้รหัสนี้เอง
      else if (!needCodeAgain(e)) setErr(errorMessage(e));
    } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!person) return;
    setBusy(true); setErr('');
    try { localStorage.setItem(ID_KEY, sel === OTHER ? id : sel); await onConfirm(person); }
    catch (e) { if (!needCodeAgain(e)) { setErr(errorMessage(e)); if (e instanceof ApiError && (e.status === 409 || e.status === 403)) setPerson(null); } } finally { setBusy(false); }
  };

  return <div className="queue-confirm who" role="dialog" aria-label={`Seat ${seat}`}>
    <div className="who-head"><strong>{roomName} · seat {seat}</strong><Button variant="ghost" onClick={onClose}>Close</Button></div>
    {askCode ? <form className="who-row" onSubmit={e => { e.preventDefault(); setClassCode(code.trim()); setAskCode(false); setErr(''); }}>
      <input autoFocus placeholder="Class code (shown in class)" value={code} onChange={e => setCode(e.target.value)} aria-label="Class code"/>
      <Button variant="primary" type="submit" disabled={!code.trim()}>Continue</Button></form>
    : person ? <div className="who-row">
        {person.manual
          ? <span>Student ID <strong>{person.id}</strong> isn’t in the class list yet. Call a TA with this ID at seat {seat}?</span>
          : <span>{action} as <strong>{person.name}</strong>{person.section ? ` (from ${person.section})` : ''} at seat {seat}?</span>}
        <Button variant="primary" disabled={busy} onClick={() => void confirm()}>{busy ? busyLabel : action}</Button>
        <button className="text-button" onClick={() => setPerson(null)}>{person.manual ? 'Back' : 'Not me'}</button></div>
    : <form onSubmit={e => { e.preventDefault(); if (id.length >= 3) void find(); }}>
      <label className="form-field who-search"><span>Your student ID</span>
        <div className="who-row">
          <select autoFocus value={sel} disabled={!options} onChange={e => setSel(e.target.value)} aria-label="Your student ID">
            <option value="">{options ? 'Choose your student ID…' : err ? 'Could not load the list' : 'Loading…'}</option>
            {options && <>
              <optgroup label="This class today">{options.filter(p => p.home).map(p => <option key={p.ref} value={p.id}>{p.id}</option>)}</optgroup>
              <optgroup label="Another section (leave / moved day)">{options.filter(p => !p.home).map(p => <option key={p.ref} value={p.id}>{p.id}{p.section ? ` · ${p.section}` : ''}</option>)}</optgroup>
              <option value={OTHER}>My ID isn’t listed — type it</option></>}
          </select>
          {sel === OTHER && <input autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} value={typed} onChange={e => setTyped(e.target.value)} placeholder="Type your student ID" aria-label="Type your student ID"/>}
          <Button variant="primary" type="submit" disabled={busy || id.length < 3}>{busy ? 'Checking…' : 'Continue'}</Button></div></label>
      {err && !options && <button type="button" className="text-button" onClick={() => void load()}>Try again</button>}
      <p className="inline-note">New to the class and not in the list yet? Choose “My ID isn’t listed” and type your ID — a TA will see it as not in the sheet.</p></form>}
    {err && <div className="form-hint api-error-text">{err}</div>}
  </div>;
}
