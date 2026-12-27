/* Results-import tests use invented course data only. */
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseResults,prepareResults} from '../js/results-import.js';
import * as P from '../js/calc.js';
const scale=P.DEFAULT_SCALE, courses=[
 {id:'c1',code:'ABC 1234',name:'Example Theory',credits:4,type:'Theory',internalMax:50,internal:null,external:null},
 {id:'c2',code:'LAB 1235',name:'Example Lab',credits:1,type:'Lab',internalMax:60,internal:null,external:null},
 {id:'c3',code:'GEN 1236',name:'General Study',credits:1,type:'Theory',internalMax:50,internal:null,external:null}
];
test('portal internal marks: match codes, ignore component and final exam subtables',()=>{
 const parsed=parseResults(['Internal Marks','Semester III','Subject Code: ABC 1234 EXAMPLE THEORY Marks Obtained: 32.5','Internal Sessional 1 30 20','Subject Code: LAB1235 EXAMPLE LAB Marks Obtained: 56','Lab Maximum Marks Marks Obtained','40 40'],courses,scale,3);
 assert.equal(parsed.rows.length,2);
 assert.equal(parsed.rows[0].internal,32.5);
 assert.equal(parsed.rows[1].internal,56);
 assert.equal(parsed.rows[1].external,null);
 assert.equal(parsed.gpa,null);
});
test('transcript preserves grades, pass-only credits and selected semester GPA',()=>{
 const parsed=parseResults(['GRADE SHEET','FIRSTSEMESTER','Subject Code Subject Title Credits Grade','ABC 1234 EXAMPLE THEORY 4 A','GEN 1236 GENERAL STUDY 1* PASS','Credits Earned: 5 GPA: 9.00','SECONDSEMESTER','ABC 1234 EXAMPLE THEORY 4 B','GPA: 8.00'],courses,scale,1);
 assert.equal(parsed.rows.length,2);
 assert.equal(parsed.gpa,9);
 const applied=prepareResults(parsed.rows,courses,scale,{gpa:parsed.gpa,completed:true});
 assert.deepEqual(applied.entries[0].patch,{officialGrade:'A',officialGP:9,excludeGPA:false});
 assert.equal(applied.entries[1].patch.excludeGPA,true);
 assert.equal(applied.entries[1].patch.officialGrade,'PASS');
 const recorded={...courses[0],...applied.entries[0].patch};
 assert.equal(P.courseGrade(recorded,scale).grade,'A');
 assert.equal(P.marksKnown(recorded),false);
 assert.equal(P.solve([recorded],scale,9).rows[0].status,'recorded');
});
test('explicit scores are normalized; unknown scores never invented',()=>{
 const result=parseResults(['ABC 1234 Internal: 80/100 Exam: 35/50 Total: 75 Grade: B GP: 8'],courses,scale,1);
 assert.equal(result.rows[0].internal,40);
 assert.equal(result.rows[0].external,35);
 const patch=prepareResults(result.rows,courses,scale).entries[0].patch;
 assert.equal(patch.officialTotal,75);
 assert.equal(P.total({...courses[0],...patch}),75);
 assert.equal(P.stats({courses:[{...courses[0],...patch}]},scale).marksMissing,0);
 const totalOnly={...courses[0],officialTotal:80};
 assert.equal(P.courseGrade(totalOnly,scale).gp,9);
 assert.equal(P.solve([totalOnly],scale,9).rows[0].status,'recorded');
 assert.equal(P.known({...totalOnly,externalMinimum:20}),false);
});
test('manual rows reject invalid, ambiguous, duplicate or unmatched updates',()=>{
 const p=parseResults(['ABC1234 | 0 | 40 | 40 | E | 5 | no'],courses,scale,1);
 assert.equal(prepareResults(p.rows,courses,scale).entries[0].patch.internal,0);
 assert.throws(()=>prepareResults([{...p.rows[0],internal:51}],courses,scale),/between/);
 assert.throws(()=>prepareResults([p.rows[0],p.rows[0]],courses,scale),/Duplicate/);
 assert.throws(()=>prepareResults([{...p.rows[0],courseId:''}],courses,scale),/Match/);
 assert.throws(()=>prepareResults([{...p.rows[0],total:99}],courses,scale),/add up/);
 assert.throws(()=>prepareResults([{...p.rows[0],grade:'Unknown',gp:null}],courses,scale),/grade points/);
});

test('labelled tabular score columns and unmatched codes are staged safely',()=>{
 const parsed=parseResults(['Course Code Course Name Internal External Total Grade Grade Points','ABC 1234 Example Theory 35 40 75 B 8','XYZ 9999 Unknown Course 30 30 60 C 7'],courses,scale,1);
 assert.equal(parsed.rows[0].internal,35);
 assert.equal(parsed.rows[0].external,40);
 assert.equal(parsed.rows[0].total,75);
 assert.equal(parsed.rows[0].grade,'B');
 assert.equal(parsed.rows[1].selected,false);
 assert.equal(parsed.rows[1].courseId,'');
});

