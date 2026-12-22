// นักศึกษาพิมพ์รหัสนักศึกษา -> ระบบตรวจกับชีท -> แสดงชื่อให้ยืนยัน (ใช้ร่วมกันทั้งเช็คชื่อและเรียก TA)
import { useState } from 'react';
import { ApiError, api, errorMessage, getClassCode, setClassCode } from './api';
import { Button } from './components';
import type { RoomId } from './Queue';

export interface Person { ref: string; name: string; home: boolean; section: string | null; done: boolean }
const ID_KEY = 'student-id';

export function IdPanel({ seat, room, roomName, needsCode, action, busyLabel, blockDone, onConfirm, onClose }: {
  seat: number; room: RoomId; roomName: string; needsCode: boolean;
  action: string; busyLabel: string; blockDone?: boolean;   // blockDone: เช็คชื่อซ้ำไม่ได้
  onConfirm: (p: Person) => Promise<void>; onClose: () => void;
}) {
  const [id, setId] = useState(() => localStorage.getItem(ID_KEY) || '');
  const [person, setPerson] = useState<Person | null>(null);
  const [code, setCode] = useState(getClassCode());
  const [askCode, setAskCode] = useState(needsCode && !getClassCode());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const needCodeAgain = (e: unknown) => { if (e instanceof ApiError && e.extra.needCode) { setClassCode(''); setAskCode(true); return true; } return false; };

  const find = async () => {
    setBusy(true); setErr('');
    try { setPerson(await api.get<Person>(`/lookup?room=${room}&id=${encodeURIComponent(id.trim())}`)); }
    catch (e) { if (!needCodeAgain(e)) setErr(errorMessage(e)); } finally { setBusy(false); }
  };
  const confirm = async () => {
    if (!person) return;
    setBusy(true); setErr('');
    try { localStorage.setItem(ID_KEY, id.trim()); await onConfirm(person); }
    catch (e) { if (!needCodeAgain(e)) { setErr(errorMessage(e)); if (e instanceof ApiError && (e.status === 409 || e.status === 403)) setPerson(null); } } finally { setBusy(false); }
  };

  return <div className="queue-confirm who" role="dialog" aria-label={`Seat ${seat}`}>
    <div className="who-head"><strong>{roomName} · seat {seat}</strong><Button variant="ghost" onClick={onClose}>Close</Button></div>
    {askCode ? <form className="who-row" onSubmit={e => { e.preventDefault(); setClassCode(code.trim()); setAskCode(false); setErr(''); }}>
      <input autoFocus placeholder="Class code (shown in class)" value={code} onChange={e => setCode(e.target.value)} aria-label="Class code"/>
      <Button variant="primary" type="submit" disabled={!code.trim()}>Continue</Button></form>
    : person ? (person.done && blockDone
      ? <div className="who-row"><span><strong>{person.name}</strong> is already checked in today. If that wasn't you, ask a TA.</span><button className="text-button" onClick={() => setPerson(null)}>Not me</button></div>
      : <div className="who-row">
        <span>{action} as <strong>{person.name}</strong>{person.section ? ` (from ${person.section})` : ''} at seat {seat}?</span>
        <Button variant="primary" disabled={busy} onClick={() => void confirm()}>{busy ? busyLabel : action}</Button>
        <button className="text-button" onClick={() => setPerson(null)}>Not me</button></div>)
    : <form onSubmit={e => { e.preventDefault(); if (id.trim().length >= 3) void find(); }}>
      <label className="form-field who-search"><span>Your student ID</span>
        <div className="who-row"><input autoFocus autoComplete="off" autoCapitalize="off" spellCheck={false} inputMode="text" value={id} onChange={e => setId(e.target.value)} placeholder="e.g. 65000001"/>
          <Button variant="primary" type="submit" disabled={busy || id.trim().length < 3}>{busy ? 'Looking…' : 'Find me'}</Button></div></label>
      <p className="inline-note">Taking this class from another section today? Use your own student ID as usual.</p></form>}
    {err && <div className="form-hint api-error-text">{err}</div>}
  </div>;
}
