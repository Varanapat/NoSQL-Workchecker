# Neo4j Homework Grading & TA Verification System

## เอกสารแนวคิดและแผนการพัฒนาระบบ

## 1. ภาพรวมและวัตถุประสงค์

ต้องการพัฒนาระบบ **Neo4j Homework Grading & TA Verification System**
เพื่อช่วยลดภาระการตรวจการบ้านวิชา NoSQL โดยใช้ Neo4j และภาษา Cypher

ปัจจุบันนักศึกษาใช้ Neo4j Desktop ที่ติดตั้งอยู่ในเครื่องของแต่ละคนเพื่อทำโจทย์
มีนักศึกษาประมาณ 30 คน และ TA จำนวน 2 คน นักศึกษาแต่ละคนต้องส่งการบ้านหลายสิบข้อ
ทำให้ TA ต้องใช้เวลามากในการเปิดดู Submission และตรวจสอบทีละข้อ ทั้งความถูกต้องของ
Cypher Query และผลลัพธ์ที่ได้

ระบบที่พัฒนาขึ้นจะเป็นเว็บแอปพลิเคชันแยกจาก Neo4j Desktop
โดยไม่จำเป็นต้องเชื่อมต่อกับฐานข้อมูลในเครื่องของนักศึกษา นักศึกษาส่ง Cypher Query
ผ่านเว็บ จากนั้นระบบนำ Query ไปรันกับ Graph Dataset
ที่เตรียมไว้และตรวจผลลัพธ์โดยอัตโนมัติ ส่วน TA สามารถจัดการโจทย์ เฉลย
ตรวจสอบความเข้าใจของนักศึกษา และเช็กชื่อผ่านระบบเดียวกัน

### เป้าหมายหลัก

1.  ลดเวลาที่ TA ใช้ตรวจการบ้านทีละข้อ
2.  รองรับการตรวจ Submission ของนักศึกษาหลายคนและหลายข้อ
3.  ตรวจทั้งความถูกต้องของ Query และผลลัพธ์
4.  เปิดโอกาสให้ TA เพิ่ม แก้ไข และจัดการโจทย์กับเฉลยได้เอง
5.  แยกผลการตรวจอัตโนมัติออกจากการยืนยันความเข้าใจโดย TA
6.  บันทึกผลการตรวจและการเข้าเรียนเพื่อตรวจสอบย้อนหลัง

### ขอบเขตที่ไม่จำเป็นต้องทำในระยะแรก

-   ไม่ต้องสร้าง Neo4j Desktop ใหม่
-   ไม่ต้องสร้าง LMS เต็มรูปแบบ
-   ไม่ต้องสร้างระบบสร้างโจทย์ใหม่ เพราะมีโจทย์อยู่แล้ว
-   ไม่จำเป็นต้องเชื่อมต่อกับ Neo4j Desktop ของนักศึกษาแต่ละเครื่อง
-   ไม่จำเป็นต้องใช้ AI เป็นผู้ตัดสินความเข้าใจของนักศึกษา

------------------------------------------------------------------------

## 2. ผู้ใช้งานและสิทธิ์การใช้งาน

ระบบมีผู้ใช้งานหลัก 2 กลุ่ม

### 2.1 Admin / Instructor

-   จัดการบัญชีผู้ใช้และรายชื่อนักศึกษา
-   สร้างและจัดการ Assignment
-   เพิ่ม แก้ไข และลบโจทย์
-   เพิ่ม Reference Query, Expected Output และ Dataset
-   กำหนดเกณฑ์การตรวจและคะแนน
-   ดูผลการตรวจและรายงานภาพรวม

### 2.2 TA

-   ดู Assignment และ Submission
-   ดูผล Auto-Grading
-   ตรวจสอบ Query และผลลัพธ์
-   เดินตรวจความเข้าใจของนักศึกษา
-   บันทึกผล Verification
-   เช็กชื่อและบันทึกหมายเหตุ
-   Export คะแนนและรายงานตามสิทธิ์ที่ได้รับ

ควรมี Audit Log เพื่อบันทึกว่าใครเป็นผู้แก้ไขโจทย์ ใครเป็นผู้ตรวจนักศึกษา
และดำเนินการเมื่อใด

