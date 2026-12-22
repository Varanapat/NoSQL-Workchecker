import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { MemoryStore, UpstashStore, buildRoster, createApp, parseCsv, storeFromEnv, type Req, type Roster, type Store } from '../api/index.ts';
import { DEMO_CSV } from '../dev/demo.ts';

const { students, warnings } = buildRoster(parseCsv(DEMO_CSV));
const roster: Roster = { students, warnings, source: 'url', updatedAt: 't', error: null };
const env = { AUTH_SECRET: 'test-secret', TA_USERS: 'demo:demo1234:Demo TA' } as NodeJS.ProcessEnv;
let clock = Date.parse('2026-12-22T08:00:00Z');
let ipSeq = 0; // แต่ละ make() ใช้ IP ของตัวเอง ตัวจำกัดอัตราจึงไม่สะสมข้ามเทสต์

function make(store: Store = new MemoryStore(), e: NodeJS.ProcessEnv = env) {
  const myIp = `10.0.${Math.floor(++ipSeq / 250)}.${ipSeq % 250}`;
  const app = createApp({ store, roster: async () => roster, env: e, now: () => clock });
  const call = async (method: string, path: string, body: any = {}, headers: Record<string, string> = {}, ip = myIp) => {
    const u = new URL(path, 'http://x');
    const res = await app({ method, path: u.pathname, query: u.searchParams, headers, body, ip } as Req);
    return { status: res.status, body: res.body as any, headers: res.headers ?? {} };
  };
  const ta = async () => `Bearer ${(await call('POST', '/api/ta-login', { username: 'demo', password: 'demo1234' })).body.token}`;
  return { app, call, ta };
}

// นักศึกษาพิมพ์รหัสนักศึกษา -> ได้ ref ไว้ยืนยัน
const lookup = async (call: ReturnType<typeof make>['call'], id: string, room = '308', headers: Record<string, string> = {}) => call('GET', `/api/lookup?room=${room}&id=${encodeURIComponent(id)}`, {}, headers);

