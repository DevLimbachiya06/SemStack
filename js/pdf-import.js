import config from './config.js';
import {createOCR,needsOCR,ocrImage,recognizeDocument,mergeAcademicLines} from './ocr.js';

/* Heuristic PDF table extractor. All rows require human review; source files never leave the browser.
 * Scanned/image-only PDFs need OCR elsewhere, then manual entry or a text-searchable PDF. */

 const ordinals=['FIRST','SECOND','THIRD','FOURTH','FIFTH','SIXTH','SEVENTH','EIGHTH','NINTH','TENTH','ELEVENTH','TWELFTH'];
 const romans=['I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII'];
 function semesterNumber(line){
   const s=line.toUpperCase().replace(/[-–:]/g,' ').trim();
   const before=s.match(/\b([A-Z]+|\d+)\s+SEMESTER\b/),after=s.match(/\bSEMESTER\s+([A-Z]+|\d+)\b/);const token=(before||after)?.[1];
   if(!token)return null;let n=ordinals.indexOf(token)+1;if(!n)n=romans.indexOf(token)+1;if(!n)n=Number(token);return Number.isInteger(n)&&n>=1&&n<=30?n:null;
 }
 function parseLines(lines){
   const rows=[],warnings=[];let sem=1,hasSemester=false,pending=null;
   function finish(){if(!pending)return;let text=pending.text.replace(/\s+/g,' ').trim();
     // Last numeric token is C for an L-T-P-C row, or the standalone credit column.
     const match=text.match(/\s+((?:\d+(?:\.\d+)?\s+){0,3}\d+(?:\.\d+)?)\s*$/);
     let credits='';if(match){const nums=match[1].trim().split(/\s+/);credits=Number(nums.at(-1));text=text.slice(0,match.index).trim();}
     if(!text)text='Review course name';
     const issues=[];if(!hasSemester)issues.push('Confirm semester');if(credits===''||credits<0||credits>40)issues.push('Confirm credits');
     rows.push({semester:pending.sem,code:pending.code,name:text,type:/\b(lab|laboratory|practical|workshop)\b/i.test(text)?'Lab':'Theory',credits:credits===''?'':credits,warning:issues.join(' · ')});pending=null;
   }
   for(const entry of lines){const line=(typeof entry==='string'?entry:entry.text).replace(/\s+/g,' ').trim();if(!line)continue;
     const heading=semesterNumber(line);if(heading){finish();sem=heading;hasSemester=true;continue}
     const code=line.match(/\b([A-Z]{2,6})\s*[- ]?\s*(\d{3,5}[A-Z]?)\b/);
     if(code){finish();pending={sem,code:code[1]+' '+code[2],text:line.slice(code.index+code[0].length).trim()};continue}
     if(pending&&!/^(total|credits?|course|subject|code|page|L\s+T\s+P|MAHE|Manipal|Regulation|Program|School|Department)\b/i.test(line)){
       // Wrapped titles or numeric continuation of the same row; ignore headers/footers.
       if(!/\s+\d+(?:\.\d+)?\s*$/.test(pending.text)&&line.length<180)pending.text+=' '+line;
     }
   }
   finish();if(!hasSemester)warnings.push('No semester headings detected. Rows default to semester 1; review every assignment.');
   if(!rows.length)warnings.push('No course-code rows detected. Add courses manually, or try a text-searchable program structure PDF.');
   if(rows.some(r=>r.warning))warnings.push('Some fields need confirmation. Check all names, credits, types and semester assignments.');
   const seen=new Set();for(const row of rows){const k=row.semester+'|'+row.code;if(seen.has(k)){row.warning+=' Duplicate code';warnings.push('Duplicate course codes found in a semester. Remove repeated header/table copies.')}seen.add(k)}
   return {rows,warnings:[...new Set(warnings)]};
 }
 function positionedRows(items){
   const lines=[];
   // Group positioned PDF text into horizontal table rows, then sort cells left to right.
   for(const item of items){if(!('str' in item)||!item.str.trim())continue;const y=item.transform[5],x=item.transform[4];let row=lines.find(r=>Math.abs(r.y-y)<2.5);if(!row){row={y,cells:[]};lines.push(row)}row.cells.push({x,text:item.str,width:Number(item.width)||0})}
   return lines.sort((a,b)=>b.y-a.y).map(r=>({...r,cells:r.cells.sort((a,b)=>a.x-b.x),text:r.cells.map(c=>c.text).join(' ')}));
 }
 function textLines(items){return positionedRows(items).map(r=>r.text)
 }

 // The transcript text layer may omit a grade even when its printed cell is clear.
 // Use the located Grade header and subject-code baselines to read only those cells.
 export function gradeCellTargets(items,viewport,pageLines,width,height){
  const rows=positionedRows(items),header=rows.find(r=>/(?:subject|course)\s*code/i.test(r.text)&&/credits?/i.test(r.text)&&/\bgrade\b/i.test(r.text));
  if(!header||typeof viewport.convertToViewportPoint!=='function')return [];
  const grade=header.cells.find(c=>/^\s*grade\s*$/i.test(c.text)),credit=header.cells.find(c=>/^\s*credits?\s*$/i.test(c.text));
  if(!grade||!credit||grade.x<=credit.x)return [];
  const codePattern=/^(?:(?:subject|course)\s*code\s*:\s*)?([A-Z]{2,8}\s*[- ]?\d{3,5}[A-Z]?)\b/i,norm=x=>String(x).toUpperCase().replace(/[^A-Z0-9]/g,''),suffix=/(?:^|\s)([A-F][+-]?|PASS|FAIL|O|S|U|P|NP|ABS|AB|I|W)\s*$/i;
  const existing=new Map();pageLines.forEach((line,index)=>{const m=String(line).trim().match(codePattern);if(m)existing.set(norm(m[1]),{index,line})});
  const codes=rows.map(r=>({r,m:r.text.trim().match(codePattern)})).filter(x=>x.m&&x.r.y<header.y);
  const x=viewport.convertToViewportPoint(grade.x+grade.width/2,header.y)[0],cx=viewport.convertToViewportPoint(credit.x+credit.width/2,header.y)[0],half=Math.abs(x-cx)*.39;
  if(!Number.isFinite(half)||half<8)return [];
  const result=[];
  for(let i=0;i<codes.length;i++){const {r,m}=codes[i],entry=existing.get(norm(m[1]));if(!entry||suffix.test(entry.line.replace(/\s*\[\[OCR[^\]]*\]\]/g,'')))continue;
   const prev=i?codes[i-1].r.y:header.y,next=i+1<codes.length?codes[i+1].r.y:r.y-(prev-r.y);const step=Math.min(Math.abs(prev-r.y),Math.abs(r.y-next));if(step<=0)continue;
   const y=viewport.convertToViewportPoint(grade.x,r.y+step*.18)[1],y2=viewport.convertToViewportPoint(grade.x,r.y+step*.18+step*.48)[1],h=Math.abs(y-y2);
   const left=Math.max(0,Math.floor(x-half)),top=Math.max(0,Math.floor(y-h*.75)),right=Math.min(width,Math.ceil(x+half)),bottom=Math.min(height,Math.ceil(y+h*.75));
   if(right-left>=8&&bottom-top>=8)result.push({code:norm(m[1]),index:entry.index,left,top,width:right-left,height:bottom-top});
  }
  return result.slice(0,20);
 }
 async function recoverGradeCells(worker,canvas,items,viewport,lines){
  if(!worker.readWord)return lines;
  const targets=gradeCellTargets(items,viewport,lines,canvas.width,canvas.height),out=[...lines];
  for(const target of targets){let cell;try{cell=document.createElement('canvas');cell.width=target.width*2+32;cell.height=target.height*2+32;const ctx=cell.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,cell.width,cell.height);ctx.drawImage(canvas,target.left,target.top,target.width,target.height,16,16,target.width*2,target.height*2);const grade=await worker.readWord(cell);if(grade&&/^(?:[A-F][+-]?|PASS|FAIL|O|S|U|P|NP|ABS|AB|I|W)$/.test(grade))out[target.index]+=' '+grade+' [[OCR recovered]]'}finally{if(cell)cell.width=cell.height=0}}
  return out;
 }
 async function extract(file,{signal,onProgress=()=>{},ocr=false,forceOCR=false}={}){
   if(file.size>20*1024*1024)throw Error('PDF is larger than 20 MB. Use a smaller program-structure PDF.');
   if(!file.name.toLowerCase().endsWith('.pdf'))throw Error('Choose a PDF file. Export DOCX to PDF first.');
   const pdfConfig=config.pdf;let lib;
   try{
     lib=await new Promise((resolve,reject)=>{
       const cancel=()=>reject(new DOMException('Import cancelled','AbortError'));
       if(signal?.aborted){cancel();return;}
       signal?.addEventListener('abort',cancel,{once:true});
       import(pdfConfig.moduleUrl).then(resolve,reject).finally(()=>signal?.removeEventListener('abort',cancel));
     });
   }catch(error){if(error.name==='AbortError')throw error;throw Error('PDF.js could not load. Check your connection, retry, or add courses manually.')}
   if(signal?.aborted)throw new DOMException('Import cancelled','AbortError');
   lib.GlobalWorkerOptions.workerSrc=pdfConfig.workerUrl;
   const loading=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
   const abort=()=>{void loading.destroy().catch(()=>{})};signal?.addEventListener('abort',abort,{once:true});let doc,ocrWorker,ocrPages=0,ocrWarnings=[];
   try{doc=await loading.promise;if(doc.numPages>150)throw Error('This PDF has over 150 pages. Import just the curriculum pages.');
     const lines=[];for(let n=1;n<=doc.numPages;n++){if(signal?.aborted)throw new DOMException('Import cancelled','AbortError');const page=await doc.getPage(n);const text=await page.getTextContent();let pageLines=textLines(text.items);if(ocr&&needsOCR(pageLines,forceOCR)){if(++ocrPages>30)throw Error('Scan limit: 30 OCR pages per import. Split the PDF and retry.');let canvas;try{ocrWorker??=await createOCR({signal,config:config.ocr,onProgress:(status,progress)=>onProgress(n,doc.numPages,status,progress)});const base=page.getViewport({scale:1}),viewport=page.getViewport({scale:Math.min(4.5,3600/Math.max(base.width,base.height))});canvas=document.createElement('canvas');canvas.width=Math.ceil(viewport.width);canvas.height=Math.ceil(viewport.height);const task=page.render({canvasContext:canvas.getContext('2d'),viewport,background:'#fff'});const cancelRender=()=>task.cancel();signal?.addEventListener('abort',cancelRender,{once:true});try{await task.promise}finally{signal?.removeEventListener('abort',cancelRender)}const recognized=await recognizeDocument(ocrWorker,canvas,{onRetry:()=>onProgress(n,doc.numPages,'Retrying grade columns',0)});if(recognized.length)pageLines=mergeAcademicLines(pageLines,recognized);else if(!pageLines.length)throw Error('No readable text detected on page '+n+'. Try a clearer scan.');pageLines=await recoverGradeCells(ocrWorker,canvas,text.items,viewport,pageLines)}catch(error){if(signal?.aborted||!pageLines.length)throw error;ocrWarnings.push('Page '+n+': OCR unavailable or unclear; retained selectable text. '+error.message)}finally{if(canvas)canvas.width=canvas.height=0}}if(n>1)lines.push('--- PAGE BREAK ---');lines.push(...pageLines);onProgress(n,doc.numPages);page.cleanup()}
     if(!lines.length)throw Error('No selectable text found. Scanned PDFs need OCR. Add courses manually or use a searchable PDF.');
     return {...parseLines(lines),lines,ocrPages,ocrWarnings};
   }catch(error){if(signal?.aborted)throw new DOMException('Import cancelled','AbortError');if(error.name==='PasswordException')throw Error('This PDF is password protected. Import an unlocked copy.');throw error}
   finally{signal?.removeEventListener('abort',abort);await ocrWorker?.close();await loading.destroy()}
 }
async function extractResults(file,options={}){if(/\.pdf$/i.test(file.name))return extract(file,{...options,ocr:true});return ocrImage(file,{signal:options.signal,config:config.ocr,onProgress:(status,progress)=>options.onProgress?.(1,1,status,progress)})}
export {extract,extractResults,parseLines,semesterNumber,textLines};
