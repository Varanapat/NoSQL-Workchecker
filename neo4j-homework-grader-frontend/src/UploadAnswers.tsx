import { useRef, useState } from 'react';
import { Badge, Button, SectionHeading } from './components';
import { TestList } from './Tests';
import { parseCsv } from './importer';
import type { Assignment, Submission } from './types';

export interface BatchResult { questionId: string; status: 'submitted' | 'skipped' | 'error'; message?: string; submissionId?: string }
export type BatchSubmit = (assignmentId: string, answers: { questionId: string; query: string }[]) => Promise<BatchResult[]>;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
const QID = ['questionid', 'qid', 'question'], QRY = ['cypher', 'query', 'answer', 'solution'], KEY_FALLBACK = ['id', 'no', 'number', 'name', 'title'];
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const csvCell = (s: string) => `"${s.replace(/"/g, '""')}"`;
const truthy = (s: string) => /^(1|true|yes)$/i.test(s.trim());

export const answerTemplate = (a: Assignment) => '\uFEFF' + ['question_id,cypher', ...a.questions.map(q => `${csvCell(q.id)},`)].join('\r\n') + '\r\n';

export interface AnswerRow { label: string; questionId: string; query: string }

/** จับคู่ป้ายชื่อในไฟล์ (เช่น "Q3", "EX2-3", "3") กับข้อของการบ้าน: ตรงกับ id ก่อน ไม่ตรงก็ใช้เลขท้ายเป็นลำดับข้อ ไม่แน่ใจ = '' (ให้นักศึกษาเลือกเอง) */
export function resolveQuestion(label: string, questions: { id: string }[]): string {
  const l = label.trim();
  if (!l) return '';
  const exact = questions.find(q => q.id.toLowerCase() === l.toLowerCase());
  if (exact) return exact.id;
  const n = l.match(/(\d+)\s*$/);
  return n ? questions[Number(n[1]) - 1]?.id ?? '' : '';
}

/** อ่านไฟล์คำตอบ: ไฟล์ template (question_id,cypher) หรือไฟล์ "Saved Cypher" ที่ export จาก Neo4j Desktop/Browser (name,description,query,id,parentId,isFolder,...) */
export function parseAnswers(text: string, questions: { id: string }[]): AnswerRow[] {
  const rows = parseCsv(text);
  const h = rows[0]?.map(norm) ?? [];
  const ci = h.findIndex(x => QRY.includes(x));
  const neo4jExport = h.includes('isfolder') || (h.includes('name') && h.includes('parentid'));
  let ki = h.findIndex(x => QID.includes(x));
  if (ki < 0 && neo4jExport) ki = h.indexOf('name');
  if (ki < 0) ki = h.findIndex(x => KEY_FALLBACK.includes(x));
  if (ci < 0 || ki < 0) throw new Error('The first row must be the column names: question_id and cypher (download the template).');
  const fi = h.indexOf('isfolder');
  const out = rows.slice(1).filter(r => !(fi >= 0 && truthy(r[fi] ?? ''))).map(r => {
    const label = (r[ki] ?? '').trim();
    return { label, questionId: resolveQuestion(label, questions), query: (r[ci] ?? '').trim() };
  }).filter(r => r.label || r.query);
  if (!out.length) throw new Error('No answers found in the file.');
  return out;
}

