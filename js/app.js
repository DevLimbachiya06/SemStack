/* SemStack application controller. Browser-local profile data is not a server authorization boundary. */
import * as P from './calc.js';
import {sources} from './sources.js';
import A from './auth.js';
import * as SemStackPDF from './pdf-import.js';
import {parseResults,prepareResults} from './results-import.js';
import {KEYS,clone,profileKey as userProfileKey,loadStreams,createStorage,curriculumJSON,downloadJSON as download,downloadText} from './storage.js';

let catalog=[],store=null;
const D={streams:()=>clone(catalog),scale:P.DEFAULT_SCALE};
 const $=id=>document.getElementById(id);
 const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const uid=()=>crypto.randomUUID();
 let user=null,data=null,tab='semester',authTab='login',staging=[],extractController=null,importGeneration=0;
 const pointerEffects=matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)');
 let hoveredSurface=null;
 function clearSpotlight(){
   hoveredSurface?.classList.remove('illuminated');
   hoveredSurface=null;
 }
 document.addEventListener('pointermove',event=>{
   if(event.pointerType!=='mouse'||!pointerEffects.matches)return;
   const surface=event.target.closest('.primary:not(:disabled), .metric, .panel, .program-toolbar, .result-card, .auth-card');
   if(surface!==hoveredSurface){
     clearSpotlight();
     hoveredSurface=surface;
   }
   if(!surface)return;
   const bounds=surface.getBoundingClientRect();
   const x=event.clientX-bounds.left, y=event.clientY-bounds.top;
   surface.style.setProperty('--pointer-x',x+'px');
   surface.style.setProperty('--pointer-y',y+'px');
   surface.style.setProperty('--lift-x',(x/bounds.width-.5)*3+'px');
   surface.classList.add('illuminated');
 },{passive:true});
 document.addEventListener('pointerout',event=>{
   if(hoveredSurface&&!hoveredSurface.contains(event.relatedTarget))clearSpotlight();
 });
 pointerEffects.addEventListener('change',clearSpotlight);
 const motionAllowed=()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches;
 const mobileProgram=window.matchMedia('(max-width: 650px)');
 function syncProgramDisclosure(){const details=$('program-options');if(details)details.open=!mobileProgram.matches}
 mobileProgram.addEventListener('change',syncProgramDisclosure);syncProgramDisclosure();
 function animateElement(el,frames,options){if(el?.animate&&motionAllowed())el.animate(frames,options)}
 function metricSnapshot(){return new Map([...document.querySelectorAll('#view [data-metric]')].map(el=>[el.dataset.metric,el.querySelector('.metric-value')?.textContent]))}
 function confirmMetricChanges(previous){for(const el of document.querySelectorAll('#view [data-metric]')){const value=el.querySelector('.metric-value');if(previous.has(el.dataset.metric)&&previous.get(el.dataset.metric)!==value?.textContent)animateElement(value,[{transform:'translateY(2px)',opacity:.76},{transform:'translateY(0)',opacity:1}],{duration:180,easing:'ease-out'})}}
 let viewKey='';
 const profileKey=()=>userProfileKey(user.id);
 const stream=()=>data.streams.find(s=>s.id===data.activeProgram);
 const plan=()=>data.plans[data.activeProgram];
 const semester=()=>stream().semesters.find(s=>s.id===plan().semester);
 function toast(message,type='info'){const el=document.createElement('div');el.className=`toast ${type}`;el.textContent=message;$('toasts').append(el);setTimeout(()=>el.remove(),5000)}
 const tourSteps = [
   {tab:'semester', target:'.program-toolbar', title:'Program & semester',
    text:'Choose your program, then jump to a semester to see its courses and marks.'},
   {tab:'semester', target:'[data-action="import-results"]', title:'Upload document',
    text:'Choose a marksheet PDF or image. Scans use OCR. Review the detected courses and grades before saving.'},
   {tab:'semester', target:'[data-action="cleanup-open"]', title:'Remove unscanned courses',
    text:'After importing results, review courses missing from the scan before removing them. You have five seconds to undo.'},
   {tab:'solver', target:'.target-layout', title:'Target SGPA solver',
    text:'Set your semester goal. Confirm your grading rules and enter internal marks to see the exam scores you need.'},
   {tab:'cgpa', target:'.progress-overview', title:'Degree progress',
    text:'Set a CGPA goal and follow your semester results on the trend chart. Mark finished semesters as completed.'},
   {tab:'semester', target:'.account-tools', title:'Theme Studio & profile',
    text:'Choose a palette and light or dark mode. Open your profile to export a backup, switch profiles or replay this tour.'}
 ];
 const tour = $('welcome-dialog');
 const tourCard = tour.querySelector('.tour-card');
 const spotlight = $('tour-highlight');
 let tourStep = 0, tourTarget = null, tourFrame = 0;
 const tourObserver = new ResizeObserver(() => positionTour(true));

 function openTour(){
   document.querySelectorAll('.header-actions details').forEach(menu => menu.open=false);
   tourStep=0;
   document.documentElement.classList.add("tour-active");
   tour.showModal();
   window.addEventListener('scroll', trackTour, {passive:true});
   window.addEventListener('resize', resizeTour);
   renderTour();
 }

 function renderTour(){
   const step=tourSteps[tourStep];
   tab=step.tab;
   render();
   tourTarget=document.querySelector(step.target);
   tour.dataset.step=String(tourStep+1);
   // Empty programs and unsupported classifications have a contextual action instead.
   const unavailable=!tourTarget;
   if(unavailable) tourTarget=$('view').querySelector('.panel, .empty-state') || $('view');
   $('welcome-title').textContent=step.title;
   $('welcome-content').textContent=unavailable
     ? (semester()?'This program uses a different classification system. See Settings for its academic policy.':'Add courses to this program to unlock its GPA tools.')
     : step.text;
   $('tour-step').textContent='Step '+(tourStep+1)+' of '+tourSteps.length;
   tour.querySelector('.tour-progress').innerHTML=tourSteps.map((_,index)=>
     '<span class="'+(index===tourStep?'active':'')+'"></span>').join('');
   $('tour-back').disabled=tourStep===0;
   $('tour-next').textContent=tourStep===tourSteps.length-1?'Finish':'Next';
   $('tour-next').focus({preventScroll:true});
   tourObserver.disconnect();
   tourObserver.observe(tourTarget);
   tourObserver.observe(tourCard);
   positionTour(true);
 }

 function trackTour(){
   cancelAnimationFrame(tourFrame);
   tourFrame=requestAnimationFrame(()=>positionTour(false));
 }
 function resizeTour(){ positionTour(true) }

 function positionTour(reveal){
   if(!tour.open || !tourTarget) return;
   const margin=12, gap=18;
   const width=document.documentElement.clientWidth, height=window.innerHeight;
   const header=document.querySelector('.app-header');
   const isHeader=header.contains(tourTarget);
   const topLimit=isHeader||getComputedStyle(header).position!=='sticky'?0:header.getBoundingClientRect().bottom;
   const rect=tourTarget.getBoundingClientRect();
   const card=tourCard.getBoundingClientRect();
   const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
   const rightSpace=width-rect.right-gap-margin;
   const leftSpace=rect.left-gap-margin;
   const side=rightSpace>=card.width?'right':leftSpace>=card.width?'left':null;
   const available=height-topLimit-2*margin;
   const above=!side && rect.bottom+gap+card.height>height-margin &&
     (rect.top-topLimit>=card.height+gap+margin || rect.height+card.height+gap>available);
   const placeAbove=above && !isHeader;
   const room=side?available:Math.max(56,available-card.height-gap);
   const boxHeight=Math.min(rect.height,room);
   const minTop=topLimit+margin+(placeAbove?card.height+gap:0);
   const maxTop=height-margin-boxHeight-(!side&&!placeAbove?card.height+gap:0);
   if(reveal && isHeader)window.scrollTo({top:0,behavior:'instant'});
   if(reveal && !isHeader){
     const destination=clamp(rect.top,minTop,maxTop);
     if(Math.abs(rect.top-destination)>1){
       window.scrollBy({top:rect.top-destination,behavior:motionAllowed()?'smooth':'instant'});
     }
   }
   const top=clamp(rect.top,topLimit,height-1);
   const bottom=clamp(rect.bottom,top+1,height);
   const left=clamp(rect.left,6,width-6);
   const right=clamp(rect.right,left,width-6);
   Object.assign(spotlight.style,{
     left:left+'px',top:top+'px',width:(right-left)+'px',height:(bottom-top)+'px'
   });
   const x=side==='right'?right+gap:side==='left'?left-gap-card.width:(left+right-card.width)/2;
   const y=side?(top+bottom-card.height)/2:placeAbove?top-card.height-gap:bottom+gap;
   tourCard.style.left=clamp(x,margin,width-card.width-margin)+'px';
   tourCard.style.top=clamp(y,margin,height-card.height-margin)+'px';
 }

 function finishTour(){
   tourObserver.disconnect();
   cancelAnimationFrame(tourFrame);
   window.removeEventListener('scroll',trackTour);
   window.removeEventListener('resize',resizeTour);
   tourTarget=null;
   document.documentElement.classList.remove("tour-active");
   tour.close();
   data.hasCompletedTour=true;
   save();
   localStorage.setItem('semstack_welcome_seen','1');
   tab='semester';
   render();
   window.scrollTo({top:0,behavior:'instant'});
   document.querySelector('[data-tab="semester"]').focus({preventScroll:true});
 }
 const defaults=s=>store.defaults(s);
 const normalizeStream=s=>store.normalizeStream(s);
 const checkScale=scale=>store.checkScale(scale);
 function save(){
  try{store.saveProfile(user.id,data);$('save-status').classList.remove('is-error');if($('save-status').textContent!=='Saved on this browser')$('save-status').textContent='Saved on this browser';return true}
  catch{$('save-status').classList.add('is-error');$('save-status').textContent='Not saved — export a backup';toast('Browser storage is full or unavailable. Export a backup before leaving.','error');return false}
 }
 function load(){const result=store.loadProfile(user.id);if(result.notice)toast(result.notice.message,result.notice.type);return result.data}
 function options(streams,selected){const groups=[...new Set(streams.map(s=>s.university+' · '+s.school))];return groups.map(school=>`<optgroup label="${esc(school)}">${streams.filter(s=>s.university+' · '+s.school===school).map(s=>`<option value="${esc(s.id)}" ${s.id===selected?'selected':''}>${esc(s.degreeType)} · ${esc(s.programName)}${s.status==='coming_soon'?' — needs data':''}</option>`).join('')}</optgroup>`).join('')}
 function renderAuth(){
   $('auth-screen').innerHTML=`<div class="auth-shell"><div class="auth-layout"><div class="auth-copy"><div class="brand"><img class="logo-mark" src="./assets/semstack-mark.png" alt="" /><span><strong>Sem<span>Stack</span></strong><small>GPA &amp; Program Planner</small></span></div><div class="auth-hero-content"><h1>Your semester.<br>Your goals.<br><span>A clearer plan.</span></h1><p>Keep your courses, marks and GPA goals together in one place.</p></div></div><div class="glass auth-card"><div><h2>Welcome to SemStack</h2><p class="auth-subtitle">Your academic plan, all in one place.</p></div><div class="auth-guest-start"><button data-action="guest" class="primary full-width">Continue as Guest</button></div><div class="auth-divider">or</div><div class="segments" role="group" aria-label="Account access"><button data-auth-tab="login" class="${authTab==='login'?'active':''}" aria-pressed="${authTab==='login'}">Log in</button><button data-auth-tab="signup" class="${authTab==='signup'?'active':''}" aria-pressed="${authTab==='signup'}">Sign up</button></div><form id="auth-form" novalidate><label>Email / ID<input name="identity" autocomplete="username" required minlength="3" maxlength="120" placeholder="Your email or student ID" aria-describedby="auth-error" /></label><label>Password<div class="password-wrap"><input id="auth-password" name="password" type="password" autocomplete="${authTab==='signup'?'new-password':'current-password'}" minlength="8" required placeholder="At least 8 characters" aria-describedby="auth-error" /><button type="button" class="quiet" data-action="show-password" aria-label="Show password">Show</button></div></label><p id="auth-error" class="field-error" role="alert"></p><div id="auth-recovery" class="data-actions" hidden><button type="button" data-action="download-recovery" class="secondary">Download unreadable save</button><label class="button secondary file-button">Restore profile backup<input id="recovery-file" type="file" accept=".json,application/json" /></label></div><button class="secondary full-width auth-submit" type="submit">${authTab==='signup'?'Create account':'Log in'}</button></form></div></div></div>`;
   $('auth-screen').hidden=false;
 }
 async function enter(signedIn){
   user=signedIn;data=load();
   if(!save())throw Error('This browser cannot save profiles. Enable browser storage and try again.');
   $('auth-screen').hidden=true;$('auth-screen').innerHTML='';$('app').hidden=false;tab='semester';viewKey='';applyTheme();render();if(!data.hasCompletedTour&&!localStorage.getItem('semstack_welcome_seen'))openTour();
 }
 function applyTheme(){
   const root=document.documentElement;
   root.dataset.theme=data?.theme||'popular';
   root.dataset.mode=data?.darkMode?'dark':'light';
   document.querySelectorAll('[data-palette], [data-mode-choice]').forEach(button=>{
     const active=button.dataset.palette===root.dataset.theme||button.dataset.modeChoice===root.dataset.mode;
     button.setAttribute('aria-pressed',String(active));
     button.classList.toggle('active',active);
   });
 }
 function closeMenus(except){
   document.querySelectorAll('.header-actions details[open]').forEach(menu=>{
     if(menu!==except)menu.open=false;
   });
 }
 document.addEventListener('click',event=>closeMenus(event.target.closest('.header-actions details')));
 document.addEventListener('focusin',event=>closeMenus(event.target.closest('.header-actions details')));
 document.addEventListener('keydown',event=>{
   if(event.key!=='Escape'||tour.open)return;
   const menu=document.querySelector('.header-actions details[open]');
   if(menu){menu.open=false;menu.querySelector('summary').focus()}
 });
 function renderControls(){
   $('program-select').innerHTML=options(data.streams,data.activeProgram);
   const s=stream(),p=plan();$('program-current').textContent=s.programName;$('program-select').title=s.degreeType+' - '+s.programName;$('semester-select').innerHTML=s.semesters.length?s.semesters.map(sem=>`<option value="${sem.id}" ${sem.id===p.semester?'selected':''}>Year ${Math.ceil(sem.id/2)} · Semester ${sem.id}</option>`).join(''):'<option>No curriculum yet</option>';$('semester-select').disabled=!s.semesters.length;
   $('program-meta').textContent=`${s.university} · ${s.school} · Regulation ${s.regulation}`;$('program-status').className=`badge ${s.status==='active'?'success':''}`;$('program-status').textContent=s.status==='active'?'Active curriculum':'Coming soon';
   $('semester-pills').innerHTML=s.semesters.map(sem=>`<button data-semester="${sem.id}" class="${sem.id===p.semester?'active':''}" aria-pressed="${sem.id===p.semester}">S${sem.id}</button>`).join('');
   const guest=user.provider==='guest';
   const name=guest?'Guest':user.name;
   $('profile-avatar').textContent=guest?'G':name.trim().split(/\s+/).slice(0,2).map(word=>word[0]).join('').toUpperCase();
   $('profile-name').textContent=name;
 }
 function courses(){
   const s=semester();if(!s)return [];const p=plan();if(stream().id!=='cse-hons')return s.courses;
   if(s.id===7&&p.includeMinor){let c=p.extras.find(c=>c.code==='CSE 4191');if(!c){c={id:'extra-minor',code:'CSE 4191',name:'Mini Project (Minor Specialization)',type:'Lab',credits:8,internal:null,external:null};p.extras.push(c)}return [...s.courses,c]}
   if(s.id===8&&p.includeHonours){if(!p.extras.some(c=>c.code==='CSE 4293'))p.extras.push({id:'extra-project',code:'CSE 4293',name:'Project Work (B.Tech Honours)',type:'Lab',credits:20,internal:null,external:null},...[5,6,7].map((n,i)=>({id:`extra-hons-${i}`,code:`HON ${n}`,name:`B.Tech Honours Theory — Semester ${n}`,type:'Theory',credits:4,internal:null,external:null})));return [s.courses.find(c=>c.code==='CSE 4291'),...p.extras.filter(c=>c.code==='CSE 4293'||c.code.startsWith('HON '))].filter(Boolean)}
   return s.courses;
 }
 function stats(sem,override=true){const items=sem===semester()?courses():effectiveOtherCourses(sem);return P.stats({...sem,courses:items},plan().scale,override)}
 function effectiveOtherCourses(sem){if(stream().id!=='cse-hons')return sem.courses;const previous=plan().semester;plan().semester=sem.id;const result=courses();plan().semester=previous;return result}
 function metric(label,value,note){const numeric=Number(value),gpa=label.includes('GPA')&&Number.isFinite(numeric);return `<div class="metric" data-metric="${esc(label)}"><p class="metric-label">${label}</p><div class="metric-value">${value}${gpa?`<span class="metric-unit"> / ${P.maxGP(plan().scale)}</span>`:''}</div><small>${note}</small>${gpa?`<div class="metric-meter" aria-hidden="true"><i style="--progress:${Math.max(0,Math.min(100,numeric/(P.maxGP(plan().scale)||1)*100))}%"></i></div>`:''}</div>`}
 function scheme(){const p=plan();return `<div class="scheme-bar"><span class="muted">Theory exam display · Labs use weighted marks</span><div class="segments" role="group" aria-label="Evaluation scheme"><button data-scheme="100" class="${p.scheme==='100'?'active':''}" aria-pressed="${p.scheme==='100'}">End-Sem /100 → /50</button><button data-scheme="50" class="${p.scheme==='50'?'active':''}" aria-pressed="${p.scheme==='50'}">Internal 50 + End-Sem 50</button></div></div>`}
 function sourcePanel(){const src=sources[stream().id];if(!src)return '';return `<section class='glass panel'><h2>Curriculum source</h2><p>${esc(src.title)}</p><p class='muted'>${esc(src.note)}</p><p><a href='${src.url}' target='_blank' rel='noopener noreferrer'>Official programme page</a>${src.policy?` · <a href='${src.policy}' target='_blank' rel='noopener noreferrer'>Academic policy</a>`:''}</p>${src.courses.length?`<button data-action='source-import' class='secondary'>Review selected source courses</button>`:''}</section>`}
 function emptyView(){return sourcePanel()+ `<section class="glass empty-state"><div class="brand-mark">+</div><p class="eyebrow">${esc(stream().degreeType)} · CURRICULUM NEEDED</p><h2>${esc(stream().programName)}</h2><p>Needs course & credit data — Import PDF or add manually. Calculations start when you save a reviewed curriculum.</p><div class="inline-actions"><button data-action="import" class="primary">↑ Import curriculum from PDF</button><button data-action="manual" class="secondary">+ Add courses manually</button><button data-action="import-results" class="secondary">Upload document</button><button data-action="cleanup-open" class="secondary" disabled>Remove unscanned courses</button></div><p class="small">Program entries are templates. Verify the school, regulation and course credits before use.</p></section>`}
 let editingCourse=null;
 function openCourse(id=null){
  editingCourse=id;const c=courses().find(c=>c.id===id),f=$('course-form').elements;
  $('course-dialog-title').textContent=c?'Edit course':'Add course';$('course-error').textContent='';
  for(const [key,value] of Object.entries({code:c?.code||'',name:c?.name||'',credits:c?.credits??3,type:c?.type||'Theory',internalMax:c?P.internalMax(c):50,externalMinimum:c?.externalMinimum??0,externalStep:c?.externalStep??.5,officialGP:c?.officialGP??'',officialGrade:c?.officialGrade??'',officialTotal:c?.officialTotal??''}))f[key].value=value;
  f.excludeGPA.checked=!!c?.excludeGPA;f.officialGP.max=P.maxGP(plan().scale);
  $('course-dialog').querySelector('[data-action="remove-course"]').hidden=!c;
  $('course-dialog').showModal();f.code.focus();
 }
 function saveCourse(){
  const form=$('course-form');if(!form.reportValidity())return;const f=form.elements,sem=semester();if(!sem)return;
  const previous=clone(data),old=courses().find(c=>c.id===editingCourse),code=f.code.value.trim(),name=f.name.value.trim(),internalMax=Number(f.internalMax.value),externalMax=100-internalMax;
  if(!code||!name)throw Error('Enter a course code and name.');if(f.officialGrade.value.trim()&&f.officialGP.value===''&&!f.excludeGPA.checked)throw Error('Enter recorded grade points or exclude this grade from GPA.');
  if(courses().some(c=>c.id!==editingCourse&&c.code.toLowerCase()===code.toLowerCase()))throw Error('This course code already exists in this semester.');
  if(Number(f.externalMinimum.value)>externalMax)throw Error('The minimum cannot exceed the exam weight.');
  const scaled=(value,oldMax,newMax)=>value==null?null:oldMax?Number((value/oldMax*newMax).toFixed(6)):newMax===0?0:null;
  const next=store.normalizeCourse({id:old?.id||uid(),source:old?.source||'manual',ocrMatched:old?.ocrMatched||false,code,name,type:f.type.value,credits:Number(f.credits.value),internalMax,externalMinimum:Number(f.externalMinimum.value),externalStep:Number(f.externalStep.value),excludeGPA:f.excludeGPA.checked,officialGP:f.officialGP.value===''?null:Number(f.officialGP.value),officialGrade:f.officialGrade.value.trim(),officialTotal:f.officialTotal.value===''?null:Number(f.officialTotal.value),internal:old?scaled(old.internal,P.internalMax(old),internalMax):null,external:old?scaled(old.external,P.externalMax(old),externalMax):null},sem.courses.length,sem.id);
  const changesGPA=!old||old.credits!==next.credits||old.excludeGPA!==next.excludeGPA||old.officialGP!==next.officialGP||old.officialGrade!==next.officialGrade||old.officialTotal!==next.officialTotal||P.internalMax(old)!==next.internalMax||old.externalMinimum!==next.externalMinimum;if(old){Object.assign(old,next);if(changesGPA)delete plan().locks[old.id]}else{if(sem.courses.length>=150)throw Error('Semester course limit reached.');sem.courses.push(next)}
  if(changesGPA){sem.overrideSGPA=null;sem.completed=false;plan().rulesConfirmed=false}
  if(!save()){data=previous;return}$('course-dialog').close();render();toast('Course saved.','success');
 }
 function removeCourse(){
  const sem=semester(),c=courses().find(c=>c.id===editingCourse);if(!c)return;
  if(!sem.courses.includes(c))throw Error('Disable the optional track to remove this course.');
  if(!confirm('Remove '+c.name+' and its saved marks?'))return;
  const previous=clone(data);sem.courses=sem.courses.filter(row=>row.id!==c.id);delete plan().locks[c.id];sem.overrideSGPA=null;sem.completed=false;
  if(!save()){data=previous;return}$('course-dialog').close();render();
 }
 document.addEventListener('contextmenu',e=>{const row=e.target.closest('[data-course-row]');if(row&&!e.target.closest('input,button')){e.preventDefault();openCourse(row.dataset.courseRow)}});
 document.addEventListener('submit',e=>{if(e.target.id==='course-form'){e.preventDefault();try{saveCourse()}catch(error){$('course-error').textContent=error.message}}});
 function renderAnalytics(){if(stream().id==='ucl-cs-2027')return `<section class='glass panel'><h2>Classification analytics</h2><p>Degree classification analytics need a separate policy engine. Marks entry remains available.</p></section>`;
  const a=P.analytics(courses(),plan().scale,plan().targetSGPA),sem=semester(),target=plan().targetSGPA;
  return `<div class="kpis">${metric('Projected GPA',a.missing?'Pending':a.st.sgpa.toFixed(2),'Entered scores only')}${metric('Target GPA',target.toFixed(2),'Your goal for this semester')}${metric('Marks-based ceiling',a.ceiling.toFixed(2),'Assumes missing coursework is zero')}${metric('Missing results',a.missing,'Courses without complete scores')}</div>
  <section class="glass panel"><h2>Academic status</h2><p class="notice ${a.missing?'':a.gap<=0?'good':''}">${a.missing?'Add missing scores before judging your current standing.':a.gap<=0?'Target met in entered-mark scenario.':a.ceiling<target?'Target exceeds current marks-based ceiling.':`Gap of ${a.gap.toFixed(2)} GPA points. Use Goals to find a feasible grade combination.`}</p><p class="muted">Grade cutoffs and pass conditions must match your course rules. Recorded grade points are fixed. No prediction of final exam performance is implied.</p></section>
  <section class="glass panel"><h2>Course performance</h2><div class="analysis-list">${a.rows.map(r=>`<article class="analysis-row"><div><strong>${esc(r.course.name)}</strong><span class="course-code">${esc(r.course.code)} · ${r.course.credits} credits</span></div><div><span class="muted small">Marks /100</span><div class="progress-track"><div style="width:${P.marksKnown(r.course)?P.total(r.course):0}%"></div></div><strong>${P.marksKnown(r.course)?P.total(r.course).toFixed(1):'-'}</strong></div><div><span class="muted small">Grade / ceiling</span><strong>${r.known?esc(r.current.grade):'Pending'} / ${esc(r.ceiling.grade)}</strong></div><div><span class="muted small">Next grade gain</span><strong>${r.known&&r.next&&r.gain>0?`+${r.gain.toFixed(2)} GPA`:'—'}</strong><span class="course-code">${r.known&&r.next&&r.gain>0?`Approx. ${r.nextMarks.toFixed(2)} more weighted marks`:'No confirmed next step'}</span></div></article>`).join('')}</div></section>`;
 }
 function renderSemester(){
   const sem=semester(),p=plan(),items=courses(),st=stats(sem,true),dist={};items.forEach(c=>{if(!P.known(c)||c.excludeGPA)return;const g=P.courseGrade(c,plan().scale);dist[g.grade]=(dist[g.grade]||0)+c.credits});const max=Math.max(1,...Object.values(dist));
   return `<div class="kpis">${metric(sem.overrideSGPA!=null?'Recorded SGPA':'Projected SGPA',st.missing&&sem.overrideSGPA==null?'Pending':st.sgpa.toFixed(2),sem.overrideSGPA!=null?'Semester GPA entered or imported from results':'Conditional on entered marks')}${metric('Current CGPA',cgpaData().completedPending?'Pending':cgpaData().compCredits?(cgpaData().compPoints/cgpaData().compCredits).toFixed(2):'—','Completed semesters')}${metric('Projected CGPA',cgpaData().pending?'Pending':cgpaData().credits?(cgpaData().points/cgpaData().credits).toFixed(2):'—','Based on loaded courses')}${metric('Target gap',st.missing&&sem.overrideSGPA==null?'—':Math.max(0,p.targetSGPA-st.sgpa).toFixed(2),'Points to semester goal')}</div><details class="glass panel advanced-controls"><summary>Mark display &amp; advanced options</summary>${scheme()}${stream().id==='cse-hons'&&[7,8].includes(sem.id)?`<div class="track-line"><label class="check-line"><input type="checkbox" id="optional-track" ${sem.id===7?(p.includeMinor?'checked':''):(p.includeHonours?'checked':'')} /> ${sem.id===7?'Include Minor Specialization mini project (+8 credits)':'Use Honours project and theory track'}</label></div>`:''}</details><div class="glass panel inline-actions"><strong class="small">Quick fill internals</strong><label class="sr-only" for="bulk-theory">Theory internals</label><input id="bulk-theory" type="number" class="bulk-input" min="0" max="50" value="40" aria-label="Quick fill theory internal marks" /><button data-action="bulk-theory" class="secondary">Apply /50</button><label class="sr-only" for="bulk-lab">Lab internals</label><input id="bulk-lab" type="number" class="bulk-input" min="0" max="60" value="50" aria-label="Quick fill lab internal marks" /><button data-action="bulk-lab" class="secondary">Apply /60</button><button data-action="fill-a" class="quiet">Fill externals toward A</button></div><section class="glass panel table-card"><div class="section-heading course-toolbar"><h2>Marks & courses</h2><div class="inline-actions"><button data-action="import-results" class="primary">↑ Upload document</button><button data-action="cleanup-open" class="secondary" ${sem.hasScan?'':'disabled title="Import a results document first"'}>Remove unscanned courses</button><button data-action="add-course" class="secondary">+ Add course</button></div></div><div class="table-scroll" tabindex="0" role="region" aria-label="Course marks table; scroll horizontally on small screens"><table class="marks-table"><thead><tr><th>Course</th><th>Type</th><th>Cr</th><th>Internal</th><th>Exam marks</th><th>Total /100</th><th>Grade</th><th>Points</th><th>Actions</th></tr></thead><tbody>${[...items].sort((a,b)=>(a.type==='Lab')-(b.type==='Lab')).map(c=>`<tr data-course-row="${esc(c.id)}"><td data-label="Course" class="course-cell"><span class="course-title">${esc(c.name)}</span><span class="course-code">${esc(c.code)}${c.ocrMatched?' · Scanned':''}</span></td><td data-label="Type" class="${c.type==='Lab'?'lab':'theory'}">${c.type}</td><td data-label="Credits" class="num">${c.credits}${c.excludeGPA?' (excluded)':''}</td><td data-label="Internal">${markInput(c,'internal')}</td><td data-label="End-semester">${markInput(c,'external')}</td><td data-label="Total /100" class="num">${!P.marksKnown(c)?'-':P.total(c).toFixed(1)}</td><td data-label="Grade"><span class="grade">${c.excludeGPA?esc(c.officialGrade||'Excluded'):!P.known(c)?'Pending':esc(P.courseGrade(c,plan().scale).grade)}</span>${P.recorded(c)||c.officialGrade?'<span class="course-code">Recorded result</span>':''}</td><td data-label="Points" class="num">${P.known(c)?(P.courseGrade(c,plan().scale).gp*P.gpaCredits(c)).toFixed(1):'-'}</td><td data-label="Edit"><button class="secondary" data-edit-course="${esc(c.id)}">Edit</button></td></tr>`).join('')}</tbody></table></div></section><section class="glass panel"><h3>Semester grade distribution</h3><div class="distribution" role="img" aria-label="${esc(plan().scale.map(g=>`${g.grade}: ${dist[g.grade]||0} credits`).join(', '))}">${plan().scale.map(g=>`<div><span>${dist[g.grade]||0} cr</span><i style="height:${Math.max(2,80*(dist[g.grade]||0)/max)}px"></i><strong>${esc(g.grade)}</strong></div>`).join('')}</div></section><section class="glass panel notes"><label>Semester notes & deadlines<textarea id="semester-note" maxlength="2000" placeholder="Coursework deadlines, exam priorities, things to remember…">${esc(p.notes[sem.id]||'')}</textarea></label><span class="muted small">Saves as you type</span></section>`;
 }
 function markInput(c,field,solver=false){const max=P.markLimit(c,field,plan().scheme);const value=field==='external'?P.displayedExternal(c,plan().scheme):c[field];return `<div class="mark-group"><input type="number" step="any" min="0" max="${max}" value="${value??''}" data-mark="${field}" data-course="${esc(c.id)}" aria-label="${esc(c.name)} ${field==='internal'?'internal marks':'end-semester marks'}" /><span>/${max}</span>${solver?`<button data-reset-internal="${esc(c.id)}" class="quiet row-reset" title="Clear internal marks" aria-label="Reset ${esc(c.name)} internal marks">↺</button>`:''}</div>`}
 function renderSolver(){const sem=semester(),p=plan();if(stream().id==='ucl-cs-2027')return `<section class='glass panel'><h2>Classification rules not supported yet</h2><p>UCL computes degree classification using programme-specific weighted marks. The GPA solver is not an official equivalent. Use Marks to collect scores and consult the academic policy in Grading &amp; data.</p><button data-action='open-settings' class='secondary'>View academic policy</button></section>`;if(!p.rulesConfirmed||(stream().id==='nus-cs-2026'&&P.maxGP(p.scale)!==5))return `<section class='glass panel target-layout'><div><h2>Confirm your grading rules</h2><p>Before generating required marks, review the grade bands in Grading &amp; data and assessment rules per course in Marks. University policies vary; default bands are examples only.</p><button data-action='open-settings' class='primary'>Review grading rules</button></div><div class="target-control"><label>Target SGPA<input id="target-sgpa" type="number" min="0" max="${P.maxGP(p.scale)}" step="0.01" value="${p.targetSGPA}" /></label></div></section>`;const solution=P.solve(courses(),plan().scale,p.targetSGPA,p.locks,p);return `<section class="glass panel"><div class="target-layout"><div><p class="eyebrow">WORK BACKWARDS FROM YOUR GOAL</p><h2>Target SGPA Reverse Marks Solver</h2><p class="muted">Semester ${sem.id} · Edit internals here or in the calculator. Lock course grades to shape your target.</p></div><div class="target-control"><label>Target SGPA<input id="target-sgpa" type="number" min="0" max="${P.maxGP(plan().scale)}" step="0.01" value="${p.targetSGPA}" /></label><input id="target-sgpa-range" aria-label="Target SGPA slider" type="range" min="0" max="${P.maxGP(p.scale)}" step="0.05" value="${p.targetSGPA}" /></div></div><div class="notice ${solution.impossible?'error':'good'}" role="status">${solution.impossible?`${solution.missing?'Enter missing internal marks first.':solution.limited?'Too many combinations; narrow your constraints.':solution.lockConflict?'One or more locks cannot be satisfied.':'Target not achievable under current assumptions.'} Marks-based ceiling (check locks and missing data): <strong>${solution.maxSGPA.toFixed(2)} SGPA</strong>. Review highlighted rows, unlock grades or lower the target.`:`Target ${p.targetSGPA.toFixed(2)} · unlocked courses need ${solution.needed.toFixed(2)} average grade points. Suggested combination reaches <strong>${solution.achievedSGPA.toFixed(2)} SGPA</strong>.`}</div><p class="muted small">Results are conditional on your configured bands, exam minimums and mark increments. Nearby targets may share a plan because grades are discrete.</p>${scheme()}<div class="inline-actions" style="margin-top:15px"><label>Plan style<select id="solver-strategy"><option value="minimum" ${p.strategy==='minimum'?'selected':''}>Minimum normalized marks</option><option value="balanced" ${p.strategy==='balanced'?'selected':''}>Balanced requirements</option></select></label><label class="check-line"><input id="pass-all" type="checkbox" ${p.passAll?'checked':''}> Require passing grades</label><button data-action="solver-fill" class="primary" ${solution.impossible?'disabled':''}>Apply plan to projected marks</button><button data-action="unlock-all" class="secondary">Unlock all grades</button></div></section><section class="glass panel table-card"><div class="table-scroll" tabindex="0" role="region" aria-label="Solver course table; scroll horizontally on small screens"><table class="solver-table"><thead><tr><th>Course</th><th>Cr</th><th>Current internal marks</th><th>Grade lock</th><th>Target total</th><th>Required exam marks</th><th>Status</th></tr></thead><tbody>${solution.rows.map(r=>{const c=r.course,factor=r.max?P.markLimit(c,'external',p.scheme)/r.max:0;return `<tr class="${r.status}"><td data-label="Course" class="course-cell"><span class="course-title">${esc(c.name)}</span><span class="course-code">${esc(c.code)} · ${c.type}</span></td><td data-label="Credits" class="num">${c.credits}</td><td data-label="Internal">${markInput(c,'internal',true)}</td><td data-label="Grade lock"><select class="solver-lock" data-lock="${esc(c.id)}" aria-label="${esc(c.name)} locked grade"><option value="">Auto (${esc(r.assigned.grade)})</option>${plan().scale.map(g=>`<option value="${esc(g.grade)}" ${p.locks[c.id]===g.grade?'selected':''}>Lock ${esc(g.grade)} (${g.gp})</option>`).join('')}</select></td><td data-label="Target total" class="num">${r.assigned.min}</td><td data-label="Required exam marks" class="num">${['recorded','excluded','impossible'].includes(r.status)?'—':Number((r.required*factor).toFixed(4))}<span class="muted small"> /${r.max*factor}</span></td><td data-label="Status"><span class="badge ${r.status==='impossible'?'status-bad':'status-good'}">${r.status==='recorded'?'Official points':r.status==='excluded'?'Excluded':r.status==='impossible'?'Impossible · exceeds max':r.status==='secured'?'Already secured':'Achievable'}</span></td></tr>`}).join('')}</tbody></table></div></section>`}
 function cgpaData(){return P.cgpa(stream().semesters.map(sem=>({...sem,courses:sem===semester()?courses():effectiveOtherCourses(sem)})),plan().scale)}
 function trend(rows){const top=P.maxGP(plan().scale)||1,W=900,H=250,L=38,R=18,T=24,B=34,step=(W-L-R)/Math.max(1,rows.length),y=n=>T+(top-n)*(H-T-B)/top;const points=[];let out='';for(let n=0;n<=top+1e-9;n+=top/5)out+=`<line x1="${L}" x2="${W-R}" y1="${y(n)}" y2="${y(n)}" stroke="currentColor" opacity=".14" stroke-dasharray="4 4"/><text x="${L-8}" y="${y(n)+4}" fill="currentColor" font-size="10" text-anchor="end">${n}</text>`;rows.forEach((r,i)=>{const x=L+step*(i+.5),width=Math.min(35,step*.55);if(!r.pending)out+=`<rect x="${x-width/2}" y="${y(r.sgpa)}" width="${width}" height="${Math.max(1,y(0)-y(r.sgpa))}" rx="5" fill="var(--bright)" opacity="${r.sem.completed?.9:.45}"/><text x="${x}" y="${H-9}" text-anchor="middle" fill="currentColor" font-size="10">S${r.sem.id}</text><text x="${x}" y="${y(r.sgpa)-7}" text-anchor="middle" fill="currentColor" font-size="10">${r.sgpa.toFixed(2)}</text>`;if(!r.cumulativePending)points.push([x,y(r.cumulative)])});out+=`<polyline points="${points.map(p=>p.join(',')).join(' ')}" fill="none" stroke="var(--blue)" stroke-width="2.5"/>`;points.forEach(([x,y])=>out+=`<circle cx="${x}" cy="${y}" r="3.5" fill="var(--blue)" stroke="var(--solid)" stroke-width="1.5"/>`);return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Semester SGPA bars and cumulative projected CGPA line; values listed in the semester table">${out}</svg>`}
 function renderCGPA(){if(stream().id==='ucl-cs-2027')return `<section class='glass panel'><h2>Degree classification</h2><p>UCL classification is not a cumulative GPA. Official weighting and classification rules are not implemented.</p><button data-action='open-settings' class='secondary'>View academic policy</button></section>`;const c=cgpaData(),p=plan(),remaining=c.credits-c.compCredits,needed=remaining?(p.targetCGPA*c.credits-c.compPoints)/remaining:0;return `<div class="kpis">${metric('Current CGPA',c.completedPending?'Pending':c.compCredits?(c.compPoints/c.compCredits).toFixed(2):'—',c.compCredits?`${c.compCredits} completed credits`:'No completed semesters yet')}${metric('Projected final CGPA',c.pending?'Pending':c.credits?(c.points/c.credits).toFixed(2):'—',`${stream().semesters.length} loaded semesters · ${c.credits} credits`)}${metric('Remaining credits',remaining,'Based on loaded curriculum')}${metric('Completed semesters',stream().semesters.filter(s=>s.completed).length,'Mark semesters completed below')}</div><div class="progress-overview"><section class="glass panel"><div class="target-layout"><div><h2>Plan your final CGPA</h2><p class="muted">${c.completedPending?'Complete recorded results before calculating a final GPA goal.':remaining?needed>P.maxGP(p.scale)?'Your target is mathematically impossible with the completed results.':needed<=0?'Your target is already secured by completed credit points.':`Need ${needed.toFixed(2)} average SGPA over ${remaining} remaining credits.`:'All loaded semesters are completed. Add missing curriculum if needed.'}</p><p class="small muted">${stream().id==='cse-hons'?'Includes the full eight-semester CSE structure.':'Projection covers only imported semesters; it may not represent the entire degree.'}</p></div><div class="target-control"><label>Target final CGPA<input id="target-cgpa" type="number" min="0" max="${P.maxGP(p.scale)}" step="0.05" value="${p.targetCGPA}" /></label></div></div></section><section class="glass panel"><div class="section-heading"><h3>SGPA vs cumulative CGPA trend</h3><span class="muted small">Bars · Semester &nbsp; Line · Cumulative</span></div><div class="table-scroll" tabindex="0" role="region" aria-label="GPA trend chart; scroll horizontally on small screens">${trend(c.rows)}</div></section></div><section class="glass panel table-card"><div class="table-scroll" tabindex="0" role="region" aria-label="Semester organization table"><table class="cgpa-table"><thead><tr><th>Semester</th><th>Credits</th><th>Completed?</th><th>SGPA override</th><th>Result</th><th>Cumulative</th></tr></thead><tbody>${c.rows.map(r=>`<tr><td data-label="Semester" class="course-cell"><strong>${esc(r.sem.name)}</strong><span class="course-note">Year ${Math.ceil(r.sem.id/2)}</span></td><td data-label="Credits" class="num">${r.credits}</td><td data-label="Completed?"><label class="check-cell"><span class="sr-only">${esc(r.sem.name)} completed</span><input type="checkbox" data-completed="${r.sem.id}" ${r.sem.completed?'checked':''} /></label></td><td data-label="SGPA override"><input class="override-input" data-override="${r.sem.id}" aria-label="${esc(r.sem.name)} SGPA override" type="number" min="0" max="${P.maxGP(p.scale)}" step="0.01" value="${r.sem.overrideSGPA??''}" placeholder="Auto" /><span class="muted small"> Leave blank for calculated</span></td><td data-label="Result" class="num">${r.missing&&r.sem.overrideSGPA==null?'Pending':r.sgpa.toFixed(2)}</td><td data-label="Cumulative" class="num">${r.cumulativePending?'Pending':r.cumulative.toFixed(2)}</td></tr>`).join('')}</tbody></table></div></section>`}
 function renderSettings(){return sourcePanel()+ `<div class="settings-grid"><section class="glass panel"><div class="section-heading"><h2>Grading rules</h2><button data-action="reset-scale" class="quiet">Reset defaults</button></div><p class="muted">Applies only to this program. Defaults are illustrative. Verify grade bands, assessment weights, exam minimums and exclusions.</p><div class="table-scroll"><table><thead><tr><th>Grade</th><th>Minimum /100</th><th>Grade points</th></tr></thead><tbody>${plan().scale.map((g,i)=>`<tr><td><strong>${esc(g.grade)}</strong></td><td><input data-scale="${i}" data-field="min" aria-label="${esc(g.grade)} minimum percentage" type="number" min="0" max="100" step="0.5" value="${g.min}" /></td><td><input data-scale="${i}" data-field="gp" aria-label="${esc(g.grade)} grade points" type="number" min="0" max="10" step="0.5" value="${g.gp}" /></td></tr>`).join('')}</tbody></table></div><label class="check-line"><input id="rules-confirmed" type="checkbox" ${plan().rulesConfirmed?'checked':''}> I have checked the rules for this program and accept these assumptions.</label><details><summary>Customize grade labels and number of bands</summary><label>One band per line: label, cutoff, points<textarea id="custom-scale" rows="8">${esc(plan().scale.map(g=>[g.grade,g.min,g.gp].join(',')).join('\n'))}</textarea></label><button data-action="save-custom-scale" class="secondary">Apply grading bands</button></details></section><section class="glass panel"><h2>Your data, your browser.</h2><p class="muted">${esc(user.name)} · ${user.provider==='firebase'?'Connected authentication':'Local demo / guest profile'}. Marks and imported curricula stay on this browser. Export a backup before switching devices or domains.</p><div class="data-actions"><button data-action="export" class="primary">↓ Export my profile backup</button><label class="button secondary file-button">↑ Import profile / curriculum JSON<input id="backup-file" type="file" accept=".json,application/json" /></label><button data-action="export-curriculum" class="secondary">Export current curriculum JSON</button><button data-action="import" class="secondary">Import curriculum from PDF</button><button data-action="edit-curriculum" class="secondary">Edit current courses manually</button><button data-action="reset-program" class="quiet">Reset this program’s marks & targets</button></div><div class="notice">${user.provider==='firebase'?'Authentication uses Firebase; browser data is not cloud synced.':'Local demo accounts are not production authentication or a security boundary. Use a throwaway password; anyone with browser access can inspect stored plans.'}</div></section></div>`}
 function render(){if(!data||!user)return;const previous=metricSnapshot(),nextKey=[tab,data.activeProgram,plan().semester].join('/'),changed=nextKey!==viewKey;renderControls();document.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===tab);b.setAttribute('aria-current',b.dataset.tab===tab?'page':'false')});$('view').innerHTML=viewHTML();viewKey=nextKey;if(changed){animateElement($('view').querySelector('.view-head'),[{transform:'translateY(6px)',clipPath:'inset(0 0 15% 0)'},{transform:'translateY(0)',clipPath:'inset(0 0 0 0)'}],{duration:220,easing:'cubic-bezier(.2,.8,.2,1)'});for(const bar of $('view').querySelectorAll('.distribution i,.chart rect'))animateElement(bar,[{transform:'scaleY(.18)'},{transform:'scaleY(1)'}],{duration:320,easing:'ease-out'})}else confirmMetricChanges(previous)}
 function viewHTML(){const headings={semester:'Marks & courses',solver:'Target SGPA solver',cgpa:'Degree progress',analytics:'Academic analytics',settings:'Grading & data'};const heading=`<header class="view-head"><div><h1>${headings[tab]}</h1></div>${tab!=='settings'&&semester()?`<span class="view-context">Semester ${semester().id}</span>`:''}</header>`;return heading+(tab==='settings'?renderSettings():!semester()?emptyView():(tab!=='solver'&&!plan().rulesConfirmed?`<div class='notice'>Illustrative grading rules — results are not verified for your university. <button class='quiet' data-action='open-settings'>Review rules</button></div>`:'')+(tab==='semester'?renderSemester():tab==='solver'?renderSolver():tab==='analytics'?renderAnalytics():renderCGPA()))}
 function renderKeepFocus(input){
   // Preserve the connected number input and its native caret while updating dependent results.
   // Number inputs do not expose selectionStart/setSelectionRange; replacing them reverses typing.
   const previous=metricSnapshot(),template=document.createElement('template');template.innerHTML=viewHTML();
   function patch(container,fresh){
     const nodes=[...fresh.childNodes];
     nodes.forEach((next,i)=>{
       const old=container.childNodes[i];
       if(old&&(old===input||old.contains?.(input))&&old.nodeName===next.nodeName){
         if(old!==input){
           for(const attr of [...old.attributes])if(!next.hasAttribute(attr.name))old.removeAttribute(attr.name);
           for(const attr of [...next.attributes])old.setAttribute(attr.name,attr.value);
           patch(old,next);
         }
       }else if(old)old.replaceWith(next);else container.append(next);
     });
     while(container.childNodes.length>nodes.length)container.lastChild.remove();
   }
   patch($('view'),template.content);confirmMetricChanges(previous);
 }
 const date=()=>new Date().toISOString().slice(0,10);

 let resultRows=[],resultController=null,resultGeneration=0,resultContext=null;
 function otherResultCourses(){return stream().semesters.filter(s=>s.id!==resultContext?.semester).flatMap(s=>s.courses.map(c=>({...c,semester:s.id})));}
 function resultCourses(){const sem=stream().semesters.find(s=>s.id===resultContext?.semester);return sem?(sem===semester()?courses():effectiveOtherCourses(sem)):[];}
 function openResults(){
  const sem=semester();
  resultContext={program:stream().id,semester:sem?.id||plan().semester||1,fromDocument:false};resultRows=[];
  $('results-context').textContent=stream().programName+' | Semester '+resultContext.semester;$('results-term-label').hidden=false;$('results-term').value=resultContext.semester;$('results-force-ocr').checked=false;$('results-progress').hidden=true;
  $('results-dialog').querySelector('details').open=false;$('results-file').value='';$('results-text').value='';$('results-gpa').value='';$('results-gpa').max=P.maxGP(plan().scale);
  $('results-completed').checked=!!sem?.completed;$('results-confirm').checked=false;$('results-error').textContent='';
  $('results-feedback').textContent='Choose a PDF, scan or image. Scanned pages use OCR automatically; add or match any missing courses before saving.';
  renderResults();$('results-dialog').showModal();
 }
 function normalizeSourceMarks(row,weight){if(weight==null||weight===''||!Number.isFinite(Number(weight)))return;const convert=(value,max,target)=>Number((value/max*target).toFixed(6));if(row.sourceInternalMax>0&&row.sourceInternalValue!=null)row.internal=convert(row.sourceInternalValue,row.sourceInternalMax,Number(weight));if(row.sourceExternalMax>0&&row.sourceExternalValue!=null)row.external=convert(row.sourceExternalValue,row.sourceExternalMax,100-Number(weight));}
 function resultsCount(){$('results-count').textContent=resultRows.filter(r=>r.selected).length+' selected / '+resultRows.length+' detected';}
 function renderResults(){
  const items=resultCourses();
  $('results-body').innerHTML=resultRows.length?resultRows.map((r,i)=>{
   const c=items.find(c=>c.id===r.courseId),newWeight=r.newInternalMax===''||r.newInternalMax==null?null:Number(r.newInternalMax),im=r.create?newWeight:r.move?r.moveCandidate.internalMax:c?P.internalMax(c):null,em=im==null?null:100-im;
   const inp=(field,label,max)=>`<label>${esc(label)}<input type="number" min="0" max="${max??100}" step="any" data-result="${i}" data-field="${field}" aria-label="Row ${i+1} ${esc(label)}" value="${esc(r[field]??'')}" placeholder="Not supplied"></label>`;
   const str=(field,label,limit,wide='')=>`<label class="${wide}">${label}<input data-result="${i}" data-field="${field}" aria-label="Row ${i+1} ${label}" maxlength="${limit}" value="${esc(r[field]??'')}" placeholder="Required for new course"></label>`;
   const newFields=r.create?`<div class="result-course-fields">${str('newCode','Course code',40)}<label>Course type<select data-result="${i}" data-field="newType"><option value="Theory" ${r.newType!=='Lab'?'selected':''}>Theory</option><option value="Lab" ${r.newType==='Lab'?'selected':''}>Lab / practical</option></select></label>${str('newName','Course name',240,'wide')}${inp('newCredits','Credits',40)}${inp('newInternalMax','Coursework weight /100',100)}</div><p class="muted small">Confirm the credits and coursework weight; exam weight is the remainder. Additional exam rules can be edited from Marks after import.</p>`:'';
   return `<article class="result-card ${!c&&!r.create?'unmatched':''}" data-result-card="${i}"><div class="result-card-top"><div><h4>${esc(c?.name||r.newName||r.code||'Unmatched result')}</h4><span class="course-code">${esc(c?.code||r.code||'No course code detected')} ${r.create?' | New course':r.move?' | Move from semester '+r.moveCandidate.semester:c?' | Matched':' | Needs review'}</span></div><button class="quiet" data-remove-result="${i}" aria-label="Remove row ${i+1}">Remove</button></div><label class="check-line"><input type="checkbox" data-result="${i}" data-field="selected" aria-label="Import row ${i+1}" ${r.selected?'checked':''}> Include this result</label><div class="result-match"><label>Match existing course<select data-result="${i}" data-field="courseId" aria-label="Row ${i+1} course" ${r.create||r.move?'disabled':''}><option value="">Select course</option>${items.map(c=>`<option value="${esc(c.id)}" ${c.id===r.courseId?'selected':''}>${esc(c.code+' '+c.name)}</option>`).join('')}</select></label><button class="secondary" data-create-result="${i}">${r.create?'Match existing instead':'+ Add as new course'}</button></div>${r.moveCandidate&&!c&&!r.create?`<div class='notice'><p class='small'>This subject already exists in semester ${r.moveCandidate.semester}. Move it to avoid duplicate credits.</p><button class='secondary' data-move-result='${i}'>${r.move?'Undo move':'Move from semester '+r.moveCandidate.semester}</button></div>`:''}${newFields}<div class="result-fields">${inp('internal','Internal'+(im==null?'':' /'+im),im)}${inp('external','Weighted exam'+(em==null?'':' /'+em),em)}${inp('total','Total /100',100)}<label>Grade<input data-result="${i}" data-field="grade" aria-label="Row ${i+1} grade" maxlength="16" value="${esc(r.grade)}" placeholder="Not supplied"></label>${inp('gp','Grade points',P.maxGP(plan().scale))}<label class="check-line"><input type="checkbox" data-result="${i}" data-field="exclude" aria-label="Row ${i+1} exclude from GPA" ${r.exclude?'checked':''}> Exclude GPA</label></div><p class="result-warning muted">${esc(r.create?'New course will be added on confirmation.':r.move?'Existing course and its saved marks will move on confirmation.':r.warning||'Verify scores against source.')}${r.sourceInternalMax!=null&&!c?' | Source internal /'+esc(r.sourceInternalMax):''}${r.sourceExternalMax!=null&&!c?' | Source exam /'+esc(r.sourceExternalMax):''}</p></article>`;
  }).join(''):'<p class="muted">No results staged yet. Choose a file or add a course result manually.</p>';
  resultsCount();
 }
 function setResultPreview(lines){
  const parsed=parseResults(lines,resultCourses(),plan().scale,resultContext.semester,{otherCourses:otherResultCourses()});resultRows=parsed.rows;
  $('results-gpa').value=parsed.gpa??'';$('results-confirm').checked=false;
  $('results-feedback').textContent=parsed.rows.length+' rows detected. '+parsed.warnings.join(' ');
  renderResults();
 }
 async function readResultsPDF(file){
  if(!file)return;resultController?.abort();const generation=++resultGeneration,controller=new AbortController();resultController=controller;
  $('results-error').textContent='';$('results-feedback').textContent='Reading PDF locally...';$('results-confirm').checked=false;
  $('results-progress').hidden=false;$('results-progress-bar').value=0;
  try{const result=await SemStackPDF.extractResults(file,{signal:controller.signal,forceOCR:$('results-force-ocr').checked,onProgress:(page,total,status,progress)=>{if(generation!==resultGeneration)return;$('results-feedback').textContent=(status?'OCR: '+status:'Reading page')+' '+page+' of '+total;$('results-progress-bar').value=status?((page-1+(progress||0))/total)*100:page/total*100}});if(generation!==resultGeneration)return;$('results-text').value=result.lines.join('\n');setResultPreview(result.lines);resultContext.fromDocument=true;for(const row of resultRows)row.fromDocument=true;if(result.ocrPages)$('results-feedback').textContent+=' OCR attempted on '+result.ocrPages+' page(s); verify extracted text closely.';if(result.ocrWarnings?.length)$('results-feedback').textContent+=' '+result.ocrWarnings.join(' ')}
  catch(e){if(generation===resultGeneration)$('results-error').textContent=e.name==='AbortError'?'Extraction cancelled.':e.message+' Paste OCR text or add results manually.'}
  finally{if(generation===resultGeneration){resultController=null;$('results-file').value='';$('results-progress').hidden=true}}
 }
 function closeResults(){++resultGeneration;resultController?.abort();resultController=null;resultContext=null;resultRows=[];$('results-body').innerHTML='';$('results-text').value='';$('results-file').value='';$('results-gpa').value='';$('results-dialog').close()}
 function saveResults(){
  if(resultController)throw Error('Wait for extraction to finish or cancel.');
  if(!$('results-confirm').checked)throw Error('Review the rows and check the confirmation box.');
  if(!resultContext||resultContext.program!==stream().id)throw Error('Program changed. Reopen the importer.');
  const id=resultContext.semester,items=resultCourses(),result=prepareResults(resultRows,items,plan().scale,{gpa:$('results-gpa').value,completed:$('results-completed').checked,otherCourses:otherResultCourses()});
  let sem=stream().semesters.find(s=>s.id===id);if((sem?.courses.length||0)+result.created.length+result.moves.length>150)throw Error('Semester course limit reached.');if(!sem&&stream().semesters.length>=30)throw Error('Program semester limit reached.');if(!sem&&!result.created.length&&!result.moves.length)throw Error('Add at least one course for this new semester.');
  const previous=clone(data),created=result.created.map((c,i)=>store.normalizeCourse(c,(sem?.courses.length||0)+i,id));
  if(!sem){sem={id,name:'Semester '+id,completed:false,overrideSGPA:null,courses:[]};stream().semesters.push(sem);stream().semesters.sort((a,b)=>a.id-b.id)}
  const moved=[];for(const move of result.moves){const source=stream().semesters.find(x=>x.id===move.from),index=source.courses.findIndex(c=>c.id===move.id);moved.push(source.courses.splice(index,1)[0]);}sem.courses.push(...created,...moved);stream().status='active';plan().semester=id;if(created.length||moved.length)plan().rulesConfirmed=false;
  const selectedRows=resultRows.filter(r=>r.selected),hasDocumentRows=resultContext.fromDocument&&selectedRows.some(r=>r.fromDocument);if(hasDocumentRows){sem.hasScan=true;for(const c of sem.courses)c.ocrMatched=false}for(const [index,entry] of result.entries.entries()){const c=[...items,...created,...moved].find(c=>c.id===entry.id);Object.assign(c,entry.patch);if(hasDocumentRows&&selectedRows[index]?.fromDocument){c.ocrMatched=true;c.source='ocr'}if(P.recorded(c))delete plan().locks[c.id]}
  if(result.override!=null)sem.overrideSGPA=result.override;
  if(result.completed)sem.completed=true;
  if(!save()){data=previous;throw Error('Results could not be saved. No changes applied.')}
  closeResults();tab='semester';render();toast(result.entries.length+' course entries applied.'+(result.created.length?' '+result.created.length+' new courses added.':'')+(result.moves.length?' '+result.moves.length+' courses moved.':''),'success');
 }

 function openImporter({manual=false,create=false,edit=false}={}){
   staging=edit?stream().semesters.flatMap(s=>s.courses.map(c=>({semester:s.id,code:c.code,name:c.name,type:c.type,credits:c.credits,warning:''}))):[];
   $('import-target').innerHTML=options(data.streams,data.activeProgram)+'<option value="__new">+ Create a new program</option>';$('import-target').value=create?'__new':data.activeProgram;
   $('import-regulation').value=create?'':stream().regulation;$('new-program-fields').hidden=!create;for(const id of ['new-program-name','new-program-university','new-program-school','new-program-degree','source-text','pdf-file'])$(id).value='';$('import-feedback').className='notice';$('import-feedback').textContent='Your file is processed in this browser. Review extracted rows before saving.';$('stage-error').textContent='';$('replace-confirm').checked=false;$('pdf-progress').hidden=true;renderStage();$('import-dialog').showModal();if(manual){addStageRow();$('stage-body').querySelector('input')?.focus()}
 }
 function renderStage(){
   $('stage-count').textContent=`${staging.length} course${staging.length===1?'':'s'} · ${new Set(staging.map(r=>r.semester)).size} semesters`;
   $('stage-body').innerHTML=staging.map((r,i)=>`<tr><td><input class="stage-sem" data-stage="${i}" data-field="semester" aria-label="Row ${i+1} semester" type="number" min="1" max="30" value="${esc(r.semester)}" /></td><td><input class="stage-code" data-stage="${i}" data-field="code" aria-label="Row ${i+1} course code" maxlength="40" value="${esc(r.code)}" /></td><td><input class="stage-name" data-stage="${i}" data-field="name" aria-label="Row ${i+1} course name" maxlength="240" value="${esc(r.name)}" /></td><td><input class="stage-credits" data-stage="${i}" data-field="credits" aria-label="Row ${i+1} credits" type="number" min="0" max="40" step="0.5" value="${esc(r.credits)}" /></td><td><select data-stage="${i}" data-field="type" aria-label="Row ${i+1} course type"><option ${r.type==='Theory'?'selected':''}>Theory</option><option ${r.type==='Lab'?'selected':''}>Lab</option></select></td><td class="stage-warning">${esc(r.warning||'Review row')}</td><td><button data-remove-stage="${i}" class="quiet" aria-label="Remove row ${i+1}">×</button></td></tr>`).join('');
 }
 function addStageRow(){staging.push({semester:staging.at(-1)?.semester||plan().semester||1,code:'',name:'',credits:'',type:'Theory',warning:'Manual entry'});renderStage()}
 function stagedStream(){
   if(!staging.length)throw Error('Add at least one course before saving.');if(staging.length>1000)throw Error('Import no more than 1,000 courses at a time.');
   const target=$('import-target').value,newProgram=target==='__new',old=data.streams.find(s=>s.id===target);const metadata=newProgram?{id:'custom-'+uid(),programName:$('new-program-name').value.trim(),university:$('new-program-university').value.trim()||'Custom',school:$('new-program-school').value.trim(),degreeType:$('new-program-degree').value.trim()}:old;
   if(!metadata?.programName||!metadata.school||!metadata.degreeType)throw Error('Enter the program name, school and degree type.');
   const groups=new Map(),seen=new Set();for(let i=0;i<staging.length;i++){const row=staging[i],sem=Number(row.semester);if(!Number.isInteger(sem)||sem<1||sem>30)throw Error(`Row ${i+1}: semester must be 1–30.`);if(row.credits===''||!Number.isFinite(Number(row.credits))||Number(row.credits)<0||Number(row.credits)>40)throw Error(`Row ${i+1}: confirm credits (0–40).`);if(!row.code.trim()||!row.name.trim())throw Error(`Row ${i+1}: enter the course code and name.`);const key=sem+'|'+row.code.trim().toUpperCase();if(seen.has(key))throw Error(`Row ${i+1}: duplicate course code in semester ${sem}.`);seen.add(key);if(!groups.has(sem))groups.set(sem,[]);groups.get(sem).push({...row,internal:null,external:null})}
   for(const [id,items]of groups)if(!items.some(c=>Number(c.credits)>0))throw Error(`Semester ${id} needs at least one course with positive credits.`);
   return normalizeStream({...metadata,regulation:$('import-regulation').value.trim()||'To be confirmed',status:'active',semesters:[...groups].map(([id,courses])=>({id,completed:false,overrideSGPA:null,courses}))});
 }
 async function readPDF(file){if(!file)return;extractController?.abort();const generation=++importGeneration;const controller=new AbortController();extractController=controller;$('pdf-progress').hidden=false;$('pdf-progress-bar').value=0;$('pdf-progress-text').textContent='Loading PDF.js…';$('import-feedback').className='notice';$('import-feedback').textContent='Extracting in your browser. You can cancel at any time.';
   try{const result=await SemStackPDF.extract(file,{signal:controller.signal,onProgress:(page,total)=>{if(generation!==importGeneration)return;$('pdf-progress-bar').value=page/total*100;$('pdf-progress-text').textContent=`Reading page ${page} of ${total}`}});if(generation!==importGeneration||controller.signal.aborted)return;
     staging=result.rows;$('source-text').value=result.lines.join('\n');renderStage();$('replace-confirm').checked=false;$('import-feedback').textContent=result.warnings.length?result.warnings.join(' '):`Extracted ${staging.length} courses. Review every row, then confirm to save.`;$('import-feedback').className='notice';
   }catch(e){if(generation===importGeneration){$('import-feedback').className='notice error';$('import-feedback').textContent=e.name==='AbortError'?'Extraction cancelled. Existing staged rows are unchanged; choose another PDF or add manually.':`Could not extract PDF: ${e.message}`}}
   finally{if(generation===importGeneration){$('pdf-progress').hidden=true;extractController=null}$('pdf-file').value=''}
 }
 function closeImporter(){++importGeneration;extractController?.abort();extractController=null;$('pdf-progress').hidden=true;$('import-dialog').close()}
 async function importBackup(file){try{const imported=await store.importJSON(file);
   if(imported.kind==='curriculum'){
     const s=imported.stream;openImporter();const old=data.streams.find(p=>p.id===s.id);$('import-target').value=old?s.id:'__new';$('new-program-fields').hidden=!!old;$('new-program-name').value=s.programName;$('new-program-school').value=s.school;$('new-program-university').value=s.university||'';$('new-program-degree').value=s.degreeType;$('import-regulation').value=s.regulation;staging=s.semesters.flatMap(sem=>sem.courses.map(c=>({...c,semester:sem.id,warning:'Review JSON import'})));renderStage();return;
   }
   const next=imported.data;if(!confirm('Replace this profile’s plans with the selected backup? Other profiles will not change.'))return;const previous=data;data=next;if(!save()){data=previous;return}applyTheme();render();toast('Profile backup restored.','success');
 }catch(e){toast(`Import failed: ${e.message}`,'error')}finally{if($('backup-file'))$('backup-file').value=''}}
 function authError(error){const known={'auth/invalid-credential':'Email or password is incorrect.','auth/popup-closed-by-user':'Google sign-in was cancelled. Try again or continue as Guest.','auth/popup-blocked':'Allow the sign-in popup, then try again.','auth/unauthorized-domain':'This domain is not authorized in Firebase. Configure the domain or use Guest.','auth/network-request-failed':'Could not reach authentication. Check your connection or continue as Guest.'};$('auth-error').textContent=known[error.code]||error.message;if($('auth-recovery')&&error.message.includes('saved data is unreadable'))$('auth-recovery').hidden=false}
 async function authenticate(kind,form){const buttons=$('auth-screen').querySelectorAll('button');buttons.forEach(b=>b.disabled=true);const remember=true;
   try{let signedIn;if(kind==='credentials'){const f=new FormData(form);signedIn=await A.credentials({identity:f.get('identity')||'',password:f.get('password')||'',name:f.get('name')||'',signup:authTab==='signup',remember})}else signedIn=await(kind==='google'?A.google(remember):A.guest(remember));await enter(signedIn);if(kind==='google'&&signedIn.provider==='guest')toast('Google is not configured. You’re continuing as Guest.');}
   catch(e){authError(e)}finally{buttons.forEach(b=>b.disabled=false)}
 }
 document.addEventListener('submit',e=>{if(e.target.id==='auth-form'){e.preventDefault();void authenticate('credentials',e.target)}});
 document.addEventListener('click',async e=>{
   const button=e.target.closest('button');if(!button||button.disabled)return;
   try{
   if(button.dataset.authTab){authTab=button.dataset.authTab;renderAuth();return}
   const action=button.dataset.action;
   if(action==='show-password'){const input=$('auth-password'),visible=input.type==='password';input.type=visible?'text':'password';button.textContent=visible?'Hide':'Show';button.setAttribute('aria-label',visible?'Hide password':'Show password');return}
   if(action==='download-recovery'&&user){downloadText(store.readRawProfile(user.id)||'','semstack-unreadable-save.json');return}
   if(action==='google'||action==='guest'){await authenticate(action);return}
   if(!user||!data)return;
   if(button.dataset.editCourse){openCourse(button.dataset.editCourse);return}
   if(button.dataset.palette||button.dataset.modeChoice){
     if(button.dataset.palette)data.theme=button.dataset.palette;
     else data.darkMode=button.dataset.modeChoice==='dark';
     applyTheme();
     save();
     return;
   }
   if(button.closest('.profile-menu'))closeMenus();
   if(button.dataset.tab){tab=button.dataset.tab;render();return}
   if(button.dataset.semester){plan().semester=Number(button.dataset.semester);save();render();return}
   if(button.dataset.scheme){plan().scheme=button.dataset.scheme;save();render();return}
   if(button.dataset.moveResult!==undefined){const row=resultRows[Number(button.dataset.moveResult)];row.move=!row.move;if(row.move){row.create=false;row.courseId='';row.selected=true;normalizeSourceMarks(row,row.moveCandidate.internalMax)}renderResults();$('results-confirm').checked=false;return}if(button.dataset.createResult!==undefined){const r=resultRows[Number(button.dataset.createResult)];r.create=!r.create;if(r.create){r.move=false;r.selected=true;r.courseId='';r.newCode=r.newCode||r.code||'';r.newName=r.newName||'';r.newType=r.newType||'Theory';r.newCredits=r.newCredits??'';r.newInternalMax=r.newInternalMax??'';}renderResults();$('results-confirm').checked=false;return}if(button.dataset.removeResult!==undefined){resultRows.splice(Number(button.dataset.removeResult),1);renderResults();$('results-confirm').checked=false;return}if(button.dataset.resetInternal){const c=courses().find(c=>c.id===button.dataset.resetInternal);if(c)c.internal=null;semester().overrideSGPA=null;save();render();return}
   if(button.dataset.removeStage!==undefined){staging.splice(Number(button.dataset.removeStage),1);renderStage();$('replace-confirm').checked=false;return}
   switch(action){
   case 'import-results':openResults();break;
   case 'close-results':closeResults();break;
   case 'cleanup-open':{const missing=semester().courses.filter(c=>!c.ocrMatched);if(!semester().hasScan||!missing.length){toast('No unscanned courses to remove.');break}$('cleanup-title').textContent='Remove '+missing.length+' unscanned course'+(missing.length===1?'':'s')+'?';$('cleanup-list').innerHTML=missing.map(c=>'<li>'+esc(c.code+' · '+c.name)+'</li>').join('');$('cleanup-dialog').showModal();break}
   case 'cleanup-cancel':$('cleanup-dialog').close();break;
   case 'cleanup-confirm':{const sem=semester(),removed=sem.courses.map((c,i)=>({c:clone(c),i,lock:plan().locks[c.id]})).filter(x=>!x.c.ocrMatched),program=data.activeProgram,term=sem.id,oldOverride=sem.overrideSGPA,oldCompleted=sem.completed;if(!removed.length){$('cleanup-dialog').close();break}const previous=clone(data);sem.courses=sem.courses.filter(c=>c.ocrMatched);for(const x of removed)delete plan().locks[x.c.id];sem.overrideSGPA=null;sem.completed=false;if(!save()){data=previous;break}$('cleanup-dialog').close();render();const el=document.createElement('div');el.className='toast success';el.append(document.createTextNode(removed.length+' courses removed. '));const undo=document.createElement('button');undo.className='quiet';undo.textContent='Undo';undo.addEventListener('click',()=>{const target=data.streams.find(s=>s.id===program)?.semesters.find(s=>s.id===term);if(!target)return;for(const x of removed){if(!target.courses.some(c=>c.id===x.c.id))target.courses.splice(Math.min(x.i,target.courses.length),0,x.c);if(x.lock)data.plans[program].locks[x.c.id]=x.lock}target.overrideSGPA=oldOverride;target.completed=oldCompleted;if(save()){el.remove();render();toast('Courses restored.','success')}});el.append(undo);$('toasts').append(el);setTimeout(()=>el.remove(),5000);break}
   case 'tour':openTour();break;
   case 'tour-skip':finishTour();break;
   case 'tour-back':if(tourStep>0){tourStep--;renderTour()}break;
   case 'tour-next':if(tourStep<tourSteps.length-1){tourStep++;renderTour()}else finishTour();break;
   case 'cancel-results-ocr':resultController?.abort();break;
   case 'add-result-row':if(resultRows.length>=300)throw Error('Preview limited to 300 rows.');resultRows.push({courseId:'',selected:true,internal:null,external:null,total:null,grade:'',gp:null,exclude:false,create:!resultCourses().length,newCode:'',newName:'',newCredits:'',newType:'Theory',newInternalMax:'',warning:'Match course or add a new one'});renderResults();$('results-confirm').checked=false;break;
   case 'parse-results':resultContext.fromDocument=false;setResultPreview($('results-text').value.split(/\r?\n/));break;
   case 'save-results':saveResults();break;
   case 'open-settings':tab='settings';render();break;
   case 'source-import':{const src=sources[stream().id];if(!src)break;openImporter();staging=src.courses.map(c=>({...c,credits:c.credits??'',semester:plan().semester||1,type:'Theory',warning:'Confirm semester, credits and weights'}));renderStage();$('import-feedback').textContent='Source sample only. Assign each course to your actual term; confirm credits and assessment weights before using marks.';break}
   case 'add-course':openCourse();break;
   case 'save-course':saveCourse();break;
   case 'close-course':$('course-dialog').close();break;
   case 'remove-course':removeCourse();break;
   case 'save-custom-scale':{plan().rulesConfirmed=false;const next=$('custom-scale').value.trim().split(/\r?\n/).map(line=>{const [grade,min,gp]=line.split(',').map(x=>x.trim());return {grade,min:Number(min),gp:Number(gp)}});checkScale(next);plan().scale=next.sort((a,b)=>b.min-a.min);plan().targetSGPA=Math.min(plan().targetSGPA,P.maxGP(next));plan().targetCGPA=Math.min(plan().targetCGPA,P.maxGP(next));plan().locks={};save();render();break}
   case 'switch-profile':
   case 'logout':
     await A.logout();
     user=null;
     data=null;
     $('view').innerHTML='';
     $('app').hidden=true;
     applyTheme();
     renderAuth();
     if(action==='switch-profile')$('auth-form').elements.identity.focus();
     break;
   case 'import':openImporter();break;case 'manual':openImporter({manual:true});break;case 'new-program':openImporter({manual:true,create:true});break;case 'edit-curriculum':openImporter({edit:true});break;case 'close-import':closeImporter();break;
   case 'cancel-pdf':extractController?.abort();break;
   case 'add-stage-row':addStageRow();$('replace-confirm').checked=false;break;
   case 'parse-text':{const result=SemStackPDF.parseLines($('source-text').value.split(/\r?\n/));staging=result.rows;renderStage();$('replace-confirm').checked=false;$('import-feedback').className='notice';$('import-feedback').textContent=result.warnings.join(' ')||`Parsed ${staging.length} courses. Review all rows before saving.`;break}
   case 'save-stage':{if(extractController)throw Error('Wait for PDF extraction to finish or cancel it before saving.');if(!$('replace-confirm').checked)throw Error('Review the staging table and check the confirmation box before saving.');const s=stagedStream(),previous=clone(data),index=data.streams.findIndex(p=>p.id===s.id);if(index<0)data.streams.push(s);else data.streams[index]=s;data.plans[s.id]=defaults(s);data.activeProgram=s.id;if(!save()){data=previous;return}closeImporter();tab='semester';render();toast(`${s.degreeType} ${s.programName} activated. Ready to enter marks.`,'success');break}
   case 'export-stage':{const s=stagedStream();download(curriculumJSON(s),`semstack-curriculum-${s.id}.json`);break}
   case 'export-curriculum':download(curriculumJSON(stream()),`semstack-curriculum-${stream().id}.json`);break;
   case 'export':download(data,`semstack-backup-${date()}.json`);toast('Your profile backup was exported.','success');break;
   case 'bulk-theory':case 'bulk-lab':{const lab=action==='bulk-lab',value=P.clamp($(lab?'bulk-lab':'bulk-theory').value,0,lab?60:50);courses().filter(c=>(c.type==='Lab')===lab&&!P.recorded(c)).forEach(c=>c.internal=P.clamp(value,0,P.internalMax(c)));semester().overrideSGPA=null;if(save()){render();toast('Internal marks updated.','success')}break}
   case 'fill-a':{const g=plan().scale.find(g=>g.grade==='A');if(!g)throw Error('No grade A in this scale.');courses().filter(c=>!P.recorded(c)&&!c.excludeGPA).forEach(c=>c.external=P.clamp(g.min-c.internal,0,P.externalMax(c)));semester().overrideSGPA=null;save();render();toast('End-semester marks filled toward grade A; capped at each course maximum.');break}
   case 'solver-fill':{const result=P.solve(courses(),plan().scale,plan().targetSGPA,plan().locks,plan());if(result.impossible||!plan().rulesConfirmed)throw Error('No feasible confirmed plan to apply.');if(!confirm('Apply these hypothetical exam marks? Existing projected marks will be replaced.'))break;result.rows.filter(r=>!['recorded','excluded'].includes(r.status)).forEach(r=>r.course.external=r.required);semester().overrideSGPA=null;save();render();toast(result.impossible?'Filled feasible marks; impossible courses were capped at maximum. Review highlighted rows.':'Required end-semester marks synced to the semester calculator.',result.impossible?'info':'success');break}
   case 'unlock-all':plan().locks={};if(save()){render();toast('All grade locks cleared.','success')}break;
   case 'reset-scale':plan().scale=clone(D.scale);plan().rulesConfirmed=false;plan().locks={};save();render();toast('Default grading scale restored.');break;
   case 'reset-program':{if(!confirm('Reset marks, semester completion, notes and targets for this program? Its curriculum and other programs will remain.'))break;for(const sem of stream().semesters){sem.completed=false;sem.overrideSGPA=null;for(const c of sem.courses){c.internal=null;c.external=null;c.officialGP=null;c.officialGrade='';c.officialTotal=null}}data.plans[stream().id]=defaults(stream());save();render();toast('This program’s marks and targets were reset.');break}
   }
   }catch(error){if($('course-dialog').open)$('course-error').textContent=error.message;else if($('results-dialog').open)$('results-error').textContent=error.message;else if($('import-dialog').open)$('stage-error').textContent=error.message;else toast(error.message,'error')}
 });
 document.addEventListener('input',e=>{
   const input=e.target;if(input.dataset.result!==undefined){const row=resultRows[Number(input.dataset.result)];if(row){const field=input.dataset.field;row[field]=input.type==='checkbox'?input.checked:input.value;$('results-confirm').checked=false;if(field==='selected')resultsCount()}return}if(input.id==='results-gpa'||input.id==='results-completed'){$('results-confirm').checked=false;return}if(input.dataset.stage!==undefined){const row=staging[Number(input.dataset.stage)];if(row){row[input.dataset.field]=input.value;$('replace-confirm').checked=false}return}
   if(!data||!user)return;
   if(input.dataset.mark){const c=courses().find(c=>c.id===input.dataset.course);if(!c)return;const field=input.dataset.mark,max=Number(input.max);let value=P.clamp(input.value,0,max);if(input.value!==''&&Number(input.value)!==value)input.value=value;c[field]=input.value===''?null:field==='external'?P.storedExternal(value,c,plan().scheme):value;semester().overrideSGPA=null;save();renderKeepFocus(input)}
   else if(input.id==='semester-note'){plan().notes[semester().id]=input.value;save()}
   else if(input.id==='target-sgpa'||input.id==='target-sgpa-range'){plan().targetSGPA=P.clamp(input.value,0,P.maxGP(plan().scale));save();renderKeepFocus(input)}
   else if(input.id==='target-cgpa'){plan().targetCGPA=P.clamp(input.value,0,P.maxGP(plan().scale));save();renderKeepFocus(input)}
 });
 document.addEventListener('change',e=>{
   const input=e.target;
   if(input.id==='recovery-file'&&user){const file=input.files[0];if(!file)return;void(async()=>{try{if(file.size>5*1024*1024)throw Error('Backup must be under 5 MB.');const imported=await store.importJSON(file);if(imported.kind!=='profile')throw Error('Choose a profile backup for recovery.');const next=imported.data;if(!confirm('Restore this profile from the selected backup? Download the unreadable save first if you need to keep it.'))return;data=next;if(save()){await enter(user);toast('Profile recovered from backup.','success')}}catch(error){authError(error)}})();return}
   if(input.id==='results-term'){const id=Number(input.value);if(!Number.isInteger(id)||id<1||id>30){input.value=resultContext.semester;return}resultContext.semester=id;$('results-completed').checked=!!stream().semesters.find(s=>s.id===id)?.completed;$('results-gpa').value='';$('results-context').textContent=stream().programName+' | Semester '+id;if($('results-text').value.trim())setResultPreview($('results-text').value.split(/\r?\n/));else renderResults();$('results-confirm').checked=false;return}if(input.id==='results-file'){void readResultsPDF(input.files[0]);return}if(input.dataset.result!==undefined){const row=resultRows[Number(input.dataset.result)];if(row){const field=input.dataset.field;row[field]=input.type==='checkbox'?input.checked:input.value;if(field==='courseId'||field==='grade'||field==='newInternalMax'){if(field==='courseId'){const matched=resultCourses().find(c=>c.id===row.courseId);row.exclude=!!matched?.excludeGPA;row.create=false;row.move=false;if(matched)normalizeSourceMarks(row,P.internalMax(matched))}if(field==='newInternalMax')normalizeSourceMarks(row,row.newInternalMax);if(field==='grade'){row.gp=plan().scale.find(g=>g.grade.toLowerCase()===String(row.grade).toLowerCase())?.gp??null}renderResults()}$('results-confirm').checked=false}return}if(input.id==='pdf-file'){void readPDF(input.files[0]);return}
   if(input.id==='import-target'){const s=data.streams.find(s=>s.id===input.value);$('new-program-fields').hidden=input.value!=='__new';$('import-regulation').value=s?.regulation||'';$('replace-confirm').checked=false;return}
   if(!data||!user)return;
   if(input.id==='backup-file'){if(input.files[0])void importBackup(input.files[0]);return}
   if(input.dataset.result!==undefined){const row=resultRows[Number(input.dataset.result)];if(row){const field=input.dataset.field;row[field]=input.type==='checkbox'?input.checked:input.value;$('results-confirm').checked=false;if(field==='selected')resultsCount()}return}if(input.id==='results-gpa'||input.id==='results-completed'){$('results-confirm').checked=false;return}if(input.dataset.stage!==undefined){const row=staging[Number(input.dataset.stage)];if(row){row[input.dataset.field]=input.value;$('replace-confirm').checked=false}return}
   if(input.id==='program-select'){data.activeProgram=input.value;save();render()}
   else if(input.id==='semester-select'){plan().semester=Number(input.value);save();render()}
   else if(input.id==='solver-strategy'){plan().strategy=input.value;save();render()}
   else if(input.id==='pass-all'){plan().passAll=input.checked;save();render()}
   else if(input.dataset.lock){if(input.value)plan().locks[input.dataset.lock]=input.value;else delete plan().locks[input.dataset.lock];save();render()}
   else if(input.dataset.completed){stream().semesters.find(s=>s.id===Number(input.dataset.completed)).completed=input.checked;save();render()}
   else if(input.dataset.override){stream().semesters.find(s=>s.id===Number(input.dataset.override)).overrideSGPA=input.value===''?null:P.clamp(input.value,0,P.maxGP(plan().scale));save();render()}
   else if(input.id==='rules-confirmed'){if(input.checked&&stream().id==='nus-cs-2026'&&P.maxGP(plan().scale)!==5){toast('NUS uses a five-point scale. Configure the grade bands first.','error');input.checked=false;return}plan().rulesConfirmed=input.checked;save();render()}
   else if(input.dataset.scale){plan().rulesConfirmed=false;const value=P.clamp(input.value,0,input.dataset.field==='min'?100:10),next=clone(plan().scale);next[Number(input.dataset.scale)][input.dataset.field]=value;try{checkScale(next);plan().scale=next;plan().targetSGPA=Math.min(plan().targetSGPA,P.maxGP(next));plan().targetCGPA=Math.min(plan().targetCGPA,P.maxGP(next));save()}catch(error){toast(error.message,'error')}render()}
   else if(input.id==='optional-track'){plan()[semester().id===7?'includeMinor':'includeHonours']=input.checked;save();render()}
 });
 tour.addEventListener('cancel',event=>{event.preventDefault();finishTour()});
 $('results-dialog').addEventListener('cancel',e=>{e.preventDefault();closeResults()});
 $('import-dialog').addEventListener('cancel',e=>{e.preventDefault();closeImporter()});
 window.addEventListener('storage',e=>{if(user&&(e.key===profileKey()||e.key===KEYS.session)){toast('This profile changed in another tab. Reload before editing to avoid overwriting changes.','error');$('save-status').classList.add('is-error');$('save-status').textContent='Changed in another tab — reload'}});
 async function boot(){
  const started=performance.now();let hydrated=false;
  $('splash').hidden=false;$('splash').querySelector('.loader').hidden=false;
  $('retry-startup')?.remove();$('boot-status').textContent='Loading your browser profile…';
  try{
   catalog=await loadStreams();store=createStorage(catalog);
   const restored=await A.init();if(restored)await enter(restored);else renderAuth();hydrated=true;
  }catch(error){
   if(store){renderAuth();authError(error);hydrated=true}
   else{
    $('splash').querySelector('.loader').hidden=true;
    $('boot-status').textContent='Could not load curriculum data. Check your local server or connection, then retry.';
    const retry=document.createElement('button');retry.id='retry-startup';retry.className='secondary';retry.textContent='Retry loading';retry.addEventListener('click',()=>void boot());$('boot-status').after(retry);
   }
  }finally{if(hydrated){const delay=Math.max(0,450-(performance.now()-started));setTimeout(()=>$('splash').hidden=true,delay)}}
 }
 void boot();
