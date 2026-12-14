import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRoster, parseCsv, parseRoom, toCsvUrl } from '../src/queue/sheet.js';
import { allSeats, isSeat, seatInfo } from '../src/queue/layout.js';

test('layout: rooms A/B have 90 seats (middle = spare desk), room C has 80 seats in pairs', () => {
  for (const r of ['A', 'B'] as const) {
    const s = allSeats(r);
    assert.equal(s.length, 90);
    assert.equal(s.filter((x) => x.type === 'pc').length, 60);
    assert.deepEqual([1, 2, 3].map((n) => seatInfo(r, n).type), ['pc', 'desk', 'pc']);
    assert.equal(seatInfo(r, 90).row, 10);
  }
  assert.equal(seatInfo('A', 10).row, 2);
  const c = allSeats('C');
  assert.equal(c.length, 80);
  assert.ok(c.every((x) => x.type === 'pc'));
  assert.deepEqual([seatInfo('C', 8).row, seatInfo('C', 9).row, seatInfo('C', 80).row], [1, 2, 10]);
  assert.match(seatInfo('C', 3).zone, /desk 2, left/);
  assert.match(seatInfo('C', 4).zone, /desk 2, right/);
  assert.ok(isSeat('A', 90) && !isSeat('C', 81) && !isSeat('C', 0));
});

test('csv parser: quotes, commas, CRLF, BOM', () => {
  const rows = parseCsv('﻿seat,student_id,name\r\n1,660001,"Lee, Kai ""KK"""\r\n\r\n2,660002,Ben\r\n');
  assert.deepEqual(rows, [['seat', 'student_id', 'name'], ['1', '660001', 'Lee, Kai "KK"'], ['2', '660002', 'Ben']]);
});

test('roster: id,name,group with or without header; seat column ignored; warns on problems', () => {
  const plain = buildRoster(parseCsv('660001,Anya,A\n660002,Ben,group c\n660001,Dup,B\n660003,,B\n660004,Cy,\n660004,,C\n660005,Dee,X\n,\n'));
  assert.deepEqual([...plain.students.keys()], ['660001', '660002', '660003', '660004', '660005']);
  assert.deepEqual(plain.students.get('660001'), { name: 'Anya', room: 'A' });
  assert.equal(plain.students.get('660002')?.room, 'C');
  assert.equal(plain.students.get('660004')?.room, 'C'); // เติมจากแถวซ้ำ
  assert.equal(plain.students.get('660005')?.room, null);
  const w = plain.warnings.join('|');
  assert.match(w, /660001 is listed twice/);
  assert.match(w, /660003 has no name/);
  assert.match(w, /660005 has group "X"/);
  // ไม่มีหัวตาราง ลำดับ group, รหัส, ชื่อ (เหมือนชีทจริง)
  const reordered = buildRoster(parseCsv('Group A,680001,Anya\nGroup C,680002,Ben\nGroup B,680003,Cy\n'));
  assert.deepEqual([...reordered.students], [['680001', { name: 'Anya', room: 'A' }], ['680002', { name: 'Ben', room: 'C' }], ['680003', { name: 'Cy', room: 'B' }]]);
  assert.equal(reordered.warnings.length, 0);
  const withHeader = buildRoster(parseCsv('seat,รหัสนักศึกษา,ชื่อ,กลุ่ม\n1,660001,Anya,b\n2,,,\n'));
  assert.deepEqual([...withHeader.students], [['660001', { name: 'Anya', room: 'B' }]]);
  assert.match(buildRoster(parseCsv('name,x\nAnya,1')).warnings[0], /Header row must include/);
  const many = buildRoster(parseCsv(Array.from({ length: 8 }, (_, i) => `66010${i},N${i}`).join('\n')));
  assert.equal(many.warnings.length, 1);
  assert.match(many.warnings[0], /8 students have no valid group/);
  assert.deepEqual(['A', ' b ', 'Group C', 'ห้อง A', 'D', ''].map(parseRoom), ['A', 'B', 'C', 'A', null, null]);
});

test('roster: score sheet with the header on row 2 and Thai section names (พ.เช้า / อ.บ่าย / พ.บ่าย)', () => {
  const rows = parseCsv([
    ',,,,03/12/2026 (Lab 1),Total',
    'TA,Student ID,Student Name,Sec,Ex 1,',
    'x,68000001,Anya,พ.เช้า,TRUE,1',
    ',68000002,Ben,อ.บ่าย,FALSE,2',
    'y,68000003,Cara,พ.บ่าย,TRUE,3',
    ',,,,,Average',
  ].join('\n'));
  const { students, warnings } = buildRoster(rows);
  assert.equal(students.size, 3);
  assert.deepEqual(['68000001', '68000002', '68000003'].map((id) => students.get(id)?.room), ['C', 'A', 'B']);
  assert.equal(students.get('68000002')?.name, 'Ben');
  assert.deepEqual(warnings, []);
  assert.equal(parseRoom('พฤ.เช้า'), null);
});

test('google sheet link conversion', () => {
  assert.equal(toCsvUrl('https://docs.google.com/spreadsheets/d/ABC_123-x/edit?usp=sharing#gid=45'), 'https://docs.google.com/spreadsheets/d/ABC_123-x/export?format=csv&gid=45');
  assert.equal(toCsvUrl('https://docs.google.com/spreadsheets/d/ABC/edit'), 'https://docs.google.com/spreadsheets/d/ABC/export?format=csv');
  const pub = 'https://docs.google.com/spreadsheets/d/e/2PACX-xyz/pub?output=csv';
  assert.equal(toCsvUrl(pub), pub);
});
