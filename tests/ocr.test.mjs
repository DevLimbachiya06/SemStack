import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createOCR,needsOCR} from '../js/ocr.js';
test('sparse scan pages trigger OCR, text-rich pages do not, and force is respected',()=>{
 assert.equal(needsOCR([]),true);assert.equal(needsOCR(['A small heading']),true);
 assert.equal(needsOCR(['Course Code Subject Title Credits Grade ABC 1234 Example Subject 4 A']),false);
 assert.equal(needsOCR(['Course Code Subject Title Credits Grade ABC 1234 Example Subject 4 A'],true),true);
});
test('one OCR worker reads pages locally and terminates',async()=>{
 let creates=0,closes=0;
 const load=async()=>({createWorker:async(language)=>{creates++;assert.equal(language,'eng');return {recognize:async input=>({data:{text:input+'\nSecond line'}}),terminate:async()=>{closes++}}}});
 const worker=await createOCR({load});
 assert.deepEqual(await worker.recognize('first'),['first','Second line']);
 assert.deepEqual(await worker.recognize('second'),['second','Second line']);
 await worker.close();assert.equal(creates,1);assert.equal(closes,1);
});
test('OCR cancellation terminates a worker and prevents results from being committed',async()=>{
 const controller=new AbortController();let terminated=0;
 const worker=await createOCR({signal:controller.signal,load:async()=>({createWorker:async()=>({recognize:()=>new Promise(()=>{}),terminate:async()=>{terminated++}})})});
 const pending=worker.recognize('image');controller.abort();await assert.rejects(pending,{name:'AbortError'});assert.equal(terminated,1);
});

test('OCR geometry joins a remote grade column with the matching row',async()=>{
 const {tsvLines,needsOCR,mergeAcademicLines,recognizeDocument}=await import('../js/ocr.js');
 const header='level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext';
 const word=(x,y,t)=>['5','1','1','1','1','1',x,y,30,15,'95',t].join('\t');
 const tsv=[header,word(20,100,'ABC'),word(58,100,'1234'),word(200,100,'Example'),word(520,101,'B'),word(20,145,'LAB'),word(58,145,'1235'),word(520,145,'A+')].join('\n');
 assert.deepEqual(tsvLines(tsv),['ABC 1234 Example B','LAB 1235 A+']);
 const a=['GRADE SHEET','Subject Code Subject Title Credits Grade','ABC 1234 Example Theory 4','LAB 1235 Example Lab 1 B','Credits Earned: 5 GPA: 8.00'];
 const b=['GRADE SHEET','Subject Code Subject Title Credits Grade','ABC 1234 Example Theory 4 A','LAB 1235 Example Lab 1 A+'];
 assert.equal(needsOCR(a),true);
 const merged=mergeAcademicLines(a,b);assert.match(merged[2],/A \[\[OCR recovered/);assert.match(merged[3],/OCR conflict/);assert(merged.includes(a.at(-1)));
 let tries=0;const result=await recognizeDocument({recognize:async()=>++tries===1?a:b},'mock');assert.equal(tries,2);assert.deepEqual(result,merged);
});
test('targeted grade-cell geometry follows course baselines, not row order guesses',async()=>{
 const {gradeCellTargets}=await import('../js/pdf-import.js');
 const item=(str,x,y,width)=>({str,width,transform:[1,0,0,1,x,y]});
 const items=[item('Subject Code',20,150,45),item('Subject Title',100,150,45),item('Credits',210,150,25),item('Grade',260,150,20),item('ABC',20,130,18),item('1234',45,130,20),item('Example',100,130,40),item('4',220,130,5),item('LAB',20,110,18),item('1235',45,110,20),item('B',268,110,5)];
 const viewport={convertToViewportPoint:(x,y)=>[x*2,(200-y)*2]},lines=['Subject Code Subject Title Credits Grade','ABC 1234 Example 4','LAB 1235 B'];
 const t=gradeCellTargets(items,viewport,lines,600,400);assert.equal(t.length,1);assert.equal(t[0].code,'ABC1234');assert(t[0].left<530&&t[0].left+t[0].width>530);assert(t[0].top<140&&t[0].top+t[0].height>140);
});