async function flow(store: Store) {
  const { call, ta } = make(store);
  // ยืนยันด้วยรหัสนักศึกษา: ได้ชื่อกลับมา ไม่ส่งรหัสกลับ ไม่มีรายการชื่อให้เปิดดู
  assert.equal((await lookup(call, 'x')).status, 400, 'too short');
  assert.equal((await lookup(call, '99999999')).status, 404, 'not in the sheet');
  const l = await lookup(call, '65000004');
  assert.deepEqual([l.status, l.body.name, l.body.home, l.body.section], [200, 'Anan Srisuk', true, null]);
  assert.equal(JSON.stringify(l.body).includes('65000004'), false, 'student ID is not echoed back');
  const cross = (await lookup(call, '65000004', '203')).body; // ย้ายวันมาเรียนกลุ่ม B ได้
  assert.deepEqual([cross.home, cross.section], [false, 'IT (SEC 1)']);
  assert.equal((await call('GET', '/api/search?room=308&q=srisuk')).status, 404, 'no name search any more');
  assert.equal((await call('GET', '/api/attend-names?room=308')).status, 404, 'no public name list');

  // เรียก TA
  const anan = l.body, other = (await lookup(call, '65000001')).body;
  const c1 = await call('POST', '/api/call', { room: '308', seat: 12, ref: anan.ref });
  assert.equal(c1.status, 201); assert.equal(c1.body.position, 1); assert.ok(c1.body.ticket);
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 12, ref: other.ref })).status, 409, 'seat already taken');
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 13, ref: anan.ref })).status, 409, 'same student twice');
  assert.equal((await call('POST', '/api/call', { room: '203', seat: 5, ref: anan.ref })).status, 409, 'already queued in another session');
  assert.equal((await call('POST', '/api/call', { room: '203', seat: 5, ref: 'not-a-ref' })).status, 404, 'unknown name');
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 999, ref: anan.ref })).status, 400);

  const st = await call('GET', '/api/state?room=308');
  assert.match(st.headers['cache-control'], /s-maxage=3/);
  const seat12 = st.body.seats.find((s: any) => s.seat === 12);
  assert.deepEqual([seat12.status, seat12.position, seat12.eid], ['waiting', 1, c1.body.eid]);
  assert.equal(JSON.stringify(st.body).includes('Anan'), false, 'public state must not contain names');
  assert.equal(st.body.waiting, 1);

  // ยกเลิก ต้องมี ticket ของตัวเอง
  assert.equal((await call('POST', '/api/cancel', { room: '308', seat: 12, ticket: 'nope' })).status, 404);
  assert.equal((await call('POST', '/api/cancel', { room: '308', seat: 12, ticket: c1.body.ticket })).status, 200);
  assert.equal((await call('GET', '/api/state?room=308')).body.waiting, 0);

  // TA
  assert.equal((await call('GET', '/api/ta-queue')).status, 401);
  assert.equal((await call('POST', '/api/ta-login', { username: 'demo', password: 'wrong' })).status, 401);
  const auth = { authorization: await ta() };
  const c2 = await call('POST', '/api/call', { room: '308', seat: 3, ref: other.ref });
  clock += 90_000;
  const q = (await call('GET', '/api/ta-queue', {}, auth)).body;
  assert.equal(q.entries.length, 1); assert.equal(q.entries[0].name, other.name); assert.ok(q.entries[0].studentId.startsWith('6500000'));
  assert.equal(q.entries[0].waitingSec, 90); assert.equal(q.sheet.students, 10);
  const e = q.entries[0];
  assert.equal((await call('POST', '/api/ta-entry', { room: '308', seat: e.seat, id: e.id, action: 'done' }, auth)).status, 409, 'must start first');
  assert.equal((await call('POST', '/api/ta-entry', { room: '308', seat: e.seat, id: e.id, action: 'start' }, auth)).status, 200);
  assert.equal((await call('GET', '/api/state?room=308')).body.checking, 1);
  assert.equal((await call('POST', '/api/ta-entry', { room: '308', seat: e.seat, id: e.id, action: 'start' }, auth)).status, 409);
  clock += 60_000;
  assert.equal((await call('POST', '/api/ta-entry', { room: '308', seat: e.seat, id: e.id, action: 'done' }, auth)).status, 200);
  const after = (await call('GET', '/api/ta-queue', {}, auth)).body;
  assert.equal(after.entries.length, 0);
  assert.deepEqual([after.rooms[0].stats.servedToday, after.rooms[0].stats.avgWaitSec], [1, 90]);
  assert.equal(c2.status, 201);

  // TA เรียกแทน + ล้างคิว
  assert.equal((await call('POST', '/api/ta-call', { room: '203', seat: 2, studentId: '65000005' }, auth)).status, 201);
  assert.equal((await call('POST', '/api/ta-call', { room: '203', seat: 3, studentId: '65000005' }, auth)).status, 409);
  assert.equal((await call('POST', '/api/ta-call', { room: '203', seat: 3, studentId: '99999999' }, auth)).status, 404);
  assert.equal((await call('POST', '/api/ta-clear', { room: '203' }, auth)).body.cleared, 1);
  assert.equal((await call('POST', '/api/ta-call', { room: '203', seat: 3, studentId: '65000005' }, auth)).status, 201, 'cleared student can queue again');
}

test('full call-a-TA flow (in-memory store)', async () => { await flow(new MemoryStore()); });

test('class code is optional; if CLASS_CODE is set it is still enforced', async () => {
  const { call } = make(new MemoryStore(), { ...env, CLASS_CODE: 'sec1-2026' });
  assert.equal((await call('GET', '/api/rooms')).body.classCode, true);
  const denied = await lookup(call, '65000001');
  assert.equal(denied.status, 403); assert.equal(denied.body.needCode, true);
  assert.equal((await lookup(call, '65000001', '308', { 'x-class-code': 'wrong' })).status, 403);
  assert.equal((await lookup(call, '65000001', '308', { 'x-class-code': 'sec1-2026' })).status, 200);
  assert.equal((await call('GET', '/api/state?room=308')).status, 200, 'seat map stays open (no names)');
  const open = make(); // ไม่ตั้งรหัส: ใช้ได้เลย
  assert.equal((await lookup(open.call, '65000001')).status, 200);
});

