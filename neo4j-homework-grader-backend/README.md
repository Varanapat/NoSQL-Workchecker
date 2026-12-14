# Neo4j Homework Grader — Backend (แกนหลัก)

Node + TypeScript (Express) · แอป DB = SQLite (`node:sqlite` ในตัว Node ไม่ต้องติดตั้งเพิ่ม) · ตรวจงานด้วย Neo4j ผ่าน `neo4j-driver`
ออกแบบตาม `System.md` และ type ใน front-end (`src/types.ts`)

## เริ่มใช้งาน

```bash
cp .env.example .env        # แก้ AUTH_SECRET, TA_USERS, รหัส Neo4j
npm run dev                 # http://localhost:4000
npm run seed                # (ทางเลือก) ข้อมูลตัวอย่าง HW-01 + dataset Social Network
npm test                    # unit test ของ comparator / logic / csv
docker compose up -d        # (ทางเลือก) Neo4j สำหรับตรวจ — แยกจาก Desktop ของนักศึกษา
```
หลัง seed: login TA → `POST /api/ta/datasets/ds-social/load` เพื่อโหลดกราฟตัวอย่างเข้า Neo4j

## โครงสร้าง (แก้ตรงไหนเมื่อไร)

| ไฟล์ | หน้าที่ |
|---|---|
| `src/config.ts` | ค่าตั้งทั้งหมด (timeout, จำนวนแถวสูงสุด, concurrency, tolerance) |
| `src/db.ts` | schema + helper — จุดเดียวที่ผูกกับ SQLite (ถ้าย้ายไป PostgreSQL แก้ที่นี่ + SQL ใน routes) |
| `src/dto.ts` | แปลง DB → JSON ให้ตรง front-end — เพิ่ม/เปลี่ยน field ที่นี่ |
| `src/routes/public.ts` | ฝั่งนักศึกษา (ไม่ login) |
| `src/routes/ta.ts` | ฝั่ง TA (ต้อง login) |
| `src/grader/compare.ts` | เทียบผลลัพธ์ (columns, ลำดับแถว, ซ้ำ, null, ทศนิยม) |
| `src/grader/logic.ts` | ตรวจ Logic จากรายการ operators ของโจทย์ |
| `src/grader/grade.ts` | flow ตรวจ 1 submission + จัดประเภท error |
| `src/grader/queue.ts` | คิวในหน่วยความจำ จำกัดจำนวนที่รันพร้อมกัน; เริ่มระบบใหม่จะตรวจงานที่ค้าง Pending ต่อ |
| `src/neo4j.ts` | รัน Cypher แบบ READ-only + timeout + จำกัดแถว (rollback เสมอ) |

## Flow การตรวจ

ส่งงาน → บันทึก version ใหม่ (Pending) → เข้าคิว → รัน query ใน transaction โหมด READ →
- error จาก query นักศึกษา (syntax ฯลฯ) → **Incorrect** + ข้อความ error
- timeout / Neo4j ล่ม / config โจทย์ผิด → **Needs Review** (ไม่ตัดสินผิดเอง)
- ผลไม่ตรง expected → **Incorrect**
- ผลตรง แต่ไม่พบ operator ที่โจทย์กำหนด (ช่อง `operators` เช่น `OPTIONAL MATCH, COUNT`) → **Needs Review**
- ผลตรงและมี operator ครบ → **Correct** ได้คะแนนเต็ม

**Required operators** (`operators`): ผลถูกแต่ขาดคำสั่งที่กำหนด → Needs Review. **Forbidden operators** (`forbidden`): query ใช้คำสั่งที่ห้าม → Incorrect ทันทีก่อนรัน (นักศึกษาเห็นกติกานี้ในหน้าโจทย์). `hidden` กับ `criteria` ตรวจไม่ได้ใช้ — UI แสดง criteria เป็น "TA notes" และซ่อน hidden.

ชื่อ column ตรวจเข้มเป็นค่าเริ่มต้น; โจทย์ที่ไม่อยากตรวจชื่อ ให้ติ๊ก **Ignore column names** (`ignoreColumnNames`) ในแท็บ Grading — จะเทียบตามตำแหน่ง (จำนวน column ต้องเท่ากัน)

