// เซิร์ฟเวอร์สำหรับพัฒนา/ทดลองในเครื่อง: ใช้ฟังก์ชันเดียวกับที่ขึ้น Vercel แต่เก็บคิวในหน่วยความจำ และใช้รายชื่อ "ปลอม" (ไม่ใช่ข้อมูลจริง)
//   npm run dev:api   (พอร์ต 4300)  แล้วเปิด npm run dev (พอร์ต 5173)
// ตั้ง QUEUE_SHEET_URL ถ้าอยากทดสอบกับ Google Sheet จริง; TA ทดลอง: demo / demo1234
import { createServer } from 'node:http';
import { DEMO_CSV } from './demo.ts';
import handler, { MemoryStore, buildRoster, createApp, parseCsv, readBody, rosterFromEnv, type Roster } from '../api/index.ts';


const env = { AUTH_SECRET: 'dev-secret', TA_USERS: 'demo:demo1234:Demo TA', ...process.env } as NodeJS.ProcessEnv;
let roster: (force?: boolean) => Promise<Roster>;
if (env.QUEUE_SHEET_URL) roster = rosterFromEnv(env);
else {
  const { students, warnings } = buildRoster(parseCsv(DEMO_CSV));
  const r: Roster = { students, warnings, source: 'url', updatedAt: new Date().toISOString(), error: null };
  roster = async () => r;
}
const app = createApp({ store: new MemoryStore(), roster, env });
const port = Number(process.env.PORT) || 4300;
createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  const headers: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(req.headers)) headers[k] = Array.isArray(v) ? v[0] : v;
  const out = await app({ method: req.method ?? 'GET', path: url.pathname, query: url.searchParams, headers, body: req.method === 'GET' ? {} : await readBody(req), ip: req.socket.remoteAddress ?? '' });
  res.writeHead(out.status, { 'content-type': 'application/json', ...out.headers });
  res.end(JSON.stringify(out.body));
}).listen(port, () => console.log(`Queue API (dev, in-memory) on http://localhost:${port}   TA: demo / demo1234`));
void handler;
