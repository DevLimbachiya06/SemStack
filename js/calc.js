/* Pure calculation helpers. Theory externals are stored /50; /100 is a display/input mode. */

 const clamp=(n,min,max)=>Math.min(max,Math.max(min,Number(n)||0));
 const grade=(total,scale)=>[...scale].sort((a,b)=>b.min-a.min).find(g=>total>=g.min)||[...scale].sort((a,b)=>a.min-b.min)[0];
 const total=c=>clamp(c.internal,0,c.type==='Lab'?60:50)+clamp(c.external,0,c.type==='Lab'?40:50);
 function stats(sem,scale,override=true){
   const credits=sem.courses.reduce((n,c)=>n+Number(c.credits),0);
   const points=sem.courses.reduce((n,c)=>n+grade(total(c),scale).gp*c.credits,0);
   const use=override&&sem.overrideSGPA!==null&&sem.overrideSGPA!==undefined&&sem.overrideSGPA!=='';
   const sgpa=use?clamp(sem.overrideSGPA,0,10):(credits?points/credits:0);
   return {credits,points:sgpa*credits,sgpa,percentage:credits?sem.courses.reduce((n,c)=>n+total(c)*c.credits,0)/credits:0};
 }
 function solve(courses,scale,target,locks){
   const credits=courses.reduce((n,c)=>n+c.credits,0), maxGP=Math.max(...scale.map(g=>g.gp));
   const lockedPoints=courses.reduce((n,c)=>n+(locks[c.id]?((scale.find(g=>g.grade===locks[c.id])?.gp||0)*c.credits):0),0);
   const freeCredits=courses.filter(c=>!locks[c.id]).reduce((n,c)=>n+c.credits,0);
   const needed=freeCredits?Math.max(0,(target*credits-lockedPoints)/freeCredits):0;
   const sorted=[...scale].sort((a,b)=>a.gp-b.gp||a.min-b.min);
   const uniform=sorted.find(g=>g.gp>=needed-1e-9)||sorted.at(-1);
   const rows=courses.map(c=>{
     const assigned=scale.find(g=>g.grade===locks[c.id])||uniform;
     const internal=clamp(c.internal,0,c.type==='Lab'?60:50),max=c.type==='Lab'?40:50;
     const required=Math.max(0,assigned.min-internal);
     return {course:c,assigned,required,max,status:required>max?'impossible':required===0?'secured':'achievable'};
   });
   const maxPoints=courses.reduce((n,c)=>{
     const attainable=grade(clamp(c.internal,0,c.type==='Lab'?60:50)+(c.type==='Lab'?40:50),scale).gp;
     const locked=scale.find(g=>g.grade===locks[c.id]);
     return n+(locked?Math.min(locked.gp,attainable):attainable)*c.credits;
   },0);
   return {rows,needed,uniform,credits,maxSGPA:credits?maxPoints/credits:0,impossible:!credits||target*credits>maxPoints+1e-9||rows.some(r=>r.status==='impossible')||needed>maxGP};
 }


const DEFAULT_SCALE = [
  {
    "grade": "A+",
    "min": 90,
    "gp": 10
  },
  {
    "grade": "A",
    "min": 80,
    "gp": 9
  },
  {
    "grade": "B",
    "min": 70,
    "gp": 8
  },
  {
    "grade": "C",
    "min": 60,
    "gp": 7
  },
  {
    "grade": "D",
    "min": 50,
    "gp": 6
  },
  {
    "grade": "E",
    "min": 40,
    "gp": 5
  },
  {
    "grade": "F",
    "min": 0,
    "gp": 0
  }
];
function cgpa(semesters,scale){
 let credits=0,points=0,compCredits=0,compPoints=0;
 const rows=semesters.map(sem=>{const s=stats(sem,scale);credits+=s.credits;points+=s.points;if(sem.completed){compCredits+=s.credits;compPoints+=s.points}return {sem,...s,cumulative:credits?points/credits:0}});
 return {rows,credits,points,compCredits,compPoints};
}
function markLimit(course,field,scheme='100'){
 return field==='internal'?(course.type==='Lab'?60:50):(course.type==='Lab'?40:scheme==='100'?100:50);
}
function displayedExternal(course,scheme='100'){
 return course.type==='Theory'&&scheme==='100'?course.external*2:course.external;
}
function storedExternal(value,course,scheme='100'){
 const bounded=clamp(value,0,markLimit(course,'external',scheme));
 return course.type==='Theory'&&scheme==='100'?bounded/2:bounded;
}
export { DEFAULT_SCALE, clamp, grade, total, stats, solve, cgpa, markLimit, displayedExternal, storedExternal };
