// ชั้นฐานข้อมูลของแอป (SQLite ในตัว Node) -- ถ้าจะย้ายไป PostgreSQL ให้แก้ไฟล์นี้กับ SQL ใน routes/dto เป็นหลัก
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.js';
import { hashPassword } from './util.js';

if (config.dbPath !== ':memory:') mkdirSync(dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
create table if not exists users (
  username text primary key, name text not null, password_hash text not null
);
create table if not exists students (
  id text primary key, name text not null default '', email text not null default '', created_at text not null
);
create table if not exists datasets (
  id text primary key, name text not null, description text not null default '',
  graph_type text not null default '', nodes integer not null default 0, relationships integer not null default 0,
  neo4j_database text not null default '', setup_cypher text not null default '', updated_at text not null
);
create table if not exists assignments (
  id text primary key, title text not null, description text not null default '', instructions text not null default '',
  opens text not null default '', deadline text not null default '',
  status text not null default 'Draft', created_at text not null
);
create table if not exists questions (
  assignment_id text not null references assignments(id) on delete cascade,
  id text not null, position integer not null,
  title text not null, description text not null default '', points real not null default 0,
  dataset_id text not null default '', reference_query text not null default '', expected text not null default '',
  operators text not null default '', hidden text not null default '', criteria text not null default '',
  primary key (assignment_id, id)
);
create table if not exists submissions (
  id text primary key,
  student_id text not null, assignment_id text not null, question_id text not null,
  query text not null, attempt integer not null, submitted_at text not null,
  -- ผลอัตโนมัติ (auto_*) แยกจากผลสุดท้ายหลัง TA ปรับ (grade/score)
  auto_grade text not null default 'Pending', auto_score real not null default 0,
  grade text not null default 'Pending', score real not null default 0,
  feedback text not null default '', error text not null default '', error_type text not null default '',
  actual text not null default '', duration_ms integer, graded_at text,
  adjusted_by text, adjusted_at text,
  unique (student_id, assignment_id, question_id, attempt)
);
create index if not exists idx_sub_lookup on submissions (student_id, assignment_id, question_id);
create table if not exists verifications (
  student_id text not null, assignment_id text not null, question_id text not null,
  status text not null default 'Pending', note text not null default '', updated_by text, updated_at text,
  primary key (student_id, assignment_id, question_id)
);
create table if not exists attendance (
  student_id text primary key, status text not null default 'Not Checked', note text not null default '',
  updated_by text, updated_at text
);
create table if not exists queue_entries (
  id integer primary key autoincrement, seat integer not null, student_id text not null, student_name text not null default '',
  status text not null default 'waiting', -- waiting | checking | done | cancelled
  created_at text not null, started_at text, finished_at text, ta text
);
create table if not exists audit_log (
  id integer primary key autoincrement, at text not null, actor text not null,
  action text not null, entity text not null, entity_id text not null, detail text not null default ''
);
`);

// migration เบา ๆ: เพิ่ม column ให้ฐานข้อมูลที่สร้างไว้ก่อนหน้า
const questionCols = db.prepare('pragma table_info(questions)').all().map((c: any) => c.name);
if (!questionCols.includes('ignore_column_names')) db.exec('alter table questions add column ignore_column_names integer not null default 0');
const queueCols = db.prepare('pragma table_info(queue_entries)').all().map((c: any) => c.name);
if (!queueCols.includes('room')) db.exec("alter table queue_entries add column room text not null default 'A'");
db.exec('create index if not exists idx_queue_active on queue_entries (status, room, seat)');
if (!questionCols.includes('forbidden')) db.exec("alter table questions add column forbidden text not null default ''");
// tests = test เพิ่มเติมของข้อ (JSON array, ดู grader/tests.ts); test_results = ผลรายtest ของการส่งแต่ละครั้ง (JSON array)
if (!questionCols.includes('params')) db.exec("alter table questions add column params text not null default ''"); // พารามิเตอร์ $name ของ test หลัก (JSON object)
if (!questionCols.includes('show_expected')) db.exec('alter table questions add column show_expected integer not null default 0'); // 1 = นักศึกษาเห็นผลที่คาดหวังของ test ที่ไม่ซ่อน
if (!questionCols.includes('tests')) db.exec("alter table questions add column tests text not null default ''");
const subCols = db.prepare('pragma table_info(submissions)').all().map((c: any) => c.name);
if (!subCols.includes('test_results')) db.exec("alter table submissions add column test_results text not null default ''");

export type Row = Record<string, any>;
type P = SQLInputValue | undefined;
const clean = (p: P[]) => p.map((v) => v ?? null) as SQLInputValue[];
export const all = (sql: string, ...p: P[]) => db.prepare(sql).all(...clean(p)) as Row[];
export const get = (sql: string, ...p: P[]) => db.prepare(sql).get(...clean(p)) as Row | undefined;
export const run = (sql: string, ...p: P[]) => db.prepare(sql).run(...clean(p));

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export function audit(actor: string, action: string, entity: string, entityId: string, detail: unknown = '') {
  run('insert into audit_log (at, actor, action, entity, entity_id, detail) values (?,?,?,?,?,?)',
    new Date().toISOString(), actor, action, entity, entityId, typeof detail === 'string' ? detail : JSON.stringify(detail));
}

/** บัญชี TA มาจาก env (TA_USERS) -- ทุกครั้งที่เริ่มระบบจะ sync ให้ตรงกับ env: เพิ่ม/อัปเดตตามรายการ และลบบัญชีที่ไม่อยู่ในรายการ */
export function syncUsers(spec: string) {
  const keep: string[] = [];
  for (const item of spec.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [username, password, ...name] = item.split(':');
    if (!username || !password) continue;
    keep.push(username);
    run(`insert into users (username, name, password_hash) values (?,?,?)
         on conflict(username) do update set name = excluded.name, password_hash = excluded.password_hash`,
      username, name.join(':') || username, hashPassword(password));
  }
  if (keep.length) run(`delete from users where username not in (${keep.map(() => '?').join(',')})`, ...keep);
}
