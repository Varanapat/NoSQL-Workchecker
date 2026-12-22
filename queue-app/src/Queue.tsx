// ผังห้อง + คำอธิบายสีที่นั่ง (คัดลอกจาก front-end ของระบบหลัก เพื่อให้หน้าตาเหมือนกัน)
export type SeatStatus = 'free' | 'waiting' | 'checking' | 'present' | 'late';
export type RoomId = '308' | '203';
export interface SectionMeta { id: string; name: string; day: number; part: 'am' | 'pm'; label: string }
export interface RoomInfo { room: RoomId; name: string; tag: string; sections: SectionMeta[] }
export const roomTitle = (r: { name: string; tag: string }) => `${r.name} · ${r.tag}`;
export const slotOf = (x: { day: number; part: 'am' | 'pm' }) => x.day * 2 + (x.part === 'pm' ? 1 : 0);
export const nowSlot = () => { const n = new Date(); return n.getDay() * 2 + (n.getHours() >= 12 ? 1 : 0); };
/** ห้องนี้มีกลุ่มไหนกำลังสอนอยู่ตอนนี้ไหม */
export const isNow = (r: { sections: SectionMeta[] }) => r.sections.some(x => slotOf(x) === nowSlot());
export interface Layout { room: RoomId; kind: 'blocks' | 'pairs'; groups: number; perGroup: number; rows: number; seatCount: number }
export function Legend({ kind = 'queue' }: { kind?: 'queue' | 'attendance' }) {
  return kind === 'attendance'
    ? <div className="queue-legend"><span><i className="free" />Free</span><span><i className="present" />Checked in</span><span><i className="late" />Late</span></div>
    : <div className="queue-legend"><span><i className="free" />Free</span><span><i className="waiting" />Waiting</span><span><i className="checking" />Being checked</span></div>;
}

/** ผังห้อง: บล็อกละ perGroup ที่นั่ง เรียงเลขทีละแถวจากซ้ายไปขวา (ห้อง C ล้อมกรอบเป็นโต๊ะคู่) */
export function Room({ layout, seats, mine, onPick }: {
  layout: Layout;
  seats: { seat: number; type: 'pc' | 'desk'; status: SeatStatus; title?: string }[];
  mine?: number | null; onPick: (seat: number) => void;
}) {
  const perRow = layout.groups * layout.perGroup;
  const groups = Array.from({ length: layout.groups }, (_, g) =>
    seats.filter(s => ((s.seat - 1) % perRow) >= g * layout.perGroup && ((s.seat - 1) % perRow) < (g + 1) * layout.perGroup));
  return <div className={`queue-room ${layout.kind}`} style={{ gridTemplateColumns: `repeat(${layout.groups}, minmax(0, 1fr))` }}>{groups.map((list, g) =>
    <div className="queue-group" key={g} style={{ gridTemplateColumns: `repeat(${layout.perGroup}, minmax(0, 1fr))` }}>
      {list.map(s => <button key={s.seat} type="button" title={s.title} aria-label={`Seat ${s.seat}, ${s.status}`}
        className={`queue-seat ${s.type} ${s.status}${mine === s.seat ? ' mine' : ''}`} onClick={() => onPick(s.seat)}>{s.seat}</button>)}
    </div>)}</div>;
}
