import { useEffect, useMemo, useState } from 'react';
import { Badge, Button, EmptyState, Icon, PageTitle, SearchBox, SectionHeading } from './components';
import type { Pack, PackDataset, PackQuestion } from './core/pack';
import { gradeAnswer } from './core/grade';
import type { Outcome } from './core/result';
import type { QueryRun } from './core/runner';
import { onEngineState, runQuery, startEngine, type EngineState } from './engine/client';
import { useLibrary } from './packs';
import { useStore } from './store';
import { ResultGrid, TestList } from './TestList';
import { UploadAnswers } from './UploadAnswers';

// ---------- router แบบ hash (#/a/HW-01/Q1) ใช้ได้บน GitHub Pages โดยไม่ต้องตั้งค่า ----------
const useHash = () => {
  const [h, setH] = useState(() => window.location.hash.slice(1) || '/');
  useEffect(() => { const f = () => { setH(window.location.hash.slice(1) || '/'); window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return h;
};
const go = (path: string) => { window.location.hash = path; };
const dateLabel = (d: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—');

export default function App() {
  const hash = useHash();
  const { lib, error, reload } = useLibrary();
  const store = useStore();
  const [engine, setEngine] = useState<EngineState>('loading');
  const [mobileNav, setMobileNav] = useState(false);
  useEffect(() => { startEngine(); return onEngineState(setEngine); }, []);
  useEffect(() => setMobileNav(false), [hash]);

  const [, kind, aid, qid] = hash.split('/');
  const pack = lib?.packs.find(p => p.assignment.id === aid);
  const question = pack?.questions.find(q => q.id === qid);
  const page = kind === 'a' ? (qid ? 'question' : 'assignment') : kind === 'playground' ? 'playground' : 'assignments';
  const title = page === 'playground' ? 'Playground' : page === 'assignments' ? 'Assignments' : page === 'assignment' ? 'Assignment' : 'Question';
  const engineLabel = engine === 'ready' ? 'Engine ready · runs in your browser' : engine === 'error' ? 'Engine failed to load' : 'Loading engine…';

  let content;
  if (error) content = <div className="api-banner" role="alert"><span>Couldn't load the assignments ({error}).</span><button onClick={reload}>Retry</button></div>;
  else if (!lib) content = <p className="inline-note">Loading assignments…</p>;
  else if (page === 'playground') content = <Playground packs={lib.packs} engine={engine} />;
  else if (page === 'assignment' && pack) content = <AssignmentPage pack={pack} store={store} />;
  else if (page === 'question' && pack && question) content = <QuestionPage pack={pack} q={question} store={store} engine={engine} />;
  else content = <AssignmentsPage packs={lib.packs} store={store} />;

  const nav = (id: string, label: string, icon: string, active: boolean) =>
    <button key={id} className={`nav-item ${active ? 'active' : ''}`} onClick={() => go(id)}><Icon name={icon} />{label}</button>;

  return <div className="app-shell">
    {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close menu" />}
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <div className="brand"><span className="brand-mark"><Icon name="code" size={18} /></span><span>graphwork<small>COURSE WORKSPACE</small></span><button className="mobile-close icon-button" onClick={() => setMobileNav(false)} aria-label="Close navigation"><Icon name="close" /></button></div>
      <div className="course-switcher"><span className="course-avatar">N</span><span><strong>NoSQL Systems</strong><small>Fall · 2026</small></span><span className="switch-caret">⌄</span></div>
      <nav className="side-nav" aria-label="Primary navigation">
        {nav('/', 'Assignments', 'book', page === 'assignments' || page === 'assignment' || page === 'question')}
        {nav('/playground', 'Playground', 'code', page === 'playground')}
        {lib?.queueUrl && <a className="nav-item external" href={lib.queueUrl} target="_blank" rel="noreferrer"><Icon name="users" />Call a TA<span className="nav-ext">↗</span></a>}
      </nav>
      <div className="sidebar-bottom">
        <p className="side-note">Practice mode. Your queries run inside this page and nothing is sent to a server or saved for the TAs.</p>
        <div className="sidebar-user"><span className="avatar">P</span><span><strong>Practice</strong><small>No sign-in</small></span></div>
      </div>
    </aside>
    <main className="app-main">
      <header className="topbar"><div className="topbar-left"><button className="menu-toggle icon-button" onClick={() => setMobileNav(true)} aria-label="Open navigation"><Icon name="menu" /></button><div className="breadcrumb"><span>NoSQL Systems</span><b>/</b><strong>{title}</strong></div></div>
        <div className="topbar-right"><span className="prototype-tag"><i style={engine === 'error' ? { background: '#c84b4b' } : engine === 'loading' ? { background: '#d9a441' } : undefined} /> {engineLabel}</span></div></header>
      <div className="page-content">
        {engine === 'loading' && !error && <div className="engine-note"><span className="spinner" /><span><strong>Loading the query engine.</strong> About 17 MB the first time; your browser keeps it for next time.</span></div>}
        {engine === 'error' && <div className="api-banner" role="alert"><span>The query engine couldn't start. Use a recent Chrome, Edge, Firefox or Safari, then reload this page.</span></div>}
        {content}
      </div>
      <footer className="app-footer"><span>Graphwork · NoSQL Database Systems</span><span>{engineLabel}</span></footer>
    </main>
  </div>;
}

type Store = ReturnType<typeof useStore>;
const key = (p: Pack, q: PackQuestion) => `${p.assignment.id}/${q.id}`;

// ---------- รายการงาน ----------
function AssignmentsPage({ packs, store }: { packs: Pack[]; store: Store }) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [byDeadline, setByDeadline] = useState(false);
  const done = (p: Pack) => p.questions.filter(q => store.result(key(p, q))?.grade === 'Correct').length;
  const rows = packs.filter(p => (filter === 'All' || p.assignment.status === filter) && `${p.assignment.title} ${p.assignment.description}`.toLowerCase().includes(search.toLowerCase()))
    .sort((a, b) => (byDeadline ? (a.assignment.deadline || '9999').localeCompare(b.assignment.deadline || '9999') : 0));
  return <>
    <PageTitle eyebrow="COURSEWORK" title="Assignments" description="Practice mode: write a query, run it, and check it against the expected result." />
    <div className="toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search assignments" /><div className="toolbar-spacer" />
      <select className="select" aria-label="Status" value={filter} onChange={e => setFilter(e.target.value)}><option>All</option><option>Open</option><option>Closed</option></select>
      <select className="select" aria-label="Sort" value={byDeadline ? 'deadline' : 'default'} onChange={e => setByDeadline(e.target.value === 'deadline')}><option value="default">Sort by</option><option value="deadline">Deadline</option></select></div>
    <div className="table-wrap"><table><thead><tr><th>ASSIGNMENT</th><th>QUESTIONS</th><th>PROGRESS</th><th>DEADLINE</th><th>STATUS</th><th /></tr></thead><tbody>
      {rows.map(p => <tr key={p.assignment.id} className="click-row" onClick={() => go(`/a/${p.assignment.id}`)}>
        <td><strong>{p.assignment.title}</strong><small>{p.assignment.description}</small></td><td>{p.questions.length}</td>
        <td><span className="progress-cell"><span className="mini-progress"><i style={{ width: `${p.questions.length ? done(p) / p.questions.length * 100 : 0}%` }} /></span>{done(p)}/{p.questions.length}</span></td>
        <td>{dateLabel(p.assignment.deadline)}</td><td><Badge value={p.assignment.status === 'Open' ? 'Open' : p.assignment.status} /></td><td><Icon name="chevron" size={16} /></td></tr>)}
    </tbody></table>{rows.length === 0 && <EmptyState title="No assignments found" detail="Try a different search or filter." />}</div>
  </>;
}

// ---------- หน้างาน ----------
function AssignmentPage({ pack, store }: { pack: Pack; store: Store }) {
  const a = pack.assignment, dataset = pack.datasets[0];
  const done = pack.questions.filter(q => store.result(key(pack, q))?.grade === 'Correct').length;
  return <>
    <button className="back-link" onClick={() => go('/')}>‹ <span>Assignments</span></button>
    <PageTitle eyebrow={`${a.id} · ${a.status}`} title={a.title} description={a.description} action={a.deadline ? <div className="deadline-pill"><Icon name="calendar" size={15} /> Due {dateLabel(a.deadline)}</div> : undefined} />
    <div className="assignment-meta"><span><b>{pack.questions.length}</b> questions</span>{dataset && <span><Icon name="database" size={15} /> {dataset.name}</span>}</div>
    <section className="flat-section"><SectionHeading title="Questions" note={`${done} of ${pack.questions.length} correct`} />
      {pack.questions.map((q, i) => { const r = store.result(key(pack, q)); return <button className="question-list-row" key={q.id} onClick={() => go(`/a/${a.id}/${q.id}`)}>
        <span className="question-number">{String(i + 1).padStart(2, '0')}</span><span className="question-copy"><strong>{q.title}</strong><small>{q.description}</small></span>
        {r ? <Badge value={r.grade} /> : <Badge value="Not checked" />}<Icon name="chevron" size={16} /></button>; })}
    </section>
    <UploadAnswers pack={pack} store={store} onOpen={qid => go(`/a/${a.id}/${qid}`)} />
    {dataset && <div className="info-banner"><Icon name="database" /><div><strong>Dataset: {dataset.name}</strong><span>{dataset.description || 'The graph is rebuilt from scratch every time you run a query.'}</span></div></div>}
  </>;
}

// ---------- ตัวแก้ query ----------
function Editor({ value, onChange, onRun, placeholder }: { value: string; onChange: (v: string) => void; onRun: () => void; placeholder?: string }) {
  const [copied, setCopied] = useState(false);
  return <section className="editor-section"><div className="editor-top"><span><Icon name="code" size={15} /> Cypher Query</span><div>
    <button className="editor-action" onClick={() => { navigator.clipboard?.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1300); }}>{copied ? 'Copied' : 'Copy'}</button>
    <button className="editor-action" onClick={() => onChange('')}>Clear</button></div></div>
    <div className="code-editor"><div className="line-numbers">{(value || ' ').split('\n').map((_, i) => <span key={i}>{i + 1}</span>)}</div>
      <textarea aria-label="Cypher query editor" value={value} spellCheck={false} placeholder={placeholder ?? 'MATCH (n:Person)\nRETURN n.name AS name\nLIMIT 10'} onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') { e.preventDefault(); onRun(); } }} /></div>
    <div className="editor-footer"><span><i className="live-dot" /> Cypher · saved in this browser</span><span>{value.split('\n').length} lines</span></div></section>;
}

function RunResult({ run, error }: { run: QueryRun | null; error: string }) {
  if (error) return <div className="run-panel"><div className="eyebrow">ERROR</div><pre className="run-error">{error}</pre></div>;
  if (!run) return null;
  const table = { columns: run.columns, rows: run.rows.slice(0, 200), total: run.rows.length, truncated: run.rows.length > 200 || run.truncated };
  return <div className="run-panel"><ResultGrid title="RESULT" t={table} tone="actual" /><div className="run-meta">{run.durationMs} ms{run.truncated ? ' · stopped at 1000 rows' : ''}</div></div>;
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ---------- หน้าข้อ: Run / Check ----------
function QuestionPage({ pack, q, store, engine }: { pack: Pack; q: PackQuestion; store: Store; engine: EngineState }) {
  const k = key(pack, q), a = pack.assignment;
  const dataset = pack.datasets.find(d => d.id === q.datasetId) as PackDataset | undefined;
  const query = store.draft(k);
  const [busy, setBusy] = useState<'' | 'run' | 'check'>('');
  const [run, setRun] = useState<QueryRun | null>(null);
  const [runError, setRunError] = useState('');
  const [outcome, setOutcome] = useState<(Outcome & { at: string }) | null>(null);
  useEffect(() => { setRun(null); setRunError(''); setOutcome(null); }, [k]);
  const idx = pack.questions.findIndex(x => x.id === q.id);
  const next = pack.questions[idx + 1];
  const hidden = q.tests.filter(t => t.hidden).length;
  const last = store.result(k);

  const doRun = async () => {
    if (!query.trim() || busy) return;
    setBusy('run'); setRunError(''); setRun(null); setOutcome(null);
    try { setRun(await runQuery({ setup: dataset?.setup ?? '', query, params: q.tests[0]?.params })); } catch (e) { setRunError(errText(e)); } finally { setBusy(''); }
  };
  const doCheck = async () => {
    if (!query.trim() || busy) return;
    setBusy('check'); setRun(null); setRunError(''); setOutcome(null);
    try {
      const o = await gradeAnswer(q, dataset?.setup ?? '', query, runQuery);
      const at = new Date().toLocaleTimeString();
      setOutcome({ ...o, at });
      store.setResult(k, { grade: o.grade, at: new Date().toISOString() });
    } catch (e) { setRunError(errText(e)); } finally { setBusy(''); }
  };

  return <>
    <button className="back-link" onClick={() => go(`/a/${a.id}`)}>‹ <span>{a.title}</span></button>
    <PageTitle eyebrow={`${a.id} · ${q.id}`} title={q.description.trim() ? q.title : `Question ${idx + 1}`} description="Write a Cypher query that answers the question below." />
    <div className="submission-layout"><div className="submission-editor-column">
      <section className="question-prompt"><div className="eyebrow">QUESTION</div><p>{q.description.trim() ? q.description : q.title}</p>
        {q.tests.length > 1 && <div className="prompt-instructions"><strong>How this is checked</strong><p>Your query is run on {q.tests.length} tests{hidden ? `, ${hidden} of them hidden` : ''}. It must work for each one, so do not hard-code answers. If the question mentions a $parameter, use it in your query as written.</p></div>}
        {q.forbidden.trim() && <div className="prompt-instructions"><strong>Not allowed in this question</strong><p>{q.forbidden}</p></div>}
        {a.instructions.trim() && <div className="prompt-instructions"><strong>Instructions</strong><p>{a.instructions}</p></div>}</section>
      <Editor value={query} onChange={v => store.setDraft(k, v)} onRun={() => void doRun()} />
      <div className="submit-actions"><span>Run shows what your query returns. Check Answer tests it against the expected result. (Ctrl/⌘ + Enter runs.)</span>
        <span style={{ display: 'flex', gap: 8 }}>
          <Button onClick={() => void doRun()} disabled={!query.trim() || !!busy} icon={busy === 'run' ? 'clock' : 'code'}>{busy === 'run' ? 'Running…' : 'Run'}</Button>
          <Button variant="primary" onClick={() => void doCheck()} disabled={!query.trim() || !!busy} icon={busy === 'check' ? 'clock' : 'check'}>{busy === 'check' ? 'Checking…' : 'Check Answer'}</Button></span></div>
      <RunResult run={run} error={runError} />
      {outcome && <div className="result-banner"><Badge value={outcome.grade} /><span><strong>{outcome.grade === 'Correct' ? 'Answer checked' : outcome.grade === 'Incorrect' ? 'Answer checked' : 'Answer checked — needs a closer look'}</strong>
        <small>{outcome.feedback}</small>{outcome.error && <small className="api-error-text">{outcome.error}</small>}<TestList tests={outcome.tests} />
        <small>Checked {outcome.at} in your browser.{outcome.grade === 'Correct' ? ' Show this screen to a TA to have it verified.' : ''}</small>
        {outcome.grade === 'Correct' && next && <span style={{ marginTop: 6 }}><Button variant="primary" onClick={() => go(`/a/${a.id}/${next.id}`)} icon="arrow">Next question</Button></span>}</span></div>}
      <section className="flat-section"><SectionHeading title="Check history" note="Latest result for this question" />
        {last ? <div className="table-wrap"><table><thead><tr><th>ASSIGNMENT / QUESTION</th><th>CHECKED</th><th>STATUS</th></tr></thead><tbody>
          <tr><td><strong>{a.title}</strong><small>{q.description.trim() ? q.title : `Question ${idx + 1}`}</small></td><td>{new Date(last.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</td><td><Badge value={last.grade} /></td></tr></tbody></table></div>
          : <EmptyState title="Nothing checked yet" detail="Your latest result will appear here." />}</section>
      {dataset && <div className="info-banner"><Icon name="database" /><div><strong>Dataset: {dataset.name}</strong><span>{dataset.description || 'The graph is rebuilt from scratch every time you run a query.'}</span></div></div>}
    </div></div>
  </>;
}

// ---------- Playground: รัน query อะไรก็ได้บน dataset ----------
function Playground({ packs, engine }: { packs: Pack[]; engine: EngineState }) {
  const datasets = useMemo(() => { const m = new Map<string, PackDataset>(); for (const p of packs) for (const d of p.datasets) if (!m.has(d.id)) m.set(d.id, d); return [...m.values()]; }, [packs]);
  const [dsId, setDsId] = useState(() => localStorage.getItem('graphwork-pg-ds') || '');
  const ds = datasets.find(d => d.id === dsId) ?? datasets[0];
  const [query, setQuery] = useState(() => localStorage.getItem('graphwork-pg-q') || '');
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<QueryRun | null>(null);
  const [error, setError] = useState('');
  useEffect(() => { localStorage.setItem('graphwork-pg-q', query); }, [query]);
  useEffect(() => { if (ds) localStorage.setItem('graphwork-pg-ds', ds.id); }, [ds]);
  const doRun = async () => {
    if (!query.trim() || busy || !ds) return;
    setBusy(true); setError(''); setRun(null);
    try { setRun(await runQuery({ setup: ds.setup, query })); } catch (e) { setError(errText(e)); } finally { setBusy(false); }
  };
  return <>
    <PageTitle eyebrow="EXPLORE" title="Playground" description="Run any read-only Cypher query on a course dataset. The graph is rebuilt fresh each time." />
    <div className="sel-row"><label className="muted-label" htmlFor="pg-ds">Dataset</label>
      <select id="pg-ds" className="select" value={ds?.id ?? ''} onChange={e => setDsId(e.target.value)}>{datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></div>
    {ds?.description && <p className="inline-note" style={{ marginTop: 0 }}>{ds.description}</p>}
    <Editor value={query} onChange={setQuery} onRun={() => void doRun()} placeholder="MATCH (n) RETURN n LIMIT 10" />
    <div className="submit-actions"><span>Only read-only queries run here (no CREATE, SET, DELETE, LOAD CSV).</span>
      <Button variant="primary" onClick={() => void doRun()} disabled={!query.trim() || busy || engine === 'error'} icon={busy ? 'clock' : 'code'}>{busy ? 'Running…' : 'Run'}</Button></div>
    <RunResult run={run} error={error} />
  </>;
}
