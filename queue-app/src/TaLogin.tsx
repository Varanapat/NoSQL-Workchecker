import { useState } from 'react';
import { api, errorMessage, setSession } from './api';
import { Button } from './components';

export function TaLogin({ onLogin }: { onLogin: (user: { username: string; name: string }) => void }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setError('');
    try {
      const r = await api.post<{ token: string; user: { username: string; name: string } }>('/ta-login', { username, password });
      setSession(r.token, r.user);
      onLogin(r.user);
    } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); }
  };
  return <div className="gate"><form className="gate-card" onSubmit={e => { e.preventDefault(); void submit(); }}>
    <div className="eyebrow">TA</div><h1>Sign in</h1>
    <p>Sign in with the TA account to see and manage the check queue.</p>
    <label className="form-field"><span>Username</span><input autoFocus value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" /></label>
    <label className="form-field"><span>Password</span><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" /></label>
    {error && <div className="form-hint api-error-text">{error}</div>}
    <div className="modal-actions"><Button variant="primary" type="submit" disabled={busy || !username || !password}>{busy ? 'Signing in…' : 'Sign in'}</Button></div>
  </form></div>;
}
