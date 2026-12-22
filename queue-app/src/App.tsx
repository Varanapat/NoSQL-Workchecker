import { useEffect, useState } from 'react';
import { api, getToken, savedUser, setSession, setUnauthorizedHandler } from './api';
import { Icon } from './components';
import { StudentQueue } from './StudentQueue';
import { TaLogin } from './TaLogin';
import { TaQueuePage } from './TaQueue';

// ลิงก์แยกหน้า: /call (เรียก TA)  /ta (TA ล็อกอิน + คิว)   ลิงก์เก่า /#/call, /checkin, /ta/attendance ยังเปิดได้ (พาไปหน้าที่ยังมี)
const OLD: Record<string, string> = { '/checkin': '/call', '/ta/attendance': '/ta' }; // หน้าที่เอาออกแล้ว
const legacy = () => { const h = window.location.hash; if (h.startsWith('#/')) window.history.replaceState(null, '', h.slice(1)); const to = OLD[window.location.pathname.replace(/\/+$/, '')]; if (to) window.history.replaceState(null, '', to); };
const usePath = () => {
  const read = () => { legacy(); return window.location.pathname.replace(/\/+$/, '') || '/'; };
  const [p, setP] = useState(read);
  useEffect(() => { const f = () => setP(read()); window.addEventListener('popstate', f); window.addEventListener('hashchange', f); return () => { window.removeEventListener('popstate', f); window.removeEventListener('hashchange', f); }; }, []);
  return p;
};
const go = (p: string) => { window.history.pushState(null, '', p); window.dispatchEvent(new PopStateEvent('popstate')); };

export default function App() {
  const hash = usePath();
  const role = hash.startsWith('/ta') ? 'ta' : 'student';
  const [token, setToken] = useState(getToken());
  const [user, setUser] = useState(savedUser());
  const [notice, setNotice] = useState('');
  const [mobileNav, setMobileNav] = useState(false);
  const [health, setHealth] = useState<'up' | 'down' | null>(null);
  useEffect(() => { setUnauthorizedHandler(() => { setToken(null); setUser(null); }); }, []);
  useEffect(() => { setMobileNav(false); setNotice(''); }, [hash]);
  useEffect(() => { api.get('/health').then(() => setHealth('up')).catch(() => setHealth('down')); }, []);
  const logout = () => { setSession(null); setToken(null); setUser(null); go('/ta'); };
  const label = health === 'down' ? 'Queue unreachable' : health === null ? 'Connecting…' : 'Queue online';

  const page = role === 'ta' ? 'ta-queue' : 'queue';
  const content = role === 'student' ? <StudentQueue/> : !token ? <TaLogin onLogin={u => { setToken(getToken()); setUser(u); }}/> : <TaQueuePage onNotice={setNotice}/>;
  const crumb = { queue: 'Call a TA', 'ta-queue': 'Check queue' }[page];
  const name = role === 'ta' ? user?.name || 'TA' : 'Student';

  return <div className="app-shell">
    {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close menu"/>}
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <div className="brand"><span className="brand-mark"><Icon name="code" size={18}/></span><span>graphwork<small>COURSE WORKSPACE</small></span><button className="mobile-close icon-button" onClick={() => setMobileNav(false)} aria-label="Close navigation"><Icon name="close"/></button></div>
      <div className="course-switcher"><span className="course-avatar">N</span><span><strong>NoSQL Systems</strong><small>Fall · 2026</small></span></div>
      <nav className="side-nav" aria-label="Primary navigation">
        {role === 'student' && <button className="nav-item active" onClick={() => go('/call')}><Icon name="clipboard"/>Call a TA</button>}
        {token && <button className={`nav-item ${page === 'ta-queue' ? 'active' : ''}`} onClick={() => go('/ta')}><Icon name="users"/>Check queue (TA)</button>}
      </nav>
      <div className="sidebar-bottom">
        <p className="side-note">No sign-in for students. Choose your seat and your student ID to call a TA.</p>
        <div className="sidebar-user"><span className="avatar">{name.slice(0, 1)}</span><span><strong>{name}</strong><small>{role === 'ta' ? 'Teaching assistant' : 'Student'}</small></span>
          {role === 'ta' && token && <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={logout}><Icon name="more" size={17}/></button>}</div>
      </div>
    </aside>
    <main className="app-main">
      <header className="topbar"><div className="topbar-left"><button className="menu-toggle icon-button" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Icon name="menu"/></button><div className="breadcrumb"><span>NoSQL Systems</span><b>/</b><strong>{crumb}</strong></div></div>
        <div className="topbar-right"><span className="prototype-tag"><i style={health === 'down' ? { background: '#c84b4b' } : undefined}/> {label}</span></div></header>
      <div className="page-content">{notice && <div className="api-banner" role="alert"><span>{notice}</span><button onClick={() => setNotice('')}>Dismiss</button></div>}{content}</div>
      <footer className="app-footer"><span>Graphwork · NoSQL Database Systems</span><span>{label}</span></footer>
    </main>
  </div>;
}
