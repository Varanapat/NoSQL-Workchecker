const BASE = '/api';
const TOKEN_KEY = 'graphwork-ta-token', USER_KEY = 'graphwork-ta-user', CODE_KEY = 'graphwork-class-code';

export class ApiError extends Error {
  status: number; extra: Record<string, unknown>;
  constructor(status: number, message: string, extra: Record<string, unknown> = {}) { super(message); this.status = status; this.extra = extra; }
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
export const getClassCode = () => localStorage.getItem(CODE_KEY) || '';
export const setClassCode = (c: string) => { if (c) localStorage.setItem(CODE_KEY, c); else localStorage.removeItem(CODE_KEY); };

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const ta = path.startsWith('/ta-');
  const code = getClassCode();
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(ta && token ? { authorization: `Bearer ${token}` } : {}), ...(code ? { 'x-class-code': code } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch { throw new ApiError(0, 'Cannot reach the server. Check your connection and try again.'); }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && ta) { setSession(null); onUnauthorized?.(); }
    const { error, ...extra } = (data ?? {}) as { error?: string };
    throw new ApiError(res.status, error || res.statusText, extra);
  }
  return data as T;
}
export const api = {
  get: <T,>(p: string) => request<T>('GET', p),
  post: <T,>(p: string, b?: unknown) => request<T>('POST', p, b ?? {}),
};
export const errorMessage = (e: unknown) => (e instanceof Error ? e.message : String(e));
