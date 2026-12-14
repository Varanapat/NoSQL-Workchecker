# Neo4j Homework Grading & TA Verification System

เอกสารนี้สรุปขอบเขต หน้าจอ Workflow และแนวทางพัฒนาระบบตรวจการบ้าน NoSQL ด้วย Neo4j และ Cypher สำหรับนักศึกษาประมาณ 30 คนและ TA 2 คน

## 1. เป้าหมาย

ระบบเป็นเว็บแอปแยกจาก Neo4j Desktop ที่นักศึกษาใช้อยู่ นักศึกษายังคงทำโจทย์ใน Desktop ตามเดิม แล้วนำ Cypher Query มาส่งผ่านเว็บ ระบบจะรัน Query กับ Graph Dataset สำหรับตรวจและให้ผลอัตโนมัติ ส่วน TA ใช้ Dashboard ดูผลทั้งห้อง ตรวจกรณีที่ระบบตัดสินไม่ได้ ยืนยันความเข้าใจของนักศึกษา และบันทึก Attendance

ระบบมีสองผลลัพธ์ที่แยกจากกัน:

- **Auto-Grading:** Query ทำงานได้และได้ผลลัพธ์ถูกต้องตามโจทย์หรือไม่
- **TA Verification:** นักศึกษาอธิบายวิธีคิดและ Query ที่ส่งได้หรือไม่

Attendance เป็นข้อมูลอีกส่วนหนึ่งที่ TA บันทึกเอง ไม่อนุมานจากการส่งงานหรือคะแนน

## 2. ขอบเขตผลิตภัณฑ์

### อยู่ในขอบเขต

- รับ Cypher Query จากนักศึกษาผ่านหน้าเว็บ
- รองรับการส่งใหม่และเก็บประวัติแต่ละครั้ง
- จัดเก็บข้อมูล Assignment, Question, Dataset และเกณฑ์ตรวจที่จำเป็น
- รัน Query บน Neo4j แยกสำหรับการตรวจ
- เปรียบเทียบผลลัพธ์และคำนวณคะแนน
- แสดงคะแนนและสถานะของนักศึกษาทั้งห้องให้ TA
- มี Verification Queue สำหรับ TA ตรวจความเข้าใจ
- ให้ TA บันทึก Attendance และหมายเหตุ
- Export รายงานเป็น CSV; รองรับ Excel ตามความเหมาะสม

### ไม่อยู่ในขอบเขต MVP

- LMS เต็มรูปแบบ หรือระบบจัดการรายวิชา
- Neo4j Desktop ใหม่ หรือการเชื่อมต่อ Desktop ของนักศึกษา
- ระบบสร้างโจทย์อัตโนมัติ
- Student account, Student Login หรือรหัสส่งงาน
- การใช้ AI ตัดสินคะแนนหรือความเข้าใจ
- การพิสูจน์ความถูกต้องของ Query สำหรับ Graph ทุกชนิด

## 3. บทบาทและการเข้าสู่ระบบ

### นักศึกษา

- ไม่ต้อง Login และไม่มีรหัสส่งงาน
- ระบุรหัสนักศึกษา พร้อมเลือก Assignment และ Question ในทุก Submission
- วาง Query แล้วส่งผ่านเว็บไซต์
- เห็นสถานะและผลตรวจของ Submission ที่เพิ่งส่งในหน้าผลการส่ง

เนื่องจากไม่มีการยืนยันตัวตนนักศึกษา ระบบจะถือรหัสนักศึกษาที่กรอกเป็นข้อมูลระบุผู้ส่ง การป้องกันการกรอกรหัสแทนผู้อื่นไม่ใช่เป้าหมายของ MVP หากภายหลังต้องยืนยันตัวตนหรือให้กลับมาดูประวัติส่วนตัวอย่างปลอดภัย จึงค่อยเพิ่มการ Login ผ่านบัญชีมหาวิทยาลัย

### TA / Instructor

