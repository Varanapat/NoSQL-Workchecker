import { StudentQueue } from './Queue';
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router';
import type { Assignment, Dataset, Question, Student, Submission, SubmissionDetail } from './types';
import { api, ApiError, errorMessage, fmtTime, getToken, savedUser, setSession, setUnauthorizedHandler, toAssignment, toDataset, toQuestion, toStudent, toSubmission } from './api';
import type { ImportRow } from './importer';
import type { BatchResult } from './UploadAnswers';
import type { TestAllRunner } from './Tests';
import type { ImportResult } from './ImportQuestions';
import { StudentGate, TaLogin } from './Gates';
import StudentViews from './StudentViews';
// โค้ดฝั่ง TA โหลดเมื่อเปิด /loginTA เท่านั้น (หน้านักศึกษาไม่โหลดโค้ดส่วนนี้)
const TaViews=lazy(()=>import('./TaViews'));
const TaQueuePage=lazy(()=>import('./TaQueue').then(m=>({default:m.TaQueuePage})));
import { Button, Icon } from './components';

type Role='student'|'ta';
interface TaData { assignments:Assignment[]; datasets:Dataset[]; submissions:Submission[]; students:Student[]; }
interface PublicData { assignments:Assignment[]; datasets:Dataset[]; }
interface TestResult { columns:string[]; rows:unknown[][]; expected:string; truncated:boolean; durationMs:number; }
interface TaUser { username:string; name:string; }

const STUDENT_KEY='graphwork-student-id';
const SUBS_KEY='graphwork-student-subs'; // ประวัติการส่งของเครื่องนี้ (ไม่มี login จึงไม่มี endpoint ดูประวัติรายคน)
const loadLocalSubs=():Submission[]=>{ try{ const v=JSON.parse(localStorage.getItem(SUBS_KEY)||'[]'); return Array.isArray(v)?v:[]; }catch{ return []; } };
const studentNav=[{id:'student-dashboard',label:'Dashboard',icon:'grid'},{id:'student-assignments',label:'Assignments',icon:'book'},{id:'student-history',label:'Submission history',icon:'history'},{id:'student-queue',label:'Check queue',icon:'clock'},{id:'student-profile',label:'Profile',icon:'user'}];
const taNav=[{section:'OVERVIEW',items:[{id:'ta-overview',label:'Overview',icon:'grid'}]},{section:'COURSE SETUP',items:[{id:'ta-assignments',label:'Assignments',icon:'book'},{id:'ta-questions',label:'Questions',icon:'code'},{id:'ta-datasets',label:'Datasets',icon:'database'}]},{section:'GRADING',items:[{id:'ta-submissions',label:'Submissions',icon:'file'},{id:'ta-verification',label:'TA Verification',icon:'check'},{id:'ta-queue',label:'Check queue',icon:'clock'},{id:'ta-attendance',label:'Attendance',icon:'calendar'},{id:'ta-reports',label:'Reports',icon:'chart'}]},{section:'PEOPLE',items:[{id:'ta-students',label:'Students',icon:'users'}]},{section:'WORKSPACE',items:[{id:'ta-settings',label:'Settings',icon:'settings'}]}];

