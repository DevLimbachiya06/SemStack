/* Heuristic PDF table extractor. All rows require human review; source files never leave the browser.
 * Scanned/image-only PDFs need OCR elsewhere, then manual entry or a text-searchable PDF. */
window.SemStackPDF = (() => {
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
 function textLines(items){
   const lines=[];
   // Group positioned PDF text into horizontal table rows, then sort cells left to right.
   for(const item of items){if(!('str' in item)||!item.str.trim())continue;const y=item.transform[5],x=item.transform[4];let row=lines.find(r=>Math.abs(r.y-y)<2.5);if(!row){row={y,cells:[]};lines.push(row)}row.cells.push({x,text:item.str})}
   return lines.sort((a,b)=>b.y-a.y).map(r=>r.cells.sort((a,b)=>a.x-b.x).map(c=>c.text).join(' '));
 }
 async function extract(file,{signal,onProgress=()=>{}}={}){
   if(file.size>20*1024*1024)throw Error('PDF is larger than 20 MB. Use a smaller program-structure PDF.');
   if(!file.name.toLowerCase().endsWith('.pdf'))throw Error('Choose a PDF file. Export DOCX to PDF first.');
   const config=window.SEMSTACK_CONFIG.pdf;let lib;
   try{
     lib=await new Promise((resolve,reject)=>{
       const cancel=()=>reject(new DOMException('Import cancelled','AbortError'));
       if(signal?.aborted){cancel();return;}
       signal?.addEventListener('abort',cancel,{once:true});
       import(config.moduleUrl).then(resolve,reject).finally(()=>signal?.removeEventListener('abort',cancel));
     });
   }catch(error){if(error.name==='AbortError')throw error;throw Error('PDF.js could not load. Check your connection, retry, or add courses manually.')}
   if(signal?.aborted)throw new DOMException('Import cancelled','AbortError');
   lib.GlobalWorkerOptions.workerSrc=config.workerUrl;
   const loading=lib.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false});
   const abort=()=>{void loading.destroy().catch(()=>{})};signal?.addEventListener('abort',abort,{once:true});let doc;
   try{doc=await loading.promise;if(doc.numPages>150)throw Error('This PDF has over 150 pages. Import just the curriculum pages.');
     const lines=[];for(let n=1;n<=doc.numPages;n++){if(signal?.aborted)throw new DOMException('Import cancelled','AbortError');const page=await doc.getPage(n);const text=await page.getTextContent();lines.push(...textLines(text.items));onProgress(n,doc.numPages);page.cleanup()}
     if(!lines.length)throw Error('No selectable text found. Scanned PDFs need OCR. Add courses manually or use a searchable PDF.');
     return {...parseLines(lines),lines};
   }catch(error){if(signal?.aborted)throw new DOMException('Import cancelled','AbortError');if(error.name==='PasswordException')throw Error('This PDF is password protected. Import an unlocked copy.');throw error}
   finally{signal?.removeEventListener('abort',abort);await loading.destroy()}
 }
 return {extract,parseLines,semesterNumber,textLines};
})();