test('the same flow works through the Upstash REST client', async () => {
  // เซิร์ฟเวอร์จำลองคำสั่ง Redis ที่ใช้ (รูปแบบเดียวกับ Upstash /pipeline) เพื่อทดสอบการเข้ารหัสคำสั่งและการอ่านผล
  const data = new Map<string, Map<string, string>>(); let seq = 0; const seen = new Set<string>();
  const h = (k: string) => { let m = data.get(k); if (!m) data.set(k, (m = new Map())); return m; };
  const server = createServer(async (req, res) => {
    assert.equal(req.headers.authorization, 'Bearer tok'); assert.equal(req.url, '/pipeline');
    let body = ''; for await (const c of req) body += c;
    const out = (JSON.parse(body) as string[][]).map(([cmd, k, ...a]) => {
      seen.add(cmd);
      switch (cmd) {
        case 'HSETNX': if (h(k).has(a[0])) return { result: 0 }; h(k).set(a[0], a[1]); return { result: 1 };
        case 'HGET': return { result: h(k).get(a[0]) ?? null };
        case 'HSET': h(k).set(a[0], a[1]); return { result: 1 };
        case 'HDEL': return { result: a.filter((f) => h(k).delete(f)).length };
        case 'HINCRBY': h(k).set(a[0], String((Number(h(k).get(a[0])) || 0) + Number(a[1]))); return { result: 1 };
        case 'INCR': return { result: ++seq };
        case 'HGETALL': return { result: [...h(k)].flat() };
        default: return { error: `ERR unknown command ${cmd}` };
      }
    });
    res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(out));
  });
  await new Promise<void>((r) => server.listen(0, r));
  try { const up = new UpstashStore(`http://localhost:${(server.address() as any).port}/`, 'tok'); await flow(up); await attendanceFlow(up); }
  finally { server.close(); }
  assert.deepEqual([...seen].sort(), ['HDEL', 'HGET', 'HGETALL', 'HINCRBY', 'HSET', 'HSETNX', 'INCR']);
});

test('a stale "who" record from a cleared queue does not block the student', async () => {
  const store = new MemoryStore(); const { call } = make(store);
  const ref = (await lookup(call, '65000003')).body.ref;
  await store.hset('wc:who', '65000003', '308:7'); // ค้างอยู่แต่ไม่มีรายการในคิวแล้ว
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 8, ref })).status, 201);
});

test('roster parsing accepts Thai headers and section names', () => {
  const r = buildRoster(parseCsv('รหัสนักศึกษา,ชื่อ-สกุล,กลุ่ม\n66000001,สมชาย ใจดี,พ.เช้า\n66000002,สมหญิง รักเรียน,อ.บ่าย\n66000003,ไม่มีกลุ่ม,\n'));
  assert.equal(r.students.get('66000001')?.section, 'C'); assert.equal(r.students.get('66000002')?.section, 'A'); assert.equal(r.students.get('66000003')?.section, null);
  assert.ok(r.warnings.some((w) => /no valid group/.test(w)));
});