// ---------- เส้นทาง (URL) ของแต่ละหน้า ----------
// นักศึกษา: /  /assignments  /assignments/:aid  /assignments/:aid/questions/:qid  /history  /history/:sid  /check-queue  /profile
// TA:       /ta/login  /ta/overview  /ta/assignments  /ta/questions[/:aid[/:qid]][?tab=Grading|Preview]  /ta/datasets  /ta/submissions[?assignment=&grade=&verify=&q=]  /ta/submissions/:sid
//           /ta/verification[/:studentId[/:submissionId]][?assignment=&verify=&q=]  /ta/check-queue  /ta/attendance  /ta/reports  /ta/students  /ta/students/:sid  /ta/settings   (/loginTA -> /ta/login)
const STATIC_PATH:Record<string,string>={
  'student-dashboard':'/','student-assignments':'/assignments','student-history':'/history','student-queue':'/check-queue','student-profile':'/profile',
  'ta-overview':'/ta/overview','ta-assignments':'/ta/assignments','ta-questions':'/ta/questions','ta-datasets':'/ta/datasets','ta-submissions':'/ta/submissions',
  'ta-verification':'/ta/verification','ta-queue':'/ta/check-queue','ta-attendance':'/ta/attendance','ta-reports':'/ta/reports','ta-students':'/ta/students','ta-settings':'/ta/settings',
};
const PATH_PAGE:Record<string,string>=Object.fromEntries(Object.entries(STATIC_PATH).map(([k,v])=>[v,k]));
const enc=encodeURIComponent;
function urlFor(page:string,aid='',qid='',sid='',sub=''):string{
  switch(page){
    case 'student-assignment': return aid?`/assignments/${enc(aid)}`:'/assignments';
    case 'student-submit': return aid&&qid?`/assignments/${enc(aid)}/questions/${enc(qid)}`:aid?`/assignments/${enc(aid)}`:'/assignments';
    case 'student-submission-detail': return sid?`/history/${enc(sid)}`:'/history';
    case 'ta-questions': return aid?`/ta/questions/${enc(aid)}${qid?`/${enc(qid)}`:''}`:'/ta/questions';
    case 'ta-submission-detail': return sid?`/ta/submissions/${enc(sid)}`:'/ta/submissions';
    case 'ta-verification': return sid?`/ta/verification/${enc(sid)}${sub?`/${enc(sub)}`:''}`:'/ta/verification';
    case 'ta-student-detail': return sid?`/ta/students/${enc(sid)}`:'/ta/students';
    default: return STATIC_PATH[page]||'/';
  }
}
interface Route { role:Role; page:string; aid?:string; qid?:string; sid?:string; sub?:string; login?:boolean; redirect?:string; }
function parseRoute(pathname:string):Route{
  const p=pathname.replace(/\/+$/,'')||'/';
  const lower=p.toLowerCase();
  if(lower==='/loginta') return {role:'ta',page:'ta-overview',redirect:'/ta/login'}; // ลิงก์เดิม
  if(lower==='/ta/login') return {role:'ta',page:'ta-overview',login:true};
  if(lower==='/ta') return {role:'ta',page:'ta-overview',redirect:'/ta/overview'};
  const dec=(x:string)=>{ try{return decodeURIComponent(x);}catch{return x;} };
  let m:RegExpMatchArray|null;
  if(lower.startsWith('/ta/')){
    if(PATH_PAGE[lower]?.startsWith('ta-')) return {role:'ta',page:PATH_PAGE[lower]};
    if((m=p.match(/^\/ta\/questions\/([^/]+)(?:\/([^/]+))?$/i))) return {role:'ta',page:'ta-questions',aid:dec(m[1]),qid:m[2]?dec(m[2]):undefined};
    if((m=p.match(/^\/ta\/verification\/([^/]+)(?:\/([^/]+))?$/i))) return {role:'ta',page:'ta-verification',sid:dec(m[1]),sub:m[2]?dec(m[2]):undefined};
    if((m=p.match(/^\/ta\/submissions\/([^/]+)$/i))) return {role:'ta',page:'ta-submission-detail',sid:dec(m[1])};
    if((m=p.match(/^\/ta\/students\/([^/]+)$/i))) return {role:'ta',page:'ta-student-detail',sid:dec(m[1])};
    return {role:'ta',page:'ta-overview',redirect:'/ta/overview'};
  }
  if(PATH_PAGE[lower]?.startsWith('student-')) return {role:'student',page:PATH_PAGE[lower]};
  if((m=p.match(/^\/assignments\/([^/]+)$/i))) return {role:'student',page:'student-assignment',aid:dec(m[1])};
  if((m=p.match(/^\/assignments\/([^/]+)\/questions\/([^/]+)$/i))) return {role:'student',page:'student-submit',aid:dec(m[1]),qid:dec(m[2])};
  if((m=p.match(/^\/history\/([^/]+)$/i))) return {role:'student',page:'student-submission-detail',sid:dec(m[1])};
  return {role:'student',page:'student-dashboard',redirect:'/'};
}

