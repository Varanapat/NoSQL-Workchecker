// คิวตรวจงานฝั่งนักศึกษา + ผังห้อง/ป้ายสถานะที่ใช้ร่วมกับหน้า TA (TaQueue.tsx)
// ห้อง A, B = 3 บล็อก x 3 ที่นั่ง, ห้อง C = 4 โต๊ะคู่ (ผังมาจาก backend ตามกลุ่มของนักศึกษาในชีท)
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api';
import { Button, PageTitle } from './components';

export type SeatStatus = 'free' | 'waiting' | 'checking';
export type RoomId = 'A' | 'B' | 'C';
export interface Layout { room: RoomId; kind: 'blocks' | 'pairs'; groups: number; perGroup: number; rows: number; seatCount: number }
interface PubSeat { seat: number; type: 'pc' | 'desk'; status: SeatStatus; position: number | null }
interface PubQueue { room: RoomId; roomName: string; layout: Layout; seats: PubSeat[]; mySeat: number | null; waiting: number; checking: number }
export function Legend() {
  return <div className="queue-legend"><span><i className="free" />Free</span><span><i className="waiting" />Waiting</span><span><i className="checking" />Being checked</span></div>;
}

/** ผังห้อง: บล็อกละ perGroup ที่นั่ง เรียงเลขทีละแถวจากซ้ายไปขวา (ห้อง C ล้อมกรอบเป็นโต๊ะคู่) */
export function Room({ layout, seats, mine, onPick }: {
  layout: Layout;
  seats: { seat: number; type: 'pc' | 'desk'; status: SeatStatus; title?: string }[];
  mine?: number | null; onPick: (seat: number) => void;
}) {
  const perRow = layout.groups * layout.perGroup;
  const groups = Array.from({ length: layout.groups }, (_, g) =>
    seats.filter(s => ((s.seat - 1) % perRow) >= g * layout.perGroup && ((s.seat - 1) % perRow) < (g + 1) * layout.perGroup));
  return <div className={`queue-room ${layout.kind}`} style={{ gridTemplateColumns: `repeat(${layout.groups}, minmax(0, 1fr))` }}>{groups.map((list, g) =>
    <div className="queue-group" key={g} style={{ gridTemplateColumns: `repeat(${layout.perGroup}, minmax(0, 1fr))` }}>
      {list.map(s => <button key={s.seat} type="button" title={s.title} aria-label={`Seat ${s.seat}, ${s.status}`}
        className={`queue-seat ${s.type} ${s.status}${mine === s.seat ? ' mine' : ''}`} onClick={() => onPick(s.seat)}>{s.seat}</button>)}
    </div>)}</div>;
}

// ============================ นักศึกษา ============================
export function StudentQueue({ studentId }: { studentId: string }) {
  const [q, setQ] = useState<PubQueue | null>(null);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [prevSeat, setPrevSeat] = useState<number | null>(null);

  const load = useCallback(async () => {
    try { setQ(await api.get<PubQueue>(`/queue?studentId=${encodeURIComponent(studentId)}`)); setErr(''); }
    catch (e) { setQ(null); setErr(errorMessage(e)); }
  }, [studentId]);
  useEffect(() => { setQ(null); void load(); const t = window.setInterval(load, 4000); return () => window.clearInterval(t); }, [load]);

  const mySeat = q?.mySeat ?? null;
  const mine = q?.seats.find(s => s.seat === mySeat);
  // คำขอของเราจบแล้ว (TA ตรวจเสร็จ/ถูกลบ): ที่นั่งกลับเป็นว่าง
  useEffect(() => {
    if (!q) return;
    if (prevSeat && !mySeat) setMsg(`Seat ${prevSeat} is clear. Call again if you still need a check.`);
    setPrevSeat(mySeat);
  }, [mySeat]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (fn: () => Promise<void>) => { setBusy(true); setErr(''); try { await fn(); await load(); } catch (e) { setErr(errorMessage(e)); } finally { setBusy(false); } };
  const call = (seat: number) => act(async () => { await api.post('/queue/call', { seat, studentId }); setPick(null); setMsg(''); });
  const cancel = () => act(async () => { await api.post('/queue/cancel', { studentId }); setPick(null); setPrevSeat(null); setMsg('Request cancelled.'); });

  const onPick = (seat: number) => {
    const s = q?.seats.find(x => x.seat === seat);
    if (!s || s.status === 'checking') return;
    if (s.status === 'waiting' && seat !== mySeat) return;
    setMsg(''); setErr(''); setPick(seat);
  };
  const picked = q?.seats.find(s => s.seat === pick);

  return <>
    <PageTitle eyebrow="STUDENT PORTAL" title="Check queue" description={`${q ? `${q.roomName}. ` : ''}Tap the seat you're sitting at to call a TA to check your assignment.`}/>
    {err && <div className="api-banner" role="alert"><span>{err}</span><button onClick={() => { setErr(''); void load(); }}>Retry</button></div>}
    {mine && mine.status === 'waiting' && <div className="queue-status waiting">You're in the queue at seat {mine.seat}. {mine.position === 1 ? "You're next." : `${(mine.position ?? 1) - 1} ahead of you.`}</div>}
    {mine && mine.status === 'checking' && <div className="queue-status checking">A TA is checking seat {mine.seat} now.</div>}
    {msg && <div className="queue-status">{msg}</div>}
    {(q || !err) && <div className="queue-panel">
      <div className="queue-head"><Legend/>{q && <span className="inline-note">{q.waiting} waiting · {q.checking} being checked</span>}</div>
      {!q ? <p className="inline-note">Loading the seat map…</p> :
        <Room layout={q.layout} mine={mySeat} onPick={onPick} seats={q.seats}/>}
    </div>}
    {pick && picked && <div className="queue-confirm" role="dialog" aria-label={`Seat ${pick}`}>
      {picked.status === 'waiting'
        ? <><strong>Seat {pick}</strong><span>Cancel your request?</span><Button variant="danger" disabled={busy} onClick={() => void cancel()}>Cancel request</Button></>
        : <><strong>Seat {pick}</strong><span>Call a TA as {studentId}?</span><Button variant="primary" disabled={busy} onClick={() => void call(pick)}>Call TA</Button></>}
      <Button variant="ghost" onClick={() => setPick(null)}>Close</Button>
    </div>}
  </>;
}

