// คิวตรวจงาน: นักศึกษากดที่นั่งเพื่อเรียก TA, TA กดเริ่มตรวจ/ตรวจเสร็จ
// แต่ละห้อง (A/B/C) มีผังและคิวแยกกัน นักศึกษาเห็นเฉพาะห้องของตัวเอง (ตามคอลัมน์ group ในชีท)
import { Router, type Response } from 'express';
import { z } from 'zod';
import { requireTa } from '../auth.js';
import { all, audit, get, run } from '../db.js';
import { allSeats, isRoom, isSeat, ROOM_IDS, ROOM_SCHEDULE, roomLayout, type RoomId } from '../queue/layout.js';
import { getRoster } from '../queue/sheet.js';
import { allow, nowIso } from '../util.js';

type Entry = ReturnType<typeof all>[number];
const active = (room?: RoomId) => (room
  ? all("select * from queue_entries where status in ('waiting','checking') and room = ? order by created_at, id", room)
  : all("select * from queue_entries where status in ('waiting','checking') order by created_at, id"));
const secondsSince = (iso: string) => Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
const inQueue = "status in ('waiting','checking')";

/** ตำแหน่งในคิวของแต่ละที่นั่งที่กำลังรอ (1 = คนถัดไป) ภายในห้องเดียว */
function positions(entries: Entry[]): Map<number, number> {
  const m = new Map<number, number>();
  entries.filter((e) => e.status === 'waiting').forEach((e, i) => m.set(e.seat, i + 1));
  return m;
}

/** หาห้องของนักศึกษาจากชีท */
async function roomOf(studentId: string): Promise<{ ok: true; room: RoomId; name: string } | { ok: false; status: number; error: string }> {
  const { students } = await getRoster();
  if (!students.size) return { ok: false, status: 503, error: "The class list isn't available right now. Ask a TA." };
  const s = students.get(studentId);
  if (!s) return { ok: false, status: 403, error: `Student ID ${studentId} is not in the class list. Check the ID or ask a TA.` };
  if (!s.room) return { ok: false, status: 409, error: "Your room isn't set yet. Ask a TA." };
  return { ok: true, room: s.room, name: s.name };
}

// ======================= นักศึกษา (ไม่ต้อง login) =======================
export const publicQueueRouter = Router();
const idQuery = z.object({ studentId: z.string().trim().min(1).max(32) });

publicQueueRouter.get('/queue', async (req, res) => {
  const q = idQuery.safeParse(req.query);
  if (!q.success) return res.status(400).json({ error: 'Student ID is required' });
  const r = await roomOf(q.data.studentId);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  const entries = active(r.room), pos = positions(entries);
  const status = new Map(entries.map((e) => [e.seat, e.status as 'waiting' | 'checking']));
  const mine = entries.find((e) => e.student_id === q.data.studentId);
  res.json({
    room: r.room, roomName: ROOM_SCHEDULE[r.room].name, layout: roomLayout(r.room),
    seats: allSeats(r.room).map((s) => ({ seat: s.seat, type: s.type, status: status.get(s.seat) ?? 'free', position: pos.get(s.seat) ?? null })), // ไม่ส่งชื่อ/รหัสให้นักศึกษา
    mySeat: mine?.seat ?? null,
    waiting: pos.size, checking: entries.length - pos.size,
  });
});

const callBody = z.object({ seat: z.number().int(), studentId: z.string().trim().min(1).max(32) });

publicQueueRouter.post('/queue/call', async (req, res) => {
  const b = callBody.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid seat or student ID' });
  const { seat, studentId } = b.data;
  // จำกัดตามรหัสนักศึกษาเท่านั้น (ไม่จำกัดตาม IP เพราะทั้งห้องใช้ Wi-Fi เดียวกันจะเห็นเป็น IP เดียว)
  if (!allow(`queue:${studentId}`, 6, 60_000)) return res.status(429).json({ error: 'Too many requests. Wait a moment and try again.' });
  const r = await roomOf(studentId);
  if (!r.ok) return res.status(r.status).json({ error: r.error });
  if (!isSeat(r.room, seat)) return res.status(400).json({ error: 'Invalid seat' });
  if (get(`select 1 as x from queue_entries where ${inQueue} and student_id = ?`, studentId)) return res.status(409).json({ error: 'You are already in the queue' });
  if (get(`select 1 as x from queue_entries where ${inQueue} and room = ? and seat = ?`, r.room, seat)) return res.status(409).json({ error: `Seat ${seat} is already in the queue` });
  const ins = run('insert into queue_entries (room, seat, student_id, student_name, created_at) values (?,?,?,?,?)', r.room, seat, studentId, r.name, nowIso());
  res.status(201).json({ id: Number(ins.lastInsertRowid), seat, position: positions(active(r.room)).get(seat) ?? null });
});

publicQueueRouter.post('/queue/cancel', (req, res) => {
  const b = idQuery.safeParse(req.body);
  if (!b.success) return res.status(400).json({ error: 'Invalid request' });
  const e = get("select * from queue_entries where status = 'waiting' and student_id = ?", b.data.studentId);
  if (!e) return res.status(404).json({ error: 'No waiting request found for you' });
  run("update queue_entries set status = 'cancelled', finished_at = ? where id = ?", nowIso(), e.id);
  res.json({ ok: true });
});

// ======================= TA =======================
export const taQueueRouter = Router();
taQueueRouter.use(requireTa);
const who = (res: Response): string => res.locals.user.username;