------------------------------------------------------------------------

## 3. ภาพรวม Workflow

``` mermaid
flowchart TD
    A[TA สร้าง Assignment] --> B[เพิ่มโจทย์ เฉลย และ Dataset]
    B --> C[นักศึกษาทำโจทย์ใน Neo4j Desktop]
    C --> D[ส่ง Cypher Query ผ่านเว็บ]
    D --> E[Auto-Grading]
    E --> F{ผลการตรวจ}
    F -->|Correct| G[รอ TA ตรวจความเข้าใจ]
    F -->|Incorrect| H[แสดง Feedback ให้นักศึกษา]
    F -->|Needs Review| I[เข้าคิวให้ TA ตรวจ]
    H --> D
    G --> J[TA เดินตรวจที่โต๊ะ]
    I --> J
    J --> K[ถามคำถามเพื่อยืนยันความเข้าใจ]
    K --> L[TA บันทึกผล Verification]
    L --> M[TA Check Attendance]
    M --> N[บันทึกผลและแสดง Dashboard]
```

### ขั้นตอนการทำงาน

1.  TA สร้าง Assignment และเพิ่มโจทย์
2.  TA กำหนด Reference Query, Dataset, Expected Output และเกณฑ์การตรวจ
3.  นักศึกษาทำโจทย์ใน Neo4j Desktop ตามปกติ
4.  นักศึกษานำ Cypher Query มาส่งผ่านเว็บไซต์
5.  ระบบตรวจ Syntax และนำ Query ไปรันใน Neo4j Environment สำหรับตรวจ
6.  ระบบเปรียบเทียบ Actual Output กับ Expected Output
7.  ระบบบันทึกคะแนนและแสดง Feedback
8.  TA เปิด Verification Queue เพื่อดูว่านักศึกษาคนใดพร้อมให้ตรวจ
9.  TA เดินไปที่โต๊ะนักศึกษา เปิด Submission และถามคำถามเกี่ยวกับ Query
10. TA บันทึกผลการตรวจความเข้าใจ
11. เมื่อ TA ยืนยันแล้ว จึงบันทึกการเข้าเรียน (Attendance)
12. Dashboard แสดงสถานะและรายงานของนักศึกษาทั้งคลาส

------------------------------------------------------------------------

## 4. Admin / TA Panel

ระบบหลังบ้านควรแบ่งเป็น 5 ส่วนหลัก

### 4.1 Assignment Management

-   สร้าง Assignment
-   กำหนดชื่อ รายละเอียด วันเปิดและวันปิด
-   เปิดหรือปิดรับ Submission
-   กำหนดคะแนนรวม
-   ดูจำนวนผู้ส่งและสถานะของนักศึกษา

### 4.2 Question & Answer Management

TA สามารถเพิ่มโจทย์และเฉลยได้เอง โดยข้อมูลต่อข้ออาจประกอบด้วย:

  Field                          Description
  ------------------------------ -------------------------------------
  Question ID                    รหัสโจทย์
  Assignment ID                  ชุดการบ้านที่โจทย์อยู่
  Title                          ชื่อโจทย์
  Description                    รายละเอียดและเงื่อนไข
  Dataset                        Graph Dataset สำหรับตรวจ
  Reference Query                Query ตัวอย่างหรือเฉลย
  Expected Output                ผลลัพธ์ที่คาดหวัง
  Required Clauses / Operators   Clause หรือ Operator ที่ต้องการตรวจ ถ้ามี
  Hidden Test Cases              ชุดข้อมูลทดสอบเพิ่มเติม ถ้ามี
  Points                         คะแนนเต็ม
  Grading Criteria               เกณฑ์การให้คะแนน

TA ควรสามารถทดลองรัน Reference Query กับ Dataset ก่อนเปิดใช้งานโจทย์ได้

**ข้อสำคัญ:** ไม่ควรบังคับให้ Query ของนักศึกษาต้องเหมือน Reference Query ทุกตัวอักษร
เพราะ Cypher สามารถเขียนต่างรูปแบบแต่ให้ผลลัพธ์เทียบเท่ากันได้ ควรใช้ Expected
Output และเงื่อนไขที่โจทย์ต้องการเป็นหลัก