`expected` ว่างได้ — ระบบจะรัน Reference Query บน dataset แทน · ลำดับแถวมีผลเมื่อ Reference Query มี `ORDER BY`
คะแนน/ผลอัตโนมัติ (`autoGrade`, `autoScore`) แยกจากผลสุดท้ายที่ TA ปรับ (`grade`, `score`) และ regrade ไม่ทับค่าที่ TA ปรับแล้ว

## API

ฝั่งนักศึกษา (ไม่ต้อง login)

| Method | Path | |
|---|---|---|
| GET | `/api/health` | สถานะ API + Neo4j |
| GET | `/api/assignments`, `/api/assignments/:id` | เฉพาะงานที่ Open — ไม่มีเฉลย/expected/hidden |
| POST | `/api/submissions` | `{studentId, assignmentId, questionId, query}` → 202 (ตรวจเบื้องหลัง) |
| GET | `/api/submissions/:id` | ผลของ submission นั้น (poll จนกว่า `status` ≠ `Pending`) |

ฝั่ง TA (`Authorization: Bearer <token>` จาก `POST /api/auth/login`)

| Method | Path | |
|---|---|---|
| GET/POST/PUT/DELETE | `/api/ta/assignments[/:id]` | CRUD งาน |
| POST/PUT/DELETE | `/api/ta/assignments/:aid/questions[/:qid]` | CRUD โจทย์ |
| GET/POST/PUT | `/api/ta/datasets[/:id]` · POST `/:id/load` | จัดการ dataset / โหลดเข้า Neo4j |
| POST | `/api/ta/test-query` | ทดลองรัน Reference Query (คืน `expected` พร้อมใช้) |
| GET | `/api/ta/submissions` | filter: `assignmentId questionId studentId grade verify current` |
| GET/PATCH | `/api/ta/submissions/:id` | รายละเอียด+ประวัติ / ปรับ grade, score, feedback, verify, note |
| POST | `/api/ta/submissions/:id/regrade` | ตรวจใหม่ |
| GET | `/api/ta/verification-queue` | คิว Verification |
| GET/POST/PUT | `/api/ta/students` · `/students/import` · `/students/:id/attendance` | รายชื่อ / นำเข้า / Attendance |
| GET | `/api/ta/reports/summary`, `/reports/export.csv` | สรุป / CSV (`?assignmentId=`) |
| GET | `/api/ta/audit` | Audit log |

## การตัดสินใจที่ควรทบทวน
- **SQLite แทน PostgreSQL** (ใน System.md เสนอ PostgreSQL) เพื่อให้รันได้ทันทีโดยไม่ต้องติดตั้ง — เหมาะกับ ~30 คน ย้ายภายหลังได้
- **นักศึกษาไม่มี login** → ไม่มี endpoint ดูประวัติรายคน (ใครก็เดารหัสนักศึกษาได้) ผลดูได้ด้วย submission id เท่านั้น; หน้า Submission history ของนักศึกษาต้องรอ login ตามที่ System.md ระบุไว้ใน Future Work
- Neo4j **Community มี database เดียว** → dataset หลายชุดต้องโหลด/reset สลับกัน หรือใช้ Enterprise ที่กำหนด `neo4jDatabase` ต่อ dataset ได้
- ยังไม่ทำ: Hidden dataset, Write query, Excel export, เลือก submission เวอร์ชันอื่นเป็นคะแนน, การปิดรับตาม `deadline` (ตอนนี้ดูจาก `status === 'Open'` อย่างเดียว)
- ควรสร้าง Neo4j user **read-only** สำหรับ `NEO4J_USER` และใช้ `NEO4J_ADMIN_*` เฉพาะตอนโหลด dataset

