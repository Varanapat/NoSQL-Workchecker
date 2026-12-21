import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { MemoryStore, UpstashStore, buildRoster, createApp, parseCsv, type Req, type Roster, type Store } from '../api/index.ts';
import { DEMO_CSV } from '../dev/demo.ts';

const { students, warnings } = buildRoster(parseCsv(DEMO_CSV));
const roster: Roster = { students, warnings, source: 'url', updatedAt: 't', error: null };
const env = { AUTH_SECRET: 'test-secret', TA_USERS: 'demo:demo1234:Demo TA' } as NodeJS.ProcessEnv;
let clock = Date.parse('2026-12-22T08:00:00Z');

function make(store: Store = new MemoryStore(), e: NodeJS.ProcessEnv = env) {
  const app = createApp({ store, roster: async () => roster, env: e, now: () => clock });
  const call = async (method: string, path: string, body: any = {}, headers: Record<string, string> = {}, ip = '1.1.1.1') => {
    const u = new URL(path, 'http://x');
    const res = await app({ method, path: u.pathname, query: u.searchParams, headers, body, ip } as Req);
    return { status: res.status, body: res.body as any, headers: res.headers ?? {} };
  };
  const ta = async () => `Bearer ${(await call('POST', '/api/ta-login', { username: 'demo', password: 'demo1234' })).body.token}`;
  return { app, call, ta };
}

async function flow(store: Store) {
  const { call, ta } = make(store);
  // ค้นหาชื่อ: เฉพาะห้องที่เลือก, ไม่เปิดรหัสนักศึกษา
  assert.deepEqual((await call('GET', '/api/search?room=A&q=a')).body.results, []); // สั้นเกินไป
  const found = (await call('GET', '/api/search?room=A&q=srisuk')).body.results;
  assert.deepEqual(found.map((r: any) => r.name).sort(), ['Anan Srisuk', 'Anchalee Srisuk']);
  assert.equal(JSON.stringify(found).includes('6500000'), false, 'student IDs must not be returned');
  assert.equal((await call('GET', '/api/search?room=B&q=srisuk')).body.results.length, 0);
  const dup = (await call('GET', '/api/search?room=C&q=somchai')).body.results;
  assert.equal(dup.length, 2); assert.match(dup[0].hint, /ID ends/);

  // เรียก TA
  const anan = found.find((r: any) => r.name === 'Anan Srisuk');
  const c1 = await call('POST', '/api/call', { room: 'A', seat: 12, ref: anan.ref });
  assert.equal(c1.status, 201); assert.equal(c1.body.position, 1); assert.ok(c1.body.ticket);
  assert.equal((await call('POST', '/api/call', { room: 'A', seat: 12, ref: found[0].ref })).status, 409, 'seat already taken');
  assert.equal((await call('POST', '/api/call', { room: 'A', seat: 13, ref: anan.ref })).status, 409, 'same student twice');
  assert.equal((await call('POST', '/api/call', { room: 'B', seat: 5, ref: anan.ref })).status, 404, 'name is not in that room');
  assert.equal((await call('POST', '/api/call', { room: 'A', seat: 999, ref: anan.ref })).status, 400);

  const st = await call('GET', '/api/state?room=A');
  assert.match(st.headers['cache-control'], /s-maxage=3/);
  const seat12 = st.body.seats.find((s: any) => s.seat === 12);
  assert.deepEqual([seat12.status, seat12.position, seat12.eid], ['waiting', 1, c1.body.eid]);
  assert.equal(JSON.stringify(st.body).includes('Anan'), false, 'public state must not contain names');
  assert.equal(st.body.waiting, 1);

  // ยกเลิก ต้องมี ticket ของตัวเอง
  assert.equal((await call('POST', '/api/cancel', { room: 'A', seat: 12, ticket: 'nope' })).status, 404);
  assert.equal((await call('POST', '/api/cancel', { room: 'A', seat: 12, ticket: c1.body.ticket })).status, 200);
  assert.equal((await call('GET', '/api/state?room=A')).body.waiting, 0);

  // TA
  assert.equal((await call('GET', '/api/ta-queue')).status, 401);
  assert.equal((await call('POST', '/api/ta-login', { username: 'demo', password: 'wrong' })).status, 401);
  const auth = { authorization: await ta() };
  const c2 = await call('POST', '/api/call', { room: 'A', seat: 3, ref: found[0].ref });
  clock += 90_000;
  const q = (await call('GET', '/api/ta-queue', {}, auth)).body;
  assert.equal(q.entries.length, 1); assert.equal(q.entries[0].name, found[0].name); assert.ok(q.entries[0].studentId.startsWith('6500000'));
  assert.equal(q.entries[0].waitingSec, 90); assert.equal(q.sheet.students, 10);
  const e = q.entries[0];
  assert.equal((await call('POST', '/api/ta-entry', { room: 'A', seat: e.seat, id: e.id, action: 'done' }, auth)).status, 409, 'must start first');
  assert.equal((await call('POST', '/api/ta-entry', { room: 'A', seat: e.seat, id: e.id, action: 'start' }, auth)).status, 200);
  assert.equal((await call('GET', '/api/state?room=A')).body.checking, 1);
  assert.equal((await call('POST', '/api/ta-entry', { room: 'A', seat: e.seat, id: e.id, action: 'start' }, auth)).status, 409);
  clock += 60_000;
  assert.equal((await call('POST', '/api/ta-entry', { room: 'A', seat: e.seat, id: e.id, action: 'done' }, auth)).status, 200);
  const after = (await call('GET', '/api/ta-queue', {}, auth)).body;
  assert.equal(after.entries.length, 0);
  assert.deepEqual([after.rooms[0].stats.servedToday, after.rooms[0].stats.avgWaitSec], [1, 90]);
  assert.equal(c2.status, 201);

  // TA เรียกแทน + ล้างคิว
  assert.equal((await call('POST', '/api/ta-call', { room: 'B', seat: 2, studentId: '65000005' }, auth)).status, 201);
  assert.equal((await call('POST', '/api/ta-call', { room: 'B', seat: 3, studentId: '65000005' }, auth)).status, 409);
  assert.equal((await call('POST', '/api/ta-call', { room: 'B', seat: 3, studentId: '99999999' }, auth)).status, 404);
  assert.equal((await call('POST', '/api/ta-clear', { room: 'B' }, auth)).body.cleared, 1);
  assert.equal((await call('POST', '/api/ta-call', { room: 'B', seat: 3, studentId: '65000005' }, auth)).status, 201, 'cleared student can queue again');
}