export function UploadAnswers({ assignment, onSubmit, submissions, onOpen }: { assignment: Assignment; onSubmit: BatchSubmit; submissions: Submission[]; onOpen: (s: Submission) => void }) {
  const [file, setFile] = useState('');
  const [answers, setAnswers] = useState<AnswerRow[] | null>(null);
  const [results, setResults] = useState<BatchResult[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const ids = new Map(assignment.questions.map(q => [q.id.toLowerCase(), q]));

  const read = async (f?: File) => {
    if (!f) return;
    setFile(f.name); setResults(null); setAnswers(null); setError('');
    try {
      if (f.size > 2 * 1024 * 1024) throw new Error('File is too large.');
      setAnswers(parseAnswers(await f.text(), assignment.questions));
    } catch (e) { setError(msg(e)); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([answerTemplate(assignment)], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${assignment.id}-answers.csv` }).click(); URL.revokeObjectURL(url);
  };
  const send = async () => {
    if (!answers) return;
    setBusy(true); setError('');
    try { setResults(await onSubmit(assignment.id, ready.map(a => ({ questionId: a.questionId, query: a.query })))); setAnswers(null); if (input.current) input.current.value = ''; } catch (e) { setError(msg(e)); } finally { setBusy(false); }
  };
  // แถวที่ส่งได้: เลือกข้อแล้ว + มี query + ไม่ซ้ำกับแถวก่อนหน้า
  const state = (answers ?? []).map((a, i, all) => !ids.has(a.questionId.toLowerCase()) ? 'unknown' : !a.query ? 'empty' : all.findIndex(x => x.questionId === a.questionId && x.query) !== i ? 'duplicate' : 'ready');
  const ready = (answers ?? []).filter((_, i) => state[i] === 'ready');
  const setQuestion = (i: number, questionId: string) => setAnswers(rows => rows && rows.map((r, j) => (j === i ? { ...r, questionId } : r)));
  const ok = results?.filter(r => r.status === 'submitted').length ?? 0;
  // ผลล่าสุดของแต่ละข้อที่เพิ่งส่ง (อัปเดตเองเมื่อระบบตรวจเสร็จ)
  const sent = (results ?? []).filter(r => r.status === 'submitted' && r.submissionId).map(r => ({ r, q: ids.get(r.questionId.toLowerCase()), sub: submissions.find(s => s.id === r.submissionId) }));
  const done = sent.filter(x => x.sub && x.sub.grade !== 'Pending').length;
  const correct = sent.filter(x => x.sub?.grade === 'Correct').length;

  return <section className="flat-section">
    <SectionHeading title="Submit by CSV file" note="Write your answers in AuraDB or Neo4j Desktop, then upload one file for the whole assignment." />
    <div className="inline-actions">
      <Button variant="secondary" icon="file" onClick={download}>Download answer template (.csv)</Button>
    </div>
    <label className="inline-note" style={{ display: 'block', marginTop: 12, padding: '18px 16px', border: `1px dashed ${over ? '#3b5bdb' : '#c5cbd5'}`, borderRadius: 10, textAlign: 'center', cursor: 'pointer', background: over ? '#f3f5ff' : undefined }}
      onDragOver={e => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}>
      <input ref={input} type="file" accept=".csv,text/csv" style={{ display: 'none' }} onChange={e => void read(e.target.files?.[0])} />
      <strong>{file || 'Drop your answers CSV here'}</strong><br />or click to choose a file. Use the template (<code>question_id</code> and <code>cypher</code>), or the Saved Cypher CSV exported from Neo4j Desktop / Browser. Quote any query that has commas or line breaks.
    </label>
    {error && <div className="form-hint" role="alert">{error}</div>}
    {answers && <>
      <div className="table-wrap" style={{ marginTop: 12 }}><table><thead><tr><th>QUESTION</th><th>ANSWER</th><th /></tr></thead><tbody>
        {answers.map((a, i) => <tr key={i}>
          <td>{a.label && <small style={{ display: 'block', color: '#5b6472' }}>In file: {a.label}</small>}
            <select className="select" aria-label={`Question for ${a.label || 'row ' + (i + 1)}`} value={ids.has(a.questionId.toLowerCase()) ? a.questionId : ''} onChange={e => setQuestion(i, e.target.value)}>
              <option value="">Choose a question…</option>{assignment.questions.map((q, n) => <option key={q.id} value={q.id}>{String(n + 1).padStart(2, '0')} · {q.title.length > 50 ? q.title.slice(0, 50) + '…' : q.title}</option>)}</select></td>
          <td><code>{a.query.length > 70 ? a.query.slice(0, 70).replace(/\s+/g, ' ') + '…' : a.query.replace(/\s+/g, ' ') || '(empty)'}</code></td>
          <td>{state[i] === 'unknown' ? <span className="badge danger"><i />Pick a question</span> : state[i] === 'empty' ? <span className="badge neutral"><i />Empty</span> : state[i] === 'duplicate' ? <span className="badge neutral"><i />Already used</span> : <span className="badge success"><i />Ready</span>}</td></tr>)}
      </tbody></table></div>
      <div className="modal-actions"><Button variant="primary" disabled={busy || ready.length === 0} onClick={() => void send()}>{busy ? 'Submitting…' : `Submit ${ready.length} answer${ready.length === 1 ? '' : 's'}`}</Button></div>
    </>}
    {results && <div className="result-banner"><span><strong>Submitted {ok} of {results.length} answers{done < ok ? ' — grading…' : ''}</strong>
      {results.filter(r => r.status !== 'submitted').map((r, i) => <small key={i} style={{ display: 'block' }}>{r.questionId || '(no id)'}: {r.message}</small>)}
      {ok > 0 && <small style={{ display: 'block' }}>{done < ok ? `${done} of ${ok} graded so far. ` : ''}{correct} correct. Open a row to see the result tables.</small>}
      {sent.map(({ r, q, sub }) => <details key={r.submissionId} style={{ marginTop: 8 }}>
        <summary style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 8 }}><Badge value={sub?.grade ?? 'Pending'} /><strong>{q ? q.title : r.questionId}</strong></summary>
        {sub && <div style={{ padding: '6px 0 4px 4px' }}>
          <small style={{ display: 'block' }}>{sub.grade === 'Pending' ? 'Grading in progress…' : sub.feedback}</small>
          {sub.error && <small className="api-error-text" style={{ display: 'block' }}>{sub.error}</small>}
          <TestList tests={sub.tests} />
          <button type="button" className="text-button" onClick={() => onOpen(sub)}>Open full result</button></div>}
      </details>)}
    </span></div>}
  </section>;
}