test('unmatched transcript rows can create courses with confirmed credits and weights',()=>{
 const parsed=parseResults(['Course Code Course Name Credits Internal External Total Grade Grade Points','XYZ 9999 Unknown Course 3 28 42 70 B 8'],courses,scale,1);
 const row=parsed.rows[0];assert.equal(row.newName,'Unknown Course');assert.equal(row.newCredits,3);assert.equal(row.selected,false);
 assert.throws(()=>prepareResults([{...row,selected:true,create:true}],courses,scale),/coursework weight/);
 const staged=prepareResults([{...row,selected:true,create:true,newInternalMax:40}],courses,scale,{createId:()=> 'new-course'});
 assert.equal(staged.created[0].code,'XYZ 9999');assert.equal(staged.created[0].credits,3);assert.equal(staged.created[0].internalMax,40);
 assert.equal(staged.entries[0].id,'new-course');assert.equal(staged.entries[0].patch.officialTotal,70);
 assert.equal(courses.length,3);
 assert.throws(()=>prepareResults([{...row,selected:true,create:true,newCode:'ABC-1234',newInternalMax:40}],courses,scale),/already exists/);
 assert.throws(()=>prepareResults([{...row,selected:true,create:true,newInternalMax:20}],courses,scale),/internal/);
});
test('name-only rows may be staged for manual course creation',()=>{
 const parsed=parseResults(['Course Code Course Name Credits Grade','Introduction to Networking 3 A'],[],scale,1);
 assert.equal(parsed.rows.length,1);assert.equal(parsed.rows[0].newName,'Introduction to Networking');assert.equal(parsed.rows[0].newCredits,3);
});

test('portal labels on a separate line recover totals, not component subtables',()=>{
 const p=parseResults(['Internal Marks','Semester I','Subject Code: ABC 1234 Example Theory','Marks Obtained: 37.5','Internal Session 1 30 25','Assignment 1 20 12.5','Subject Code: LAB 1235 Example Lab','Marks Obtained: 54','Lab 40 39'],courses,scale,1);
 assert.equal(p.rows.length,2);assert.equal(p.rows[0].internal,37.5);assert.equal(p.rows[1].internal,54);assert.match(p.rows[0].warning,/continuation/);
});
test('grade sheets stitch isolated grade and ignore grading key and footer',()=>{
 const p=parseResults(['GRADE SHEET','FIRST SEMESTER','Subject Code Subject Title Credits Grade','ABC 1234 EXAMPLE THEORY 4','B','LAB 1235 EXAMPLE LAB 1 A+','GEN 1236 GENERAL STUDY 1 PASS','Credits Earned: 6 GPA: 8.40','*Credits of GEN1236 subject','are not considered for GPA calculation','GRADING SYSTEM','Letter Grade A+ A B C','Grade Points 10 9 8 7','O'],courses,scale,1);
 assert.equal(p.rows.length,3);assert.equal(p.rows[0].grade,'B');assert.equal(p.rows[0].selected,false);assert.equal(p.rows[2].exclude,true);assert.equal(p.gpa,8.4);
});
test('course found in another semester is proposed for move, not silently duplicated',()=>{
 const other=[{...courses[0],id:'other-id',semester:2}];const p=parseResults(['Subject Code: ABC 1234 Example Theory Marks Obtained: 35'],courses.slice(1),scale,1,{otherCourses:other});
 assert.equal(p.rows[0].moveCandidate.semester,2);assert.equal(p.rows[0].selected,false);
 const result=prepareResults([{...p.rows[0],move:true,selected:true}],courses.slice(1),scale,{otherCourses:other});
 assert.deepEqual(result.moves,[{id:'other-id',from:2}]);assert.equal(result.created.length,0);assert.equal(result.entries[0].patch.internal,35);assert.equal(other[0].internal,null);
 assert.throws(()=>prepareResults([{...p.rows[0],move:true,selected:true}],courses,scale,{otherCourses:other}),/already exists/);
});
test('OCR conflict and recovery markers are not treated as final verified grades',()=>{
 const p=parseResults(['Grade Sheet','Subject Code Subject Title Credits Grade','ABC 1234 EXAMPLE THEORY 4 B [[OCR conflict: B / C]]','LAB 1235 EXAMPLE LAB 1 A+ [[OCR recovered]]'],courses,scale,1);
 assert.equal(p.rows.length,2);assert.equal(p.rows[0].grade,'B');assert.equal(p.rows[1].grade,'A+');assert(p.rows.every(r=>!r.selected));
});