export default function App(){
 const location=useLocation(), go=useNavigate();
 const route=parseRoute(location.pathname);
 const role=route.role, page=route.page;
 const activeSubmission=page==='ta-verification'?route.sub??null:route.sid&&(page==='student-submission-detail'||page==='ta-submission-detail')?route.sid:null;
 useEffect(()=>{ document.title=role==='ta'?'Graphwork — TA':'Graphwork — NoSQL Homework'; },[role]);
 const [mobileNav,setMobileNav]=useState(false);
 const [notice,setNotice]=useState('');
 const [loadError,setLoadError]=useState('');
 const [health,setHealth]=useState<{ok:boolean;neo4j:boolean}|null|'down'>(null);
 // นักศึกษา
 const [studentId,setStudentId]=useState(()=>localStorage.getItem(STUDENT_KEY)||'');
 const [pub,setPub]=useState<PublicData|null>(null);
 const [studentSubs,setStudentSubs]=useState<Submission[]>(loadLocalSubs);
 // TA
 const [token,setTokenState]=useState<string|null>(getToken());
 const [taUser,setTaUser]=useState<TaUser|null>(savedUser());
 const [ta,setTa]=useState<TaData|null>(null);
 const [detail,setDetail]=useState<SubmissionDetail|null>(null);
 const subsRef=useRef(studentSubs); subsRef.current=studentSubs;

 const currentStudent:Student={id:studentId,name:studentId,email:''};
 const assignments=(role==='ta'?ta?.assignments:pub?.assignments)||[];
 const assignmentId=route.aid||'';
 const questionId=route.qid||assignments.find(x=>x.id===assignmentId)?.questions[0]?.id||'';

 // ---------- ข้อมูลทั่วไป ----------
 useEffect(()=>{ setUnauthorizedHandler(()=>{ setTokenState(null); setTaUser(null); setTa(null); }); },[]);
 useEffect(()=>{
   const check=()=>api.get<{ok:boolean;neo4j:boolean}>('/health').then(setHealth).catch(()=>setHealth('down'));
   void check(); const t=window.setInterval(check,30000); return ()=>window.clearInterval(t);
 },[]);

 const loadPublic=useCallback(async()=>{
   try{ const r=await api.get<{assignments:Assignment[];datasets:Dataset[]}>('/assignments'); setPub({assignments:r.assignments.map(toAssignment),datasets:r.datasets.map(toDataset)}); setLoadError(''); }
   catch(e){ setLoadError(errorMessage(e)); }
 },[]);
 useEffect(()=>{ if(role==='student'&&studentId)void loadPublic(); },[role,studentId,loadPublic]);

 const refreshTa=useCallback(async()=>{
   try{
     const [a,d,s,st]=await Promise.all([api.get<Assignment[]>('/ta/assignments'),api.get<Dataset[]>('/ta/datasets'),api.get<Submission[]>('/ta/submissions?current=false'),api.get<Student[]>('/ta/students')]);
     setTa({assignments:a.map(toAssignment),datasets:d.map(toDataset),submissions:s.map(toSubmission),students:st.map(toStudent)});
     setLoadError('');
   }catch(e){ if(!(e instanceof ApiError&&e.status===401))setLoadError(errorMessage(e)); }
 },[]);
 useEffect(()=>{
   if(role!=='ta'||!token)return;
   void refreshTa(); const t=window.setInterval(refreshTa,8000); return ()=>window.clearInterval(t);
 },[role,token,refreshTa]);

 // ---------- นักศึกษา: เก็บประวัติในเครื่อง + poll สถานะที่ค้าง ----------
 useEffect(()=>{ localStorage.setItem(SUBS_KEY,JSON.stringify(studentSubs)); },[studentSubs]);
 const pendingCount=studentSubs.filter(s=>s.grade==='Pending').length;
 useEffect(()=>{
   if(role!=='student'||!studentId)return;
   const tick=async()=>{
     const targets=subsRef.current.filter(s=>s.studentId===studentId&&(pendingCount>0?s.grade==='Pending':true));
     if(!targets.length)return;
     const res=await Promise.all(targets.map(t=>api.get<Submission>(`/submissions/${t.id}`).catch(()=>null)));
     setStudentSubs(prev=>prev.map(s=>{ const u=res.find(x=>x&&x.id===s.id); return u?{...s,grade:u.grade,score:u.score,feedback:u.feedback,error:u.error,attempt:u.attempt,tests:u.tests}:s; }));
   };
   const t=window.setInterval(tick,pendingCount>0?2000:15000); void tick();
   return ()=>window.clearInterval(t);
 },[role,studentId,pendingCount]);

 // ---------- TA: รายละเอียด submission ----------
 useEffect(()=>{
   if(role!=='ta'||!token||page!=='ta-submission-detail'||!activeSubmission){setDetail(null);return;}
   let live=true;
   api.get<SubmissionDetail>(`/ta/submissions/${activeSubmission}`).then(d=>{ if(live)setDetail({...d,history:d.history.map(h=>({...h,submittedAt:fmtTime(h.submittedAt)}))}); }).catch(()=>{});
   return ()=>{live=false;};
 },[role,token,page,activeSubmission,ta?.submissions]);

 const listSearch=useRef<Record<string,string>>({});
 if(page==='ta-submissions'||page==='ta-students')listSearch.current[page]=location.search;
 const navigate=(next:string,aid?:string,qid?:string,sid?:string,sub?:string)=>{
   const a=aid??assignmentId;
   const q=qid??(next==='student-submit'?assignments.find(x=>x.id===a)?.questions[0]?.id:undefined)??'';
   // อยู่หน้าเดิมแล้วเปลี่ยนแค่รายการที่เลือก (เช่น เลือกนักศึกษา) ให้คงตัวกรองใน query ไว้
   // กลับจากหน้ารายละเอียด (งาน/นักศึกษา) มารายการ ให้ได้ตัวกรองเดิม
   const keep=next===page?location.search:(next==='ta-submissions'&&page==='ta-submission-detail')||(next==='ta-students'&&page==='ta-student-detail')?listSearch.current[next]??'':'';
   go(urlFor(next,a,q,sid,sub)+keep); setMobileNav(false);
 };
 useEffect(()=>{ setMobileNav(false); setLoadError(''); setNotice(''); },[role]);
 const act=async(fn:()=>Promise<unknown>)=>{ try{ await fn(); setNotice(''); }catch(e){ setNotice(errorMessage(e)); } };

 // ---------- การกระทำของนักศึกษา ----------
 const createSubmission=async(query:string,aid:string,qid:string):Promise<string>=>{
   const r=await api.post<{id:string;attempt:number;submittedAt:string;grade:Submission['grade'];score:number;feedback:string;error:string;tests?:Submission['tests']}>('/submissions',{studentId,assignmentId:aid,questionId:qid,query});
   const sub:Submission={id:r.id,studentId,assignmentId:aid,questionId:qid,query,submittedAt:fmtTime(r.submittedAt),attempt:r.attempt,grade:r.grade,score:r.score,feedback:r.feedback,error:r.error,verify:'Pending',attendance:'Not Checked'};
   setStudentSubs(prev=>[sub,...prev]);
   return sub.id;
 };
 const submitBatch=async(aid:string,answers:{questionId:string;query:string}[]):Promise<BatchResult[]>=>{
   const r=await api.post<{results:(BatchResult&{submission?:{id:string;attempt:number;submittedAt:string;grade:Submission['grade'];score:number;feedback:string;error:string}})[]}>('/submissions/batch',{studentId,assignmentId:aid,answers});
   const added:Submission[]=r.results.filter(x=>x.submission).map(x=>({id:x.submission!.id,studentId,assignmentId:aid,questionId:x.questionId,query:answers.find(a=>a.questionId.toLowerCase()===x.questionId.toLowerCase())?.query??'',submittedAt:fmtTime(x.submission!.submittedAt),attempt:x.submission!.attempt,grade:x.submission!.grade,score:x.submission!.score,feedback:x.submission!.feedback,error:x.submission!.error,verify:'Pending',attendance:'Not Checked'}));
   if(added.length)setStudentSubs(prev=>[...added,...prev]);
   return r.results.map(({questionId,status,message,submission})=>({questionId,status,message,submissionId:submission?.id}));
 };
 const saveStudentId=(id:string)=>{ localStorage.setItem(STUDENT_KEY,id); setStudentId(id); };
 const changeStudent=()=>{ localStorage.removeItem(STUDENT_KEY); setStudentId(''); go('/'); };

 // ---------- การกระทำของ TA ----------
 const updateSubmission=(id:string,values:Partial<Submission>)=>act(async()=>{
   const body:Record<string,unknown>={};
   for(const k of ['grade','score','feedback','verify','note'] as const) if(k in values)body[k]=values[k];
   setTa(prev=>prev&&{...prev,submissions:prev.submissions.map(s=>s.id===id?{...s,...values}:s)});
   try{ await api.patch(`/ta/submissions/${id}`,body); } finally { await refreshTa(); }
 });
 const regrade=(id:string)=>act(async()=>{ await api.post(`/ta/submissions/${id}/regrade`); await refreshTa(); });
 const updateAttendance=(sid:string,status:Submission['attendance'])=>act(async()=>{
   setTa(prev=>prev&&{...prev,students:prev.students.map(s=>s.id===sid?{...s,attendance:status}:s),submissions:prev.submissions.map(s=>s.studentId===sid?{...s,attendance:status}:s)});
   try{ await api.put(`/ta/students/${sid}/attendance`,{status}); } finally { await refreshTa(); }
 });
 const importStudents=(rows:{id:string;name:string;email:string}[])=>act(async()=>{ await api.post('/ta/students/import',rows); await refreshTa(); });

 const addAssignment=(a:Assignment)=>act(async()=>{ const {questions:_q,id:_id,...body}=a; await api.post('/ta/assignments',body); await refreshTa(); });
 const updateAssignment=(a:Assignment)=>act(async()=>{
   const prev=ta?.assignments.find(x=>x.id===a.id);
   const {questions,id,...body}=a;
   const fieldsChanged=!prev||(['title','description','instructions','opens','deadline','status'] as const).some(k=>prev[k]!==a[k]);
   const oldIds=prev?.questions.map(q=>q.id)||[], newIds=questions.map(q=>q.id);
   const reordered=!!prev&&oldIds.join()!==newIds.join()&&oldIds.length===newIds.length;
   if(reordered)setTa(p=>p&&{...p,assignments:p.assignments.map(x=>x.id===id?a:x)});
   try{
     if(fieldsChanged)await api.put(`/ta/assignments/${id}`,body);
     if(reordered)await api.put(`/ta/assignments/${id}/order`,{order:newIds});
   } finally { await refreshTa(); }
 });
 const deleteAssignment=(id:string)=>act(async()=>{ await api.del(`/ta/assignments/${id}`); await refreshTa(); });
 const addQuestion=(aid:string,q:Question)=>act(async()=>{ const {id:_id,...body}=q; await api.post(`/ta/assignments/${aid}/questions`,body); await refreshTa(); });
 const importQuestions=async(aid:string,rows:ImportRow[],replace:boolean,dryRun:boolean)=>{ const r=await api.post<ImportResult>(`/ta/assignments/${aid}/questions/import`,{rows,replace,dryRun}); if(!dryRun) await refreshTa(); return r; };
 const updateQuestion=(aid:string,q:Question)=>act(async()=>{ await api.put(`/ta/assignments/${aid}/questions/${q.id}`,toQuestion(q)); await refreshTa(); });
 const deleteQuestion=(aid:string,qid:string)=>act(async()=>{ await api.del(`/ta/assignments/${aid}/questions/${qid}`); await refreshTa(); });
 const datasetBody=(d:Dataset)=>({name:d.name,description:d.description,graphType:d.graphType,nodes:d.nodes,relationships:d.relationships,neo4jDatabase:d.neo4jDatabase,setupCypher:d.setupCypher});
 const addDataset=(d:Dataset)=>act(async()=>{ await api.post('/ta/datasets',{id:d.id,...datasetBody(d)}); await refreshTa(); });
 const updateDataset=(d:Dataset)=>act(async()=>{ await api.put(`/ta/datasets/${d.id}`,datasetBody(d)); await refreshTa(); });
 // สองฟังก์ชันนี้คืนผล/โยน error ให้ modal แสดงเอง
 const loadDataset=async(id:string,reset:boolean)=>{ const r=await api.post<{statements:number;nodes:number;relationships:number}>(`/ta/datasets/${id}/load`,{reset}); await refreshTa(); return r; };
 const testAll:TestAllRunner=body=>api.post('/ta/test-tests',body);
 const testQuery=(query:string,datasetId:string)=>api.post<TestResult>('/ta/test-query',{query,datasetId});

 const taLogout=()=>{ setSession(null); setTokenState(null); setTaUser(null); setTa(null); go('/ta/login'); };
 const openSubmission=(s:Submission)=>navigate(role==='ta'?'ta-submission-detail':'student-submission-detail',undefined,undefined,s.id);
 const EXTRA_TITLE:Record<string,string>={'student-assignment':'Assignment','student-submit':'Question','student-submission-detail':'Submission detail','ta-student-detail':'Student'};
 const pageTitle=role==='student'?(studentNav.find(i=>i.id===page)?.label||EXTRA_TITLE[page]||'Submission detail'):(taNav.flatMap(s=>s.items).find(i=>i.id===page)?.label||'Submission review');
 const userName=role==='student'?studentId||'Student':taUser?.name||'TA';
 const reviewCount=(ta?.submissions||[]).filter(s=>s.grade==='Needs Review'||s.verify==='Pending').length;

 const retry=<div className="api-banner"><span>{loadError}</span><button onClick={()=>role==='ta'?void refreshTa():void loadPublic()}>Retry</button></div>;
 let content;
 if(role==='student'){
   content=!studentId?<StudentGate onSave={saveStudentId}/>:!pub?(loadError?retry:<p className="inline-note">Loading assignments…</p>):
     page==='student-queue'?<StudentQueue studentId={studentId}/>:<StudentViews page={page} student={currentStudent} assignments={pub.assignments} datasets={pub.datasets} submissions={studentSubs} activeSubmission={activeSubmission} selectedAssignment={assignmentId} selectedQuestion={questionId} navigate={navigate} onSubmit={createSubmission} onSubmitBatch={submitBatch} openSubmission={openSubmission} onChangeStudent={changeStudent}/>;
 } else {
   content=!token?<TaLogin onLogin={u=>{setTokenState(getToken());setTaUser(u);}}/>:!ta?(loadError?retry:<p className="inline-note">Loading workspace…</p>):
     page==='ta-queue'?<Suspense fallback={<p className="inline-note">Loading…</p>}><TaQueuePage onNotice={setNotice}/></Suspense>:<Suspense fallback={<p className="inline-note">Loading…</p>}><TaViews page={page} students={ta.students} assignments={ta.assignments} datasets={ta.datasets} submissions={ta.submissions} activeSubmission={activeSubmission} detail={detail?.id===activeSubmission?detail:null} user={taUser} navigate={navigate} openSubmission={openSubmission} updateSubmission={updateSubmission} updateAttendance={updateAttendance} addAssignment={addAssignment} updateAssignment={updateAssignment} deleteAssignment={deleteAssignment} addQuestion={addQuestion} updateQuestion={updateQuestion} deleteQuestion={deleteQuestion} addDataset={addDataset} updateDataset={updateDataset} loadDataset={loadDataset} importQuestions={importQuestions} notify={setNotice} testAll={testAll} testQuery={testQuery} regrade={regrade} importStudents={importStudents} onLogout={taLogout} studentRoute={page==='ta-student-detail'||page==='ta-verification'?route.sid:undefined} routeAssignment={route.aid} routeQuestion={route.qid}/></Suspense>;
 }
 const apiLabel=health==='down'?'API unreachable':health===null?'Connecting…':health.neo4j?'API · Neo4j connected':'API · Neo4j offline';

 if(route.redirect)return <Navigate to={route.redirect} replace/>;
 if(role==='ta'&&token&&route.login)return <Navigate to="/ta/overview" replace/>;
 // ยังไม่ได้ login TA: แสดงเฉพาะหน้า login (ไม่โชว์เมนูของ TA) ที่ URL เดิม แล้วล็อกอินเสร็จจะอยู่หน้านั้นต่อ
 if(role==='ta'&&!token)return <div className="login-shell"><TaLogin onLogin={u=>{setTokenState(getToken());setTaUser(u);}}/></div>;

 return <div className="app-shell">
   {mobileNav&&<button className="mobile-scrim" onClick={()=>setMobileNav(false)} aria-label="Close menu"/>}
   <aside className={`sidebar ${mobileNav?'mobile-open':''}`}>
     <div className="brand"><span className="brand-mark"><Icon name="code" size={18}/></span><span>graphwork<small>COURSE WORKSPACE</small></span><button className="mobile-close icon-button" onClick={()=>setMobileNav(false)} aria-label="Close navigation"><Icon name="close"/></button></div>
     <div className="course-switcher"><span className="course-avatar">N</span><span><strong>NoSQL Systems</strong><small>Fall · 2026</small></span><span className="switch-caret">⌄</span></div>
     <nav className="side-nav" aria-label="Primary navigation">{role==='student'?<>{studentNav.map(item=><button key={item.id} className={`nav-item ${page===item.id||page==='student-assignment'&&item.id==='student-assignments'||page==='student-submit'&&item.id==='student-assignments'||page==='student-submission-detail'&&item.id==='student-history'?'active':''}`} onClick={()=>navigate(item.id)}><Icon name={item.icon}/>{item.label}</button>)}</>:taNav.map(section=><div className="nav-section" key={section.section}><div className="nav-section-title">{section.section}</div>{section.items.map(item=><button key={item.id} className={`nav-item ${page===item.id||page==='ta-submission-detail'&&item.id==='ta-submissions'?'active':''}`} onClick={()=>navigate(item.id)}><Icon name={item.icon}/>{item.label}{item.id==='ta-verification'&&<span className="nav-count">{reviewCount}</span>}</button>)}</div>)}</nav>
     <div className="sidebar-bottom"><div className="sidebar-user"><span className="avatar">{userName.slice(0,1)}</span><span><strong>{userName}</strong><small>{role==='student'?'Student':'Teaching assistant'}</small></span><button className="icon-button" aria-label={role==='student'?'Change student ID':'Sign out'} title={role==='student'?'Change student ID':'Sign out'} onClick={role==='student'?changeStudent:taLogout}><Icon name="more" size={17}/></button></div></div>
   </aside>
   <main className="app-main"><header className="topbar"><div className="topbar-left"><button className="menu-toggle icon-button" onClick={()=>setMobileNav(true)} aria-label="Open navigation"><Icon name="menu"/></button><div className="breadcrumb"><span>NoSQL Systems</span><b>/</b><strong>{pageTitle}</strong></div></div><div className="topbar-right"><span className="prototype-tag"><i/> {apiLabel}</span><span className="avatar top-avatar">{userName.slice(0,1)}</span></div></header>
     <div className="page-content">{notice&&<div className="api-banner" role="alert"><span>{notice}</span><button onClick={()=>setNotice('')}>Dismiss</button></div>}{loadError&&(role==='ta'?ta:pub)&&<div className="api-banner" role="alert"><span>{loadError}</span><button onClick={()=>role==='ta'?void refreshTa():void loadPublic()}>Retry</button></div>}{content}</div>
     <footer className="app-footer"><span>Graphwork · NoSQL Database Systems</span><span>{apiLabel}</span></footer>
   </main>
 </div>;
}