### 4.3 Student Management

-   จัดการรายชื่อนักศึกษา
-   ระบุ Student ID และชื่อ
-   ดูประวัติ Submission
-   ดูคะแนนและสถานะการตรวจ
-   ดูประวัติ Verification และ Attendance

### 4.4 Verification & Attendance

-   ค้นหานักศึกษาด้วยชื่อหรือรหัส
-   ดู Query ที่นักศึกษาส่ง
-   ดูผล Auto-Grading
-   ดูคำถามที่ TA เตรียมไว้สำหรับตรวจความเข้าใจ
-   บันทึกผลการตรวจ
-   บันทึกหมายเหตุ
-   Check Attendance
-   ดูประวัติผู้ตรวจและเวลาที่ตรวจ

### 4.5 Grading Reports

-   คะแนนรายบุคคล
-   คะแนนรายข้อ
-   จำนวนข้อที่ถูกและผิด
-   จำนวนข้อที่รอตรวจ
-   จำนวนผู้ที่ผ่าน TA Verification
-   สถานะ Attendance
-   Export CSV หรือ Excel

------------------------------------------------------------------------

## 5. Student Submission

เนื่องจากนักศึกษาใช้ Neo4j Desktop ในเครื่องของตนเอง ระบบไม่จำเป็นต้องเชื่อมต่อกับ
Desktop โดยตรง

### รูปแบบการส่งที่แนะนำ

ให้นักศึกษาส่ง **Cypher Query เป็นหลัก** ผ่าน Code Editor บนเว็บไซต์
และอาจแสดงผลลัพธ์ที่นักศึกษารันได้เป็นข้อมูลประกอบ

ข้อมูล Submission ควรประกอบด้วย:

-   Student ID
-   Assignment ID
-   Question ID
-   Cypher Query
-   Submission Timestamp
-   Submission Version
-   ผลลัพธ์จากการรัน (ถ้ามีและต้องการเก็บ)
-   สถานะการส่ง

ระบบควรรองรับการส่งใหม่และเก็บประวัติ Submission เพื่อให้ TA ดูการแก้ไขย้อนหลังได้

### แนวทางการรับ Submission

เริ่มต้นด้วยการให้ Copy/Paste Query ผ่านหน้าเว็บ
เพราะทำได้ง่ายและไม่ต้องพัฒนาตัวเชื่อมกับ Neo4j Desktop ก่อน
หากต้องการเพิ่มความสะดวกในอนาคต อาจรองรับการ Upload ไฟล์ `.cypher`
หรือไฟล์ที่กำหนดรูปแบบไว้

------------------------------------------------------------------------

## 6. Automated Grading Engine

ควรแยกการตรวจออกเป็นหลายระดับ

### 6.1 Syntax Validation

ตรวจว่า Cypher Query ถูกต้องตาม Syntax หรือไม่ โดยอาศัยการ Parse หรือส่งให้ Neo4j
ตรวจสอบผ่านการรันใน Environment ที่ปลอดภัย

### 6.2 Query Execution

นำ Query ของนักศึกษาไปรันกับ Neo4j Database ที่ระบบเตรียมไว้
ไม่ควรรันบนฐานข้อมูลจริงของนักศึกษา
หรือฐานข้อมูลเฉลยที่ใช้ร่วมกันโดยไม่มีการแยกสิทธิ์และข้อมูล

### 6.3 Result-based Checking

เปรียบเทียบ Actual Output กับ Expected Output
โดยต้องกำหนดกติกาการเปรียบเทียบให้ชัดเจน เช่น:

-   Column Names
-   Column Order (จะสนใจหรือไม่ขึ้นกับข้อกำหนดโจทย์)
-   Record Order (ไม่ควรถือว่ามีลำดับ หากโจทย์ไม่ได้กำหนด `ORDER BY`)
-   Node Properties
-   Relationship Properties
-   Path
-   Aggregation Results
-   Null Values
-   Numeric Precision

ตัวอย่าง:

Expected Output:

``` json
[
  {"name": "Alice", "age": 21},
  {"name": "Bob", "age": 25}
]
```

Actual Output:

``` json
[
  {"name": "Bob", "age": 25},
  {"name": "Alice", "age": 21}
]
```

หากโจทย์ไม่ได้กำหนดลำดับ ระบบอาจ Normalize และเปรียบเทียบแบบไม่สนลำดับ Record ได้
แต่ถ้าโจทย์กำหนด `ORDER BY` ต้องตรวจลำดับด้วย

### 6.4 Query Logic Checking

ใช้เมื่อโจทย์ต้องการวัดการใช้ Clause หรือ Operator โดยเฉพาะ เช่น:

-   `MATCH`
-   `OPTIONAL MATCH`
-   `WHERE`
-   `WITH`
-   `RETURN`
-   `ORDER BY`
-   Aggregation เช่น `COUNT`, `SUM`, `AVG`
-   `CREATE`, `MERGE`, `DELETE`

ไม่ควรบังคับให้ Query เหมือนเฉลย
แต่สามารถกำหนดเงื่อนไขเฉพาะที่จำเป็นต่อวัตถุประสงค์การเรียนรู้ได้

### 6.5 Hidden Test Cases

ใช้ Graph Dataset เพิ่มเติมเพื่อทดสอบ Query ว่าทำงานได้ถูกต้องกับข้อมูลหลายรูปแบบ
ไม่ใช่แค่ Dataset ที่นักศึกษาเห็น

ตัวอย่างกรณีทดสอบ:

-   ไม่มีข้อมูลที่ตรงเงื่อนไข
-   มีค่าที่เท่ากับขอบเขตเงื่อนไขพอดี
-   มี Node ที่ไม่มี Relationship
-   มี Property เป็น Null หรือไม่มี Property
-   มีข้อมูลซ้ำหรือหลาย Relationship
-   มี Graph ที่มีโครงสร้างแตกต่างจากตัวอย่าง

### 6.6 Hybrid Grading

แนวทางที่แนะนำคือผสมการตรวจหลายแบบ:

  Component      สิ่งที่ตรวจ
  -------------- ------------------------------------
  Syntax         Query ถูกต้องตามไวยากรณ์
  Execution      Query ทำงานได้
  Result         Output ตรงกับ Expected Output
  Logic          ใช้แนวคิดหรือ Clause ตามโจทย์ เมื่อจำเป็น
  Hidden Tests   ทำงานได้กับ Dataset เพิ่มเติม

ไม่จำเป็นต้องใช้ทุกวิธีกับทุกโจทย์ TA ควรเลือกเกณฑ์ให้เหมาะกับวัตถุประสงค์ของโจทย์แต่ละข้อ

------------------------------------------------------------------------

## 7. ป้องกัน Hardcode และ Query ที่ไม่ตรงวัตถุประสงค์

ตัวอย่างโจทย์: ค้นหานักศึกษาที่มีอายุมากกว่า 20 ปี

Query ที่เหมาะสม:

``` cypher
MATCH (s:Student)
WHERE s.age > 20
RETURN s.name, s.age
```

Query ที่ Hardcode ผลลัพธ์:

``` cypher
RETURN "Alice" AS name, 21 AS age
```

Query แบบ Hardcode อาจให้ผลลัพธ์เหมือนเฉลยบน Dataset ตัวอย่าง
แต่ไม่ได้ค้นหาข้อมูลจาก Graph จริง

แนวทางลดปัญหา:

1.  ให้นำ Query ไปรันกับ Hidden Dataset ที่มีข้อมูลแตกต่างกัน
2.  กำหนด Required Logic เฉพาะเมื่อโจทย์ต้องการวัดทักษะนั้น
3.  ตรวจสอบโครงสร้าง Query ด้วย Parser หรือ AST เมื่อเหมาะสม
4.  จำกัดสิทธิ์ Query และควบคุม Execution Environment
5.  ใช้หลาย Test Cases เพื่อเพิ่มโอกาสตรวจพบ Query ที่ Hardcode