test('full call-a-TA flow (in-memory store)', async () => { await flow(new MemoryStore()); });

test('class code is required when CLASS_CODE is set', async () => {
  const { call } = make(new MemoryStore(), { ...env, CLASS_CODE: 'sec1-2026' });
  assert.equal((await call('GET', '/api/rooms')).body.classCode, true);
  const denied = await call('GET', '/api/search?room=A&q=srisuk');
  assert.equal(denied.status, 403); assert.equal(denied.body.needCode, true);
  assert.equal((await call('GET', '/api/search?room=A&q=srisuk', {}, { 'x-class-code': 'wrong' })).status, 403);
  assert.equal((await call('GET', '/api/search?room=A&q=srisuk', {}, { 'x-class-code': 'sec1-2026' })).status, 200);
  assert.equal((await call('GET', '/api/state?room=A')).status, 200, 'seat map stays open (no names)');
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
  try { await flow(new UpstashStore(`http://localhost:${(server.address() as any).port}/`, 'tok')); }
  finally { server.close(); }
  assert.deepEqual([...seen].sort(), ['HDEL', 'HGET', 'HGETALL', 'HINCRBY', 'HSET', 'HSETNX', 'INCR']);
});

test('a stale "who" record from a cleared queue does not block the student', async () => {
  const store = new MemoryStore(); const { call } = make(store);
  const ref = (await call('GET', '/api/search?room=A&q=chanida')).body.results[0].ref;
  await store.hset('wc:who', '65000003', 'A:7'); // ค้างอยู่แต่ไม่มีรายการในคิวแล้ว
  assert.equal((await call('POST', '/api/call', { room: 'A', seat: 8, ref })).status, 201);
});

test('roster parsing accepts Thai headers and section names', () => {
  const r = buildRoster(parseCsv('รหัสนักศึกษา,ชื่อ-สกุล,กลุ่ม\n66000001,สมชาย ใจดี,พ.เช้า\n66000002,สมหญิง รักเรียน,อ.บ่าย\n66000003,ไม่มีกลุ่ม,\n'));
  assert.equal(r.students.get('66000001')?.room, 'C'); assert.equal(r.students.get('66000002')?.room, 'A'); assert.equal(r.students.get('66000003')?.room, null);
  assert.ok(r.warnings.some((w) => /no valid group/.test(w)));
});
