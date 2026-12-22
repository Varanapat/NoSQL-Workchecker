// เช็คชื่อฝั่งนักศึกษา (ไม่ต้อง login): เลือกคาบ -> แตะที่นั่งที่นั่งอยู่ -> เลือกชื่อตัวเองจากรายชื่อ (เรียงตามชีท) -> ยืนยัน
import { useCallback, useEffect, useState } from 'react';
import { ApiError, api, errorMessage } from './api';
import { Button, PageTitle } from './components';
import { IdPanel, type Person } from './IdPanel';
import { Legend, Room, isNow, roomTitle, type Layout, type RoomId, type RoomInfo, type SeatStatus } from './Queue';

interface RoomMeta extends RoomInfo { layout: Layout }
interface PubSeat { seat: number; type: 'pc' | 'desk'; status: 'free' | 'present' | 'late' }
interface PubState extends RoomMeta { date: string; closed: boolean; seats: PubSeat[]; checkedIn: number; total: number }
interface Mine { room: RoomId; date: string; seat: number; ref: string; name: string; ticket: string; status: 'Present' | 'Late'; at: number }

const load = <T,>(k: string, fb: T): T => { try { return JSON.parse(localStorage.getItem(k) || '') as T; } catch { return fb; } };
const save = (k: string, v: unknown) => { if (v === null || v === undefined) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); };
const GRACE_MS = 10_000; // หลังเช็คชื่อ ข้อมูลผังอาจเป็นของเก่าไม่เกินสองสามวินาที

