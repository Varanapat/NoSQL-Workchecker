// เช็คชื่อฝั่ง TA: แท็บตามคาบ, ผังที่นั่งว่าใครนั่งตรงไหน, รายชื่อตามชีท พร้อมแก้สถานะ และส่งออก CSV
import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, errorMessage } from './api';
import { Badge, Button, EmptyState, Icon, Metric, PageTitle, SearchBox } from './components';
import { Legend, Room, type Layout, type RoomId } from './Queue';

type Status = 'Present' | 'Late' | 'Absent' | 'Not Checked';
interface Student { studentId: string; name: string; status: Status; seat: number | null; zone: string; at: string | null; by: string; guestOf: string | null }
interface TaSeat { seat: number; type: 'pc' | 'desk'; zone: string; status: 'free' | 'present' | 'late'; studentId: string; name: string }
interface Schedule { name: string; day: number; part: 'am' | 'pm'; label: string }
interface AttRoom { room: RoomId; layout: Layout; schedule: Schedule; closed: boolean; lateAfter: string | null; counts: { present: number; late: number; absent: number; notChecked: number; total: number; guests: number; homeChecked: number }; seats: TaSeat[]; students: Student[] }
interface Att { date: string; today: string; days: string[]; store?: 'upstash' | 'memory'; sheet: { source: string; updatedAt: string | null; error: string | null; warnings: string[]; students: number }; rooms: AttRoom[]; everyone: { studentId: string; name: string; room: RoomId | null }[] }

