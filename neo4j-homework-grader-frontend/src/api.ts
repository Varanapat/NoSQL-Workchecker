import type { Assignment, Dataset, Question, Student, Submission } from './types';

const BASE = '/api';
const TOKEN_KEY = 'graphwork-ta-token';
const USER_KEY = 'graphwork-ta-user';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

let token: string | null = localStorage.getItem(TOKEN_KEY);
let onUnauthorized: (() => void) | null = null;
export const getToken = () => token;
export const setUnauthorizedHandler = (fn: () => void) => { onUnauthorized = fn; };
export function setSession(t: string | null, user?: { username: string; name: string } | null) {
  token = t;
  if (t) { localStorage.setItem(TOKEN_KEY, t); if (user) localStorage.setItem(USER_KEY, JSON.stringify(user)); }
  else { localStorage.removeItem(TOKEN_KEY); localStorage.removeItem(USER_KEY); }
}
export const savedUser = (): { username: string; name: string } | null => { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; } };

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const ta = path.startsWith('/ta');
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(ta && token ? { authorization: `Bearer ${token}` } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the server. Is the backend running?');
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && ta) { setSession(null); onUnauthorized?.(); }
    const detail = data?.issues?.map((i: { path: string; message: string }) => `${i.path}: ${i.message}`).join('; ');
    throw new ApiError(res.status, detail || data?.error || res.statusText);
  }
  return data as T;
}
export const api = {
  get: <T,>(p: string) => request<T>('GET', p),
  post: <T,>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
  put: <T,>(p: string, b?: unknown) => request<T>('PUT', p, b ?? {}),
  patch: <T,>(p: string, b?: unknown) => request<T>('PATCH', p, b ?? {}),
  del: <T,>(p: string) => request<T>('DELETE', p),
};
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---- แปลงข้อมูลจาก backend ให้ตรงกับ type ที่ UI ใช้ ----
const p2 = (n: number) => String(n).padStart(2, '0');
/** ISO → "YYYY-MM-DD HH:mm" เวลาท้องถิ่น (รูปแบบเดิมของ UI ที่ใช้เรียงลำดับด้วย string ได้) */
export function fmtTime(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(+d) ? iso : `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
export const toSubmission = (r: Submission): Submission => ({ ...r, submittedAt: fmtTime(r.submittedAt) });
export const toQuestion = (q: Partial<Question>): Question => ({ id: '', title: '', description: '', points: 0, datasetId: '', query: '', expected: '', operators: '', hidden: '', criteria: '', ignoreColumnNames: false, forbidden: '', params: {}, tests: [], showExpected: false, ...q });
export const toAssignment = (a: Assignment): Assignment => ({ ...a, questions: (a.questions ?? []).map(toQuestion) });
export const toDataset = (d: Partial<Dataset>): Dataset => ({ id: '', name: '', description: '', graphType: '', nodes: 0, relationships: 0, ...d, updated: d.updated ? new Date(d.updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '' });
export const toStudent = (s: Student & { checkedAt?: string }): Student => ({ ...s, name: s.name || s.id, email: s.email || '', checkedAt: s.checkedAt ? fmtTime(s.checkedAt) : undefined });
