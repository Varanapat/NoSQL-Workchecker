// คิวเรียก TA ฝั่งนักศึกษา (ไม่ต้อง login): เลือกห้อง -> แตะที่นั่ง -> ค้นหาชื่อตัวเอง -> เรียก TA
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, errorMessage } from './api';
import { Button, PageTitle } from './components';
import { IdPanel, whoBody, type Person } from './IdPanel';
import { Legend, Room, isNow, roomTitle, seatText, type Layout, type RoomId, type RoomInfo, type SeatStatus } from './Queue';

interface RoomMeta extends RoomInfo { layout: Layout }
interface PubSeat { seat: number; label: number | null; type: 'pc' | 'desk'; status: SeatStatus; position: number | null; eid: number | null }
interface PubState extends RoomMeta { seats: PubSeat[]; waiting: number; checking: number }
interface Mine { room: RoomId; seat: number; eid: number; ticket: string; name: string; at: number }

const load = <T,>(k: string, fb: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') as T; } catch { return fb; } };
const save = (k: string, v: unknown) => { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); };
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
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
      setRoom(cur => (cur && r.rooms.some(x => x.room === cur) ? cur : (r.rooms.find(isNow) ?? r.rooms[0]).room));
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
    if ((!s || s.eid !== mine.eid) && Date.now() - mine.at > GRACE_MS) { setMsg(`${cap(seatText(s?.label ?? q.seats.find(x => x.seat === mine.seat)?.label))} is clear. Call again if you still need a check.`); setMine(null); }
  }, [q, mine]);

  const callTa = async (seat: number, p: Person) => {
    const r = await api.post<{ eid: number; ticket: string; position: number | null; name: string }>('/call', { room, seat, ...whoBody(p) });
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
    <PageTitle eyebrow="CHECK QUEUE" title="Call a TA" description="Pick your room, tap the seat you're sitting at, then choose your student ID to call a TA to check your assignment."/>
    {err && <div className="api-banner" role="alert"><span>{err}</span><button onClick={() => { setErr(''); void refresh(); }}>Retry</button></div>}
    {rooms && <div className="queue-tabs" role="tablist" aria-label="Class session">
      {rooms.map(r => <button key={r.room} role="tab" aria-selected={room === r.room} className={room === r.room ? 'on' : ''} onClick={() => setRoom(r.room)}>
        <b>{roomTitle(r)}</b>{isNow(r) && <em>Now</em>}</button>)}
    </div>}
    {here && mineLive && seatNow?.status === 'waiting' && <div className="queue-status waiting">You're in the queue at {seatText(seatNow.label)}. {seatNow.position === 1 ? "You're next." : `${(seatNow.position ?? 1) - 1} ahead of you.`} Tap your seat to cancel.</div>}
    {here && mineLive && seatNow?.status === 'checking' && <div className="queue-status checking">A TA is checking {seatText(seatNow.label)} now.</div>}
    {here && !mineLive && Date.now() - here.at <= GRACE_MS && <div className="queue-status waiting">You're in the queue at {seatText(seatNow?.label ?? q?.seats.find(x => x.seat === here.seat)?.label)}.</div>}
    {msg && <div className="queue-status">{msg}</div>}
    <div className="queue-panel">
      <div className="queue-head"><Legend/>{q && <span className="inline-note">{q.waiting} waiting · {q.checking} being checked</span>}</div>
      {!q ? (err ? null : <p className="inline-note">Loading the seat map…</p>) :
        <Room layout={q.layout} mine={here?.seat ?? null} onPick={onPick} seats={q.seats}/>}
    </div>
    {pick && picked && room && (picked.status === 'waiting'
      ? <div className="queue-confirm" role="dialog" aria-label={cap(seatText(picked?.label))}><strong>{cap(seatText(picked?.label))}</strong><span>Cancel your request?</span><Button variant="danger" onClick={() => void cancel()}>Cancel request</Button><Button variant="ghost" onClick={() => setPick(null)}>Close</Button></div>
      : <IdPanel seatLabel={seatText(picked?.label)} room={room} roomName={roomMeta ? roomTitle(roomMeta) : ''} needsCode={needsCode} action="Call TA" busyLabel="Calling…" onConfirm={p => callTa(pick, p)} onClose={() => setPick(null)}/>)}
  </>;
}