const slot = (s: Schedule) => s.day * 2 + (s.part === 'pm' ? 1 : 0);
const hhmm = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Bangkok' }) : '—');
const STATUSES: Status[] = ['Present', 'Late', 'Absent', 'Not Checked'];
const csvCell = (v: unknown) => { const t = String(v ?? ''); return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
function downloadCsv(name: string, rows: Record<string, unknown>[]) {
  const head = rows.length ? Object.keys(rows[0]) : ['date', 'section', 'student_id', 'name', 'status', 'seat', 'checked_by', 'checked_at'];
  const text = '\uFEFF' + [head.join(','), ...rows.map(r => head.map(h => csvCell(r[h])).join(','))].join('\r\n'); // BOM: ให้ Excel อ่านภาษาไทยถูก
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function defaultRoom(rooms: AttRoom[]): RoomId {
  const now = new Date(), cur = now.getDay() * 2 + (now.getHours() >= 12 ? 1 : 0);
  return (rooms.find(r => slot(r.schedule) === cur) ?? [...rooms].sort((a, b) => ((slot(a.schedule) - cur + 14) % 14) - ((slot(b.schedule) - cur + 14) % 14))[0]).room;
}

export function TaAttendancePage({ onNotice }: { onNotice: (m: string) => void }) {
  const [date, setDate] = useState('');          // '' = วันนี้ (ตามเซิร์ฟเวอร์)
  const [a, setA] = useState<Att | null>(null);
  const [err, setErr] = useState('');
  const [picked, setPicked] = useState<RoomId | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [seatSel, setSeatSel] = useState<number | null>(null);
  const [assignId, setAssignId] = useState('');
  const load = useCallback(async () => { try { setA(await api.get<Att>(`/ta-attendance${date ? `?date=${date}` : ''}`)); setErr(''); } catch (e) { setErr(errorMessage(e)); } }, [date]);
  useEffect(() => { void load(); const t = window.setInterval(() => { if (!document.hidden) void load(); }, 5000); return () => window.clearInterval(t); }, [load]);
  const act = async (fn: () => Promise<unknown>) => { try { await fn(); await load(); } catch (e) { onNotice(errorMessage(e)); } };

  const tab: RoomId | null = a ? picked ?? defaultRoom(a.rooms) : null;
  const room = a?.rooms.find(r => r.room === tab);
  const sessions = a ? [...a.rooms].sort((x, y) => slot(x.schedule) - slot(y.schedule)) : [];
  const isToday = !!a && a.date === a.today;
  const cur = new Date().getDay() * 2 + (new Date().getHours() >= 12 ? 1 : 0);
  const rows = useMemo(() => (room?.students ?? []).map((s, i) => ({ ...s, no: i + 1 }))
    .filter(s => `${s.studentId} ${s.name}`.toLowerCase().includes(search.toLowerCase()) && (filter === 'All' || s.status === filter)), [room, search, filter]);
  const setStatus = (s: Student, status: Status, seat?: number) => act(() => api.post('/ta-attend', { date: a!.date, room: tab, studentId: s.studentId, status, ...(seat ? { seat } : {}) }));
  const selSeat = room?.seats.find(s => s.seat === seatSel);
  const selStudent = selSeat?.studentId ? room?.students.find(s => s.studentId === selSeat.studentId) : undefined;
  const inRoom = new Map((room?.students ?? []).map(s => [s.studentId, s.status]));
  const free = (a?.everyone ?? []).filter(x => { const st = inRoom.get(x.studentId); return !st || st === 'Not Checked' || st === 'Absent'; });
  const unchecked = free.filter(x => x.room === tab), others = free.filter(x => x.room !== tab);
  const exportAll = () => act(async () => { const r = await api.get<{ rows: Record<string, unknown>[] }>('/ta-attendance-export'); downloadCsv('attendance.csv', r.rows); });

  return <>
    <PageTitle eyebrow="CLASSROOM" title="Attendance" description="Students check themselves in by seat and name. Fix anything here; the export covers every day."
      action={<div className="inline-actions">
        <input type="date" className="select" aria-label="Date" value={a?.date ?? ''} max={a?.today} onChange={e => { setDate(e.target.value === a?.today ? '' : e.target.value); setSeatSel(null); }}/>
        <Button icon="download" onClick={() => void exportAll()}>Export CSV</Button>
        {isToday && room && <Button variant={room.closed ? 'primary' : 'secondary'} onClick={() => void act(() => api.post('/ta-attend-open', { room: tab, closed: !room.closed }))}>{room.closed ? `Reopen check-in` : `Close check-in`}</Button>}
      </div>}/>
    {err && <div className="api-banner" role="alert"><span>{err}</span><button onClick={() => void load()}>Retry</button></div>}
    {a && <>
      {a.store === 'memory' && window.location.hostname !== 'localhost' && <div className="api-banner" role="alert"><span>Storage isn't connected, so attendance can reset at any time. In Vercel, open Storage and connect an Upstash Redis database (see the README).</span></div>}
      {a.sheet.error && <div className="api-banner" role="alert"><span>Roster sheet: {a.sheet.error}{a.sheet.updatedAt ? ' (showing the last good copy)' : ''}</span></div>}
      {a.sheet.warnings.length > 0 && <div className="queue-warn"><strong>Check the roster sheet</strong><ul>{a.sheet.warnings.slice(0, 6).map(w => <li key={w}>{w}</li>)}</ul></div>}
      {!isToday && <div className="queue-status">Showing {a.date}. Changes here edit that day's record.</div>}
      <div className="queue-tabs" role="tablist" aria-label="Class session">
        {sessions.map(r => <button key={r.room} role="tab" aria-selected={tab === r.room} className={tab === r.room ? 'on' : ''} onClick={() => { setPicked(r.room); setSeatSel(null); }}>
          <b>{r.schedule.name}</b>{isToday && slot(r.schedule) === cur && <em>Now</em>}<small>{r.counts.homeChecked}/{r.counts.total}{r.counts.guests > 0 ? ` +${r.counts.guests}` : ''}</small>{r.closed && <small>closed</small>}</button>)}
      </div>
      {room && <>
        <div className="metric-row">
          <Metric label="Present" value={room.counts.present} detail={room.counts.guests > 0 ? `incl. ${room.counts.guests} from other sections` : undefined}/>
          <Metric label="Late" value={room.counts.late} detail={room.lateAfter ? `After ${room.lateAfter}` : 'No late rule set'}/>
          <Metric label="Absent (marked)" value={room.counts.absent}/>
          <Metric label="Not checked" value={room.counts.notChecked} detail={`of ${room.counts.total} students`}/>
        </div>
        <div className="queue-ta-grid att-grid">
          <div>
            <div className="toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search name or ID"/>
              <select className="select" aria-label="Filter" value={filter} onChange={e => setFilter(e.target.value)}><option value="All">All statuses</option>{STATUSES.map(s => <option key={s}>{s}</option>)}</select></div>
            <div className="table-wrap"><table><thead><tr><th>#</th><th>STUDENT</th><th>STATUS</th><th>SEAT</th><th>TIME</th><th>SET</th></tr></thead><tbody>
              {rows.map(s => <tr key={s.studentId}>
                <td>{s.no}</td>
                <td><strong>{s.name || 'No name'}</strong><div className="metric-detail">{s.studentId}{s.guestOf ? ` · Guest from ${s.guestOf}` : ''}</div></td>
                <td><Badge value={s.status}/>{s.by && s.by !== 'self' && <div className="metric-detail">by {s.by}</div>}</td>
                <td>{s.seat ?? '—'}{s.seat && <div className="metric-detail">{s.zone}</div>}</td>
                <td>{s.status === 'Not Checked' ? '—' : hhmm(s.at)}</td>
                <td><select className="att-status" aria-label={`Status of ${s.name}`} value={s.status} onChange={e => void setStatus(s, e.target.value as Status)}>{STATUSES.map(x => <option key={x}>{x}</option>)}</select></td>
              </tr>)}</tbody></table>
              {!rows.length && <EmptyState title={room.students.length ? 'No students match' : 'No students in this class'} detail={room.students.length ? 'Try a different search or filter.' : 'Check the group column in the roster sheet, then press Refresh on the Check queue page.'}/>}
            </div>
          </div>
          <div className="queue-panel">
            <div className="queue-head"><Legend kind="attendance"/><span className="inline-note">Tap a seat to see or assign</span></div>
            <div className="queue-room-block">
              <div className="queue-room-title">{room.schedule.name}<span>{room.schedule.label} · {room.layout.seatCount} seats · {room.layout.kind === 'pairs' ? 'double desks' : 'blocks of 3'}</span></div>
              <Room layout={room.layout} mine={seatSel} onPick={seat => { setSeatSel(seat); setAssignId(''); }}
                seats={room.seats.map(s => ({ seat: s.seat, type: s.type, status: s.status, title: `Seat ${s.seat} · ${s.zone}${s.name ? ` · ${s.name}` : ''}` }))}/>
            </div>
            {selSeat && (selStudent
              ? <div className="queue-confirm assign"><strong>Seat {selSeat.seat} · {selStudent.name}</strong><span className="inline-note">{selStudent.studentId} · {selSeat.zone} · {selStudent.status} at {hhmm(selStudent.at)}</span>
                <div className="who-row"><Button onClick={() => void setStatus(selStudent, selStudent.status === 'Late' ? 'Present' : 'Late')}>Mark {selStudent.status === 'Late' ? 'present' : 'late'}</Button>
                  <Button variant="danger" onClick={() => void act(async () => { await setStatus(selStudent, 'Not Checked'); setSeatSel(null); })}>Remove check-in</Button><Button variant="ghost" onClick={() => setSeatSel(null)}>Close</Button></div></div>
              : <form className="queue-confirm assign" onSubmit={e => { e.preventDefault(); const s = free.find(x => x.studentId === assignId); if (s) void act(async () => { await setStatus({ studentId: s.studentId } as Student, 'Present', selSeat.seat); setSeatSel(null); }); }}>
                <strong>{room.schedule.name} · seat {selSeat.seat}</strong>
                <div className="who-row"><select className="select" style={{ flex: 1, minWidth: 180 }} aria-label="Student" value={assignId} onChange={e => setAssignId(e.target.value)}>
                  <option value="">Choose a student…</option>{unchecked.map(s => <option key={s.studentId} value={s.studentId}>{s.name || s.studentId}{inRoom.get(s.studentId) === 'Absent' ? ' (marked absent)' : ''}</option>)}{others.length > 0 && <optgroup label="Other sections (guest)">{others.map(s => <option key={s.studentId} value={s.studentId}>{s.name || s.studentId}</option>)}</optgroup>}</select>
                  <Button variant="primary" type="submit" disabled={!assignId}>Check in here</Button><Button variant="ghost" type="button" onClick={() => setSeatSel(null)}>Close</Button></div></form>)}
          </div>
        </div>
      </>}
    </>}
    {!a && !err && <p className="inline-note"><Icon name="clock" size={14}/> Loading…</p>}
  </>;
}