## ต่อกับ front-end (ทำแล้ว)
- รัน backend (`npm run dev`, พอร์ต 4000) แล้วรัน front-end (`npm run dev` ในโฟลเดอร์ `neo4j-homework-grader-frontend`, พอร์ต 5173) — Vite proxy `/api` ไป backend ให้ (ตั้ง `API_URL` ถ้า backend อยู่ที่อื่น)
- `src/api.ts` ของ front-end คือ client เดียว · `App.tsx` โหลดข้อมูลและเรียก API แทน mock/localStorage (`mock.ts` ไม่ได้ใช้แล้ว)
- นักศึกษา: กรอกรหัสนักศึกษาครั้งแรก (เก็บในเบราว์เซอร์) · ประวัติการส่งเก็บในเบราว์เซอร์นั้น และ poll สถานะจาก `GET /api/submissions/:id`
- TA: login ที่หน้า `/ta/login` ด้วยบัญชีจาก `TA_USERS` (ทุกครั้งที่เริ่มระบบ บัญชีในฐานข้อมูลจะถูก sync ให้ตรงกับรายการนี้ — บัญชีที่ไม่อยู่ในรายการจะถูกลบ) · ข้อมูลรีเฟรชทุก 8 วินาที
- `submittedAt` แปลงจาก ISO เป็น `YYYY-MM-DD HH:mm` (เวลาท้องถิ่น) ใน `api.ts`


## ระบบคิวตรวจงาน (Check queue)

นักศึกษานั่งที่ไหนก็ได้ แล้วกดเลขที่นั่งของตัวเองเพื่อเรียก TA มาที่โต๊ะ (เมนู Check queue; ใช้รหัสนักศึกษาที่ล็อกอินอยู่) / TA เห็นคิวพร้อมชื่อและกด Check → Done

- ผังห้องอยู่ใน `src/queue/layout.ts` (3 กลุ่ม x 10 แถว x 3 ที่นั่ง = 90 ที่; ซ้าย/ขวา = โต๊ะคอม, กลาง = โต๊ะสำรอง) เลขนับทีละแถวจากซ้ายไปขวา
- รายชื่อนักศึกษาอยู่ใน Google Sheet (คอลัมน์ `student_id`, `name`, `group`; มีหรือไม่มีแถวหัวตารางก็ได้) ใช้หาชื่อจากรหัส และรหัสที่ไม่อยู่ในชีทจะเรียกคิวไม่ได้ ต้องมีคอลัมน์ที่ 3 `group` (A, B หรือ C) เพื่อกำหนดห้อง (ผังและคิวแยกตามห้อง; ห้อง C เป็นโต๊ะคู่ 80 ที่นั่ง) ตั้งลิงก์ที่ `QUEUE_SHEET_URL` ใน `.env` ชีทต้องแชร์เป็น "Anyone with the link: Viewer" ระบบดึงใหม่ทุก 60 วินาที (`QUEUE_SHEET_REFRESH_SEC`) ถ้าดึงไม่ได้จะใช้ชุดล่าสุดที่อ่านสำเร็จ
- นักศึกษากดที่นั่งไหนก็ได้ที่ว่าง (โต๊ะสำรองก็ใช้ได้ถ้านั่งกับโน้ตบุ๊กตัวเอง)
- หน้านักศึกษาไม่เห็นชื่อ/รหัสของใคร เห็นแค่สถานะที่นั่ง; ชื่อแสดงเฉพาะฝั่ง TA
- API: `GET /api/queue`, `POST /api/queue/call|cancel`; TA: `GET /api/ta/queue`, `POST /api/ta/queue/{refresh,call,clear}`, `POST /api/ta/queue/entries/:id/{start,done,cancel}`

## เปิดให้นักศึกษาใช้ในคาบ (Docker)
ดู [`../deploy/README.md`](../deploy/README.md) -- `./setup.sh` ครั้งแรก, `./start-class.sh` / `./stop-class.sh` ทุกคาบ
ตัวแปรเพิ่มสำหรับการนี้: `STATIC_DIR` (backend เสิร์ฟหน้าเว็บเอง ที่ origin เดียวกับ `/api`), `TRUST_PROXY=1` (อยู่หลัง tunnel/proxy).
การส่งงาน (`POST /api/submissions`) รับเฉพาะรหัสที่อยู่ในชีทรายชื่อ (ถ้าตั้งชีทไว้และอ่านได้); การเรียกคิวจำกัดตามรหัสนักศึกษา ไม่จำกัดตาม IP
