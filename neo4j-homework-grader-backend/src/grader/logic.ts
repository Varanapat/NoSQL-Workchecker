// ตรวจ Logic แบบเบา ๆ ต่อโจทย์: ใช้รายการ operators ที่ TA กำหนด (เช่น "OPTIONAL MATCH, COUNT")
// ไม่ใช้ string matching กับ reference query -- ถ้าขาด operator จะส่งให้ TA ตรวจ ไม่ตัดสิน Incorrect เอง
const TOKENS = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`[^`]*`/g;

/** ตัด comment และ string literal ออก เพื่อไม่ให้คำใน string ถูกนับเป็นคำสั่ง */
export const stripLiterals = (q: string) => q.replace(TOKENS, ' ');

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function parseOperators(operators: string): string[] {
  return operators.split(',').map((s) => s.trim()).filter(Boolean);
}

const opRegex = (op: string) => new RegExp(`\\b${op.split(/\s+/).map(escapeRe).join('\\s+')}\\b`, 'i');

/** operators ที่โจทย์ต้องการแต่ query ไม่มี */
export function missingOperators(query: string, operators: string): string[] {
  const text = stripLiterals(query);
  return parseOperators(operators).filter((op) => !opRegex(op).test(text));
}

/** operators ที่โจทย์ห้ามใช้แต่ query ใช้ */
export function usedOperators(query: string, forbidden: string): string[] {
  const text = stripLiterals(query);
  return parseOperators(forbidden).filter((op) => opRegex(op).test(text));
}

/** โจทย์ที่ reference query มี ORDER BY ถือว่าลำดับแถวมีผล */
export const hasOrderBy = (query: string) => /\border\s+by\b/i.test(stripLiterals(query));
