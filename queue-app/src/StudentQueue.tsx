// คิวเรียก TA ฝั่งนักศึกษา (ไม่ต้อง login): เลือกห้อง -> แตะที่นั่ง -> ค้นหาชื่อตัวเอง -> เรียก TA
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, api, errorMessage, getClassCode, setClassCode } from './api';
import { Button, PageTitle } from './components';
import { Legend, Room, type Layout, type RoomId, type SeatStatus } from './Queue';

interface RoomMeta { room: RoomId; name: string; label: string; day: number; part: 'am' | 'pm'; layout: Layout }
interface PubSeat { seat: number; type: 'pc' | 'desk'; status: SeatStatus; position: number | null; eid: number | null }
interface PubState extends RoomMeta { seats: PubSeat[]; waiting: number; checking: number }
interface Person { ref: string; name: string; hint?: string; section?: string }
interface Mine { room: RoomId; seat: number; eid: number; ticket: string; name: string; at: number }

const slot = (r: { day: number; part: 'am' | 'pm' }) => r.day * 2 + (r.part === 'pm' ? 1 : 0);
const nowSlot = () => { const n = new Date(); return n.getDay() * 2 + (n.getHours() >= 12 ? 1 : 0); };
const load = <T,>(k: string, fb: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') as T; } catch { return fb; } };
const save = (k: string, v: unknown) => { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); };
const GRACE_MS = 10_000; // หลังกดเรียกใหม่ ข้อมูลผังอาจเป็นของเก่าไม่เกินสองสามวินาที

