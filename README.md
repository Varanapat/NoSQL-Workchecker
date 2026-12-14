# NoSQL Workchecker

ระบบตรวจการบ้าน Cypher/Neo4j อัตโนมัติ สำหรับรายวิชา NoSQL Database Systems พร้อมระบบให้ TA ตรวจยืนยัน เช็กชื่อ และคิวเรียก TA ตรวจงานที่โต๊ะ

นักศึกษาเขียน query แล้วส่ง ระบบรันบน Neo4j เทียบผลกับเฉลย และแจ้งผลทันที ข้อที่ระบบตัดสินไม่ได้จะส่งให้ TA ตรวจ

## ความสามารถ

**ฝั่งนักศึกษา** (เข้าด้วยรหัสนักศึกษา ไม่มีรหัสผ่าน)
- เลือกการบ้านและข้อ เขียน Cypher แล้วส่ง ได้ผล `Correct` / `Incorrect` / `Needs Review` พร้อมคำอธิบายและผลที่ระบบรันได้
- ประวัติการส่งและร่างคำตอบเก็บในเบราว์เซอร์ของนักศึกษาเอง
- **คิวเรียก TA:** กดเลือกที่นั่งของตัวเอง ผังโต๊ะแยกตามห้อง (A/B: 3 บล็อก × 3 ที่นั่ง 10 แถว, C: โต๊ะคู่ 4 คู่ 10 แถว)
- เลือกรหัสจากรายการที่ดึงจากชีทรายชื่อ (แสดงเฉพาะรหัส ไม่แสดงชื่อ)

**ฝั่ง TA** (หน้า `/ta/login` แยกต่างหาก บัญชีกำหนดใน `.env`)
- จัดการการบ้าน โจทย์ เฉลย กติกาคำสั่งที่ต้องใช้/ห้ามใช้ ชุดข้อมูล (โหลดเข้า Neo4j จาก Setup Cypher)
- ดูผลที่นักศึกษาส่ง ปรับคะแนน ตรวจยืนยัน (TA Verification)
- เช็กชื่อ รายงาน รายชื่อนักศึกษา
- หน้าคิวตรวจงานแยกตามห้อง/คาบ (เปิดแท็บของคาบที่กำลังสอนให้เอง)
- ทุกหน้ามี URL ของตัวเอง ตัวกรองอยู่ใน query string แชร์ลิงก์ได้
- ร่างฟอร์มในหน้าต่างป๊อปอัปเก็บไว้ในเครื่อง ไม่หายเมื่อรีเฟรช

## โครงสร้างโปรเจกต์

| โฟลเดอร์ | เนื้อหา |
|---|---|
| [`neo4j-homework-grader-backend/`](neo4j-homework-grader-backend/) | API (Node + TypeScript, Express), ฐานข้อมูลแอป SQLite (`node:sqlite`), ตัวตรวจ Cypher บน Neo4j |
| [`neo4j-homework-grader-frontend/`](neo4j-homework-grader-frontend/) | หน้าเว็บ (React 19 + Vite + React Router) |
| [`deploy/`](deploy/) | Docker Compose + สคริปต์เปิด/ปิดระบบในคาบ (ลิงก์ HTTPS ชั่วคราวผ่าน Cloudflare, สำรองข้อมูล) |
| `System.md`, `Neo4j_Homework_Grading_System_Plan.md` | เอกสารออกแบบและแผนงาน |

```
นักศึกษา/TA ──HTTPS──> (Cloudflare tunnel) ──> app (Express: /api + หน้าเว็บ)
                                                  ├── SQLite  : การบ้าน โจทย์ ผลที่ส่ง คิว บัญชี TA
                                                  └── Neo4j   : กราฟที่ใช้รัน query ตรวจ (READ-only)
```

## ลองรันในเครื่อง (พัฒนา)

ต้องมี Node.js 22.13 ขึ้นไป และ Neo4j (ใช้ Docker หรือ Neo4j Desktop ก็ได้)

