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
  assert.deepEqual([l.status, l.body.name], [200, 'Anan Srisuk']);
  assert.equal(JSON.stringify(l.body).includes('65000004'), false, 'student ID is not echoed back');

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
  try { const up = new UpstashStore(`http://localhost:${(server.address() as any).port}/`, 'tok'); await flow(up); }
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

test('storeFromEnv accepts the prefixed variables Vercel creates and ignores the read-only token', () => {
  assert.equal(storeFromEnv({}).kind, 'memory');
  assert.equal(storeFromEnv({ KV_REST_API_URL: 'https://x', KV_REST_API_TOKEN: 't' } as NodeJS.ProcessEnv).kind, 'upstash');
  assert.equal(storeFromEnv({ DB_WORK_KV_REST_API_URL: 'https://x', DB_WORK_KV_REST_API_TOKEN: 't', DB_WORK_KV_REST_API_READ_ONLY_TOKEN: 'ro' } as NodeJS.ProcessEnv).kind, 'upstash');
  assert.equal(storeFromEnv({ DB_WORK_KV_REST_API_URL: 'https://x', DB_WORK_KV_REST_API_READ_ONLY_TOKEN: 'ro' } as NodeJS.ProcessEnv).kind, 'memory', 'read-only token cannot write');
});

test('ID dropdown: plain list of IDs in numeric order; no names, sections or room tags', async () => {
  const { call } = make(new MemoryStore());
  const get = async (room: string) => (await call('GET', `/api/roster?room=${room}`)).body.people as { ref: string; id: string }[];
  const p308 = await get('308');
  assert.equal(p308.length, 10);
  assert.deepEqual(p308.map((x) => x.id), Array.from({ length: 10 }, (_, i) => `650000${String(i + 1).padStart(2, '0')}`));
  assert.deepEqual(Object.keys(p308[0]).sort(), ['id', 'ref']);
  assert.equal(/Anan|SEC|DSBA|IT\b/.test(JSON.stringify(p308)), false);
  assert.deepEqual((await call('GET', '/api/rooms')).body.rooms.map((r: any) => [r.name, 'tag' in r]), [['Room 308', false], ['Room 203', false]]);
  // เลือกจากรายการ -> ตรวจชื่อ -> เรียก TA ด้วย ref
  const picked = p308[3], who = (await call('GET', `/api/lookup?room=308&id=${picked.id}`)).body;
  assert.deepEqual(who, { ref: picked.ref, name: 'Anan Srisuk' });
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 30, ref: picked.ref })).status, 201);
});

test('class code is still enforced on the ID list if one is set', async () => {
  const { call } = make(new MemoryStore(), { ...env, CLASS_CODE: 'abc' });
  assert.equal((await call('GET', '/api/roster?room=308')).status, 403);
  assert.equal((await call('GET', '/api/roster?room=308', {}, { 'x-class-code': 'abc' })).status, 200);
});

test('a new student whose ID is not in the sheet yet can still call a TA by typing the ID', async () => {
  const { call, ta } = make(new MemoryStore());
  const miss = await call('GET', '/api/lookup?room=308&id=67999999');
  assert.equal(miss.status, 404); assert.equal(miss.body.notInList, true);
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 40, id: 'x' })).status, 400, 'too short');
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 40, id: 'bad id!' })).status, 400, 'invalid characters');
  const c = await call('POST', '/api/call', { room: '308', seat: 40, id: '67999999' });
  assert.equal(c.status, 201); assert.equal(c.body.name, '(not in sheet)');
  assert.equal((await call('POST', '/api/call', { room: '203', seat: 5, id: '67999999' })).status, 409, 'same typed ID cannot queue twice');
  const q = (await call('GET', '/api/ta-queue', {}, { authorization: await ta() })).body;
  assert.deepEqual(q.entries.map((e: any) => [e.studentId, e.name, e.seat]), [['67999999', '(not in sheet)', 40]]);
  // รหัสที่อยู่ในชีทแล้วพิมพ์เอง = คนเดิม (ไม่ซ้ำกับตอนเลือกจากรายการ)
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 41, id: '65000001' })).status, 201);
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 42, ref: (await call('GET', '/api/lookup?room=308&id=65000001')).body.ref })).status, 409);
});

test('attendance endpoints are gone', async () => {
  const { call, ta } = make(new MemoryStore());
  for (const path of ['/api/attend-state?room=308', '/api/attend-names?room=308', '/api/search?room=308&q=a']) assert.equal((await call('GET', path)).status, 404, path);
  assert.equal((await call('POST', '/api/attend', { room: '308', seat: 1, id: '65000001' })).status, 404);
  const auth = { authorization: await ta() };
  for (const path of ['/api/ta-attendance', '/api/ta-attendance-export']) assert.equal((await call('GET', path, {}, auth)).status, 404, path);
});

test('room 308: computer desks are numbered 1..60 in order; small desks have no number but can still call a TA', async () => {
  const { call, ta } = make(new MemoryStore());
  const st = (await call('GET', '/api/state?room=308')).body.seats as { seat: number; label: number | null; type: string }[];
  assert.equal(st.length, 90, 'every desk, including the small ones, can be tapped');
  const small = st.filter((s) => s.type === 'desk'), pcs = st.filter((s) => s.type === 'pc');
  assert.equal(small.length, 30); assert.equal(small.every((s) => s.label === null), true, 'small desks show no number');
  assert.deepEqual(pcs.map((s) => s.label), Array.from({ length: 60 }, (_, i) => i + 1), 'computer desks: 1,2,3,... with no gaps');
  assert.deepEqual(st.slice(0, 7).map((s) => s.label), [1, null, 2, 3, null, 4, 5], 'row 1 reads 1 [small] 2 | 3 [small] 4 | 5 ...');
  assert.equal((await call('GET', '/api/state?room=203')).body.seats.every((s: any, i: number) => s.label === i + 1), true, 'room 203 keeps 1..80');
  // โต๊ะเล็กกดเรียกได้ TA เห็นเป็นตำแหน่ง ไม่ใช่เลข
  const ref = (await call('GET', '/api/lookup?room=308&id=65000001')).body.ref;
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 2, ref })).status, 201);
  const ref2 = (await call('GET', '/api/lookup?room=308&id=65000002')).body.ref;
  const dup = await call('POST', '/api/call', { room: '308', seat: 2, ref: ref2 });
  assert.equal(dup.status, 409); assert.match(dup.body.error, /small desk \(Row 1, block 1\)/);
  assert.equal((await call('POST', '/api/call', { room: '308', seat: 3, ref: ref2 })).status, 201);
  const q = (await call('GET', '/api/ta-queue', {}, { authorization: await ta() })).body.entries as any[];
  assert.deepEqual(q.map((e) => [e.label, e.zone]), [[null, 'Row 1, block 1, small desk'], [2, 'Row 1, block 1, right']]);
  const dup2 = await call('POST', '/api/call', { room: '308', seat: 9, ref });
  assert.equal(dup2.status, 409); assert.match(dup2.body.error, /already in the queue \(the small desk \(Row 1, block 1\)\)/);
});
