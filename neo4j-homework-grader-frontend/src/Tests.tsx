import { useState } from 'react';
import { Button } from './components';
import type { Question, ResultTable, TestCase, TestResult } from './types';

const muted = { color: '#5b6472' } as const;
const rowStyle = (i: number) => ({ display: 'flex', gap: 10, alignItems: 'baseline', padding: '6px 0', borderTop: i ? '1px solid #eceef2' : undefined }) as const;

const cell = (v: unknown) => (v === null || v === undefined ? <i style={muted}>null</i> : typeof v === 'object' ? JSON.stringify(v) : String(v));
const rowKey = (r: unknown[]) => JSON.stringify(r.map(v => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(6)) : v)));

/** ตารางผลลัพธ์ขนาดเล็ก: แถวที่ไม่มีในอีกตารางถูกไฮไลต์ (เทียบเฉพาะเมื่อชื่อคอลัมน์ตรงกัน) */
function ResultGrid({ title, t, other, tone }: { title: string; t: ResultTable; other?: ResultTable; tone: 'actual' | 'expected' }) {
  const comparable = other && other.columns.join('|') === t.columns.join('|') && !t.truncated && !other.truncated;
  const otherKeys = comparable ? new Set(other.rows.map(rowKey)) : null;
  return <div style={{ flex: '1 1 260px', minWidth: 0 }}>
    <div className="eyebrow">{title} · {t.total} ROW{t.total === 1 ? '' : 'S'}</div>
    <div className="table-wrap" style={{ maxHeight: 240, overflow: 'auto', marginTop: 4 }}><table><thead><tr>{t.columns.map(c => <th key={c} style={{ textTransform: 'none' }}>{c}</th>)}</tr></thead><tbody>
      {t.rows.length === 0 && <tr><td colSpan={Math.max(1, t.columns.length)} style={muted}>(no rows)</td></tr>}
      {t.rows.map((r, i) => { const off = otherKeys && !otherKeys.has(rowKey(r)); return <tr key={i} style={off ? { background: tone === 'actual' ? '#fdf0f0' : '#eef7f0' } : undefined}>{t.columns.map((_, k) => <td key={k}>{cell(r[k])}</td>)}</tr>; })}
    </tbody></table></div>
    {t.truncated && <small style={muted}>Showing the first {t.rows.length} of {t.total} rows.</small>}
  </div>;
}
export function CompareTables({ test }: { test: TestResult }) {
  if (!test.actual && !test.expected) return null;
  return <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 8 }}>
    {test.actual && <ResultGrid title="YOUR RESULT" t={test.actual} other={test.expected} tone="actual" />}
    {test.expected && <ResultGrid title="EXPECTED" t={test.expected} other={test.actual} tone="expected" />}
  </div>;
}

/** ผลรายtest (ใช้ทั้งฝั่งนักศึกษาและ TA): test ที่ซ่อนมีแค่ผ่าน/ไม่ผ่าน; ข้อที่มี test เดียวแสดงเฉพาะตารางผลลัพธ์ */
export function TestList({ tests }: { tests?: TestResult[] }) {
  if (!tests || !tests.length) return null;
  if (tests.length === 1) return <CompareTables test={tests[0]} />;
  const passed = tests.filter(t => t.passed).length;
  return <div className="test-list" style={{ marginTop: 10 }}>
    <div className="eyebrow">TESTS · {passed} OF {tests.length} PASSED</div>
    {tests.map((t, i) => {
      const head = <>
        <span className={`badge ${t.passed ? 'success' : 'danger'}`} style={{ flex: 'none' }}><i />{t.passed ? 'Passed' : 'Failed'}</span>
        <span style={{ minWidth: 0 }}><strong>{t.name}</strong>{t.hidden && <small style={muted}> · hidden</small>}
          {t.params && Object.keys(t.params).length > 0 && <small style={{ display: 'block', ...muted }}>{Object.entries(t.params).map(([k, v]) => `$${k} = ${JSON.stringify(v)}`).join(', ')}</small>}
          {!t.passed && t.message && <small style={{ display: 'block', ...muted }}>{t.message}</small>}</span></>;
      return t.actual || t.expected
        ? <details key={i} open={!t.passed} style={{ padding: '6px 0', borderTop: i ? '1px solid #eceef2' : undefined }}><summary style={{ display: 'flex', gap: 10, alignItems: 'baseline', cursor: 'pointer' }}>{head}</summary><CompareTables test={t} /></details>
        : <div key={i} style={rowStyle(i)}>{head}</div>;
    })}
  </div>;
}

/** ข้อความ JSON -> object (ว่าง = {}) หรือ null ถ้าไม่ถูกต้อง */
export function parseParamsText(s: string): Record<string, unknown> | null {
  if (!s.trim()) return {};
  try { const v = JSON.parse(s); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; }
}
export const paramsToText = (p?: Record<string, unknown>) => (p && Object.keys(p).length ? JSON.stringify(p) : '');

export interface TestRow extends Omit<TestCase, 'params'> { key: number; paramsText: string }
let nextKey = 1;
export const toRows = (tests?: TestCase[]): TestRow[] => (tests ?? []).map(t => ({ ...t, key: nextKey++, paramsText: paramsToText(t.params) }));
export const rowsToTests = (rows: TestRow[]): TestCase[] | null => {
  const out: TestCase[] = [];
  for (const r of rows) {
    const params = parseParamsText(r.paramsText);
    if (!params) return null;
    out.push({ name: r.name, hidden: r.hidden, setup: r.setup, expected: r.expected, params });
  }
  return out;
};

