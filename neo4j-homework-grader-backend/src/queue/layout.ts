// ผังห้อง
//  A, B: 3 บล็อก x 10 แถว x 3 ที่นั่ง = 90 (ซ้าย=โต๊ะคอม, กลาง=โต๊ะสำรองไม่มีคอม, ขวา=โต๊ะคอม)
//  C   : 4 โต๊ะคู่ x 10 แถว x 2 ที่นั่ง = 80
// เลขที่นั่งนับทีละแถว จากซ้ายไปขวา เริ่มที่ 1 ในแต่ละห้อง
export const ROOM_IDS = ['A', 'B', 'C'] as const;
export type RoomId = (typeof ROOM_IDS)[number];
export type SeatType = 'pc' | 'desk';

export interface RoomLayout { room: RoomId; kind: 'blocks' | 'pairs'; groups: number; perGroup: number; rows: number; seatCount: number }
export interface SeatInfo { seat: number; row: number; type: SeatType; zone: string }

const LAYOUTS: Record<RoomId, RoomLayout> = {
  A: { room: 'A', kind: 'blocks', groups: 3, perGroup: 3, rows: 10, seatCount: 90 },
  B: { room: 'B', kind: 'blocks', groups: 3, perGroup: 3, rows: 10, seatCount: 90 },
  C: { room: 'C', kind: 'pairs', groups: 4, perGroup: 2, rows: 10, seatCount: 80 },
};

export const isRoom = (r: unknown): r is RoomId => typeof r === 'string' && (ROOM_IDS as readonly string[]).includes(r);
export const roomLayout = (room: RoomId): RoomLayout => LAYOUTS[room];
export const isSeat = (room: RoomId, n: number) => Number.isInteger(n) && n >= 1 && n <= LAYOUTS[room].seatCount;

export function seatInfo(room: RoomId, seat: number): SeatInfo {
  const l = LAYOUTS[room], perRow = l.groups * l.perGroup, i = seat - 1;
  const row = Math.floor(i / perRow) + 1;
  const block = Math.floor((i % perRow) / l.perGroup) + 1;
  const p = i % l.perGroup;
  if (l.kind === 'pairs') return { seat, row, type: 'pc', zone: `Row ${row}, desk ${block}, ${p === 0 ? 'left' : 'right'}` };
  return { seat, row, type: p === 1 ? 'desk' : 'pc', zone: `Row ${row}, block ${block}, ${['left', 'middle', 'right'][p]}` };
}
export const allSeats = (room: RoomId) => Array.from({ length: LAYOUTS[room].seatCount }, (_, i) => seatInfo(room, i + 1));

/** คาบเรียนของแต่ละกลุ่ม (day: 0=อาทิตย์ … 6=เสาร์, part: เช้า/บ่าย) ใช้ติดป้ายแท็บและเลือกแท็บของคาบที่กำลังสอนให้ TA */
export interface RoomSchedule { name: string; day: number; part: 'am' | 'pm'; label: string } // name = ชื่อที่แสดง (ในชีทยังใช้ A/B/C)
export const ROOM_SCHEDULE: Record<RoomId, RoomSchedule> = {
  A: { name: 'IT (SEC 1)', day: 2, part: 'pm', label: 'Tuesday afternoon' },
  B: { name: 'IT (SEC 2)', day: 3, part: 'pm', label: 'Wednesday afternoon' },
  C: { name: 'DSBA', day: 3, part: 'am', label: 'Wednesday morning' },
};