ข้อจำกัด: ไม่มีวิธีทั่วไปที่รับประกันว่าจะพิสูจน์ได้ว่า Query สองชุดมีความหมายเท่ากันทุกกรณี
การตรวจ AST หรือการใช้ Hidden Test Cases ช่วยเพิ่มความมั่นใจ
แต่ไม่สามารถรับประกันการตรวจจับ Hardcode ได้ทั้งหมด

------------------------------------------------------------------------

## 8. TA Verification System

ส่วนนี้เป็นหัวใจสำคัญที่แยกจาก Auto-Grading

การที่ระบบตรวจว่าคำตอบถูก ไม่ได้หมายความว่านักศึกษาเข้าใจสิ่งที่ทำ ดังนั้น TA
ต้องเป็นผู้ตรวจสอบความเข้าใจด้วยตนเองก่อนยืนยัน

### 8.1 TA Walk-in Verification Mode

ออกแบบหน้าเว็บให้ใช้งานบนมือถือหรือแท็บเล็ตได้สะดวก เนื่องจาก TA
ต้องเดินตรวจนักศึกษาที่โต๊ะ

Workflow:

1.  TA เปิดหน้า Verification
2.  ค้นหานักศึกษาด้วยชื่อหรือ Student ID
3.  ดู Submission และผล Auto-Grading
4.  เปิดโจทย์และ Reference Solution เพื่อใช้ประกอบการถาม
5.  ถามนักศึกษาเกี่ยวกับ Query ที่เขียน
6.  บันทึกผลการตรวจความเข้าใจ
7.  เมื่อยืนยันแล้วจึงกด Verify & Check Attendance

### 8.2 ตัวอย่างคำถามสำหรับ TA

TA สามารถกำหนดคำถามไว้ล่วงหน้าในแต่ละข้อได้ เช่น:

  Topic            ตัวอย่างคำถาม
  ---------------- --------------------------------------------
  MATCH            `MATCH` ใช้ทำอะไรใน Query นี้?
  WHERE            เงื่อนไขนี้กรองข้อมูลอย่างไร?
  OPTIONAL MATCH   ทำไมจึงเลือกใช้ `OPTIONAL MATCH` แทน `MATCH`?
  WITH             เหตุใดจึงต้องใช้ `WITH` ก่อนขั้นตอนถัดไป?
  Aggregation      `COUNT` ใน Query นี้นับอะไร?
  ORDER BY         ถ้าไม่ใช้ `ORDER BY` ผลลัพธ์จะเป็นอย่างไร?
  CREATE           Query นี้สร้าง Node หรือ Relationship อย่างไร?

คำถามเหล่านี้เป็นแนวทางสำหรับ TA ไม่จำเป็นต้องถามทุกข้อ และ TA
ควรสามารถเพิ่มคำถามของตนเองได้

### 8.3 Verification Result

สถานะที่แนะนำ:

-   Pending: ยังไม่ได้ตรวจ
-   Under Review: กำลังตรวจ
-   Verified: นักศึกษาอธิบายได้และ TA ยืนยันแล้ว
-   Needs Explanation: ยังอธิบายไม่ได้ ต้องอธิบายเพิ่มเติมหรือกลับมาตรวจอีกครั้ง

ควรมีช่อง TA Note สำหรับบันทึกข้อสังเกตเพิ่มเติม

### 8.4 Attendance

Attendance ควรแยกจาก Grading และ Verification โดย TA เป็นผู้บันทึกเอง เช่น:

-   Not Checked
-   Present
-   Absent
-   Late (ถ้าจำเป็น)

ไม่ควรเช็กชื่อให้อัตโนมัติเพียงเพราะนักศึกษาส่งงานถูกหรือผ่าน Auto-Grading

------------------------------------------------------------------------

## 9. Verification Queue

ควรมีหน้ารวมรายชื่อนักศึกษาที่พร้อมให้ TA ตรวจ เพื่อให้ TA ทั้งสองคนจัดการงานได้สะดวก

ตัวอย่างสถานะ:

  Student      Submission   Grading        Verification
  ------------ ------------ -------------- --------------
  Student 01   Complete     Correct        Pending
  Student 02   Complete     Needs Review   Pending
  Student 03   Incomplete   Pending        Pending
  Student 04   Complete     Correct        Verified