- Login เพื่อเข้าถึง Dashboard และข้อมูลการตรวจ
- ดู/จัดการ Assignment, Question, Dataset และเกณฑ์ตรวจตามสิทธิ์
- ดู Submission และแก้ผลตรวจพร้อมบันทึกเหตุผล
- ดำเนิน TA Verification และบันทึก Attendance
- Export รายงาน

สำหรับทีมขนาดเล็กอาจใช้บัญชี TA ที่ผู้ดูแลกำหนด โดยไม่ต้องสร้างระบบจัดการบัญชีที่ซับซ้อนใน MVP

## 4. หน้าจอหลัก

### 4.1 หน้าส่งงานนักศึกษา

- กรอกรหัสนักศึกษา
- เลือก Assignment และ Question ที่เปิดรับงาน
- อ่านโจทย์และข้อมูล Graph Schema ที่อนุญาตให้เห็น
- วาง/เขียน Cypher ในช่องแก้ไขโค้ด
- กดส่งและเห็นสถานะ เช่น กำลังตรวจ, ผ่าน, ไม่ผ่าน หรือรอ TA
- ส่งใหม่ได้ โดยระบบเก็บ Version และเวลาของทุกครั้ง

วิธีหลักใน MVP คือ Copy/Paste Query ผ่านเว็บ การ Upload ไฟล์หรือส่งหลายข้อเป็นชุดเป็นส่วนขยายภายหลัง

### 4.2 TA Dashboard

ตารางภาพรวมรายนักศึกษา แสดงจำนวนข้อที่ส่ง ผ่าน ไม่ผ่าน รอ TA คะแนนรวม สถานะ Verification และ Attendance สามารถกรองตาม Assignment, Question, Student ID และสถานะได้

### 4.3 Submission Detail

แสดงโจทย์, Query ที่ส่ง, ประวัติการส่ง, Expected Output, Actual Output, Error/เหตุผลที่ไม่ผ่าน, คะแนนแยก Result และ Logic, ผล Hidden Tests (ถ้ามี), ช่อง TA Note และการปรับคะแนน

### 4.4 Verification Queue

รวม Submission/นักศึกษาที่พร้อมให้ TA ตรวจความเข้าใจ เรียงรายการที่ส่งครบหรือมีสถานะรอ TA ไว้ก่อน แสดง Query และผล Auto-Grading พร้อมคำถามแนะนำ TA และช่องบันทึกผล/หมายเหตุ

### 4.5 Assignment Setup

ตั้ง Assignment และ Question จากโจทย์/เฉลยที่มี ระบุ Dataset, Reference Query, Expected Output, คะแนน และกติกาเปรียบเทียบ มีปุ่มทดลองรัน Reference Query ก่อนเปิดใช้งาน

### 4.6 Reports

สรุปคะแนนรายคน/รายข้อ จำนวนผ่าน ไม่ผ่าน รอ TA จำนวนผู้ผ่าน Verification และ Attendance พร้อม Export CSV/Excel

## 5. Submission และการส่งซ้ำ

ข้อมูลขั้นต่ำของ Submission:

```text
student_id
assignment_id
question_id
cypher_query
submitted_at
submission_version
```

ทุกการส่งใหม่สร้างรายการใหม่ ไม่เขียนทับประวัติเดิม รายการล่าสุดทำหน้าที่เป็น Current Submission สำหรับคะแนนปัจจุบัน เว้นแต่ TA เลือก Submission เวอร์ชันอื่นตามนโยบายงาน

## 6. Grading Engine

### 6.1 Hybrid Grading

