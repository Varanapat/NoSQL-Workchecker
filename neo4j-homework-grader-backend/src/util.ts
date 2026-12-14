import { createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export const nowIso = () => new Date().toISOString();

export function parseJson<T>(s: string | null | undefined, fallback: T): T {
  if (!s) return fallback;
  try { return JSON.parse(s) as T; } catch { return fallback; }
}

// ---------- password / token (ไม่พึ่ง library เพิ่ม) ----------
export function hashPassword(pw: string): string {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${scryptSync(pw, salt, 32).toString('hex')}`;
}
export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const expected = Buffer.from(hash, 'hex');
  const actual = scryptSync(pw, Buffer.from(salt, 'hex'), 32);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
const b64 = (b: Buffer | string) => Buffer.from(b).toString('base64url');
export function signToken(payload: Record<string, unknown>, secret: string, ttlSec: number): string {
  const body = b64(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${body}.${b64(createHmac('sha256', secret).update(body).digest())}`;
}
export function verifyToken<T = Record<string, unknown>>(token: string, secret: string): T | null {
  const [body, sig] = token.split('.');
  if (!body || !sig) return null;
  const expected = createHmac('sha256', secret).update(body).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  const payload = parseJson<{ exp?: number }>(Buffer.from(body, 'base64url').toString(), {});
  if (!payload.exp || payload.exp < Date.now() / 1000) return null;
  return payload as T;
}

// ---------- rate limit ในหน่วยความจำ (พอสำหรับเซิร์ฟเวอร์เดียว) ----------
const hits = new Map<string, number[]>();
/** คืน true ถ้ายังไม่เกินโควตา (และนับครั้งนี้) */
export function allow(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  if (recent.length >= limit) { hits.set(key, recent); return false; }
  recent.push(now);
  hits.set(key, recent);
  return true;
}

/** เช็กว่าเกินโควตาแล้วหรือยัง โดยไม่นับเพิ่ม */
export function isLimited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  return (hits.get(key) ?? []).filter((t) => now - t < windowMs).length >= limit;
}

// ---------- CSV ----------
/** escape ค่าใน CSV และกัน CSV/formula injection (รหัสนักศึกษามาจากฟอร์มสาธารณะ) */
export function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
