import type { ReactNode } from 'react';
import type { AttendanceStatus, GradeStatus, VerifyStatus } from './types';

const paths: Record<string, string> = {
  grid: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z',
  book: 'M4 4.5A2.5 2.5 0 0 1 6.5 2H20v17H6.5A2.5 2.5 0 0 0 4 21.5z M4 4.5v17 M8 6h8 M8 10h8',
  history: 'M3 12a9 9 0 1 0 2.64-6.36L3 8 M3 3v5h5 M12 7v5l3 2',
  user: 'M20 21a8 8 0 0 0-16 0 M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  users: 'M16 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2 M10 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8 M20 8v6 M23 11h-6 M16 21v-2a4 4 0 0 0-3-3.87',
  check: 'm5 12 4 4L19 6',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M8 13h8 M8 17h8',
  database: 'M12 3c4.42 0 8 1.34 8 3s-3.58 3-8 3-8-1.34-8-3 3.58-3 8-3z M4 6v12c0 1.66 3.58 3 8 3s8-1.34 8-3V6 M4 12c0 1.66 3.58 3 8 3s8-1.34 8-3',
  clipboard: 'M9 5H7a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2 M9 3h6v4H9z M9 12h6 M9 16h6',
  chart: 'M3 3v18h18 M8 15l4-4 4 3 5-7',
  settings: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-1.7 2.94-.08-.02a1.7 1.7 0 0 0-1.78.54l-.05.07h-3.4l-.04-.08a1.7 1.7 0 0 0-1.56-.98 1.7 1.7 0 0 0-.73.17l-.08.04-2.94-1.7.02-.08a1.7 1.7 0 0 0-.54-1.78l-.07-.05v-3.4l.08-.04a1.7 1.7 0 0 0 .81-2.29l-.04-.08 1.7-2.94.08.02a1.7 1.7 0 0 0 1.78-.54l.05-.07h3.4l.04.08a1.7 1.7 0 0 0 2.29.81l.08-.04 2.94 1.7-.02.08a1.7 1.7 0 0 0 .54 1.78l.07.05v3.4z',
  search: 'm20 20-4.2-4.2 M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 0 1 15 0z',
  plus: 'M12 5v14 M5 12h14',
  arrow: 'M5 12h14 M13 6l6 6-6 6',
  chevron: 'm9 18 6-6-6-6',
  calendar: 'M8 2v4 M16 2v4 M3 10h18 M5 4h14a2 2 0 0 1 2 2v14H3V6a2 2 0 0 1 2-2z',
  download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3',
  clock: 'M12 8v4l3 2 M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
  menu: 'M4 6h16 M4 12h16 M4 18h16',
  close: 'M18 6 6 18 M6 6l12 12',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  code: 'm8 17-5-5 5-5 M16 7l5 5-5 5 M14 4l-4 16',
};

export function Icon({ name, size = 18 }: { name: string; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name] || paths.grid} /></svg>;
}
export function Badge({ value }: { value: GradeStatus | VerifyStatus | AttendanceStatus | string }) {
  const cls = value === 'Correct' || value === 'Verified' || value === 'Present' ? 'success' : value === 'Incorrect' || value === 'Absent' || value === 'Needs Explanation' ? 'danger' : value === 'Needs Review' || value === 'Further Review' || value === 'Late' ? 'warning' : value === 'Under Review' ? 'info' : 'neutral';
  return <span className={`badge ${cls}`}><i />{value}</span>;
}
export function Button({ children, variant = 'secondary', onClick, icon, disabled = false, type = 'button' }: { children: ReactNode; variant?: 'primary'|'secondary'|'ghost'|'danger'; onClick?: () => void; icon?: string; disabled?: boolean; type?: 'button'|'submit' }) {
  return <button className={`button ${variant}`} onClick={onClick} disabled={disabled} type={type}>{icon && <Icon name={icon} size={16} />}{children}</button>;
}
export function PageTitle({ eyebrow, title, description, action }: { eyebrow?: string; title: string; description?: string; action?: ReactNode }) {
  return <div className="page-title"><div>{eyebrow && <div className="eyebrow">{eyebrow}</div>}<h1>{title}</h1>{description && <p>{description}</p>}</div>{action && <div className="title-action">{action}</div>}</div>;
}
export function SectionHeading({ title, action, note }: { title: string; action?: ReactNode; note?: string }) {
  return <div className="section-heading"><div><h2>{title}</h2>{note && <span>{note}</span>}</div>{action}</div>;
}
export function Metric({ label, value, detail, tone = '' }: { label: string; value: string | number; detail?: string; tone?: string }) {
  return <div className="metric"><div className="metric-label">{label}</div><div className={`metric-value ${tone}`}>{value}</div>{detail && <div className="metric-detail">{detail}</div>}</div>;
}
export function Modal({ title, children, onClose, wide = false }: { title: string; children: ReactNode; onClose: () => void; wide?: boolean }) {
  return <div className="modal-backdrop" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}><section className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}><header className="modal-header"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close"><Icon name="close" /></button></header>{children}</section></div>;
}
export function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="empty-state"><span className="empty-icon"><Icon name="file" size={21} /></span><strong>{title}</strong><p>{detail}</p></div>;
}
export function SearchBox({ value, onChange, placeholder = 'Search...' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return <label className="search-box"><Icon name="search" size={16} /><input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} /></label>;
}
