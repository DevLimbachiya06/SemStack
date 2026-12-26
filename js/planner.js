/* Pure calculation helpers. Theory externals are stored /50; /100 is a display/input mode. */
window.SemStackPlanner = (() => {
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
 return {clamp,grade,total,stats,solve};
})();