1. **Syntax/Execution:** ให้ Neo4j ตรวจและรัน Query ในฐานข้อมูลสำหรับตรวจ หากผิด Syntax, เกิด Error หรือ Timeout ให้บันทึกสาเหตุ
2. **Result Correctness:** เปรียบเทียบ Actual Output กับ Expected Output
3. **Logic Correctness:** ตรวจเงื่อนไขที่โจทย์กำหนดโดยเฉพาะ เช่น ต้องจัดการกรณีไม่มี Relationship หรือใช้ Aggregation ตามวัตถุประสงค์
4. **Hidden Tests:** รันกับ Graph Dataset เพิ่มเติมในข้อที่จำเป็น
5. **TA Review:** ใช้เมื่อระบบสรุป Logic ไม่ได้หรือเกิดข้อผิดพลาดที่ต้องพิจารณา

ไม่ใช้ String Matching ระหว่าง Query นักศึกษากับ Reference Query เป็นวิธีตัดสินหลัก Query ที่เขียนต่างรูปแบบมีสิทธิ์ได้คะแนนเต็ม หากผลและ Logic ตรงตามโจทย์

### 6.2 Result Comparison

กติกาเปรียบเทียบตั้งค่าต่อข้อหรือใช้ค่าเริ่มต้นร่วมกัน:

- Column Names และ Column Order: ตรวจตามข้อกำหนดของโจทย์
- Record Order: สนใจลำดับเมื่อโจทย์กำหนด `ORDER BY`; มิฉะนั้นเปรียบเทียบแบบไม่สนลำดับ แต่ตรวจจำนวนและรายการซ้ำ
- Node/Relationship/Path: เปรียบเทียบข้อมูลที่โจทย์ต้องการ เช่น Label, Type, Direction และ Properties; หลีกเลี่ยงการใช้ internal ID เป็นตัวตัดสินหลัก
- Null กับ Property ที่ไม่มี: ถือว่าต่างกัน เว้นแต่โจทย์กำหนดเป็นอย่างอื่น
- Numeric: เทียบตรงสำหรับจำนวนเต็มและกำหนด tolerance สำหรับทศนิยมเมื่อเหมาะสม
- Aggregation: ตรวจค่าผลลัพธ์และชนิดของค่าตามข้อกำหนด

### 6.3 Result กับ Logic เป็นคนละคะแนน

- **Result Correctness** บอกว่าผลลัพธ์ตรงกับคำตอบหรือไม่
- **Query Logic Correctness** บอกว่า Query ปฏิบัติตามข้อกำหนดการเรียนรู้ของโจทย์หรือไม่

Query อาจให้ผลถูกบน Dataset ตัวอย่างแต่ hardcode ค่าไว้ หรือใช้วิธีที่พลาดกรณีขอบเขตได้ จึงควรแยกคะแนน/สถานะ ไม่เหมารวมว่า Output ถูกแล้ว Logic ถูกด้วย

## 7. Dataset และ Hidden Tests

แต่ละ Question มี Dataset หลัก และอาจมี Hidden Dataset เพิ่มเติม ตัวอย่างกรณีที่ควรครอบคลุม:

- ไม่มีข้อมูลตรงเงื่อนไข
- มี Node ที่ไม่มี Relationship
- หลาย Relationship หรือข้อมูลซ้ำ
- ค่าอยู่ตรงขอบเขตเงื่อนไข
- Property เป็น `null` หรือไม่มี Property
- Graph ที่มีรูปแบบต่างจากตัวอย่างที่นักศึกษาเห็น

Hidden Tests ช่วยจับ Hardcode และ Query ที่ใช้ได้เฉพาะตัวอย่าง แต่ไม่พิสูจน์ความถูกต้องสำหรับทุก Graph และต้องรักษา Dataset ทดสอบไม่ให้แสดงในหน้าส่งงาน

## 8. Neo4j Execution Environment และความปลอดภัย

