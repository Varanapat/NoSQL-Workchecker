// คิวตรวจงานฝั่ง TA: แท็บตามคาบเรียน (ชื่อวิชา/เซค) แสดงคิวและผังห้องของคาบนั้น
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from './api';
import { Button, Metric, PageTitle } from './components';
import { Legend, Room, isNow, roomTitle, seatText, type Layout, type RoomId, type RoomInfo, type SeatStatus } from './Queue';

interface TaSeat { seat: number; label: number | null; type: 'pc' | 'desk'; zone: string; studentId: string; name: string; status: SeatStatus; position: number | null }
interface Entry { id: number; room: RoomId; seat: number; label: number | null; zone: string; studentId: string; name: string; status: 'waiting' | 'checking'; ta: string | null; waitingSec: number; position: number | null }
interface TaQueue {
  store?: 'upstash' | 'memory';
  sheet: { source: string; updatedAt: string | null; error: string | null; warnings: string[]; students: number; bySection: Record<string, number> };
  rooms: { room: RoomId; layout: Layout; info: RoomInfo; stats: { servedToday: number; avgWaitSec: number | null }; seats: TaSeat[] }[];
  entries: Entry[];
}

/** ห้องที่มีกลุ่มกำลังสอนอยู่ตามเวลาเครื่อง; ถ้าไม่มี เลือกห้องที่มีคนรอมากสุด; ไม่มีอีกก็ห้องแรก */
function defaultRoom(rooms: TaQueue['rooms'], entries: Entry[]): RoomId {
  const live = rooms.find(r => isNow(r.info));
  if (live) return live.room;
  const busiest = [...rooms].sort((a, b) => entries.filter(e => e.room === b.room).length - entries.filter(e => e.room === a.room).length)[0];
  return busiest.room;
}
const mins = (s: number) => (s < 60 ? `${s}s` : `${Math.round(s / 60)} min`);

