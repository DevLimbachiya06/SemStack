import * as P from './calc.js';

/** All persistent names are retained for compatibility with existing installations. */
export const KEYS = Object.freeze({
 session: 'semstack_session', accounts: 'semstack_demo_accounts',
 migration: 'semstack_v1_migrated_to', legacy: 'semstack_planner_v1',
 oldLegacy: 'mahe_dubai_cse_planner_v1'
});
export const clone = value => JSON.parse(JSON.stringify(value));
export const profileKey = id => `semstack_user_${id}_data`;
const storageFor = scope => scope === 'session' ? globalThis.sessionStorage : globalThis.localStorage;
export function readText(key,scope='local'){return storageFor(scope).getItem(key)}
export function readJSON(key,scope='local'){try{return JSON.parse(readText(key,scope)||'null')}catch{return null}}
export function writeJSON(key,value,scope='local'){
 if(!key.startsWith('semstack_'))throw Error('New storage keys must use the semstack_ prefix.');
 storageFor(scope).setItem(key,JSON.stringify(value));
}
export function removeKey(key,scope='local'){storageFor(scope).removeItem(key)}

/** Resolve JSON relative to the module/catalog URL, including deployments under a subdirectory. */
export async function loadStreams(catalogURL=new URL('../data/streams.json',import.meta.url),request=globalThis.fetch){
 async function json(url){
  const response=await request(url);
  if(!response.ok)throw Error('Could not load '+new URL(url).pathname+' (HTTP '+response.status+').');
  try{return await response.json()}catch{throw Error('Curriculum data contains invalid JSON: '+new URL(url).pathname)}
 }
 const catalog=await json(catalogURL);
 if(!Array.isArray(catalog.streams)||!catalog.streams.length)throw Error('The program catalog must contain a streams array.');
 return Promise.all(catalog.streams.map(async entry=>{
  const {curriculum,...metadata}=entry;
  if(!curriculum)return {...metadata,semesters:metadata.semesters||[]};
  const data=await json(new URL(curriculum,catalogURL));
  if(data.id!==entry.id||!Array.isArray(data.semesters))throw Error('Curriculum does not match program '+entry.id+'.');
  return {...metadata,semesters:data.semesters};
 }));
}

