// นักศึกษาเลือกชื่อตัวเองจาก dropdown (กันพิมพ์ผิด) -> ยืนยันชื่อ (ใช้ร่วมกันทั้งเช็คชื่อและเรียก TA)
import { useEffect, useState } from 'react';
import { ApiError, api, errorMessage, getClassCode, setClassCode } from './api';
import { Button } from './components';
import type { RoomId } from './Queue';

export interface Person { ref: string; name: string; tag: string | null; home: boolean; section: string | null; done: boolean }
const REF_KEY = 'student-ref';
const label = (p: Person) => `${p.name}${p.tag ? ` (…${p.tag})` : ''}`;

export function IdPanel({ seat, room, roomName, needsCode, action, busyLabel, blockDone, onConfirm, onClose }: {
  seat: number; room: RoomId; roomName: string; needsCode: boolean;
  action: string; busyLabel: string; blockDone?: boolean;   // blockDone: เช็คชื่อซ้ำไม่ได้
  onConfirm: (p: Person) => Promise<void>; onClose: () => void;
}) {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [sel, setSel] = useState(() => localStorage.getItem(REF_KEY) || '');
  const [person, setPerson] = useState<Person | null>(null);
  const [code, setCode] = useState(getClassCode());
  const [askCode, setAskCode] = useState(needsCode && !getClassCode());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const needCodeAgain = (e: unknown) => { if (e instanceof ApiError && e.extra.needCode) { setClassCode(''); setAskCode(true); return true; } return false; };

  const load = async () => {
    setErr('');
    try { const r = await api.get<{ people: Person[] }>(`/roster?room=${room}`); setPeople(r.people); setSel(cur => (r.people.some(p => p.ref === cur) ? cur : '')); }
    catch (e) { if (!needCodeAgain(e)) setErr(errorMessage(e)); }
  };
  useEffect(() => { if (!askCode) void load(); }, [askCode, room]);   // eslint-disable-line react-hooks/exhaustive-deps
  const confirm = async () => {
    if (!person) return;
    setBusy(true); setErr('');
    try { localStorage.setItem(REF_KEY, person.ref); await onConfirm(person); }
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
    : <form onSubmit={e => { e.preventDefault(); const p = people?.find(x => x.ref === sel); if (p) setPerson(p); }}>
      <label className="form-field who-search"><span>Select your name</span>
        <div className="who-row">
          <select autoFocus value={sel} disabled={!people} onChange={e => setSel(e.target.value)} aria-label="Your name">
            <option value="">{people ? 'Choose your name…' : err ? 'Could not load the list' : 'Loading…'}</option>
            {people && <>
              <optgroup label="This class today">{people.filter(p => p.home).map(p => <option key={p.ref} value={p.ref} disabled={blockDone && p.done}>{label(p)}{blockDone && p.done ? ' — checked in' : ''}</option>)}</optgroup>
              <optgroup label="Another section (leave / moved day)">{people.filter(p => !p.home).map(p => <option key={p.ref} value={p.ref} disabled={blockDone && p.done}>{label(p)}{p.section ? ` · ${p.section}` : ''}{blockDone && p.done ? ' — checked in' : ''}</option>)}</optgroup></>}
          </select>
          <Button variant="primary" type="submit" disabled={!sel}>Continue</Button></div></label>
      {err && !people && <button type="button" className="text-button" onClick={() => void load()}>Try again</button>}
      <p className="inline-note">Pick your own name — taking this class from another section today? Find yourself under “Another section”. Same name as someone else? The last 3 digits of your ID tell you apart.</p></form>}
    {err && <div className="form-hint api-error-text">{err}</div>}
  </div>;
}