- ใช้ Neo4j สำหรับตรวจแยกจากฐานข้อมูลจริงและ Desktop ของนักศึกษา
- Backend เป็นผู้เชื่อมต่อผ่าน Neo4j Driver; ห้ามส่ง Credentials ไป Frontend
- จำกัด Execution Time, ขนาดผลลัพธ์ และจำนวน Query ที่รันพร้อมกัน
- ใช้สิทธิ์ Read-only สำหรับ Read Query เท่าที่ทำได้
- Write Query ต้องใช้ Dataset/ฐานข้อมูลแยกต่อการรัน หรือกลไก Reset ที่เชื่อถือได้ เพื่อไม่ให้ Submission หนึ่งเปลี่ยนผลตรวจของอีกราย
- บันทึก Query, เวลารัน, ผลลัพธ์ และ Error เพื่อ Audit โดยจำกัดข้อมูลที่ไม่จำเป็น
- เมื่อ Timeout หรือระบบตรวจล้มเหลว ให้เป็น Needs Review/ตรวจไม่ได้ ไม่ตัดสินผิดโดยไม่มีเหตุผล
- Docker ช่วยแยกและทำ Environment ซ้ำได้ แต่ต้องจำกัดสิทธิ์ เครือข่าย และทรัพยากรเพิ่มเติม

แนะนำให้เริ่มด้วย Read Query ก่อน แล้วเพิ่ม Write Query เมื่อการ Reset และการแยกข้อมูลผ่านการออกแบบและทดลองแล้ว

## 9. สถานะในระบบ

เก็บสถานะแยกเป็นหมวด ไม่รวมเป็นช่องเดียว:

| หมวด | สถานะตัวอย่าง |
|---|---|
| Submission | Not Submitted, Submitted |
| Auto-Grading | Pending, Correct, Incorrect, Needs Review, Execution Error |
| TA Verification | Pending, Under Review, Verified, Needs Explanation |
| Attendance | Not Checked, Present, Absent, Late |

คะแนนอัตโนมัติและคะแนนสุดท้ายหลัง TA ตรวจควรแยกกัน พร้อมบันทึกผู้แก้ไขและเวลา

## 10. Architecture

สำหรับขนาดระบบเริ่มต้น ใช้ Modular Monolith และ Worker ภายในระบบเดียวได้ ยังไม่จำเป็นต้องแยก Microservices

```mermaid
flowchart LR
    S[นักศึกษา] --> UI[Web App<br/>หน้า Submit]
    T[TA / Instructor] --> UI2[TA Dashboard]
    UI --> API[Backend API]
    UI2 --> API
    API --> DB[(PostgreSQL<br/>Users, Assignments,<br/>Submissions, Grades,<br/>Verification, Attendance)]
    API --> Q[Grading Queue / Worker]
    CFG[(Assignment Config<br/>Expected Output, Rules,<br/>Dataset References)] --> Q
    Q --> N[(Neo4j Grading DB<br/>แยกจากระบบจริง)]
    Q --> DB
    API --> R[CSV / Excel Export]
```

### Stack ที่เสนอ

- Frontend: React หรือ Next.js
- Backend: FastAPI หรือ Node.js เลือกอย่างใดอย่างหนึ่งตามความถนัดทีม
- Application Database: PostgreSQL
- Graph Database: Neo4j สำหรับการรัน Query และ Dataset
- Driver: Neo4j Driver ที่ตรงกับภาษา Backend
- Code Editor: Monaco Editor หากต้องการ Syntax Highlighting; ไม่จำเป็นต่อ Prototype แรก
- Docker: สำหรับแพ็กและแยกสภาพแวดล้อมการพัฒนา/ตรวจ

## 11. Data Model เบื้องต้น

- `User`: TA/Instructor และข้อมูลระบุนักศึกษาเท่าที่ต้องใช้
- `Assignment`: ชื่องาน วันเปิด/ปิด และสถานะ
- `Question`: โจทย์ คะแนน Dataset และเกณฑ์ตรวจ
- `ReferenceSolution`: Reference Query และ Expected Output
- `Dataset`: ชุดข้อมูลกราฟและการตั้งค่าการ Reset
- `Submission`: ผู้ส่งตาม Student ID, Query, Version และเวลา
- `GradingResult`: ผล Result/Logic, คะแนน, สถานะ และ Error
- `Verification`: ผลยืนยันความเข้าใจ ผู้ตรวจ เวลา และหมายเหตุ
- `Attendance`: สถานะเข้าเรียน ผู้บันทึก และเวลา
- `AuditLog`: การแก้ไขสำคัญ เช่น คะแนนหรือ Config

