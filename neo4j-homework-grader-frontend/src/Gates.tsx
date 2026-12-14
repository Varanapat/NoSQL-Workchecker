import { useEffect, useState } from 'react';
import { api, errorMessage, setSession } from './api';
import { Button } from './components';

export function StudentGate({ onSave }: { onSave: (id: string) => void }) {
  const [value, setValue] = useState('');
  const [roster, setRoster] = useState<string[]>([]);
  // รายชื่อรหัสจากชีท (เฉพาะรหัส ไม่มีชื่อ) ใช้เป็น dropdown; ถ้าโหลดไม่ได้/ว่าง ให้พิมพ์เองได้เหมือนเดิม
  useEffect(() => {
    let alive = true;
    const load = (left: number) => api.get<{ ids: string[] }>('/roster/ids').then(r => { if (alive && r.ids.length) setRoster(r.ids); else if (alive && left) setTimeout(() => load(left - 1), 2000); }).catch(() => { if (alive && left) setTimeout(() => load(left - 1), 2000); });
    void load(2);
    return () => { alive = false; };
  }, []);
  const id = value.trim();
  const format = /^[A-Za-z0-9_-]{3,20}$/.test(id);
  const known = !roster.length || roster.includes(id);
  const valid = format && known;
  const matches = roster.filter(r => r.includes(id));
  return <div className="gate"><form className="gate-card" onSubmit={e => { e.preventDefault(); if (valid) onSave(id); else if (matches.length === 1) onSave(matches[0]); }}>
    <div className="eyebrow">STUDENT PORTAL</div><h1>Enter your student ID</h1>
    <p>Your ID is used to associate your submissions. There is no sign-in, so please double-check it.</p>
    <label className="form-field"><span>Student ID</span><input autoFocus inputMode={roster.length ? 'numeric' : 'text'} autoComplete="off" value={value} onChange={e => setValue(e.target.value)} placeholder={roster.length ? 'Type to search, or pick below' : 'e.g. 660001'} /></label>
    {roster.length > 0 && <div className="id-list" role="listbox" aria-label="Student IDs">
      {matches.map(r => <button type="button" role="option" aria-selected={r === id} key={r} className={r === id ? 'selected' : ''} onClick={() => setValue(r)}>{r}</button>)}
      {!matches.length && <div className="id-empty">No matching ID. Ask a TA if yours is missing.</div>}
    </div>}
    {value && !format && <div className="form-hint">Use 3–20 letters, numbers, - or _.</div>}
    <div className="modal-actions"><Button variant="primary" type="submit" disabled={!valid}>Continue</Button></div>
  </form></div>;
}

export function TaLogin({ onLogin }: { onLogin: (user: { username: string; name: string }) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.post<{ token: string; user: { username: string; name: string } }>('/auth/login', { username, password });
      setSession(r.token, r.user);
      onLogin(r.user);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return <div className="gate"><form className="gate-card" onSubmit={e => { e.preventDefault(); void submit(); }}>
    <div className="eyebrow">TA / ADMIN</div><h1>Sign in</h1>
    <p>Sign in with the TA account configured for this course.</p>
    <label className="form-field"><span>Username</span><input autoFocus value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" /></label>
    <label className="form-field"><span>Password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" /></label>
    {error && <div className="form-hint api-error-text">{error}</div>}
    <div className="modal-actions"><Button variant="primary" type="submit" disabled={busy || !username || !password}>{busy ? 'Signing in…' : 'Sign in'}</Button></div>
  </form></div>;
}
