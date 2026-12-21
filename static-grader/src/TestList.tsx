// ตารางผลลัพธ์ + รายการผลรายtest (คัดลอกจาก front-end ของระบบหลัก เพื่อให้หน้าตาเหมือนกัน)
import type { ResultTable, TestResult } from './core/result';

const muted = { color: '#5b6472' } as const;
const rowStyle = (i: number) => ({ display: 'flex', gap: 10, alignItems: 'baseline', padding: '6px 0', borderTop: i ? '1px solid #eceef2' : undefined }) as const;

const cell = (v: unknown) => (v === null || v === undefined ? <i style={muted}>null</i> : typeof v === 'object' ? JSON.stringify(v) : String(v));
const rowKey = (r: unknown[]) => JSON.stringify(r.map(v => (typeof v === 'number' && !Number.isInteger(v) ? Number(v.toFixed(6)) : v)));

/** ตารางผลลัพธ์ขนาดเล็ก: แถวที่ไม่มีในอีกตารางถูกไฮไลต์ (เทียบเฉพาะเมื่อชื่อคอลัมน์ตรงกัน) */
export function ResultGrid({ title, t, other, tone }: { title: string; t: ResultTable; other?: ResultTable; tone: 'actual' | 'expected' }) {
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
