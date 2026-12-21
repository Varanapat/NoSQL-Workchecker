import { useEffect, useRef, useState } from 'react';
import { Button, Modal } from './components';
import { csvTemplate, parseQuestionFile, type ImportRow, type ParsedFile } from './importer';

export interface ImportResult {
  dryRun: boolean; created: number; updated: number; counts: { create: number; update: number; skip: number; error: number };
  results: { index: number; id: string; action: 'create' | 'update' | 'skip' | 'error'; datasetId: string; messages: string[]; warnings: string[] }[];
}
export type ImportRunner = (assignmentId: string, rows: ImportRow[], replace: boolean, dryRun: boolean) => Promise<ImportResult>;

const LABEL = { create: ['success', 'New'], update: ['warning', 'Update'], skip: ['neutral', 'Skip'], error: ['danger', 'Error'] } as const;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ImportQuestionsModal({ assignmentId, assignmentTitle, datasets, run, onClose, onDone }: {
  assignmentId: string; assignmentTitle: string; datasets: { id: string; name: string }[]; run: ImportRunner; onClose: () => void; onDone: (text: string) => void;
}) {
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [plan, setPlan] = useState<ImportResult | null>(null);
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dsDefault, setDsDefault] = useState('');
  const input = useRef<HTMLInputElement>(null);

  const check = async (rows: ImportRow[], rep: boolean) => {
    setBusy(true); setError('');
    try { setPlan(await run(assignmentId, rows, rep, true)); } catch (e) { setError(msg(e)); setPlan(null); } finally { setBusy(false); }
  };
  const rowsOf = (p: ParsedFile, ds: string) => p.rows.map(r => (r.dataset || !ds ? r : { ...r, dataset: ds }));
  useEffect(() => { if (parsed) void check(rowsOf(parsed, dsDefault), replace); }, [replace, dsDefault]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = async (file?: File) => {
    if (!file) return;
    setFileName(file.name); setParsed(null); setPlan(null); setError(''); setBusy(true);
    try { const p = await parseQuestionFile(file); setParsed(p); await check(rowsOf(p, dsDefault), replace); }
    catch (e) { setError(msg(e)); setBusy(false); }
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([csvTemplate(datasets[0]?.name)], { type: 'text/csv;charset=utf-8' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: 'questions-template.csv' });
    a.click(); URL.revokeObjectURL(url);
  };
  const n = plan ? plan.counts.create + plan.counts.update : 0;
  const doImport = async () => {
    if (!parsed) return;
    setBusy(true); setError('');
    try {
      const r = await run(assignmentId, rowsOf(parsed, dsDefault), replace, false);
      onDone(`Imported ${r.created} new${r.updated ? `, updated ${r.updated}` : ''}${r.counts.skip + r.counts.error ? ` · ${r.counts.skip + r.counts.error} not imported` : ''}.`);
      onClose();
    } catch (e) { setError(msg(e)); setBusy(false); }
  };

  return <Modal title="Import questions" wide onClose={onClose}><div className="modal-body">
    <p className="inline-note">Add many questions at once from a CSV, Excel (.xlsx) or PDF file. They are added to <strong>{assignmentTitle}</strong>; nothing is saved until you press Import.</p>
    <div className="inline-actions">
      <label className="form-field" style={{ flex: 1, margin: 0 }}><span>File</span><input ref={input} type="file" accept=".csv,.xlsx,.pdf,text/csv,application/pdf" onChange={e => void pick(e.target.files?.[0])} /></label>
      <Button variant="secondary" icon="file" onClick={download}>Download CSV template</Button>
    </div>
    {error && <div className="form-hint" role="alert">{error}</div>}
    {busy && <p className="inline-note">{parsed ? 'Checking…' : 'Reading file…'}</p>}
    {parsed && parsed.notes.map(t => <p className="inline-note" key={t}>{t}</p>)}
    {parsed && plan && <>
      <p className="inline-note"><strong>{fileName}</strong>: {parsed.rows.length} row{parsed.rows.length === 1 ? '' : 's'} · {plan.counts.create} new{plan.counts.update ? ` · ${plan.counts.update} to update` : ''}{plan.counts.skip ? ` · ${plan.counts.skip} skipped` : ''}{plan.counts.error ? ` · ${plan.counts.error} with errors (not imported)` : ''}</p>
      {datasets.length > 1 && <label className="inline-note">Dataset for rows that have none: <select className="select" value={dsDefault} onChange={e => setDsDefault(e.target.value)}><option value="">None</option>{datasets.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}
      <label className="inline-note" style={{ display: 'block' }}><input type="checkbox" checked={replace} onChange={e => setReplace(e.target.checked)} /> Replace questions that already exist (same ID); their submissions are kept</label>
      <div className="table-wrap" style={{ maxHeight: 340, overflow: 'auto' }}><table><thead><tr><th>#</th><th>ID</th><th>TITLE</th><th>PTS</th><th>DATASET</th><th>ANSWER</th><th>RESULT</th></tr></thead><tbody>
        {plan.results.map(r => { const row = parsed.rows[r.index]; const [cls, text] = LABEL[r.action]; return <tr key={r.index}>
          <td>{r.index + 1}</td><td>{r.id}</td><td>{row.title || '—'}</td><td>{row.points ?? '—'}</td><td>{r.datasetId || '—'}</td>
          <td>{row.query ? 'Query' : ''}{row.query && row.expected ? ' + ' : ''}{row.expected ? 'Expected' : ''}{!row.query && !row.expected ? '—' : ''}</td>
          <td><span className={`badge ${cls}`}><i />{text}</span>{[...r.messages, ...r.warnings].map(m => <small key={m} style={{ display: 'block', color: '#5b6472' }}>{m}</small>)}</td></tr>; })}
      </tbody></table></div>
    </>}
    <div className="modal-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy || n === 0} onClick={() => void doImport()}>{n ? `Import ${n} question${n === 1 ? '' : 's'}` : 'Import'}</Button></div>
  </div></Modal>;
}
