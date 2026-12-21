import { useEffect, useMemo, useState } from 'react';
import type { Assignment, Dataset, Student, Submission } from './types';
import { Badge, Button, EmptyState, Icon, PageTitle, SearchBox, SectionHeading } from './components';
import { UploadAnswers, type BatchSubmit } from './UploadAnswers';
import { TestList } from './Tests';

interface Props {
  page: string; student: Student; assignments: Assignment[]; datasets: Dataset[]; submissions: Submission[];
  activeSubmission: string | null;
  selectedAssignment: string; selectedQuestion: string;
  navigate: (page: string, assignmentId?: string, questionId?: string) => void;
  onSubmit: (query: string, assignmentId: string, questionId: string) => Promise<string>;
  onSubmitBatch: BatchSubmit;
  onChangeStudent: () => void;
  openSubmission: (submission: Submission) => void;
}

const dateLabel = (date: string) => date ? new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '—';
const latestFor = (items: Submission[], assignmentId: string, questionId: string) => items.filter(s => s.assignmentId === assignmentId && s.questionId === questionId).sort((a,b) => b.submittedAt.localeCompare(a.submittedAt))[0];

export default function StudentViews({ page, student, assignments, datasets, submissions, activeSubmission, selectedAssignment, selectedQuestion, navigate, onSubmit, onSubmitBatch, openSubmission, onChangeStudent }: Props) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [sortByDeadline, setSortByDeadline] = useState(false);
  // ร่างคำตอบแยกรายข้อ (key = งาน/ข้อ) เก็บไว้ในเบราว์เซอร์ด้วย เปลี่ยนข้อหรือรีเฟรชแล้วไม่หาย
  const draftsStore = `graphwork-drafts-${student.id}`;
  const [drafts, setDrafts] = useState<Record<string, string>>(() => { try { return JSON.parse(localStorage.getItem(draftsStore) || '{}'); } catch { return {}; } });
  const [copied, setCopied] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resultId, setResultId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState('');
  const result = submissions.find(s => s.id === resultId) || null;
  const datasetsName = (id?: string) => datasets.find(d => d.id === id)?.name || 'Course Graph';
  const currentAssignment = assignments.find(a => a.id === selectedAssignment) || assignments[0];
  const currentQuestion = currentAssignment?.questions.find(q => q.id === selectedQuestion) || currentAssignment?.questions[0];
  const draftKey = `${currentAssignment?.id}/${currentQuestion?.id}`;
  const query = drafts[draftKey] ?? '';
  const setQuery = (v: string) => setDrafts(d => ({ ...d, [draftKey]: v }));
  useEffect(() => { localStorage.setItem(draftsStore, JSON.stringify(drafts)); }, [drafts, draftsStore]);
  useEffect(() => { setResultId(null); setSubmitError(''); setCopied(false); }, [draftKey]); // ผลตรวจ/error ของข้อก่อนหน้าไม่ควรค้างมาข้อใหม่
  const mine = submissions.filter(s => s.studentId === student.id);
  const filteredAssignments = assignments.filter(a => (filter === 'All' || a.status === filter) && `${a.title} ${a.description}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>sortByDeadline?a.deadline.localeCompare(b.deadline):0);
  const history = mine.filter(s => {
    const a = assignments.find(item => item.id === s.assignmentId);
    const q = a?.questions.find(item => item.id === s.questionId);
    return `${a?.title} ${q?.title} ${s.grade}`.toLowerCase().includes(search.toLowerCase());
  }).sort((a,b) => b.submittedAt.localeCompare(a.submittedAt));
  const progress = (a: Assignment) => {
    const answered = a.questions.filter(q => latestFor(mine, a.id, q.id)).length;
    return { answered, total: a.questions.length, correct: a.questions.filter(q => latestFor(mine, a.id, q.id)?.grade === 'Correct').length };
  };

  const doSubmit = () => {
    if (!query.trim() || !currentQuestion || !currentAssignment || submitting) return;
    setSubmitting(true);
    setResultId(null);
    setSubmitError('');
    onSubmit(query, currentAssignment.id, currentQuestion.id)
      .then(setResultId)
      .catch(e => setSubmitError(e instanceof Error ? e.message : String(e)))
      .finally(() => setSubmitting(false));
  };

  if (page === 'student-dashboard') return <>
    <PageTitle eyebrow="STUDENT PORTAL" title={`Welcome, ${student.name}`} description="Here’s your coursework at a glance." />
    <section className="welcome-strip"><div><div className="eyebrow">CURRENT COURSE</div><strong>NoSQL Database Systems</strong><span> · Fall semester 2026</span></div><div className="welcome-user"><span className="avatar">{student.name.slice(0,1)}</span><span><strong>{student.name}</strong><small>{student.id}</small></span></div></section>
    <div className="student-main-grid student-dashboard-full"><section className="main-column"><SectionHeading title="Your assignments" action={<button className="text-button" onClick={() => navigate('student-assignments')}>View all <Icon name="arrow" size={14} /></button>} />
      <div className="assignment-list">{assignments.filter(a => a.status !== 'Draft').map(a => { const p=progress(a); return <div className="assignment-row" key={a.id}><div className="assignment-symbol"><Icon name="code" /></div><div className="assignment-info"><strong>{a.title}</strong><span>{a.questions.length} questions <i>·</i> Due {dateLabel(a.deadline)}</span><div className="progress-track"><span style={{ width: `${p.total ? p.answered / p.total * 100 : 0}%` }} /></div><small>{p.answered} of {p.total} questions submitted</small></div><div className="assignment-score"><strong>{p.correct}/{p.total}</strong><span>correct</span></div><Button variant="ghost" onClick={() => navigate('student-assignment',a.id)} icon="chevron">Continue</Button></div>; })}</div>
      <SectionHeading title="Recent submissions" action={<button className="text-button" onClick={() => navigate('student-history')}>History <Icon name="arrow" size={14} /></button>} />
      <SubmissionRows rows={mine.slice().sort((a,b) => b.submittedAt.localeCompare(a.submittedAt)).slice(0,4)} assignments={assignments} onOpen={openSubmission} />
    </section></div>
  </>;

  if (page === 'student-assignments') return <>
    <PageTitle eyebrow="COURSEWORK" title="Assignments" description="Browse coursework and keep track of what’s due." />
    <div className="toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search assignments" /><div className="toolbar-spacer" /><select className="select" value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option><option>Open</option><option>Closed</option><option>Draft</option></select><select className="select" value={sortByDeadline?'deadline':'default'} onChange={e=>setSortByDeadline(e.target.value==='deadline')}><option value="default">Sort by</option><option value="deadline">Deadline</option></select></div>
    <div className="table-wrap"><table><thead><tr><th>ASSIGNMENT</th><th>QUESTIONS</th><th>PROGRESS</th><th>DEADLINE</th><th>STATUS</th><th /></tr></thead><tbody>{filteredAssignments.map(a=>{const p=progress(a);return <tr key={a.id} onClick={()=>navigate('student-assignment',a.id)} className="click-row"><td><strong>{a.title}</strong><small>{a.description}</small></td><td>{a.questions.length}</td><td><span className="progress-cell"><span className="mini-progress"><i style={{width:`${p.total?p.answered/p.total*100:0}%`}} /></span>{p.answered}/{p.total}</span></td><td>{dateLabel(a.deadline)}</td><td><Badge value={a.status} /></td><td><Icon name="chevron" size={16}/></td></tr>})}</tbody></table>{filteredAssignments.length===0&&<EmptyState title="No assignments found" detail="Try a different search or filter."/>}</div>
  </>;

  if (page === 'student-assignment') return <>
    <button className="back-link" onClick={()=>navigate('student-assignments')}>‹ <span>Assignments</span></button>
    <PageTitle eyebrow={`${currentAssignment?.id || ''} · ${currentAssignment?.status || ''}`} title={currentAssignment?.title || 'Assignment'} description={currentAssignment?.description} action={<div className="deadline-pill"><Icon name="calendar" size={15}/> Due {dateLabel(currentAssignment?.deadline || '')}</div>} />
    <div className="assignment-meta"><span><b>{currentAssignment?.questions.length}</b> questions</span><span><Icon name="database" size={15}/> {datasetsName(currentAssignment?.questions[0]?.datasetId)}</span></div>
    <section className="flat-section"><SectionHeading title="Questions" note={`${progress(currentAssignment!).answered} of ${currentAssignment?.questions.length || 0} submitted`} />
      {currentAssignment?.questions.map((q,i)=>{const sub=latestFor(mine,currentAssignment.id,q.id);return <button className="question-list-row" key={q.id} onClick={()=>navigate('student-submit',currentAssignment.id,q.id)}><span className="question-number">{String(i+1).padStart(2,'0')}</span><span className="question-copy"><strong>{q.title}</strong><small>{q.description}</small></span>{sub?<Badge value={sub.grade}/>:<Badge value="Not submitted"/>}<Icon name="chevron" size={16}/></button>})}
    </section>
    {currentAssignment?.status==='Open'&&<UploadAnswers assignment={currentAssignment} onSubmit={onSubmitBatch} submissions={mine} onOpen={openSubmission}/>}
    <div className="info-banner"><Icon name="database"/><div><strong>Dataset: {datasetsName(currentAssignment?.questions[0]?.datasetId)}</strong><span>Dataset details and schema are provided within each question.</span></div></div>
  </>;

  if (page === 'student-submit') return <>
    <button className="back-link" onClick={()=>navigate('student-assignment',currentAssignment?.id)}>‹ <span>{currentAssignment?.title}</span></button>
    <PageTitle eyebrow={`${currentAssignment?.id} · ${currentQuestion?.id}`} title={currentQuestion?.title || 'Question'} description="Write a Cypher query that answers the question below." />
    <div className="submission-layout"><div className="submission-editor-column">
      <section className="question-prompt"><div className="eyebrow">QUESTION</div><p>{currentQuestion?.description}</p>{(currentQuestion?.testCount??1)>1&&<div className="prompt-instructions"><strong>How this is checked</strong><p>Your query is run on {currentQuestion?.testCount} tests{currentQuestion?.hiddenTestCount?`, ${currentQuestion.hiddenTestCount} of them hidden`:''}. It must work for each one, so do not hard-code answers. If the question mentions a $parameter, use it in your query as written.</p></div>}{currentQuestion?.forbidden?.trim()&&<div className="prompt-instructions"><strong>Not allowed in this question</strong><p>{currentQuestion.forbidden}</p></div>}<div className="prompt-instructions"><strong>Instructions</strong><p>{currentAssignment?.instructions}</p></div></section>
      <section className="editor-section"><div className="editor-top"><span><Icon name="code" size={15}/> Cypher Query</span><div><button className="editor-action" onClick={()=>{navigator.clipboard?.writeText(query);setCopied(true);window.setTimeout(()=>setCopied(false),1300)}}>{copied?'Copied':'Copy'}</button><button className="editor-action" onClick={()=>setQuery('')}>Clear</button></div></div><div className="code-editor"><div className="line-numbers">{(query||' ').split('\n').map((_,i)=><span key={i}>{i+1}</span>)}</div><textarea aria-label="Cypher query editor" value={query} onChange={e=>setQuery(e.target.value)} spellCheck={false} placeholder={'MATCH (n:Person)\nRETURN n.name AS name\nLIMIT 10'} /></div><div className="editor-footer"><span><span className="live-dot"/> Cypher</span><span>{query.split('\n').length} lines</span></div></section>
      <div className="submit-actions"><span>Submissions are saved as separate attempts.</span><Button variant="primary" onClick={doSubmit} disabled={!query.trim()||submitting} icon={submitting?'clock':'arrow'}>{submitting?'Submitting…':'Submit Answer'}</Button></div>
      {submitError&&<div className="api-banner" role="alert"><span>{submitError}</span></div>}
      {result&&<div className="result-banner"><Badge value={result.grade}/><span><strong>{result.grade==='Pending'?'Submission received — grading…':'Submission graded'}</strong><small>{result.grade==='Pending'?'This usually takes a few seconds.':result.feedback}</small>{result.error&&<small className="api-error-text">{result.error}</small>}<TestList tests={result.tests}/></span></div>}
      <section className="flat-section"><SectionHeading title="Submission history" note="Latest attempts for this question" />{mine.filter(s=>s.assignmentId===currentAssignment?.id&&s.questionId===currentQuestion?.id).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt)).length===0?<EmptyState title="No submissions yet" detail="Your attempts will appear here."/>:<SubmissionRows rows={mine.filter(s=>s.assignmentId===currentAssignment?.id&&s.questionId===currentQuestion?.id).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt))} assignments={assignments} onOpen={openSubmission}/>}</section>
      </div></div>
  </>;

  if (page === 'student-history') return <><PageTitle eyebrow="YOUR WORK" title="Submission history" description="Every attempt, in one place." /><div className="toolbar"><SearchBox value={search} onChange={setSearch} placeholder="Search submissions"/><div className="toolbar-spacer"/><select className="select" value={filter} onChange={e=>setFilter(e.target.value)}><option>All</option><option>Correct</option><option>Incorrect</option><option>Pending</option><option>Needs Review</option></select></div><SubmissionRows rows={history.filter(s=>filter==='All'||s.grade===filter)} assignments={assignments} onOpen={openSubmission}/></>;

  if (page === 'student-submission-detail') {
    const submission = submissions.find(s=>s.id===activeSubmission);
    const assignment = assignments.find(a=>a.id===submission?.assignmentId);
    const question = assignment?.questions.find(q=>q.id===submission?.questionId);
    const attempts = submissions.filter(s=>s.studentId===student.id&&s.assignmentId===submission?.assignmentId&&s.questionId===submission?.questionId).sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt));
    return <><button className="back-link" onClick={()=>navigate('student-history')}>‹ <span>Submission history</span></button><PageTitle eyebrow={`${assignment?.title||''} · ${submission?.questionId||''}`} title={question?.title||'Submission detail'} description={`${submission?.submittedAt||''} · Attempt ${submission?.attempt||1}`} action={<Badge value={submission?.grade||'Pending'}/>}/><div className="student-result-layout"><div><section className="review-section"><SectionHeading title="Your submitted query"/><pre className="query-preview">{submission?.query}</pre></section><section className="review-section"><SectionHeading title="Grading feedback" action={<Badge value={submission?.grade||'Pending'}/>}/><p className="feedback-text">{submission?.grade==='Pending'?'Grading in progress…':submission?.feedback}</p>{submission?.error&&<pre className="query-preview api-error-text">{submission.error}</pre>}<TestList tests={submission?.tests}/></section></div><aside className="plain-panel"><SectionHeading title="Question"/><strong className="detail-question-title">{question?.title}</strong><p className="detail-question-copy">{question?.description}</p><div className="eyebrow attempt-label">ATTEMPTS</div>{attempts.map(a=><button className="attempt-row" key={a.id} onClick={()=>openSubmission(a)}><span>Attempt {a.attempt}</span><Badge value={a.grade}/></button>)}</aside></div></>;
  }

  return <><PageTitle eyebrow="YOUR ACCOUNT" title="Profile" description="Student and course details."/><div className="profile-layout"><section className="plain-panel profile-panel"><div className="profile-large-avatar">{student.name.slice(0,1)}</div><h2>{student.name}</h2><p>{student.id}</p><div className="profile-divider"/><ProfileField label="Email" value={student.email}/><ProfileField label="Course" value="NoSQL Database Systems"/><ProfileField label="Term" value="Fall semester 2026"/><div className="profile-note">There is no student sign-in. Your Student ID is used to associate submissions, and your submission history is kept in this browser.</div><Button variant="secondary" onClick={onChangeStudent}>Change student ID</Button></section></div></>;
}

function ProfileField({label,value}:{label:string;value:string}){return <div className="profile-field"><span>{label}</span><strong>{value}</strong></div>}
function SubmissionRows({rows,assignments,onOpen}:{rows:Submission[];assignments:Assignment[];onOpen:(s:Submission)=>void}){
  return <div className="table-wrap"><table><thead><tr><th>ASSIGNMENT / QUESTION</th><th>SUBMITTED</th><th>ATTEMPT</th><th>STATUS</th><th /></tr></thead><tbody>{rows.map(s=>{const a=assignments.find(x=>x.id===s.assignmentId);const q=a?.questions.find(x=>x.id===s.questionId);return <tr key={s.id} className="click-row" onClick={()=>onOpen(s)}><td><strong>{a?.title||s.assignmentId}</strong><small>{q?.title||s.questionId}</small></td><td>{s.submittedAt}</td><td>Attempt {s.attempt}</td><td><Badge value={s.grade}/></td><td><Icon name="chevron" size={16}/></td></tr>})}</tbody></table>{rows.length===0&&<EmptyState title="Nothing here yet" detail="Submitted work will show up here."/>}</div>
}