export function StudentCheckin() {
  const [rooms, setRooms] = useState<RoomMeta[] | null>(null);
  const [needsCode, setNeedsCode] = useState(false);
  const [room, setRoom] = useState<RoomId | null>(() => load<RoomId | null>('checkin-room', null));
  const [q, setQ] = useState<PubState | null>(null);
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [mine, setMine] = useState<Mine | null>(() => load<Mine | null>('checkin-mine', null));
  useEffect(() => save('checkin-mine', mine), [mine]);

  useEffect(() => {
    api.get<{ classCode: boolean; rooms: RoomMeta[] }>('/rooms').then(r => {
      setRooms(r.rooms); setNeedsCode(r.classCode);
      setRoom(cur => (cur && r.rooms.some(x => x.room === cur) ? cur : (r.rooms.find(isNow) ?? r.rooms[0]).room));
    }).catch(e => setErr(errorMessage(e)));
  }, []);
  useEffect(() => { if (room) save('checkin-room', room); setPick(null); setQ(null); }, [room]);

  const refresh = useCallback(async () => {
    if (!room) return;
    try { const s = await api.get<PubState>(`/attend-state?room=${room}`); setQ(s); setErr(''); } catch (e) { setErr(errorMessage(e)); }
  }, [room]);
  useEffect(() => {
    void refresh();
    const t = window.setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    const vis = () => { if (!document.hidden) void refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [refresh]);

  // การเช็คชื่อของเรา (เฉพาะของวันนี้ในห้องนี้): ถ้า TA ลบออก หรือขึ้นวันใหม่ จะหายไปเอง
  const here = mine && q && mine.room === q.room && mine.date === q.date ? mine : null;
  const seatNow = here && q ? q.seats.find(s => s.seat === here.seat) : undefined;
  const mineLive = !!(here && seatNow && seatNow.status !== 'free');
  // เพิ่งเช็คชื่อ: ผังจาก CDN อาจยังเป็นของเก่าสองสามวินาที จึงถือว่าที่นั่งของเรายังอยู่ และแสดงตามที่เพิ่งบันทึกไปก่อน
  const fresh = !!here && !mineLive && Date.now() - here.at <= GRACE_MS;
  useEffect(() => {
    if (!mine || !q || q.room !== mine.room) return;
    if (mine.date !== q.date) { setMine(null); return; }
    const s = q.seats.find(x => x.seat === mine.seat);
    if (s?.status === 'free' && Date.now() - mine.at > GRACE_MS) { setMsg('Your check-in was removed. Tap a seat to check in again.'); setMine(null); }
  }, [q, mine]);

  const checkIn = async (seat: number, p: Person) => {
    const r = await api.post<{ ticket: string; status: 'Present' | 'Late'; name: string }>('/attend', { room, seat, ref: p.ref });
    setMine({ room: room!, date: q!.date, seat, ref: p.ref, name: r.name, ticket: r.ticket, status: r.status, at: Date.now() });
    setPick(null); setMsg(''); void refresh();
  };
  const undo = async () => {
    if (!mine) return;
    try { await api.post('/attend-cancel', { room: mine.room, ref: mine.ref, ticket: mine.ticket }); } catch (e) { if (!(e instanceof ApiError && e.status === 404)) { setErr(errorMessage(e)); return; } }
    setMine(null); setPick(null); setMsg('Check-in cancelled. Tap a seat to check in again.'); void refresh();
  };

  const onPick = (seat: number) => {
    const s = q?.seats.find(x => x.seat === seat);
    if (!q || !s) return;
    setErr('');
    if (here && (mineLive || fresh) && here.seat === seat) { setMsg(''); setPick(seat); return; }
    if (s.status !== 'free') { setMsg(`Seat ${seat} is already taken. If it's yours, ask a TA.`); return; }
    if (q.closed) { setMsg('Check-in is closed for this class. Ask a TA.'); return; }
    if (here && (mineLive || fresh)) { setMsg(`You're already checked in at seat ${here.seat}. Tap your seat to change it.`); return; }
    setMsg(''); setPick(seat);
  };
  const roomMeta = rooms?.find(r => r.room === room);
  const mapSeats = q?.seats.map(s => ({ seat: s.seat, type: s.type, status: (fresh && s.seat === here!.seat ? (here!.status === 'Late' ? 'late' : 'present') : s.status) as SeatStatus })) ?? [];

  return <>
    <PageTitle eyebrow="ATTENDANCE" title="Check in" description="Pick the class you're attending today, tap the seat you're sitting at, then choose your name from the list. Joining from another section? You can check in here too."/>
    {err && <div className="api-banner" role="alert"><span>{err}</span><button onClick={() => { setErr(''); void refresh(); }}>Retry</button></div>}
    {rooms && <div className="queue-tabs" role="tablist" aria-label="Class session">
      {rooms.map(r => <button key={r.room} role="tab" aria-selected={room === r.room} className={room === r.room ? 'on' : ''} onClick={() => setRoom(r.room)}>
        <b>{roomTitle(r)}</b>{isNow(r) && <em>Now</em>}</button>)}
    </div>}
    {q?.closed && <div className="queue-status">Check-in is closed for this class. Ask a TA if you still need to be marked.</div>}
    {here && (mineLive || fresh) && <div className={`queue-status ${here.status === 'Late' ? 'late' : 'present'}`}>
      <strong>{here.name}</strong> is checked in at seat {here.seat}{here.status === 'Late' ? ' (late)' : ''}. Wrong seat? Tap it to change.</div>}
    {msg && <div className="queue-status">{msg}</div>}
    <div className="queue-panel">
      <div className="queue-head"><Legend kind="attendance"/>{q && <span className="inline-note">{q.checkedIn} checked in · {q.total} in this section</span>}</div>
      {!q ? (err ? null : <p className="inline-note">Loading the seat map…</p>) : <Room layout={q.layout} mine={here?.seat ?? null} onPick={onPick} seats={mapSeats}/>}
    </div>
    {pick && room && q && (here && here.seat === pick
      ? <div className="queue-confirm" role="dialog" aria-label={`Seat ${pick}`}><strong>Seat {pick} · {here.name}</strong><span>Sat in the wrong place?</span><Button variant="danger" onClick={() => void undo()}>Cancel my check-in</Button><Button variant="ghost" onClick={() => setPick(null)}>Close</Button></div>
      : <IdPanel seat={pick} room={room} roomName={roomMeta ? roomTitle(roomMeta) : ''} needsCode={needsCode} action="Check in" busyLabel="Checking in…" blockDone onConfirm={p => checkIn(pick, p)} onClose={() => setPick(null)}/>)}
  </>;
}