taQueueRouter.get('/', async (_req, res) => {
  const roster = await getRoster(), entries = active();
  const today = new Date().toISOString().slice(0, 10);
  const done = all("select room, created_at, started_at from queue_entries where status = 'done' and finished_at like ?", `${today}%`);
  const statsOf = (room: RoomId) => {
    const rows = done.filter((d) => d.room === room);
    const waits = rows.filter((d) => d.started_at).map((d) => (Date.parse(d.started_at) - Date.parse(d.created_at)) / 1000);
    return { servedToday: rows.length, avgWaitSec: waits.length ? Math.round(waits.reduce((x, y) => x + y, 0) / waits.length) : null };
  };
  const counts: Record<string, number> = { A: 0, B: 0, C: 0 };
  for (const s of roster.students.values()) if (s.room) counts[s.room]++;
  res.json({
    sheet: { source: roster.source, updatedAt: roster.updatedAt, error: roster.error, warnings: roster.warnings, students: roster.students.size, byRoom: counts },
    rooms: ROOM_IDS.map((room) => {
      const list = entries.filter((e) => e.room === room), pos = positions(list), bySeat = new Map(list.map((e) => [e.seat, e]));
      return {
        room, layout: roomLayout(room), schedule: ROOM_SCHEDULE[room], stats: statsOf(room),
        seats: allSeats(room).map((s) => {
          const e = bySeat.get(s.seat);
          return { seat: s.seat, type: s.type, zone: s.zone, studentId: e?.student_id ?? '', name: e?.student_name ?? '', status: e?.status ?? 'free', position: pos.get(s.seat) ?? null };
        }),
      };
    }),
    entries: entries.map((e) => {
      const room = e.room as RoomId, pos = positions(entries.filter((x) => x.room === room));
      return {
        id: e.id, room, seat: e.seat, zone: isSeat(room, e.seat) ? allSeats(room)[e.seat - 1].zone : '', studentId: e.student_id, name: e.student_name,
        status: e.status, ta: e.ta, waitingSec: secondsSince(e.created_at), position: pos.get(e.seat) ?? null,
      };
    }),
  });
});

taQueueRouter.post('/refresh', async (_req, res) => { await getRoster(true); res.json({ ok: true }); });

/** TA เรียกแทนนักศึกษา: ระบุห้อง ที่นั่ง และรหัส (ไม่ต้องยืนยันตัวตน) */
taQueueRouter.post('/call', async (req, res) => {
  const b = z.object({ room: z.string(), seat: z.number().int(), studentId: z.string().trim().min(1).max(32) }).safeParse(req.body);
  if (!b.success || !isRoom(b.data.room) || !isSeat(b.data.room, b.data.seat)) return res.status(400).json({ error: 'Enter a room, a seat and a student ID' });
  const { room, seat, studentId } = b.data;
  const s = (await getRoster()).students.get(studentId);
  if (!s) return res.status(404).json({ error: `Student ID ${studentId} is not in the roster sheet` });
  if (get(`select 1 as x from queue_entries where ${inQueue} and ((room = ? and seat = ?) or student_id = ?)`, room, seat, studentId)) return res.status(409).json({ error: 'That seat or student is already in the queue' });
  run('insert into queue_entries (room, seat, student_id, student_name, created_at) values (?,?,?,?,?)', room, seat, studentId, s.name, nowIso());
  audit(who(res), 'queue-call', 'seat', `${room}${seat}`, studentId);
  res.status(201).json({ ok: true });
});

const entryAction = (action: 'start' | 'done' | 'cancel') => (req: any, res: Response) => {
  const e = get('select * from queue_entries where id = ?', Number(req.params.id));
  if (!e || !['waiting', 'checking'].includes(e.status)) return res.status(404).json({ error: 'Queue entry not found or already finished' });
  if (action === 'start') {
    if (e.status !== 'waiting') return res.status(409).json({ error: `Already being checked by ${e.ta}` });
    run("update queue_entries set status = 'checking', started_at = ?, ta = ? where id = ?", nowIso(), who(res), e.id);
  } else if (action === 'done') {
    if (e.status !== 'checking') return res.status(409).json({ error: 'Start checking first' });
    run("update queue_entries set status = 'done', finished_at = ? where id = ?", nowIso(), e.id);
  } else run("update queue_entries set status = 'cancelled', finished_at = ?, ta = coalesce(ta, ?) where id = ?", nowIso(), who(res), e.id);
  audit(who(res), `queue-${action}`, 'seat', `${e.room}${e.seat}`, e.student_id);
  res.json({ ok: true });
};
taQueueRouter.post('/entries/:id/start', entryAction('start'));
taQueueRouter.post('/entries/:id/done', entryAction('done'));
taQueueRouter.post('/entries/:id/cancel', entryAction('cancel'));

/** ล้างคิว (ทุกห้อง หรือเฉพาะห้องที่ส่งมา) */
taQueueRouter.post('/clear', (req, res) => {
  const room = isRoom(req.body?.room) ? req.body.room : null;
  const r = room
    ? run("update queue_entries set status = 'cancelled', finished_at = ? where status in ('waiting','checking') and room = ?", nowIso(), room)
    : run("update queue_entries set status = 'cancelled', finished_at = ? where status in ('waiting','checking')", nowIso());
  audit(who(res), 'queue-clear', 'queue', room ?? 'all', `${r.changes} entries`);
  res.json({ cleared: Number(r.changes) });
});