ระบบสามารถเรียงนักศึกษาที่ส่งงานครบและพร้อมตรวจขึ้นก่อน เพื่อลดเวลาที่ TA
ต้องเดินไปหานักศึกษาที่ยังทำไม่เสร็จ

ควรบันทึก TA ผู้ตรวจและเวลาที่ตรวจ เพื่อป้องกันการตรวจซ้ำและตรวจสอบย้อนหลังได้

------------------------------------------------------------------------

## 10. สถานะของระบบ

ไม่ควรรวมทุกสถานะไว้ใน Field เดียว ควรแยกอย่างน้อย 4 ส่วน

  -----------------------------------------------------------------------
  Category                            Status
  ----------------------------------- -----------------------------------
  Submission                          Not Submitted / Submitted

  Grading                             Pending / Correct / Incorrect /
                                      Needs Review

  TA Verification                     Pending / Under Review / Verified /
                                      Needs Explanation

  Attendance                          Not Checked / Present / Absent /
                                      Late
  -----------------------------------------------------------------------

ตัวอย่าง:

-   นักศึกษา A ส่งครบและระบบตรวจถูกทั้งหมด แต่ยังไม่ได้พบ TA: Grading = Correct,
    Verification = Pending, Attendance = Not Checked
-   นักศึกษา B ส่งครบ ระบบตรวจถูก และ TA ถามแล้วตอบได้: Grading = Correct,
    Verification = Verified, Attendance = Present
-   นักศึกษา C ส่ง Query แล้วระบบตรวจไม่ได้: Grading = Needs Review,
    Verification = Pending, Attendance = Not Checked

------------------------------------------------------------------------

## 11. Database Design

Entity หลักที่ควรมี:

  Entity                Description
  --------------------- ----------------------------
  Users                 ข้อมูล Admin, TA และ Student
  Assignments           ชุดการบ้าน
  Questions             โจทย์แต่ละข้อ
  ReferenceSolutions    เฉลยและ Expected Output
  Datasets              Graph Dataset สำหรับตรวจ
  Submissions           Query ที่นักศึกษาส่ง
  GradingResults        ผลตรวจและคะแนน
  Verification          ผลการตรวจความเข้าใจโดย TA
  VerificationPrompts   คำถามสำหรับตรวจความเข้าใจ
  Attendance            ประวัติการเช็กชื่อ
  AuditLogs             ประวัติการกระทำสำคัญในระบบ

### Entity Relationship Diagram

``` mermaid
erDiagram
    USERS ||--o{ SUBMISSIONS : submits
    ASSIGNMENTS ||--o{ QUESTIONS : contains
    QUESTIONS ||--o{ REFERENCE_SOLUTIONS : has
    QUESTIONS ||--o{ SUBMISSIONS : receives
    SUBMISSIONS ||--o{ GRADING_RESULTS : generates
    USERS ||--o{ VERIFICATIONS : verifies
    ASSIGNMENTS ||--o{ VERIFICATIONS : tracks
    USERS ||--o{ ATTENDANCE : has
    QUESTIONS ||--o{ VERIFICATION_PROMPTS : provides
```

------------------------------------------------------------------------

## 12. System Architecture

สำหรับ MVP แนะนำให้เริ่มด้วย Modular Monolith แทน Microservices
เพราะระบบมีผู้ใช้งานประมาณ 30 คนและ TA 2 คน ยังไม่จำเป็นต้องแยกบริการหลายตัว

### Architecture Diagram

``` mermaid
flowchart TB
    A[TA / Admin] --> UI[Web Application]
    S[Student] --> UI

    UI --> API[Backend API]

    API --> AM[Assignment Management]
    API --> SM[Submission Management]
    API --> VM[Verification & Attendance]
    API --> GM[Grading Engine]

    AM --> DB[(Application Database)]
    SM --> DB
    VM --> DB
    GM --> DB

    GM --> EX[Neo4j Query Executor]
    EX --> N[(Isolated Neo4j Database)]

    GM --> R[Grading Report]
    R --> UI
```