async function attendanceFlow(store: Store) {
  const { call, ta } = make(store);
  const who = async (id: string, room = '308') => (await lookup(call, id, room)).body as { ref: string; name: string; done: boolean; home: boolean; section: string | null };
  assert.equal((await lookup(call, '65000007', '308')).body.section, 'DSBA', 'a student from another section can be found');
  assert.equal((await lookup(call, '65000008', '203')).body.home, true);
  const st0 = (await call('GET', '/api/attend-state?room=308')).body;
  assert.deepEqual([st0.seats.length, st0.checkedIn, st0.total, st0.closed], [90, 0, 4, false]);

  // เช็คชื่อ
  const boonmee = await who('65000002'), chanida = await who('65000003'), anan4 = await who('65000004');
  const r1 = await call('POST', '/api/attend', { room: '308', seat: 5, ref: boonmee.ref });
  assert.equal(r1.status, 201); assert.equal(r1.body.status, 'Present'); assert.ok(r1.body.ticket);
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 5, ref: chanida.ref })).status, 409, 'seat taken');
  const again = await call('POST', '/api/attend', { room: '308', seat: 6, ref: boonmee.ref });
  assert.equal(again.status, 409); assert.equal(again.body.already, true);
  assert.equal((await call('POST', '/api/attend', { room: '203', seat: 6, ref: 'not-a-ref' })).status, 404, 'unknown name');
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 0, ref: chanida.ref })).status, 400);
  // ที่นั่งที่ล้มเหลวต้องไม่ค้าง
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 6, ref: chanida.ref })).status, 201);
  const st1 = (await call('GET', '/api/attend-state?room=308')).body;
  assert.equal(st1.checkedIn, 2); assert.equal(st1.seats[4].status, 'present');
  assert.equal(JSON.stringify(st1).includes('Boonmee'), false, 'public map has no names');
  assert.equal((await who('65000002')).done && (await who('65000003')).done, true); assert.equal((await who('65000001')).done, false);

  // เปลี่ยนที่นั่ง = ยกเลิกด้วย ticket ของตัวเอง แล้วเช็คใหม่
  assert.equal((await call('POST', '/api/attend-cancel', { room: '308', ref: boonmee.ref, ticket: 'nope' })).status, 404);
  assert.equal((await call('POST', '/api/attend-cancel', { room: '308', ref: boonmee.ref, ticket: r1.body.ticket })).status, 200);
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 7, ref: boonmee.ref })).status, 201);
  assert.equal((await call('GET', '/api/attend-state?room=308')).body.seats[4].status, 'free');

  // TA
  assert.equal((await call('GET', '/api/ta-attendance')).status, 401);
  const auth = { authorization: await ta() };
  const t = (await call('GET', '/api/ta-attendance', {}, auth)).body;
  assert.equal(t.date, '2026-12-22'); assert.ok(t.days.includes('2026-12-22'));
  const A = t.rooms[0];
  assert.deepEqual(A.counts, { present: 2, late: 0, absent: 0, notChecked: 2, total: 4, guests: 0, homeChecked: 2 });
  assert.deepEqual(A.students.map((x: any) => [x.name, x.status, x.seat]), [['Anchalee Srisuk', 'Not Checked', null], ['Boonmee Chaiyo', 'Present', 7], ['Chanida Wong', 'Present', 6], ['Anan Srisuk', 'Not Checked', null]]);
  assert.equal(A.students[1].by, 'self');
  // TA ปรับสถานะ/ที่นั่ง
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '65000002', status: 'Late' }, auth)).status, 200);
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '65000001', status: 'Present', seat: 6 }, auth)).status, 409, 'seat taken by another');
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '65000001', status: 'Present', seat: 8 }, auth)).status, 200);
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '65000003', status: 'Absent' }, auth)).status, 200);
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '65000003', status: 'Bogus' }, auth)).status, 400);
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '99999999', status: 'Late' }, auth)).status, 404);
  const t2 = (await call('GET', '/api/ta-attendance', {}, auth)).body.rooms[0];
  assert.deepEqual(t2.counts, { present: 1, late: 1, absent: 1, notChecked: 1, total: 4, guests: 0, homeChecked: 2 });
  assert.equal(t2.seats[5].status, 'free', 'absent frees the seat'); assert.equal(t2.seats[7].status, 'present'); assert.equal(t2.seats[6].status, 'late');
  // ที่ถูกทำเครื่องหมายขาด แต่มาถึงแล้วเช็คชื่อเอง -> ได้
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 6, ref: chanida.ref })).status, 201);
  assert.equal((await call('GET', '/api/ta-attendance', {}, auth)).body.rooms[0].students[2].status, 'Present');
  // ปิด/เปิดรับเช็คชื่อ
  assert.equal((await call('POST', '/api/ta-attend-open', { room: '308', closed: true }, auth)).status, 200);
  const closed = await call('POST', '/api/attend', { room: '308', seat: 20, ref: anan4.ref });
  assert.equal(closed.status, 403); assert.match(closed.body.error, /closed/);
  assert.equal((await call('GET', '/api/attend-state?room=308')).body.closed, true);
  assert.equal((await call('POST', '/api/ta-attend-open', { room: '308', closed: false }, auth)).status, 200);
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 20, ref: anan4.ref })).status, 201);
  // ลบการเช็คชื่อ
  assert.equal((await call('POST', '/api/ta-attend', { room: '308', studentId: '65000004', status: 'Not Checked' }, auth)).status, 200);
  assert.equal((await call('GET', '/api/attend-state?room=308')).body.seats[19].status, 'free');

  // ส่งออก: ทุกคนในกลุ่มของวันที่มีข้อมูล
  const ex = (await call('GET', '/api/ta-attendance-export', {}, auth)).body.rows;
  assert.equal(ex.length, 8, 'Tuesday: IT SEC 1 in room 308 (4) + DSBA in room 203 (4)'); assert.deepEqual(Object.keys(ex[0]), ['date', 'room', 'section', 'student_id', 'name', 'status', 'seat', 'checked_by', 'checked_at', 'home_section']);
  assert.equal(ex.find((x: any) => x.student_id === '65000002').status, 'Late');
  assert.equal(ex.find((x: any) => x.student_id === '65000007').status, 'Not Checked');
  assert.equal(ex.find((x: any) => x.student_id === '65000002').section, 'IT (SEC 1)'); assert.equal(ex.find((x: any) => x.student_id === '65000002').room, 'Room 308');
  assert.equal(ex.some((x: any) => x.student_id === '65000005'), false, 'IT SEC 2 students are not expected on Tuesday');
  // วันอื่น
  assert.equal((await call('GET', '/api/ta-attendance?date=2026-12-15', {}, auth)).body.rooms[0].counts.present, 0);
}