/** Profile validation, migration and serialization have no DOM dependencies. */
export function createStorage(catalog,local=globalThis.localStorage){
 const D={streams:()=>clone(catalog),scale:P.DEFAULT_SCALE};
 function defaults(s){return {scale:clone(D.scale),strategy:'minimum',passAll:true,rulesConfirmed:false,semester:s.semesters[0]?.id||1,scheme:'100',targetSGPA:8.5,targetCGPA:8.5,locks:{},notes:{},includeMinor:false,includeHonours:false,extras:[]}}
 function normalizeCourse(c,index,semId){
   if(!c||typeof c.name!=='string'||!c.name.trim()||typeof c.code!=='string'||!c.code.trim())throw Error('Every course needs a name and code.');
   const credits=Number(c.credits);if(c.credits===''||!Number.isFinite(credits)||credits<0||credits>40)throw Error('Course credits must be between 0 and 40.');
   const type=c.type==='Lab'?'Lab':'Theory',internalMax=P.clamp(c.internalMax??(type==='Lab'?60:50),0,100),externalMax=100-internalMax;return {source:['ocr','manual','default'].includes(c.source)?c.source:'default',ocrMatched:!!c.ocrMatched,id:typeof c.id==='string'&&/^[A-Za-z0-9_-]{1,100}$/.test(c.id)?c.id:`s${semId}-c${index}`,code:c.code.trim().slice(0,40),name:c.name.trim().slice(0,240),type,credits,internalMax,externalMinimum:P.clamp(c.externalMinimum,0,externalMax),externalStep:P.clamp(c.externalStep??(type==='Lab'?1:.5),.01,100),excludeGPA:!!c.excludeGPA,officialGP:c.officialGP==null?null:P.clamp(c.officialGP,0,10),officialGrade:typeof c.officialGrade==='string'?c.officialGrade.trim().slice(0,16):'',officialTotal:c.officialTotal==null?null:P.clamp(c.officialTotal,0,100),internal:c.internal==null?null:P.clamp(c.internal,0,internalMax),external:c.external==null?null:P.clamp(c.external,0,externalMax)};
 }
 function normalizeStream(s){
   if(!s||typeof s.id!=='string'||!/^[\w-]{1,100}$/.test(s.id)||['__proto__','prototype','constructor'].includes(s.id)||!s.programName?.trim())throw Error('Invalid program identity.');
   if(!Array.isArray(s.semesters)||s.semesters.length>30)throw Error('A program can have up to 30 semesters.');
   const seen=new Set();const semesters=s.semesters.map(sem=>{const id=Number(sem.id);if(!Number.isInteger(id)||id<1||id>30||seen.has(id))throw Error('Semester numbers must be unique, from 1 to 30.');seen.add(id);
     if(!Array.isArray(sem.courses)||sem.courses.length>150)throw Error('A semester can have up to 150 courses.');
     return {id,name:`Semester ${id}`,hasScan:!!sem.hasScan,completed:!!sem.completed,overrideSGPA:sem.overrideSGPA==null||sem.overrideSGPA===''?null:P.clamp(sem.overrideSGPA,0,10),courses:sem.courses.map((c,i)=>normalizeCourse(c,i,id))};
   }).sort((a,b)=>a.id-b.id);
   return {id:s.id,university:String(s.university||'Custom / unspecified').slice(0,140),school:String(s.school||'Other school').slice(0,120),programName:s.programName.trim().slice(0,140),degreeType:String(s.degreeType||'Program').slice(0,40),regulation:String(s.regulation||'To be confirmed').slice(0,120),status:semesters.some(s=>s.courses.length)?'active':'coming_soon',semesters};
 }
 function makeData(){const streams=D.streams().map(normalizeStream);for(const stream of streams)for(const sem of stream.semesters){sem.completed=false;sem.overrideSGPA=null;for(const c of sem.courses){c.internal=null;c.external=null;c.officialGP=null;c.officialGrade='';c.officialTotal=null}}return {version:2,activeProgram:'cse-hons',darkMode:false,theme:'popular',hasCompletedTour:false,scale:clone(D.scale),streams,plans:Object.fromEntries(streams.map(s=>[s.id,defaults(s)]))}}
 function checkScale(scale){
 if(!Array.isArray(scale)||scale.length<2||scale.length>20||scale.some(g=>typeof g.grade!=='string'||!g.grade.trim()||g.grade.length>16||!Number.isFinite(g.min)||g.min<0||g.min>100||!Number.isFinite(g.gp)||g.gp<0||g.gp>10)||new Set(scale.map(g=>g.grade)).size!==scale.length)throw Error('Use 2–20 unique grade labels with valid cutoffs and points.');
 const ordered=[...scale].sort((a,b)=>b.min-a.min);if(ordered.at(-1).min!==0||ordered.at(-1).gp!==0)throw Error('Lowest grade needs cutoff and points of zero.');
 for(let i=1;i<ordered.length;i++)if(ordered[i-1].min<=ordered[i].min||ordered[i-1].gp<ordered[i].gp)throw Error('Cutoffs must be distinct; grade points must increase with marks.');
 }
 function validateBackup(raw){
   if(!raw||raw.version!==2||!Array.isArray(raw.streams)||!raw.streams.length||raw.streams.length>80)throw Error('Choose a SemStack v2 profile backup or a curriculum JSON file.');
   const streams=raw.streams.map(normalizeStream),ids=new Set(streams.map(s=>s.id));if(ids.size!==streams.length)throw Error('Duplicate program IDs.');for(const item of D.streams())if(!ids.has(item.id)){const fresh=normalizeStream(item);for(const sem of fresh.semesters){sem.completed=false;sem.overrideSGPA=null;for(const c of sem.courses){c.internal=null;c.external=null;c.officialGP=null;c.officialGrade='';c.officialTotal=null}}streams.push(fresh);ids.add(item.id)}
   const scale=raw.scale;checkScale(scale);
   const normalized={version:2,activeProgram:ids.has(raw.activeProgram)?raw.activeProgram:streams[0].id,darkMode:!!raw.darkMode,theme:({mono:'obsidian-mint',berry:'cobalt-pop',earth:'heritage-grove',rose:'dusty-rosewood',bright:'vivid-studio'})[raw.theme]||(['popular','obsidian-mint','cobalt-pop','heritage-grove','dusty-rosewood','vivid-studio'].includes(raw.theme)?raw.theme:'popular'),hasCompletedTour:!!raw.hasCompletedTour,scale:scale.map(g=>({grade:g.grade,min:g.min,gp:g.gp})),streams,plans:{}};
   for(const s of streams){const old=raw.plans?.[s.id]||{},p=defaults(s);p.semester=s.semesters.some(x=>x.id===Number(old.semester))?Number(old.semester):(s.semesters[0]?.id||1);p.scale=clone(old.scale||scale);checkScale(p.scale);p.strategy=old.strategy==='balanced'?'balanced':'minimum';p.passAll=old.passAll!==false;p.rulesConfirmed=old.rulesConfirmed===true;p.scheme=old.scheme==='50'?'50':'100';p.targetSGPA=old.targetSGPA==null?8.5:P.clamp(old.targetSGPA,0,P.maxGP(p.scale));p.targetCGPA=old.targetCGPA==null?8.5:P.clamp(old.targetCGPA,0,P.maxGP(p.scale));p.includeMinor=!!old.includeMinor;p.includeHonours=!!old.includeHonours;
     if(Array.isArray(old.extras))p.extras=old.extras.slice(0,8).map((c,i)=>normalizeCourse(c,i,99));
     for(const [key,value]of Object.entries(old.locks||{}))if(key.length<200&&p.scale.some(g=>g.grade===value))p.locks[key]=value;
     for(const [key,value]of Object.entries(old.notes||{}))if(/^\d+$/.test(key))p.notes[key]=String(value).slice(0,2000);
     normalized.plans[s.id]=p;
   }return normalized;
 }
 function migrateV1(raw){
   if(!raw?.semesters)throw Error('Invalid legacy backup.');const result=makeData();const s=result.streams.find(s=>s.id==='cse-hons');s.semesters=normalizeStream({...s,semesters:Object.entries(raw.semesters).map(([id,sem])=>({id:Number(id),...sem}))}).semesters;
   const p=result.plans[s.id];p.semester=s.semesters.some(s=>s.id===Number(raw.activeSem))?Number(raw.activeSem):1;p.scheme=raw.theoryScheme==='50'?'50':'100';p.targetSGPA=raw.targetSGPA??8.5;p.targetCGPA=raw.targetCGPA??8.5;p.includeMinor=!!raw.includeMinor;p.includeHonours=!!raw.includeHonours;result.darkMode=!!raw.darkMode;
   if(raw.scale){result.scale=raw.scale.map(({grade,min,gp})=>({grade,min,gp}));p.scale=clone(result.scale)}
   for(const sem of s.semesters)for(const c of sem.courses){const lock=raw.lockedGrades?.[`${sem.id}-${c.code}-${c.name}`];if(lock)p.locks[c.id]=lock}
   return validateBackup(result);
 }

 function saveProfile(id,value){local.setItem(profileKey(id),JSON.stringify(value))}
 function readRawProfile(id){return local.getItem(profileKey(id))}
 function hasProfile(id){return readRawProfile(id)!==null}
 function loadProfile(id){
  const saved=readRawProfile(id);
  if(saved){try{return {data:validateBackup(JSON.parse(saved)),notice:null}}catch{throw Error('This profile’s saved data is unreadable. Download it for recovery or restore a valid backup below.')}}
  let result=makeData(),notice=null;
  if(!local.getItem(KEYS.migration)){
   const legacy=local.getItem(KEYS.legacy)??local.getItem(KEYS.oldLegacy);
   if(legacy){try{result=migrateV1(JSON.parse(legacy));saveProfile(id,result);local.setItem(KEYS.migration,id);notice={message:'Your original CSE plan was migrated to this profile.',type:'success'}}catch{notice={message:'Legacy data could not be migrated. It is preserved; import a valid backup in Grading & data.',type:'error'}}}
  }
  return {data:result,notice};
 }
 function parseBackup(text){
  const raw=JSON.parse(text);
  if(raw.format==='semstack-curriculum-v1'){
   if(!Array.isArray(raw.streams)||raw.streams.length!==1)throw Error('Import one curriculum at a time.');
   return {kind:'curriculum',stream:normalizeStream(raw.streams[0])};
  }
  return {kind:'profile',data:raw.version===2?validateBackup(raw):migrateV1(raw)};
 }
 async function importJSON(file){if(file.size>5*1024*1024)throw Error('JSON backup must be under 5 MB.');return parseBackup(await file.text())}
 return {defaults,normalizeCourse,normalizeStream,makeData,checkScale,validateBackup,migrateV1,saveProfile,readRawProfile,hasProfile,loadProfile,parseBackup,importJSON};
}
export function curriculumJSON(s){return {format:'semstack-curriculum-v1',streams:[{...clone(s),semesters:s.semesters.map(sem=>({id:sem.id,name:sem.name,completed:false,overrideSGPA:null,courses:sem.courses.map(c=>({code:c.code,name:c.name,type:c.type,credits:c.credits,internalMax:c.internalMax,externalMinimum:c.externalMinimum,externalStep:c.externalStep,excludeGPA:c.excludeGPA,internal:null,external:null}))}))}]}}

/** Downloads are initiated only by an explicit export/recovery action. */
export function downloadText(text,name){const url=URL.createObjectURL(new Blob([text],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
export function downloadJSON(value,name){downloadText(JSON.stringify(value,null,2),name)}
