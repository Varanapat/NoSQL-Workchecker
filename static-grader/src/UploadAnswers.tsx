// อัป CSV คำตอบทั้งงานในครั้งเดียว: ตรวจทุกข้อในเบราว์เซอร์แล้วสรุปผลรายข้อ (หน้าตาเหมือนของระบบหลัก)
import { useRef, useState } from 'react';
import { Badge, Button, SectionHeading } from './components';
import { answerTemplate, parseAnswers, rowStates, type AnswerRow } from './answers';
import { gradeAnswer } from './core/grade';
import type { Outcome } from './core/result';
import type { Pack } from './core/pack';
import { runQuery } from './engine/client';
import type { useStore } from './store';
import { TestList } from './TestList';

interface Checked { questionId: string; query: string; outcome?: Outcome; error?: string }
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function UploadAnswers({ pack, store, onOpen }: { pack: Pack; store: ReturnType<typeof useStore>; onOpen: (questionId: string) => void }) {
  const [file, setFile] = useState('');
  const [answers, setAnswers] = useState<AnswerRow[] | null>(null);
  const [results, setResults] = useState<Checked[] | null>(null);
  const [error, setError] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const qs = pack.questions, a = pack.assignment;
  const byId = new Map(qs.map(q => [q.id.toLowerCase(), q]));
  const busy = progress !== null;

  const read = async (f?: File) => {
    if (!f) return;
    setFile(f.name); setResults(null); setAnswers(null); setError('');
    try {
      if (f.size > 2 * 1024 * 1024) throw new Error('File is too large.');
      setAnswers(parseAnswers(await f.text(), qs));
    } catch (e) { setError(msg(e)); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([answerTemplate(qs)], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${a.id}-answers.csv` }).click(); URL.revokeObjectURL(url);
  };
  const state = rowStates(answers ?? [], qs);
  const ready = (answers ?? []).filter((_, i) => state[i] === 'ready');
  const setQuestion = (i: number, questionId: string) => setAnswers(rows => rows && rows.map((r, j) => (j === i ? { ...r, questionId } : r)));

  const send = async () => {
    if (!answers || !ready.length) return;
    setError(''); setResults([]); setProgress({ done: 0, total: ready.length });
    const out: Checked[] = [];
    for (const row of ready) {
      const q = byId.get(row.questionId.toLowerCase())!;
      const key = `${a.id}/${q.id}`;
      const setup = pack.datasets.find(d => d.id === q.datasetId)?.setup ?? '';
      store.setDraft(key, row.query); // คำตอบที่อัปจะไปอยู่ในช่อง editor ของข้อนั้นด้วย
      try {
        const outcome = await gradeAnswer(q, setup, row.query, runQuery);
        store.setResult(key, { grade: outcome.grade, at: new Date().toISOString() });
        out.push({ questionId: q.id, query: row.query, outcome });
      } catch (e) { out.push({ questionId: q.id, query: row.query, error: msg(e) }); }
      setResults([...out]); setProgress({ done: out.length, total: ready.length });
    }
    setProgress(null); setAnswers(null); if (input.current) input.current.value = '';
  };

  const checked = results?.filter(r => r.outcome) ?? [];
  const correct = checked.filter(r => r.outcome!.grade === 'Correct').length;
  const failed = results?.filter(r => r.error) ?? [];

  return <section className="flat-section">
    <SectionHeading title="Check by CSV" note="Write your answers in AuraDB or Neo4j Desktop, then upload one file to check the whole assignment." />
    <div className="inline-actions"><Button variant="secondary" icon="file" onClick={download}>Download answer template (.csv)</Button></div>
    <label className="inline-note" style={{ display: 'block', marginTop: 12, padding: '18px 16px', border: `1px dashed ${over ? '#3b5bdb' : '#c5cbd5'}`, borderRadius: 10, textAlign: 'center', cursor: 'pointer', background: over ? '#f3f5ff' : undefined }}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
      <input ref={input} type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => void read(e.target.files?.[0])} />
      <strong>{file || 'Drop your answers CSV here'}</strong><br />or click to choose a file. Use the template (<code>question_id</code> and <code>cypher</code>), or the Saved Cypher CSV exported from Neo4j Desktop / Browser. The file is read in your browser and never uploaded.
    </label>
    {error && <div className="form-hint" role="alert">{error}</div>}
    {answers && <>
      <div className="table-wrap" style={{ marginTop: 12 }}><table><thead><tr><th>QUESTION</th><th>ANSWER</th><th /></tr></thead><tbody>
        {answers.map((r, i) => <tr key={i}>
          <td>{r.label && <small style={{ display: 'block', color: '#5b6472' }}>In file: {r.label}</small>}
            <select className="select" aria-label={`Question for ${r.label || 'row ' + (i + 1)}`} value={byId.has(r.questionId.toLowerCase()) ? r.questionId : ''} onChange={e => setQuestion(i, e.target.value)}>
              <option value="">Choose a question…</option>{qs.map((q, n) => <option key={q.id} value={q.id}>{String(n + 1).padStart(2, '0')} · {q.title.length > 50 ? q.title.slice(0, 50) + '…' : q.title}</option>)}</select></td>
          <td><code>{r.query.length > 70 ? r.query.slice(0, 70).replace(/\s+/g, ' ') + '…' : r.query.replace(/\s+/g, ' ') || '(empty)'}</code></td>
          <td>{state[i] === 'unknown' ? <span className="badge danger"><i />Pick a question</span> : state[i] === 'empty' ? <span className="badge neutral"><i />Empty</span> : state[i] === 'duplicate' ? <span className="badge neutral"><i />Already used</span> : <span className="badge success"><i />Ready</span>}</td></tr>)}
      </tbody></table></div>
      <div className="modal-actions"><Button variant="primary" disabled={busy || ready.length === 0} icon={busy ? 'clock' : 'check'} onClick={() => void send()}>{busy ? 'Checking…' : `Check ${ready.length} answer${ready.length === 1 ? '' : 's'}`}</Button></div>
    </>}
    {results && <div className="result-banner"><span><strong>{progress ? `Checking… ${progress.done} of ${progress.total}` : `Checked ${results.length} answer${results.length === 1 ? '' : 's'}`}</strong>
      {checked.length > 0 && <small style={{ display: 'block' }}>{correct} of {checked.length} correct. Open a row to see the result tables.</small>}
      {failed.map(r => <small key={r.questionId} className="api-error-text" style={{ display: 'block' }}>{r.questionId}: {r.error}</small>)}
      {results.filter(r => r.outcome).map(r => { const q = byId.get(r.questionId.toLowerCase())!, o = r.outcome!; return <details key={r.questionId} style={{ marginTop: 8 }}>
        <summary style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}><Badge value={o.grade} /><strong>{q.title}</strong></summary>
        <div style={{ padding: '6px 0 4px 4px' }}>
          <small style={{ display: 'block' }}>{o.feedback}</small>
          {o.error && <small className="api-error-text" style={{ display: 'block' }}>{o.error}</small>}
          <TestList tests={o.tests} />
          <button type="button" className="text-button" onClick={() => onOpen(q.id)}>Open this question</button></div>
      </details>; })}
      {!progress && checked.length > 0 && <small style={{ display: 'block', marginTop: 6 }}>Checked {new Date().toLocaleTimeString()} in your browser. Show this screen to a TA to have it verified.</small>}
    </span></div>}
  </section>;
}