export function TaQueuePage({ onNotice }: { onNotice: (m: string) => void }) {
  const [q, setQ] = useState<TaQueue | null>(null);
  const [err, setErr] = useState('');
  const [picked, setPicked] = useState<RoomId | null>(null); // null = ตามคาบที่กำลังสอน
  const [callSeat, setCallSeat] = useState<{ room: RoomId; seat: number } | null>(null);
  const [callId, setCallId] = useState('');
  const load = useCallback(async () => { try { setQ(await api.get<TaQueue>('/ta-queue')); setErr(''); } catch (e) { setErr(errorMessage(e)); } }, []);
  useEffect(() => { void load(); const t = window.setInterval(() => { if (!document.hidden) void load(); }, 5000); return () => window.clearInterval(t); }, [load]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { onNotice(errorMessage(e)); } };

  const sessions = q ? q.rooms : [];
  const tab: RoomId | null = q ? picked ?? defaultRoom(q.rooms, q.entries) : null;
  const room = q?.rooms.find(r => r.room === tab);
  const roomName = (r: RoomId) => (() => { const i = q?.rooms.find(x => x.room === r)?.info; return i ? roomTitle(i) : r; })();
  const entries = q ? q.entries.filter(e => e.room === tab).sort((a, b) => (a.status === b.status ? 0 : a.status === 'checking' ? -1 : 1)) : [];
  const count = (r: RoomId) => q?.entries.filter(e => e.room === r).length ?? 0;
  const clear = () => {
    if (tab && window.confirm(`Clear everyone from the queue in ${room ? roomTitle(room.info) : ''}?`)) void act(() => api.post('/ta-clear', { room: tab }));
  };

  return <>
    <PageTitle eyebrow="GRADING" title="Check queue" description="Students pick their seat and their student ID to call you. Names come from the roster sheet."
      action={<div className="inline-actions">
        <Button onClick={() => void act(() => api.post('/ta-refresh'))}>Refresh sheet</Button>
        <Button variant="danger" onClick={clear}>Clear {room ? roomTitle(room.info) : ''}</Button>
      </div>}/>
    {err && <div className="api-banner" role="alert"><span>{err}</span><button onClick={() => void load()}>Retry</button></div>}
    {q && <>
      {q.store === 'memory' && window.location.hostname !== 'localhost' && <div className="api-banner" role="alert"><span>Queue storage isn't connected, so the queue can reset at any time. In Vercel, open Storage and connect an Upstash Redis database (see the README).</span></div>}
      {q.sheet.error && <div className="api-banner" role="alert"><span>Roster sheet: {q.sheet.error}{q.sheet.updatedAt ? ' (showing the last good copy)' : ''}</span></div>}
      {q.sheet.warnings.length > 0 && <div className="queue-warn"><strong>Check the roster sheet</strong><ul>{q.sheet.warnings.slice(0, 6).map(w => <li key={w}>{w}</li>)}</ul>{q.sheet.warnings.length > 6 && <span>and {q.sheet.warnings.length - 6} more</span>}</div>}
      <div className="queue-tabs" role="tablist" aria-label="Class session">
        {sessions.map(r => <button key={r.room} role="tab" aria-selected={tab === r.room} className={tab === r.room ? 'on' : ''} onClick={() => { setPicked(r.room); setCallSeat(null); }}>
          <b>{roomTitle(r.info)}</b>
          {isNow(r.info) && <em>Now</em>}
          {count(r.room) > 0 && <span>{count(r.room)}</span>}</button>)}
      </div>
      <div className="metric-row">
        <Metric label="Waiting" value={entries.filter(e => e.status === 'waiting').length}/>
        <Metric label="Being checked" value={entries.filter(e => e.status === 'checking').length}/>
        <Metric label="Checked today" value={room?.stats.servedToday ?? 0} detail={room?.stats.avgWaitSec == null ? undefined : `Avg wait ${mins(room.stats.avgWaitSec)}`}/>
        <Metric label="Students in sheet" value={q.sheet.students} detail={q.sheet.updatedAt ? `Synced ${new Date(q.sheet.updatedAt).toLocaleTimeString()}` : 'Sheet not loaded'}/>
      </div>
      <div className="queue-ta-grid">
        <div className="queue-panel">
          <div className="queue-head"><strong>Queue</strong></div>
          {!entries.length ? <p className="inline-note">No one is waiting.</p> : <div className="queue-list">{entries.map(e => <div className={`queue-row ${e.status}`} key={e.id}>
            <span className="queue-pos">{e.status === 'checking' ? '…' : `#${e.position}`}</span>
            <div className="queue-who"><strong>{e.label ? `Seat ${e.label}` : 'Small desk'} · {e.name || 'No name'}</strong><small>{e.studentId} · {roomName(e.room)} · {e.zone} · {e.status === 'checking' ? `checking (${e.ta})` : `waiting ${mins(e.waitingSec)}`}</small></div>
            {e.status === 'waiting'
              ? <Button variant="primary" onClick={() => void act(() => api.post('/ta-entry', { room: e.room, seat: e.seat, id: e.id, action: 'start' }))}>Check</Button>
              : <Button variant="primary" onClick={() => void act(() => api.post('/ta-entry', { room: e.room, seat: e.seat, id: e.id, action: 'done' }))}>Done</Button>}
            <button className="text-button" onClick={() => void act(() => api.post('/ta-entry', { room: e.room, seat: e.seat, id: e.id, action: 'cancel' }))}>Remove</button>
          </div>)}</div>}
        </div>
        <div className="queue-panel">
          <div className="queue-head"><Legend/><span className="inline-note">Tap a free seat to call for a student</span></div>
          {room && [room].map(r => <div key={r.room} className="queue-room-block">
            <div className="queue-room-title">{roomTitle(r.info)}<span>{r.layout.kind === 'pairs' ? `${r.layout.seatCount} seats · double desks` : `${r.layout.seatCount * 2 / 3} numbered desks + ${r.layout.seatCount / 3} small desks (no number) · blocks of 3`}</span></div>
            <Room layout={r.layout} mine={callSeat?.room === r.room ? callSeat.seat : null}
              onPick={seat => { if (r.seats.find(x => x.seat === seat)?.status === 'free') { setCallSeat({ room: r.room, seat }); setCallId(''); } }}
              seats={r.seats.map(s => ({ seat: s.seat, label: s.label, type: s.type, status: s.status, title: `${roomTitle(r.info)} · ${s.label ? `seat ${s.label}` : 'small desk'} · ${s.zone}${s.studentId ? ` · ${s.name || 'No name'} (${s.studentId})` : ''}` }))}/>
          </div>)}
          {callSeat && <form className="queue-confirm" onSubmit={e => { e.preventDefault(); void act(async () => { await api.post('/ta-call', { room: callSeat.room, seat: callSeat.seat, studentId: callId.trim() }); setCallSeat(null); }); }}>
            <strong>{room ? roomTitle(room.info) : ''} · {seatText(room?.seats.find(x => x.seat === callSeat.seat)?.label)}</strong>
            <input autoFocus placeholder="Student ID" value={callId} onChange={e => setCallId(e.target.value)} aria-label="Student ID"/>
            <Button variant="primary" type="submit" disabled={!callId.trim()}>Add to queue</Button>
            <Button variant="ghost" type="button" onClick={() => setCallSeat(null)}>Close</Button>
          </form>}
        </div>
      </div>
    </>}
  </>;
}