### Component Responsibilities

  Component                   Responsibility
  --------------------------- ---------------------------------------------
  Frontend                    หน้าเว็บสำหรับ TA และนักศึกษา
  Backend API                 จัดการคำขอและ Business Logic
  Assignment Management       จัดการโจทย์และเฉลย
  Submission Management       รับและจัดเก็บ Submission
  Grading Engine              ตรวจ Query และคำนวณคะแนน
  Neo4j Query Executor        รัน Cypher ใน Environment ที่แยกไว้
  Application Database        เก็บผู้ใช้ โจทย์ Submission คะแนน และ Attendance
  Verification & Attendance   บันทึกผลตรวจโดย TA
  Grading Report              สรุปผลและ Export ข้อมูล

------------------------------------------------------------------------

## 13. Security & Query Execution

การรัน Cypher Query ที่นักศึกษาส่งเข้ามามีความเสี่ยง จึงต้องออกแบบ Execution
Environment อย่างรอบคอบ

แนวทางที่ควรพิจารณา:

1.  แยก Neo4j Database สำหรับตรวจออกจากฐานข้อมูลจริง
2.  ใช้บัญชีผู้ใช้ที่มีสิทธิ์เท่าที่จำเป็น
3.  สำหรับโจทย์ Read Query ให้ใช้บัญชี Read-only
4.  สำหรับโจทย์ Write Query ให้ใช้ฐานข้อมูลหรือ Instance แยกที่สามารถ Reset ได้
5.  จำกัด Execution Time และ Resource Usage
6.  จำกัดสิทธิ์การเข้าถึงข้อมูลและระบบอื่น
7.  จำกัดจำนวน Query ที่รันพร้อมกัน
8.  ใช้ Docker หรือ Sandbox เพื่อแยก Environment ตามความเหมาะสม
9.  ไม่เปิดเผย Credentials ของ Neo4j ให้ Frontend หรือผู้ใช้
10. บันทึก Query และผลการรันเพื่อ Audit

ไม่ควรพึ่งพาการกรองคำต้องห้ามด้วย String Matching เพียงอย่างเดียว เพราะ Cypher
มีหลายรูปแบบและมีความสามารถมากกว่าการอ่านข้อมูลทั่วไป
ควรใช้สิทธิ์ระดับฐานข้อมูลและการแยก Environment เป็นแนวป้องกันหลัก

สำหรับโจทย์ที่มี `CREATE`, `MERGE`, `DELETE` ต้องกำหนดวิธี Reset Dataset
และตรวจผลข้างเคียงอย่างชัดเจน

------------------------------------------------------------------------

## 14. Technology Stack

เทคโนโลยีที่สามารถนำมาพิจารณา:

  -----------------------------------------------------------------------
  Layer                   Recommended Technology  Purpose
  ----------------------- ----------------------- -----------------------
  Frontend                React / Next.js         Web Application

  Backend                 FastAPI                 REST API และ Business
                                                  Logic

  Application Database    PostgreSQL              Users, Assignments,
                                                  Submissions, Scores

  Graph Database          Neo4j                   Graph Dataset สำหรับตรวจ

  Driver                  Neo4j Python Driver     เชื่อมต่อและรัน Cypher

  Code Editor             Monaco Editor           แสดงและแก้ไข Cypher

  Execution Environment   Docker                  แยก Environment
                                                  สำหรับตรวจ

  Export                  CSV / Excel             ส่งออกคะแนนและรายงาน
  -----------------------------------------------------------------------

ไม่จำเป็นต้องใช้ทุกเทคโนโลยีตั้งแต่เริ่มต้น ควรเลือกเฉพาะส่วนที่จำเป็นต่อ MVP

------------------------------------------------------------------------

## 15. Development Roadmap

### Phase 1: Admin & Assignment Management

-   Login และ Role Management
-   เพิ่มและแก้ไข Assignment
-   เพิ่มและแก้ไข Question
-   เพิ่ม Reference Query
-   กำหนด Dataset และ Expected Output
-   กำหนดคะแนนและเกณฑ์ตรวจ

### Phase 2: Student Submission

-   หน้าส่ง Cypher Query
-   ระบุ Assignment และ Question
-   เก็บประวัติ Submission
-   รองรับการส่งใหม่
-   แสดงสถานะการส่ง

