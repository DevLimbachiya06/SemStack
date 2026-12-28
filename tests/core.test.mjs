import fs from 'node:fs';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as P from '../js/calc.js';
import * as PDF from '../js/pdf-import.js';
import { loadStreams } from '../js/storage.js';

const catalog=await loadStreams(new URL('../data/streams.json',import.meta.url),async url=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(url,'utf8'))}));
const D={scale:P.DEFAULT_SCALE,streams:()=>structuredClone(catalog)};
const course = { id: 'course', name: 'Example', type: 'Theory', credits: 4, internal: 40, external: 40 };

test('credit weighting, mark limits, and a zero SGPA override', () => {
  assert.equal(P.total({ ...course, internal: 999, external: 999 }), 100);
  assert.equal(P.total({ ...course, type: 'Lab', internal: 60, external: 40 }), 100);
  const sem = { overrideSGPA: null, courses: [course, { ...course, credits: 1, internal: 0, external: 0 }] };
  assert.equal(P.stats(sem, D.scale).sgpa, 7.2);
  assert.equal(P.stats({ ...sem, overrideSGPA: 0 }, D.scale).sgpa, 0);
  assert.equal(P.stats({ courses: [], overrideSGPA: null }, D.scale).sgpa, 0);
});

test('reverse solver respects course locks, lab limits, impossible and secured marks', () => {
  assert.equal(P.solve([course], D.scale, 10, {}).rows[0].required, 50);
  assert.equal(P.solve([{ ...course, internal: 10 }], D.scale, 10, {}).impossible, true);
  assert.equal(P.solve([{ ...course, internal: 50 }], D.scale, 5, {}).rows[0].status, 'secured');
  assert.equal(P.solve([{ ...course, type: 'Lab', internal: 55 }], D.scale, 10, {}).rows[0].required, 35);
  assert.equal(P.solve([course], D.scale, 10, { course: 'F' }).impossible, true);
  assert.equal(P.solve([{ ...course, internal: 10 }], D.scale, 10, { course: 'A+' }).maxSGPA, 7);
  const two = [course, { ...course, id: 'lab', type: 'Lab', credits: 1, internal: 60 }];
  const result = P.solve(two, D.scale, 9, { lab: 'A+' });
  assert.equal(result.needed, 8.75);
  assert.equal(result.uniform.grade, 'A');
});

test('target solver chooses feasible mixed grades and responds to credit-weighted thresholds', () => {
 const subjects=Array.from({length:4},(_,i)=>({...course,id:`c${i}`,credits:1,internal:40}));
 const low=P.solve(subjects,D.scale,8.05,{}),high=P.solve(subjects,D.scale,9.05,{});
 assert.equal(low.impossible,false);
 assert.equal(low.achievedSGPA,8.25);
 assert.equal(high.achievedSGPA,9.25);
 assert.notDeepEqual(low.rows.map(r=>r.assigned.grade),high.rows.map(r=>r.assigned.grade));
 assert(low.rows.reduce((sum,r)=>sum+r.assigned.gp*r.course.credits,0)/4>=8.05);
});

test('PDF rows detect semester headings, LTPC columns, wrapped titles, and missing credits', () => {
  const result = PDF.parseLines([
    'FIRST SEMESTER', 'Course Code Course Name L T P C',
    'MAT 1172 Computational Mathematics 3 1 0 4',
    'CSE 1181 Programming Lab 0 0 2 1', 'SEMESTER III',
    'HUM 3021 Communication Skills 2', 'MAT 2226 Engineering Mathematics',
    '2 1 0 3', 'IPE 4302 Ethics and Innovation'
  ]);
  assert.equal(result.rows.length, 5);
  assert.equal(result.rows[0].credits, 4);
  assert.equal(result.rows[1].type, 'Lab');
  assert.equal(result.rows[2].semester, 3);
  assert.equal(result.rows[3].credits, 3);
  assert.equal(result.rows[4].credits, '');
  assert.match(result.rows[4].warning, /credits/);
  assert.equal(PDF.semesterNumber('SEMESTER VIII'), 8);
  assert.equal(PDF.semesterNumber('SECOND SEMESTER'), 2);
  assert.equal(PDF.semesterNumber('Semester 12'), 12);
  assert.equal(PDF.semesterNumber('IX SEMESTER'), 9);
});

test('positioned PDF cells are sorted into rows; duplicate or unassigned rows need review', () => {
  const lines = PDF.textLines([
    { str: 'Course', transform: [1, 0, 0, 1, 90, 700] },
    { str: 'CSE 1171', transform: [1, 0, 0, 1, 10, 700] },
    { str: '3', transform: [1, 0, 0, 1, 400, 700] }
  ]);
  assert.equal(lines[0], 'CSE 1171 Course 3');
  const result = PDF.parseLines(['CSE 1171 Course 3', 'CSE 1171 Repeated Course 3']);
  assert.match(result.warnings.join(' '), /No semester/);
  assert.match(result.warnings.join(' '), /Duplicate/);
});

