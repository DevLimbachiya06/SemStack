/* Calculations operate on weighted marks out of 100, independent of display units. */
const clamp=(n,min,max)=>Math.min(max,Math.max(min,Number(n)||0));
const grade=(total,scale)=>[...scale].sort((a,b)=>b.min-a.min).find(g=>total+1e-9>=g.min)||[...scale].sort((a,b)=>a.min-b.min)[0];
const maxGP=scale=>Math.max(...scale.map(g=>g.gp));
const internalMax=c=>c.internalMax??(c.type==='Lab'?60:50);
const externalMax=c=>100-internalMax(c);
const gpaCredits=c=>c.excludeGPA?0:Number(c.credits);
const total=c=>c.officialTotal??(clamp(c.internal,0,internalMax(c))+clamp(c.external,0,externalMax(c)));
const marksKnown=c=>c.officialTotal!=null||((c.internal!=null||internalMax(c)===0)&&(c.external!=null||externalMax(c)===0));
const recorded=c=>c.officialGP!=null||c.officialTotal!=null;
const courseGrade=(c,scale)=>c.officialGP!=null?{grade:c.officialGrade||'Recorded',gp:clamp(c.officialGP,0,maxGP(scale))}:Number(c.external)<(c.externalMinimum||0)?grade(0,scale):grade(total(c),scale);
const known=c=>c.officialGP!=null||(marksKnown(c)&&(!(c.externalMinimum>0)||c.external!=null));
function stats(sem,scale,override=true){
 const credits=sem.courses.reduce((n,c)=>n+gpaCredits(c),0);
 const points=sem.courses.reduce((n,c)=>n+courseGrade(c,scale).gp*gpaCredits(c),0);
 const use=override&&sem.overrideSGPA!=null&&sem.overrideSGPA!=='';
 const sgpa=use?clamp(sem.overrideSGPA,0,maxGP(scale)):(credits?points/credits:0);
 return {credits,points:sgpa*credits,sgpa,missing:sem.courses.filter(c=>gpaCredits(c)>0&&!known(c)).length,marksMissing:sem.courses.filter(c=>gpaCredits(c)>0&&!marksKnown(c)).length,percentage:credits?sem.courses.reduce((n,c)=>n+total(c)*gpaCredits(c),0)/credits:0};
}
function solve(courses,scale,target,locks={},options={}){
 const credits=courses.reduce((n,c)=>n+gpaCredits(c),0),strategy=options.strategy||'minimum';
 const lockedPoints=courses.reduce((n,c)=>n+(scale.find(g=>g.grade===locks[c.id])?.gp||0)*gpaCredits(c),0);
 const freeCredits=courses.filter(c=>!locks[c.id]).reduce((n,c)=>n+gpaCredits(c),0);
 const needed=freeCredits?Math.max(0,(target*credits-lockedPoints)/freeCredits):0;
 const uniform=[...scale].sort((a,b)=>a.gp-b.gp).find(g=>g.gp>=needed-1e-9)||scale[0];
 const missing=courses.some(c=>gpaCredits(c)>0&&(recorded(c)?!known(c):c.internal==null&&internalMax(c)>0));
 const sets=courses.map(c=>{
  const max=externalMax(c),internal=clamp(c.internal,0,internalMax(c)),step=c.externalStep??(c.type==='Lab'?1:.5);
  if(c.excludeGPA||!c.credits)return [{course:c,assigned:{grade:'Excluded',gp:0,min:0},required:0,max,status:'excluded'}];
  if(recorded(c))return known(c)?[{course:c,assigned:{...courseGrade(c,scale),min:c.officialTotal??0},required:0,max,status:'recorded'}]:[];
  const candidates=[];
  for(const assigned of scale){
   const raw=Math.max(0,assigned.min-internal,assigned.gp>0?c.externalMinimum||0:0);
   const required=Number((Math.ceil((raw-1e-9)/step)*step).toFixed(8));
   if(required>max+1e-9)continue;
   if(courseGrade({...c,external:required},scale).grade!==assigned.grade)continue;
   candidates.push({course:c,assigned,required,max,status:required===0?'secured':'achievable'});
  }
  return candidates;
 });
 const allowed=sets.map((rows,i)=>rows.filter(r=>(!locks[courses[i].id]||r.assigned.grade===locks[courses[i].id]||['excluded','recorded'].includes(r.status))&&(!options.passAll||r.assigned.gp>0||r.status==='excluded')));
 const maxPoints=allowed.reduce((n,rows,i)=>n+Math.max(0,...rows.map(r=>r.assigned.gp),...(rows.length?[]:sets[i].map(r=>r.assigned.gp)))*gpaCredits(courses[i]),0);
 let states=new Map([[0,{cost:0,peak:0,rows:[]}]]),limited=false;
 for(const candidates of allowed){
  const next=new Map();
  for(const [points,state] of states)for(const row of candidates){
   const key=Number((points+row.assigned.gp*gpaCredits(row.course)).toFixed(8));
   const fraction=row.max?row.required/row.max:0,peak=Math.max(state.peak,fraction),cost=state.cost+fraction;
   const old=next.get(key);
   // Balanced uses sum of squared fractions, an additive objective that penalizes high requirements.
   const objective=state.objective==null?fraction*(strategy==='balanced'?fraction:1):state.objective+fraction*(strategy==='balanced'?fraction:1);
   if(!old||objective<old.objective-1e-9||(Math.abs(objective-old.objective)<1e-9&&cost<old.cost-1e-9))next.set(key,{objective,cost,peak,rows:[...state.rows,row]});
  }
  if(next.size>50000){limited=true;states=new Map();break}states=next;
 }
 const choice=!missing&&[...states].filter(([points])=>points+1e-9>=target*credits).sort((a,b)=>a[1].objective-b[1].objective||a[1].cost-b[1].cost||a[0]-b[0])[0];
 const rows=choice?choice[1].rows:allowed.map((options,i)=>options.sort((a,b)=>b.assigned.gp-a.assigned.gp)[0]||{course:courses[i],assigned:scale.find(g=>g.grade===locks[courses[i].id])||uniform,required:0,max:externalMax(courses[i]),status:'impossible'});
 return {rows,needed,uniform,credits,maxSGPA:credits?maxPoints/credits:0,achievedSGPA:choice&&credits?choice[0]/credits:null,impossible:!credits||!choice,missing,limited,lockConflict:allowed.some(a=>!a.length)};
}
function analytics(courses,scale,target){
 const st=stats({courses},scale),rows=courses.map(c=>{
  const current=courseGrade(c,scale),ceiling=courseGrade({...c,external:externalMax(c)},scale),credits=gpaCredits(c);
  const next=recorded(c)?null:[...scale].sort((a,b)=>a.min-b.min).find(g=>g.gp>current.gp&&g.gp<=ceiling.gp);
  const nextMarks=next?Math.max(0,next.min-total(c),(c.externalMinimum||0)-(c.external||0)):null;
  return {course:c,current,ceiling,known:known(c),contribution:st.credits?current.gp*credits/st.credits:0,next,nextMarks,gain:next&&st.credits?(next.gp-current.gp)*credits/st.credits:0};
 });
 return {st,rows,gap:target-st.sgpa,missing:st.missing,ceiling:st.credits?rows.reduce((s,r)=>s+r.ceiling.gp*gpaCredits(r.course),0)/st.credits:0};
}
const DEFAULT_SCALE=[{grade:'A+',min:90,gp:10},{grade:'A',min:80,gp:9},{grade:'B',min:70,gp:8},{grade:'C',min:60,gp:7},{grade:'D',min:50,gp:6},{grade:'E',min:40,gp:5},{grade:'F',min:0,gp:0}];
function cgpa(semesters,scale){
 let credits=0,points=0,compCredits=0,compPoints=0,pending=false,completedPending=false;
 const rows=semesters.map(sem=>{const s=stats(sem,scale);credits+=s.credits;points+=s.points;const incomplete=s.missing>0&&sem.overrideSGPA==null;pending||=incomplete;if(sem.completed){compCredits+=s.credits;compPoints+=s.points;completedPending||=incomplete}return {sem,...s,pending:incomplete,cumulativePending:pending,cumulative:credits?points/credits:0}});
 return {rows,credits,points,compCredits,compPoints,pending,completedPending};
}
function markLimit(course,field,scheme='100'){return field==='internal'?internalMax(course):course.type==='Theory'&&scheme==='100'&&externalMax(course)>0?100:externalMax(course)}
function displayedExternal(course,scheme='100'){return course.external==null?null:course.type==='Theory'&&scheme==='100'&&externalMax(course)>0?course.external*100/externalMax(course):course.external}
function storedExternal(value,course,scheme='100'){const max=markLimit(course,'external',scheme);return max?clamp(value,0,max)*externalMax(course)/max:0}
export {DEFAULT_SCALE,clamp,grade,total,courseGrade,stats,solve,analytics,cgpa,markLimit,displayedExternal,storedExternal,internalMax,externalMax,maxGP,gpaCredits,known,marksKnown,recorded};