```bash
# 1) Neo4j สำหรับตรวจ (แยกจาก Neo4j Desktop ของนักศึกษา)
cd neo4j-homework-grader-backend
docker compose up -d

# 2) Backend  -> http://localhost:4000
cp .env.example .env          # แก้ AUTH_SECRET, TA_USERS, รหัส Neo4j
npm install
npm run dev
npm run seed                  # (ทางเลือก) ข้อมูลตัวอย่าง

# 3) Frontend -> http://localhost:5173 (proxy /api ไป backend)
cd ../neo4j-homework-grader-frontend
npm install
npm run dev
```

TA เข้าที่ `http://localhost:5173/ta/login` ด้วยบัญชีที่ตั้งใน `TA_USERS` (รูปแบบ `username:password:ชื่อที่แสดง` คั่นหลายคนด้วย comma) แล้วเข้าหน้า Datasets เพื่อโหลดข้อมูลกราฟเข้า Neo4j

ทดสอบ: `cd neo4j-homework-grader-backend && npm test`

## เปิดให้นักศึกษาใช้ในคาบ

ใช้ Docker Compose บนเครื่องของผู้สอน ไม่ต้องเช่าเซิร์ฟเวอร์หรือซื้อโดเมน

```bash
cd deploy
./setup.sh         # ครั้งแรก: สร้าง .env (รหัสลับสุ่ม) + build
./start-class.sh   # ต้นคาบ: เปิดระบบ แสดงลิงก์ HTTPS และ QR code
./stop-class.sh    # จบคาบ: สำรองข้อมูลแล้วปิด
```

รายละเอียด การย้ายเครื่อง และการแก้ปัญหา: [`deploy/README.md`](deploy/README.md)

## รายชื่อนักศึกษา (Google Sheet)

ตั้งลิงก์ชีทใน `QUEUE_SHEET_URL` (แชร์แบบ "ทุกคนที่มีลิงก์ดูได้") ระบบอ่านเฉพาะคอลัมน์ รหัส / ชื่อ / กลุ่ม:
- หัวตารางเป็น `Student ID`, `Student Name`, `Sec` (หรือ `Group`) อยู่แถวไหนก็ได้ใน 10 แถวแรก ไม่มีหัวตารางก็ได้ ระบบเดาคอลัมน์จากข้อมูล
- กลุ่มเขียนเป็น `A` / `B` / `C`, `Group A` หรือเป็นวัน+ช่วง `อ.บ่าย` / `พ.เช้า` / `พ.บ่าย`
- ชื่อห้อง วัน และช่วงเวลาของแต่ละกลุ่มแก้ได้ที่ `ROOM_SCHEDULE` ใน `neo4j-homework-grader-backend/src/queue/layout.ts`

## ความปลอดภัยและข้อจำกัด

- **นักศึกษาไม่มีรหัสผ่าน** ระบุตัวตนด้วยรหัสนักศึกษาที่อยู่ในชีทเท่านั้น ถ้ารู้รหัสเพื่อนก็ส่งงานหรือเรียกคิวแทนได้ แต่ดูประวัติหรือชื่อของเพื่อนไม่ได้ จึงแนะนำให้เปิดระบบเฉพาะในคาบ
- query ของนักศึกษารันแบบ **อ่านอย่างเดียว** มี timeout (ค่าเริ่มต้น 10 วินาที) และจำกัดจำนวนแถว
- ข้อมูลที่ไม่ควรขึ้น Git (`.env`, `data/`, `backups/`, `*.db`, `*.csv`) ถูกกันไว้ใน `.gitignore` แล้ว ก่อน push ให้ตรวจ `git status` ทุกครั้ง
- การตรวจอัตโนมัติเทียบผลลัพธ์กับเฉลย ข้อที่ผลตรงแต่ไม่ใช้คำสั่งที่โจทย์กำหนดจะส่งให้ TA ตรวจ ไม่ตัดสินเอง

## เทคโนโลยี

Node.js · TypeScript · Express 5 · zod · neo4j-driver · SQLite · React 19 · Vite · React Router 7 · Docker Compose · Cloudflare Tunnel