test('attendance check-in flow (in-memory store)', async () => { await attendanceFlow(new MemoryStore()); });

test('late status follows LATE_AFTER (Bangkok time, per room)', async () => {
  const { call } = make(new MemoryStore(), { ...env, LATE_AFTER: '308=14:00' } as NodeJS.ProcessEnv);
  const a = (await lookup(call, '65000001', '308')).body.ref, b = (await lookup(call, '65000005', '203')).body.ref;
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 1, ref: a })).body.status, 'Late', '15:00 is after 14:00');
  assert.equal((await call('POST', '/api/attend', { room: '203', seat: 1, ref: b })).body.status, 'Present', 'no rule for room 203');
});

test('storeFromEnv accepts the prefixed variables Vercel creates and ignores the read-only token', () => {
  assert.equal(storeFromEnv({}).kind, 'memory');
  assert.equal(storeFromEnv({ KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 't' } as NodeJS.ProcessEnv).kind, 'upstash');
  assert.equal(storeFromEnv({ DB_WORK_KV_REST_API_URL: 'https://x', DB_WORK_KV_REST_API_TOKEN: 't', DB_WORK_KV_REST_API_READ_ONLY_TOKEN: 'ro' } as NodeJS.ProcessEnv).kind, 'upstash');
  assert.equal(storeFromEnv({ DB_WORK_KV_REST_API_URL: 'https://x', DB_WORK_KV_REST_API_READ_ONLY_TOKEN: 'ro' } as NodeJS.ProcessEnv).kind, 'memory', 'read-only token cannot write');
});

test('a student can check in to another section (leave / moved day) and TA sees them as a guest', async () => {
  const { call, ta } = make(new MemoryStore());
  const anan = (await lookup(call, '65000004', '203')).body; // เรียนกลุ่ม A (IT SEC 1)
  assert.equal(anan.home, false); assert.equal(anan.section, 'IT (SEC 1)');
  const r = await call('POST', '/api/attend', { room: '203', seat: 9, ref: anan.ref });
  assert.equal(r.status, 201);
  assert.equal((await call('GET', '/api/attend-state?room=203')).body.seats[8].status, 'present');
  assert.equal((await lookup(call, '65000004', '308')).body.done, false, 'done is per session');
  assert.equal((await lookup(call, '65000004', '203')).body.done, true);
  const auth = { authorization: await ta() };
  const B = (await call('GET', '/api/ta-attendance', {}, auth)).body.rooms[1];
  assert.deepEqual([B.counts.total, B.counts.guests, B.counts.present, B.counts.notChecked, B.counts.homeChecked], [4, 1, 1, 4, 0]);
  const g = B.students.find((x: any) => x.name === 'Anan Srisuk');
  assert.deepEqual([g.guestOf, g.seat, g.status], ['IT (SEC 1)', 9, 'Present']);
  const A = (await call('GET', '/api/ta-attendance', {}, auth)).body.rooms[0];
  assert.equal(A.students.find((x: any) => x.name === 'Anan Srisuk').status, 'Not Checked', 'home section is unchanged');
  const ex = (await call('GET', '/api/ta-attendance-export', {}, auth)).body.rows;
  const row = ex.find((x: any) => x.student_id === '65000004' && x.room === 'Room 203');
  assert.deepEqual([row.status, row.home_section, row.seat], ['Present', 'IT (SEC 1)', 9]);
  assert.equal(ex.length, 9, '8 expected rows + 1 guest row');
  // TA ปรับสถานะแขกได้ และยกเลิกด้วย ticket ของตัวเอง
  assert.equal((await call('POST', '/api/ta-attend', { room: '203', studentId: '65000004', status: 'Late' }, auth)).status, 200);
  assert.equal((await call('POST', '/api/attend-cancel', { room: '203', ref: anan.ref, ticket: r.body.ticket })).status, 404, 'ticket is dropped after TA edits the status');
});

