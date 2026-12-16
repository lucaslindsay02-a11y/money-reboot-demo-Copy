// Offline Academy progress contract. Not wired to storage, auth or network.
// Only curriculum IDs and progress flags are accepted. No learner identifiers,
// names, answers, financial details, timestamps or arbitrary metadata.
export const VERSION = 1;
const own=(obj,key)=>Object.prototype.hasOwnProperty.call(obj,key);
const plain=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
function exactKeys(obj,keys){return plain(obj)&&Object.keys(obj).length===keys.length&&keys.every(k=>own(obj,k));}
function catalogMap(catalog){
 const map=new Map();
 if(!Array.isArray(catalog)||catalog.length>1000)throw Error("Invalid catalog");
 for(const course of catalog){
  if(!course||typeof course.id!=="string"||! /^[a-z0-9-]{1,64}$/.test(course.id)||map.has(course.id)||!Array.isArray(course.units)||course.units.length<1||course.units.length>100)throw Error("Invalid course");
  map.set(course.id,course.units.length);
 }
 return map;
}
export function validateProgress(payload,catalog){
 const map=catalogMap(catalog);
 if(!exactKeys(payload,["version","courses"])||payload.version!==VERSION||!plain(payload.courses)||Object.keys(payload.courses).length>map.size)throw Error("Invalid progress record");
 const courses=Object.create(null);
 for(const [id,p] of Object.entries(payload.courses)){
  const n=map.get(id);
  if(n===undefined||!exactKeys(p,["lessons","exam","project"])||!Number.isInteger(p.lessons)||p.lessons<0||p.lessons>n||typeof p.exam!=="boolean"||typeof p.project!=="boolean"||(p.exam&&p.lessons!==n)||(p.project&&!p.exam))throw Error("Invalid course progress");
  if(p.lessons||p.exam||p.project)courses[id]={lessons:p.lessons,exam:p.exam,project:p.project};
 }
 return {version:VERSION,courses};
}
export function mergeProgress(a,b,catalog){
 const x=validateProgress(a,catalog),y=validateProgress(b,catalog),courses=Object.create(null);
 for(const id of new Set([...Object.keys(x.courses),...Object.keys(y.courses)])){
  const p=x.courses[id]||{lessons:0,exam:false,project:false},q=y.courses[id]||{lessons:0,exam:false,project:false};
  courses[id]={lessons:Math.max(p.lessons,q.lessons),exam:p.exam||q.exam,project:p.project||q.project};
 }
 return validateProgress({version:VERSION,courses},catalog);
}
export function summarizeProgress(payload,catalog){
 const p=validateProgress(payload,catalog),map=catalogMap(catalog);
 let lessons=0,exams=0,projects=0;
 for(const row of Object.values(p.courses)){lessons+=row.lessons;exams+=Number(row.exam);projects+=Number(row.project);}
 return {lessons,exams,projects,totalLessons:[...map.values()].reduce((a,b)=>a+b,0),totalCourses:map.size,points:lessons*40+exams*20};
}
export function nextStep(payload,catalog,id){
 const p=validateProgress(payload,catalog),count=catalogMap(catalog).get(id);
 if(count===undefined)throw Error("Unknown course");
 const c=p.courses[id]||{lessons:0,exam:false,project:false};
 if(c.lessons<count)return {kind:"lesson",index:c.lessons};
 if(!c.exam)return {kind:"exam"};
 if(!c.project)return {kind:"project"};
 return {kind:"complete"};
}

// Validate the ordered course path, not just milestones inside each course.
export function validateSequentialProgress(payload,catalog){
 const record=validateProgress(payload,catalog);
 let unfinished=false;
 for(const course of catalog){
  const state=record.courses[course.id];
  if(unfinished&&state)throw Error("Course prerequisites incomplete");
  if(!state?.project)unfinished=true;
 }
 return record;
}

// The staged account-sync contract saves exactly one new checkpoint per write.
export function validateProgressStep(before,after,catalog){
 const previous=validateSequentialProgress(before,catalog),next=validateSequentialProgress(after,catalog);
 let steps=0;
 const zero={lessons:0,exam:false,project:false};
 for(const {id} of catalog){
  const a=previous.courses[id]||zero,b=next.courses[id]||zero;
  for(const field of ["lessons","exam","project"]){
   const change=Number(b[field])-Number(a[field]);
   if(change<0)throw Object.assign(Error("Progress cannot regress"),{code:"progress_regression"});
   steps+=change;
  }
 }
 if(steps!==1)throw Object.assign(Error("Save one checkpoint at a time"),{code:"checkpoint_required"});
 return next;
}