### Phase 3: Auto-Grading Engine

-   Syntax Validation
-   Query Execution
-   Result Comparison
-   Grading Criteria
-   Feedback
-   รองรับการตรวจหลาย Submission เป็นชุด

### Phase 4: TA Verification & Attendance

-   TA Dashboard
-   Student Search
-   Verification Queue
-   แสดง Query และผลตรวจ
-   คำถามสำหรับตรวจความเข้าใจ
-   บันทึกผล Verification
-   Check Attendance
-   TA Notes และประวัติการตรวจ

### Phase 5: Reports & Improvements

-   ภาพรวมคะแนนทั้งคลาส
-   Export CSV / Excel
-   Hidden Test Cases
-   Query Logic Checking
-   Audit Logs
-   ปรับปรุงประสิทธิภาพและความปลอดภัย

------------------------------------------------------------------------

## 16. MVP ที่แนะนำ

เพื่อให้สามารถพัฒนาและทดลองใช้จริงได้เร็ว ควรเริ่มจากฟีเจอร์ต่อไปนี้

  Feature                             Priority
  ----------------------------------- -------------
  TA Login                            Must Have
  เพิ่ม Assignment                      Must Have
  เพิ่ม Question และ Reference Query    Must Have
  กำหนด Dataset และ Expected Output   Must Have
  นักศึกษาส่ง Cypher Query               Must Have
  รัน Query บน Neo4j สำหรับตรวจ         Must Have
  เปรียบเทียบผลลัพธ์                      Must Have
  TA Dashboard                        Must Have
  TA Verification                     Must Have
  Attendance                          Must Have
  Export คะแนน                        Should Have
  Hidden Test Cases                   Phase 2
  AST / Query Logic Analysis          Phase 2
  AI-assisted Feedback                Future Work

### ข้อเสนอแนะสำหรับ MVP

ให้เริ่มจากโจทย์ประเภท Read Query ก่อน เพราะสามารถใช้ Dataset กลางและ
Read-only User ในการตรวจได้ง่ายกว่า เมื่อระบบทำงานได้ถูกต้องแล้วจึงเพิ่มโจทย์ประเภท
Write Query ซึ่งต้องจัดการการ Reset Graph และการแยกข้อมูลอย่างรอบคอบ

------------------------------------------------------------------------

## 17. สรุปแนวทางที่แนะนำ

ระบบนี้ควรมี 3 ส่วนหลักที่แยกหน้าที่ชัดเจน:

### 1. Admin System

TA สามารถสร้าง Assignment เพิ่มโจทย์ เพิ่มเฉลย กำหนด Dataset
และตั้งค่าเกณฑ์การตรวจได้เอง โดยไม่ต้องแก้ไข Source Code ทุกครั้งที่มีการบ้านชุดใหม่

### 2. Auto-Grading System

นักศึกษาส่ง Cypher Query ผ่านเว็บไซต์ ระบบนำ Query ไปรันกับ Neo4j Dataset
ที่เตรียมไว้ แล้วตรวจสอบ Syntax, Execution และ Output โดยอัตโนมัติ
ช่วยลดงานตรวจซ้ำ ๆ ของ TA

### 3. TA Verification System

TA สามารถเดินตรวจนักศึกษาที่โต๊ะ เปิดดู Submission และผล Auto-Grading
ถามคำถามเพื่อยืนยันความเข้าใจ จากนั้นบันทึกผล Verification และ Check Attendance
ด้วยตนเอง

**หลักการสำคัญ:** ระบบตรวจว่าคำตอบถูกหรือผิด ส่วน TA
ตรวจว่านักศึกษาเข้าใจสิ่งที่ทำจริงหรือไม่ ทั้งสองส่วนต้องแยกจากกัน แต่ทำงานร่วมกันใน
Workflow เดียว

เป้าหมายสุดท้ายคือให้ TA ใช้เวลากับการตรวจความเข้าใจและให้คำแนะนำแก่นักศึกษามากขึ้น
แทนที่จะเสียเวลาตรวจ Cypher Query และผลลัพธ์ทีละข้อด้วยตนเอง
