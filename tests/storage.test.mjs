import fs from 'node:fs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {KEYS,profileKey,loadStreams,createStorage,curriculumJSON} from '../js/storage.js';

const localFetch=async url=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(url,'utf8'))});
const catalog=await loadStreams(new URL('../data/streams.json',import.meta.url),localFetch);
function memory(){const map=new Map();return {getItem:key=>map.get(key)??null,setItem:(key,value)=>map.set(key,String(value)),removeItem:key=>map.delete(key)}}

test('catalog resolves its relative curriculum URL and keeps placeholder semesters empty',async()=>{
 assert.equal(catalog.length,11);assert.equal(catalog[0].semesters.length,8);
 assert.equal(catalog[0].id,'cse-hons');
 assert(catalog.slice(1).every(s=>s.status==='coming_soon'&&!s.semesters.length));
 const requested=[];
 await loadStreams(new URL('https://example.test/semstack/data/streams.json'),async url=>{
  requested.push(String(url));
  return {ok:true,json:async()=>String(url).endsWith('streams.json')?{streams:[{id:'cse-hons',curriculum:'./cse-2022.json'}]}:{id:'cse-hons',semesters:[]}};
 });
 assert.equal(requested[1],'https://example.test/semstack/data/cse-2022.json');
});

test('missing, malformed or mismatched curriculum data rejects cleanly',async()=>{
 await assert.rejects(loadStreams(new URL('https://example.test/streams.json'),async()=>({ok:false,status:404})),/HTTP 404/);
 await assert.rejects(loadStreams(new URL('https://example.test/streams.json'),async()=>({ok:true,json:async()=>{throw Error('bad json')}})),/invalid JSON/);
 await assert.rejects(loadStreams(new URL('https://example.test/streams.json'),async url=>({ok:true,json:async()=>String(url).endsWith('streams.json')?{streams:[{id:'cse-hons',curriculum:'./cse.json'}]}:{id:'wrong',semesters:[]}})),/does not match/);
});

test('existing v2 profiles retain values and stay isolated under exactly the same keys',()=>{
 const local=memory(),store=createStorage(catalog,local),data=store.makeData();
 data.activeProgram='cse-hons';data.plans['cse-hons'].scheme='50';data.darkMode=true;
 data.streams[0].semesters[4].courses[0].internal=43;
 store.saveProfile('alice',data);
 assert.equal(profileKey('alice'),'semstack_user_alice_data');
 assert.deepEqual(store.loadProfile('alice').data,data);
 assert.equal(store.loadProfile('bob').data.plans['cse-hons'].scheme,'100');
 assert.equal(store.hasProfile('bob'),false);
 assert.equal(store.readRawProfile('alice'),JSON.stringify(data));
});

test('v1 migration is one-time, preserves old source, and never replaces an existing profile',()=>{
 const local=memory(),store=createStorage(catalog,local);
 const legacy={semesters:Object.fromEntries(catalog[0].semesters.map(s=>[s.id,s])),activeSem:5,theoryScheme:'50',darkMode:true,lockedGrades:{'5-HUM 3021-Essentials of Management':'A+'}};
 local.setItem(KEYS.oldLegacy,JSON.stringify(legacy));
 const migrated=store.loadProfile('first');
 assert.equal(migrated.notice.type,'success');assert.equal(migrated.data.plans['cse-hons'].semester,5);
 assert.equal(migrated.data.plans['cse-hons'].scheme,'50');
 assert.equal(migrated.data.plans['cse-hons'].locks['s5-c0'],'A+');
 assert.equal(local.getItem(KEYS.migration),'first');
 assert.equal(local.getItem(KEYS.oldLegacy),JSON.stringify(legacy));
 assert.equal(store.loadProfile('second').data.darkMode,false);
 migrated.data.plans['cse-hons'].scheme='100';store.saveProfile('first',migrated.data);
 assert.equal(store.loadProfile('first').data.plans['cse-hons'].scheme,'100');
});

test('invalid imports and corrupt saves remain recoverable without modifying storage',async()=>{
 const local=memory(),store=createStorage(catalog,local);
 local.setItem(profileKey('broken'),'{broken');
 assert.throws(()=>store.loadProfile('broken'),/saved data is unreadable/);
 assert.equal(store.readRawProfile('broken'),'{broken');
 assert.throws(()=>store.parseBackup('{oops'));
 assert.throws(()=>store.parseBackup('{"version":2,"streams":[]}'));
 assert.equal(store.readRawProfile('broken'),'{broken');
 const backup=store.makeData(),text=JSON.stringify(backup);
 assert.deepEqual((await store.importJSON({size:text.length,text:async()=>text})).data,backup);
 await assert.rejects(store.importJSON({size:6*1024*1024,text:async()=>text}),/under 5 MB/);
});

test('curriculum JSON remains portable and excludes personal results',()=>{
 const store=createStorage(catalog,memory()),data=store.makeData();
 const exported=curriculumJSON(data.streams[0]);
 assert.equal(exported.format,'semstack-curriculum-v1');
 assert(exported.streams[0].semesters.every(s=>!s.completed&&s.overrideSGPA===null&&s.courses.every(c=>c.internal===null&&c.external===null)));
 const imported=store.parseBackup(JSON.stringify(exported));
 assert.equal(imported.kind,'curriculum');assert.equal(imported.stream.semesters.length,8);
 assert.equal(data.streams[0].semesters[0].courses[0].internal,null);
});

test('recorded grade labels and achieved scores survive backup and stay out of curriculum exports',()=>{
 const local=memory(),store=createStorage(catalog,local),data=store.makeData(),course=data.streams[0].semesters[0].courses[0];
 Object.assign(course,{officialGrade:'B+',officialGP:8.5,officialTotal:78.25,internal:null,external:null});
 store.saveProfile('results-test',data);const recovered=store.loadProfile('results-test').data.streams[0].semesters[0].courses[0];
 assert.equal(recovered.officialGrade,'B+');assert.equal(recovered.officialGP,8.5);assert.equal(recovered.officialTotal,78.25);assert.equal(recovered.internal,null);
 const clean=curriculumJSON(data.streams[0]).streams[0].semesters[0].courses[0];
 assert(!('officialGrade' in clean));assert(!('officialGP' in clean));assert(!('officialTotal' in clean));
});

test('scan provenance, theme and tour completion survive a profile round trip',()=>{
 const store=createStorage(catalog,memory()),data=store.makeData();
 const sem=data.streams[0].semesters[0];sem.hasScan=true;sem.courses[0].source='ocr';sem.courses[0].ocrMatched=true;
 data.theme='heritage-grove';data.darkMode=true;data.hasCompletedTour=true;
 store.saveProfile('review',data);const restored=store.loadProfile('review').data;
 assert.equal(restored.theme,'heritage-grove');assert.equal(restored.darkMode,true);assert.equal(restored.hasCompletedTour,true);
 assert.equal(restored.streams[0].semesters[0].hasScan,true);assert.equal(restored.streams[0].semesters[0].courses[0].source,'ocr');assert.equal(restored.streams[0].semesters[0].courses[0].ocrMatched,true);
});