export function StudentQueue() {
  const [rooms, setRooms] = useState<RoomMeta[] | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [room, setRoom] = useState<RoomId | null>(() => load<RoomId | null>('queue-room', null));
  const [q, setQ] = useState<PubState | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [mine, setMine] = useState<Mine | null>(() => load<Mine | null>('queue-mine', null));
  useEffect(() => save('queue-mine', mine), [mine]);

  useEffect(() => {
    api.get<{ classCode: boolean; rooms: RoomMeta[] }>('/rooms').then(r => {
      setRooms(r.rooms); setNeedsCode(r.classCode);
      setRoom(cur => cur ?? (r.rooms.find(x => slot(x) === nowSlot()) ?? r.rooms[0]).room);
    }).catch(e => setErr(errorMessage(e)));
  }, []);
  useEffect(() => { if (room) save('queue-room', room); setPick(null); setQ(null); }, [room]);

  const refresh = useCallback(async () => {
    if (!room) return;
    try { const s = await api.get<PubState>(`/state?room=${room}`); setQ(s); setErr(''); } catch (e) { setErr(errorMessage(e)); }
  }, [room]);
  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    const vis = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  // ที่นั่งของเรา: ยืนยันจากเลขรายการ (eid) ไม่ใช่แค่หมายเลขที่นั่ง จึงไม่สับสนถ้ามีคนอื่นมานั่งที่เดิมทีหลัง
  const here = mine && mine.room === room ? mine : null;
  const seatNow = here && q ? q.seats.find(s => s.seat === here.seat) : undefined;
  const mineLive = !!(here && seatNow && seatNow.eid === here.eid && seatNow.status !== 'free');
  useEffect(() => {
    if (!mine || !q || q.room !== mine.room) return;
    const s = q.seats.find(x => x.seat === mine.seat);
    if ((!s || s.eid !== mine.eid) && Date.now() - mine.at > GRACE_MS) { setMsg(`Seat ${mine.seat} is clear. Call again if you still need a check.`); setMine(null); }
  }, [q, mine]);

  const callTa = async (seat: number, p: Person) => {
    const r = await api.post<{ eid: number; ticket: string; position: number | null; name: string }>('/call', { room, seat, ref: p.ref });
    setMine({ room: room!, seat, eid: r.eid, ticket: r.ticket, name: r.name, at: Date.now() });
    setPick(null); setMsg(''); void refresh();
  };
  const cancel = async () => {
    if (!mine) return;
    try { await api.post('/cancel', { room: mine.room, seat: mine.seat, ticket: mine.ticket }); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) { setErr(errorMessage(e)); return; } }
    setMine(null); setPick(null); setMsg('Request cancelled.'); void refresh();
  };

  const onPick = (seat: number) => {
    const s = q?.seats.find(x => x.seat === seat);
    if (!s || s.status === 'checking') return;
    if (s.status === 'waiting' && !(here && here.seat === seat && mineLive)) return;
    setMsg(''); setErr(''); setPick(seat);
  };
  const picked = q?.seats.find(s => s.seat === pick);
  const roomMeta = rooms?.find(r => r.room === room);

  return <>
    <PageTitle eyebrow="CHECK QUEUE" title="Call a TA" description="Pick the class you're attending today, tap the seat you're sitting at, then find your name to call a TA to check your assignment. Joining from another section? Search your name as usual."/>
    {err && <div className="api-banner" role="alert"><span>{err}</span><button onClick={() => { setErr(''); void refresh(); }}>Retry</button></div>}
    {rooms && <div className="queue-tabs" role="tablist" aria-label="Class session">
      {[...rooms].sort((a, b) => slot(a) - slot(b)).map(r => <button key={r.room} role="tab" aria-selected={room === r.room} className={room === r.room ? 'on' : ''} onClick={() => setRoom(r.room)}>
        <b>{r.name}</b>{slot(r) === nowSlot() && <em>Now</em>}</button>)}
    </div>}
    {here && mineLive && seatNow?.status === 'waiting' && <div className="queue-status waiting">You're in the queue at seat {here.seat}. {seatNow.position === 1 ? "You're next." : `${(seatNow.position ?? 1) - 1} ahead of you.`} Tap your seat to cancel.</div>}
    {here && mineLive && seatNow?.status === 'checking' && <div className="queue-status checking">A TA is checking seat {here.seat} now.</div>}
    {here && !mineLive && Date.now() - here.at <= GRACE_MS && <div className="queue-status waiting">You're in the queue at seat {here.seat}.</div>}
    {msg && <div className="queue-status">{msg}</div>}
    <div className="queue-panel">
      <div className="queue-head"><Legend/>{q && <span className="inline-note">{q.waiting} waiting · {q.checking} being checked</span>}</div>
      {!q ? (err ? null : <p className="inline-note">Loading the seat map…</p>) :
        <Room layout={q.layout} mine={here?.seat ?? null} onPick={onPick} seats={q.seats}/>}
    </div>
    {pick && picked && room && (picked.status === 'waiting'
      ? <div className="queue-confirm" role="dialog" aria-label={`Seat ${pick}`}><strong>Seat {pick}</strong><span>Cancel your request?</span><Button variant="danger" onClick={() => void cancel()}>Cancel request</Button><Button variant="ghost" onClick={() => setPick(null)}>Close</Button></div>
      : <WhoAreYou seat={pick} room={room} roomName={roomMeta?.name ?? ''} needsCode={needsCode} onCall={p => callTa(pick, p)} onClose={() => setPick(null)}/>)}
  </>;
}

/** ค้นหาชื่อตัวเอง (พิมพ์อย่างน้อย 2 ตัวอักษร) แล้วยืนยันเรียก TA */
function WhoAreYou({ seat, room, roomName, needsCode, onCall, onClose }: { seat: number; room: RoomId; roomName: string; needsCode: boolean; onCall: (p: Person) => Promise<void>; onClose: () => void }) {
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<Person[]>([]);
  const [saved, setSaved] = useState<Person | null>(() => load<(Person & { room: RoomId }) | null>('queue-person', null));
  const [chosen, setChosen] = useState<Person | null>(null);
  const [code, setCode] = useState(getClassCode());
  const [askCode, setAskCode] = useState(needsCode && !getClassCode());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const seq = useRef(0);
  const candidate = chosen ?? (saved && (saved as Person & { room?: RoomId }).room === room ? saved : null);

  useEffect(() => {
    if (term.trim().length < 2 || askCode) { setResults([]); return; }
    const id = ++seq.current;
    const t = window.setTimeout(() => {
      api.get<{ results: Person[] }>(`/search?room=${room}&q=${encodeURIComponent(term.trim())}`)
        .then(r => { if (id === seq.current) { setResults(r.results); setErr(''); } })
        .catch(e => { if (id !== seq.current) return; if (e instanceof ApiError && e.extra.needCode) { setClassCode(''); setAskCode(true); setErr(getClassCode() ? 'That class code is not right.' : ''); } else setErr(errorMessage(e)); });
    }, 250);
    return () => window.clearTimeout(t);
  }, [term, room, askCode]);

  const call = async (p: Person) => {
    setBusy(true); setErr('');
    try { save('queue-person', { ...p, room }); await onCall(p); }
    catch (e) { if (e instanceof ApiError && e.extra.needCode) { setClassCode(''); setAskCode(true); } setErr(errorMessage(e)); }
    finally { setBusy(false); }
  };
  const submitCode = () => { setClassCode(code.trim()); setAskCode(false); setErr(''); };

  return <div className="queue-confirm who" role="dialog" aria-label={`Seat ${seat}`}>
    <div className="who-head"><strong>{roomName} · seat {seat}</strong><Button variant="ghost" onClick={onClose}>Close</Button></div>
    {askCode ? <form className="who-row" onSubmit={e => { e.preventDefault(); submitCode(); }}>
      <input autoFocus placeholder="Class code (shown in class)" value={code} onChange={e => setCode(e.target.value)} aria-label="Class code"/>
      <Button variant="primary" type="submit" disabled={!code.trim()}>Continue</Button></form>
    : candidate ? <div className="who-row">
      <span>Call a TA as <strong>{candidate.name}</strong>{candidate.hint ? ` (${candidate.hint})` : ''}?</span>
      <Button variant="primary" disabled={busy} onClick={() => void call(candidate)}>{busy ? 'Calling…' : 'Call TA'}</Button>
      <button className="text-button" onClick={() => { setSaved(null); setChosen(null); }}>Not you?</button></div>
    : <>
      <label className="form-field who-search"><span>Find your name</span><input autoFocus autoComplete="off" value={term} onChange={e => setTerm(e.target.value)} placeholder="Type at least 2 letters of your name"/></label>
      {results.length > 0 && <div className="id-list" role="listbox" aria-label="Matching names">{results.map(r => <button type="button" role="option" aria-selected={false} key={r.ref} onClick={() => setChosen(r)}>{r.name}{r.section && <small> · {r.section}</small>}{r.hint && <small> · {r.hint}</small>}</button>)}</div>}
      {term.trim().length >= 2 && !results.length && !err && <div className="id-empty">No matching name. Check the spelling, or ask a TA.</div>}
    </>}
    {err && <div className="form-hint api-error-text">{err}</div>}
  </div>;
}
