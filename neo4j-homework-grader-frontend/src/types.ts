export type GradeStatus = 'Correct' | 'Incorrect' | 'Pending' | 'Needs Review';
export type VerifyStatus = 'Pending' | 'Under Review' | 'Verified' | 'Needs Explanation' | 'Further Review';
export type AttendanceStatus = 'Not Checked' | 'Present' | 'Absent' | 'Late';
export interface Student { id: string; name: string; email: string; attendance?: AttendanceStatus; checkedBy?: string; checkedAt?: string; }
export interface Question {
  id: string; title: string; description: string; points: number; datasetId: string;
  query: string; expected: string; operators: string; hidden: string; criteria: string;
  ignoreColumnNames?: boolean; // true = เทียบ column ตามตำแหน่ง ไม่ตรวจชื่อ
  forbidden?: string; // คำสั่งที่ห้ามใช้ คั่นด้วย comma (ตัวตรวจบังคับจริง)
}
export interface Assignment { id: string; title: string; description: string; instructions: string; opens: string; deadline: string; status: 'Open' | 'Draft' | 'Closed'; questions: Question[]; }
export interface Submission {
  id: string; studentId: string; assignmentId: string; questionId: string; query: string; submittedAt: string; attempt: number;
  grade: GradeStatus; score: number; feedback: string; verify: VerifyStatus; attendance: AttendanceStatus; note?: string;
  // จาก backend
  autoGrade?: GradeStatus; autoScore?: number; error?: string; errorType?: string; adjustedBy?: string | null;
}
export interface Dataset { id: string; name: string; description: string; graphType: string; nodes: number; relationships: number; updated: string; neo4jDatabase?: string; setupCypher?: string; }
/** รายละเอียดเพิ่มของ submission (เฉพาะ TA) */
export interface SubmissionDetail { id: string; actual: { columns: string[]; rows: unknown[][]; truncated?: boolean } | null; durationMs: number | null; history: { id: string; attempt: number; grade: string; score: number; submittedAt: string }[]; }