test('dropdown roster: expected students first (sheet order), others after, with done flags', async () => {
  clock += 120_000; // ตัวจำกัดต่อรหัสนักศึกษาเป็นระดับโมดูล: ขยับเวลาให้พ้นหน้าต่าง 1 นาทีของเทสต์ก่อนหน้า
  const { call, ta } = make(new MemoryStore());
  const get = async (room: string) => (await call('GET', `/api/roster?room=${room}`)).body.people as { ref: string; name: string; tag: string | null; home: boolean; section: string | null; done: boolean }[];
  const p308 = await get('308'); // วันอังคาร: กลุ่ม A (IT SEC 1) ควรมาห้อง 308
  assert.equal(p308.length, 10);
  assert.deepEqual(p308.slice(0, 4).map((x) => x.name), ['Anchalee Srisuk', 'Boonmee Chaiyo', 'Chanida Wong', 'Anan Srisuk']);
  assert.deepEqual(p308.slice(0, 4).map((x) => x.home), [true, true, true, true]);
  assert.equal(p308[4].home, false); assert.equal(p308.find((x) => x.name === 'Dara Pimol')?.section, 'IT (SEC 2)');
  assert.equal(JSON.stringify(p308).includes('6500000'), false, 'student IDs are never in the public list');
  const twins = (await get('203')).filter((x) => x.name === 'Somchai Jaidee');
  assert.deepEqual(twins.map((x) => x.tag), ['009', '010'], 'duplicate names get the last 3 digits');
  assert.equal(p308[0].tag, null);
  assert.equal((await get('203')).slice(0, 4).every((x) => x.home), true, 'DSBA is expected in room 203');
  // เช็คชื่อด้วย ref จากรายชื่อ แล้วต้องขึ้นว่า done
  const boon = p308[1];
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 4, ref: boon.ref })).status, 201);
  assert.equal((await get('308'))[1].done, true);
  assert.equal((await get('203'))[0].done, false, 'done is per room');
  void ta;
});

test('roster dropdown still honours CLASS_CODE if one is set', async () => {
  const { call } = make(new MemoryStore(), { ...env, CLASS_CODE: 'abc' });
  assert.equal((await call('GET', '/api/roster?room=308')).status, 403);
  assert.equal((await call('GET', '/api/roster?room=308', {}, { 'x-class-code': 'abc' })).status, 200);
});

test('a student with an empty name in the sheet is listed without exposing the student ID', async () => {
  const r2 = buildRoster(parseCsv('student_id,name,group\n67000001,,IT SEC 1\n67000002,,IT SEC 1\n67000003,Real Name,IT SEC 1\n'));
  const app = createApp({ store: new MemoryStore(), roster: async () => ({ ...r2, source: 'url', updatedAt: 't', error: null }), env, now: () => clock });
  const res = await app({ method: 'GET', path: '/api/roster', query: new URL('http://x/?room=308').searchParams, headers: {}, body: {}, ip: '9.9.9.9' } as Req);
  const people = (res.body as any).people as { name: string; tag: string | null }[];
  assert.equal(JSON.stringify(people).includes('6700000'), false);
  assert.deepEqual(people.map((x) => [x.name, x.tag]), [['Name missing in the sheet', '001'], ['Name missing in the sheet', '002'], ['Real Name', null]]);
});