## 12. Development Roadmap

### MVP

- TA Login แบบเรียบง่าย; นักศึกษาไม่ต้อง Login และไม่มีรหัสส่งงาน
- จัดการ Assignment/Question, Dataset, Expected Output และคะแนน
- หน้าส่ง Query โดยระบุ Student ID และเก็บประวัติการส่ง
- รัน Read Query บน Neo4j แยก พร้อม Timeout
- Result Comparator และสถานะผ่าน/ไม่ผ่าน/รอ TA
- Dashboard, Submission Detail และ Verification Queue
- บันทึก TA Verification, Attendance และหมายเหตุ
- Export CSV

### Phase 2

- Batch Upload หลายข้อจากรูปแบบไฟล์มาตรฐาน
- Hidden Test Datasets
- Logic Rules ต่อโจทย์และคะแนน Result/Logic ที่ละเอียดขึ้น
- Export Excel, Audit Log และปรับปรุงการจัดการงานพร้อมกัน

### Future Work

- รองรับ Write Query ด้วย Dataset แยกและ Reset ที่เชื่อถือได้
- วิเคราะห์โครงสร้าง Cypher ขั้นสูง
- Feedback เฉพาะจุดและเครื่องมือช่วย TA ตรวจ โดยไม่ใช้ AI ตัดสินแทนเกณฑ์
- Login นักศึกษาผ่านบัญชีมหาวิทยาลัย หากต้องการยืนยันตัวตนหรือแสดงประวัติส่วนตัว

## 13. ตัวอย่าง Workflow หนึ่งข้อ

โจทย์: นับจำนวนรายวิชาที่นักศึกษาแต่ละคนลงทะเบียนและเรียงตาม Student ID

1. นักศึกษากรอก Student ID เลือก Assignment/Question และส่ง Cypher
2. ระบบบันทึก Submission เวอร์ชันใหม่
3. Worker รัน Query บน Neo4j Grading Dataset
4. ระบบเปรียบเทียบ Columns, จำนวน/ค่าของ Records และลำดับตาม `ORDER BY`
5. ถ้ามี Hidden Dataset ระบบรัน Query ซ้ำเพื่อดูว่ารองรับกรณีนักศึกษาที่ไม่มีการลงทะเบียนหรือไม่
6. ถ้าผลถูกและผ่าน Logic Rules ให้แสดง Correct พร้อมคะแนน
7. ถ้าผลถูกแต่ Logic ยังสรุปไม่ได้ ให้ Needs Review เพื่อให้ TA ดู Query และถามนักศึกษา
8. TA บันทึก Verified/Needs Explanation และ Attendance แยกจากผลคะแนน

## 14. ข้อจำกัดที่ยอมรับ

- Output ที่ตรงบน Dataset หนึ่งชุดไม่ได้รับประกันว่า Query ถูกทุกกรณี
- การตรวจ Logic แบบทั่วไปสำหรับ Cypher ทุกวิธีเขียนทำได้ยาก; ใช้เกณฑ์เฉพาะโจทย์และส่งกรณีคลุมเครือให้ TA
- การระบุ Student ID โดยไม่มี Login ไม่ยืนยันตัวตนผู้ส่ง
- ความปลอดภัยของการรัน Query ขึ้นกับการแยก Neo4j, สิทธิ์, Timeout และการตั้งค่ารุ่นที่ใช้งานจริง
- Write Query เพิ่มความซับซ้อนด้านการ Reset และความเป็นอิสระของแต่ละการตรวจ จึงควรเพิ่มหลัง Read Query ทำงานได้มั่นคง