test('CSE stays populated while placeholders cannot contribute fabricated credits', () => {
  const streams = D.streams();
  assert.equal(streams[0].status, 'active');
  assert.equal(streams[0].semesters.length, 8);
  assert.equal(streams[0].semesters.reduce((n, s) => n + s.courses.reduce((n, c) => n + c.credits, 0), 0), 160);
  assert(streams.slice(1).every(s => s.status === 'coming_soon' && s.semesters.length === 0));
  streams[0].semesters[0].courses[0].internal = 0;
  assert.equal(D.streams()[0].semesters[0].courses[0].internal, null);
});

test('CGPA weights completed and projected credits independently',()=>{
 const result=P.cgpa([
  {id:1,completed:true,overrideSGPA:8,courses:[{...course,credits:3}]},
  {id:2,completed:false,overrideSGPA:null,courses:[{...course,credits:1}]}
 ],D.scale);
 assert.equal(result.compCredits,3);assert.equal(result.compPoints,24);
 assert.equal(result.credits,4);assert.equal(result.points,33);
 assert.equal(result.rows[1].cumulative,8.25);
});
test('/100 theory display converts exactly to /50 storage; labs remain /40',()=>{
 assert.equal(P.displayedExternal(course,'100'),80);
 assert.equal(P.storedExternal(80,course,'100'),40);
 assert.equal(P.displayedExternal(course,'50'),40);
 assert.equal(P.storedExternal(1000,course,'100'),50);
 assert.equal(P.markLimit({...course,type:'Lab'},'external','100'),40);
 assert.equal(P.storedExternal(35,{...course,type:'Lab'},'100'),35);
});

test('weighted assessment, exam minimum, and mark granularity are respected',()=>{
 const c={...course,internalMax:30,internal:26,external:40,externalMinimum:45,externalStep:2};
 assert.equal(P.courseGrade(c,D.scale).gp,0);
 const plan=P.solve([c],D.scale,8,{}, {passAll:true});
 assert.equal(plan.impossible,false);
 assert.equal(plan.rows[0].required,46);
 assert.equal(P.courseGrade({...c,external:46},D.scale).gp,8);
 assert.equal(P.storedExternal(80,c,'100'),56);
});
test('recorded points, exclusions, and incomplete data are distinguished',()=>{
 const c={...course,officialGP:9,internal:null,external:null};
 const result=P.solve([c,{...course,id:'excluded',excludeGPA:true,internal:null}],D.scale,9,{}, {passAll:true});
 assert.equal(result.achievedSGPA,9);
 assert.equal(result.credits,4);
 assert.equal(P.solve([{...course,internal:null}],D.scale,8).missing,true);
 assert.equal(P.solve([{...c,officialGP:0}],D.scale,0,{}, {passAll:true}).impossible,true);
 assert.equal(P.cgpa([{completed:true,courses:[{...course,internal:null}]}],D.scale).completedPending,true);
});
test('typical 21-credit term reaches several distinct goals with actual grades',()=>{
 const subjects=[4,4,4,4,3,1,1].map((credits,i)=>({...course,id:'c'+i,credits,internal:36+i}));
 const results=[8.05,8.15,8.35,8.55,8.75,9.05].map(target=>{
  const p=P.solve(subjects,D.scale,target,{}, {passAll:true});
  assert(!p.impossible);
  assert(P.stats({courses:p.rows.map(r=>({...r.course,external:r.required}))},D.scale).sgpa>=target);
  return p.rows.map(r=>r.required).join(',');
 });
 assert(new Set(results).size>=5);
});

test('public-facing branding is university-neutral', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(html, /<title>SemStack — GPA & Program Planner<\/title>/);
  assert.match(html, /Independent student planning aid/);
  assert.match(app, /Keep your courses, marks and GPA goals together in one place/);
  assert.doesNotMatch(html + app, /MAHE Dubai|Manipal Academy/i);
});

test('workspace navigation and marks layouts keep accessible labels and reduced-motion support', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../js/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../styles/workspace.css', import.meta.url), 'utf8');
  for (const name of ['Semester calculator','Target SGPA solver','CGPA organizer','Grading & data']) {
    assert(html.includes('aria-label="' + name + '"'));
  }
  assert.match(html, /styles\/workspace\.css/);
  assert.match(app, /prefers-reduced-motion: reduce/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
  assert.match(css, /@media\(max-width:650px\)/);
  assert.match(app, /class="marks-table"/);
  assert.match(app, /data-label="End-semester"/);
  assert.match(app, /class="solver-table"/);
  assert.match(app, /class="cgpa-table"/);
});
