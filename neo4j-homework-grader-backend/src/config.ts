// ค่าตั้งต้นทั้งหมดอยู่ที่นี่ -- อ่านจาก environment (.env)
try { process.loadEnvFile(); } catch { /* ไม่มี .env ก็ใช้ค่า default */ }

const env = process.env;
const num = (v: string | undefined, d: number) => (v && !Number.isNaN(Number(v)) ? Number(v) : d);

export const config = {
  port: num(env.PORT, 4000),
  // ตั้ง TRUST_PROXY=1 เมื่ออยู่หลัง proxy/tunnel (เช่น Cloudflare) เพื่อให้ req.ip เป็น IP จริงของผู้ใช้
  trustProxy: env.TRUST_PROXY ?? '',
  // ถ้าตั้ง STATIC_DIR (โฟลเดอร์ผลลัพธ์ build ของ front-end) backend จะเสิร์ฟหน้าเว็บเองที่ origin เดียวกับ /api
  staticDir: env.STATIC_DIR ?? '',
  corsOrigin: (env.CORS_ORIGIN ?? 'http://localhost:5173').split(',').map((s) => s.trim()),
  dbPath: env.DB_PATH ?? './data/app.db',
  authSecret: env.AUTH_SECRET ?? 'dev-secret-change-me',
  tokenTtlSec: 8 * 60 * 60,
  taUsers: env.TA_USERS ?? 'mina:mina1234:Mina K.,arun:arun1234:Arun P.',
  neo4j: {
    uri: env.NEO4J_URI ?? 'bolt://localhost:7687',
    user: env.NEO4J_USER ?? 'neo4j',
    password: env.NEO4J_PASSWORD ?? 'grader-password',
    database: env.NEO4J_DATABASE ?? 'neo4j',
    adminUser: env.NEO4J_ADMIN_USER || env.NEO4J_USER || 'neo4j',
    adminPassword: env.NEO4J_ADMIN_PASSWORD || env.NEO4J_PASSWORD || 'grader-password',
  },
  queue: {
    // ลิงก์ Google Sheet (published CSV หรือ "ทุกคนที่มีลิงก์ดูได้") หรือ path ไฟล์ CSV ในเครื่อง
    sheetUrl: env.QUEUE_SHEET_URL ?? '',
    sheetFile: env.QUEUE_SHEET_FILE ?? '',
    refreshSec: num(env.QUEUE_SHEET_REFRESH_SEC, 60),
  },
  grading: {
    timeoutMs: num(env.GRADE_TIMEOUT_MS, 10_000),
    maxRows: num(env.GRADE_MAX_ROWS, 1000),
    concurrency: num(env.GRADE_CONCURRENCY, 2),
    numericTolerance: 1e-6,
    maxQueryLength: 10_000,
  },
};

if (env.NODE_ENV === 'production' && (config.authSecret === 'dev-secret-change-me' || config.authSecret === 'change-me')) {
  throw new Error('AUTH_SECRET must be set in production');
}