export interface TestRunResult { name: string; hidden: boolean; ok: boolean; error?: string; rowCount?: number; match?: boolean | null; reasons?: string[] }
export type TestAllRunner = (body: { query: string; datasetId: string; expected: string; params: Record<string, unknown>; tests: TestCase[] }) => Promise<{ results: TestRunResult[] }>;

/** ส่วน "Tests" ในหน้า Grading ของ TA */
export function TestsEditor({ form, mainParamsText, setMainParamsText, rows, setRows, onRunAll }: {
  form: Question; mainParamsText: string; setMainParamsText: (s: string) => void; rows: TestRow[]; setRows: (r: TestRow[]) => void; onRunAll: TestAllRunner;
}) {
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState<TestRunResult[] | null>(null);
  const [error, setError] = useState('');
  const set = (key: number, patch: Partial<TestRow>) => setRows(rows.map(r => (r.key === key ? { ...r, ...patch } : r)));
  const badJson = (s: string) => parseParamsText(s) === null;
  const runAll = async () => {
    setError(''); setResults(null);
    const tests = rowsToTests(rows), params = parseParamsText(mainParamsText);
    if (!tests || !params) { setError('Fix the Parameters JSON first (it must be an object like {"name":"Ann"}).'); return; }
    setRunning(true);
    try { setResults((await onRunAll({ query: form.query, datasetId: form.datasetId, expected: form.expected, params, tests })).results); }
    catch (e) { setError(e instanceof Error ? e.message : String(e)); } finally { setRunning(false); }
  };
  return <section className="tests-editor" style={{ borderTop: '1px solid #eceef2', paddingTop: 14, marginTop: 6 }}>
    <div className="eyebrow">TESTS</div>
    <p className="inline-note" style={{ marginBottom: 12 }}>The reference query and expected output above are the <strong>main test</strong>. Add more tests to run the same question on changed data or with different <code>$parameters</code>. A hidden test shows students only pass or fail. A query must pass every test to be Correct.</p>
    <label className="form-field"><span>Main test parameters (JSON, optional)</span><input className="mono-input" value={mainParamsText} onChange={e => setMainParamsText(e.target.value)} placeholder='{"name": "Ann"}  (values for $name in the main test)' />{badJson(mainParamsText) && <small className="api-error-text">Must be a JSON object, e.g. {'{"name":"Ann"}'}</small>}</label>
    {rows.map((r, i) => <div key={r.key} className="plain-panel" style={{ margin: '10px 0', padding: 12 }}>
      <div className="field-grid" style={{ marginBottom: 6 }}><label className="form-field"><span>Test {i + 2} name</span><input value={r.name} onChange={e => set(r.key, { name: e.target.value })} placeholder={r.hidden ? `Hidden test ${i + 1}` : `Test ${i + 2}`} /></label>
        <label className="inline-note" style={{ alignSelf: 'end', marginBottom: 14 }}><input type="checkbox" checked={r.hidden} onChange={e => set(r.key, { hidden: e.target.checked })} /> Hidden (students see only pass / fail)</label></div>
      <label className="form-field"><span>Extra setup Cypher (runs after the dataset, e.g. add or change data)</span><textarea className="mono-input" value={r.setup} onChange={e => set(r.key, { setup: e.target.value })} placeholder="CREATE (:Person {name: 'Cy', age: 40})" /></label>
      <div className="field-grid"><label className="form-field"><span>Parameters (JSON)</span><input className="mono-input" value={r.paramsText} onChange={e => set(r.key, { paramsText: e.target.value })} placeholder='{"name": "Ben"}' />{badJson(r.paramsText) && <small className="api-error-text">Must be a JSON object</small>}</label>
        <label className="form-field"><span>Expected output (optional)</span><input className="mono-input" value={r.expected} onChange={e => set(r.key, { expected: e.target.value })} placeholder="Empty = reference query result on this test" /></label></div>
      <button className="text-button danger-text" type="button" onClick={() => setRows(rows.filter(x => x.key !== r.key))}>Remove test</button>
    </div>)}
    <div className="inline-actions">
      <Button disabled={rows.length >= 10} onClick={() => setRows([...rows, ...toRows([{ name: '', hidden: false, setup: '', params: {}, expected: '' }])])}>Add test</Button>
      <Button disabled={running || !form.query.trim()} onClick={() => void runAll()}>{running ? 'Running…' : 'Run reference on all tests'}</Button>
    </div>
    {error && <p className="inline-note api-error-text">{error}</p>}
    {results && <div className="test-list" style={{ marginTop: 10 }}>{results.map((r, i) => <div key={i} style={rowStyle(i)}>
      <span className={`badge ${r.ok && r.match !== false ? 'success' : 'danger'}`} style={{ flex: 'none' }}><i />{!r.ok ? 'Error' : r.match === false ? 'Differs' : 'OK'}</span>
      <span style={{ fontSize: 14 }}><strong>{r.name}</strong>{r.hidden && <small style={muted}> · hidden</small>}
        <small style={{ display: 'block', ...muted }}>{!r.ok ? r.error : `${r.rowCount} row(s)${r.match === false ? ` · differs from expected: ${r.reasons?.join('; ')}` : r.match ? ' · matches expected' : ''}`}</small></span></div>)}</div>}
  </section>;
}
