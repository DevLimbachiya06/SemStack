/* Browser-local OCR. Only the engine and model are downloaded, never document content. */
const defaults={
 moduleUrl:'https://cdn.jsdelivr.net/npm/tesseract.js@5.0.0/dist/tesseract.esm.min.js',
 workerPath:'https://cdn.jsdelivr.net/npm/tesseract.js@5.0.0/dist/worker.min.js',
 corePath:'https://cdn.jsdelivr.net/npm/tesseract.js-core@5.0.0',
 langPath:'https://tessdata.projectnaptha.com/4.0.0'
};
const cancelled=()=>new DOMException('Import cancelled','AbortError');
function abortable(promise,signal){
 if(!signal)return promise;
 if(signal.aborted)return Promise.reject(cancelled());
 return new Promise((resolve,reject)=>{
  const abort=()=>reject(cancelled());signal.addEventListener('abort',abort,{once:true});
  Promise.resolve(promise).then(resolve,reject).finally(()=>signal.removeEventListener('abort',abort));
 });
}
const codeRow=/^(?:(?:subject|course)\s*code\s*:\s*)?([A-Z]{2,8}\s*[- ]?\d{3,5}[A-Z]?)\b/i;
const gradeTail=/(?:^|\s)([A-F][+-]?|O|S|U|P|NP|PASS|FAIL|ABS|AB|I|W)\s*$/i;
const scoreTail=/marks\s*obtained\s*[:=]\s*(\d+(?:\.\d+)?)/i;
const norm=s=>String(s).toUpperCase().replace(/[^A-Z0-9]/g,'');
export function academicCoverage(lines){
 const gradeSheet=/grade\s*sheet|subject\s*code.*credits?.*grade/i.test(lines.join(' '));
 const rows=new Map();
 for(let i=0;i<lines.length;i++){const l=String(lines[i]).replace(/\s*\[\[OCR[^\]]*\]\]/g,'').trim(),m=l.match(codeRow);if(!m)continue;let source=l;const next=String(lines[i+1]||'').trim();if(/^marks\s*obtained\s*[:=]/i.test(next))source+=' '+next;const grade=gradeSheet?source.match(gradeTail)?.[1]?.toUpperCase():null,score=source.match(scoreTail)?.[1]??null;rows.set(norm(m[1]),{index:i,line:l,grade,score});}
 const covered=[...rows.values()].filter(r=>gradeSheet?r.grade:r.score!=null).length;
 return {gradeSheet,rows,covered,missing:rows.size-covered};
}
export function needsOCR(lines,force=false){const a=academicCoverage(lines);return force||lines.join(' ').replace(/[^\p{L}\p{N}]/gu,'').length<40||(a.gradeSheet&&a.missing>0)}
// TSV word geometry reunites grade and credit columns with the correct horizontal row.
export function tsvLines(tsv){
 const words=String(tsv||'').split(/\r?\n/).slice(1).map(l=>l.split('\t')).filter(c=>c[0]==='5'&&c.slice(11).join(' ').trim()).map(c=>({x:Number(c[6]),y:Number(c[7]),w:Number(c[8]),h:Number(c[9]),text:c.slice(11).join(' ').trim()})).filter(w=>[w.x,w.y,w.w,w.h].every(Number.isFinite)&&w.h>0&&w.w>0);
 if(!words.length)return [];
 const heights=words.map(w=>w.h).sort((a,b)=>a-b),median=heights[Math.floor(heights.length/2)],rows=[];
 for(const w of words.sort((a,b)=>(a.y+a.h/2)-(b.y+b.h/2))){const center=w.y+w.h/2;let row=rows.find(r=>Math.abs(r.center-center)<=Math.max(3,Math.min(median*.48,w.h*.55)));if(!row){row={center,words:[]};rows.push(row)}row.words.push(w);row.center=row.words.reduce((n,x)=>n+x.y+x.h/2,0)/row.words.length}
 return rows.sort((a,b)=>a.center-b.center).map(r=>r.words.sort((a,b)=>a.x-b.x).map(w=>w.text).join(' '));
}
// Prefer richer recognition while retaining independently readable values. Never resolve a disagreement silently.
export function mergeAcademicLines(original,recognized){
 if(!recognized.length)return original;if(!original.length)return recognized;
 const first=academicCoverage(original),second=academicCoverage(recognized);
 if(!first.rows.size&&!second.rows.size)return original.join(' ').length>=recognized.join(' ').length?original:recognized;
 if(!first.rows.size)return recognized;if(!second.rows.size)return original;
 const base=original,other=second,main=first;
 const result=[...base];
 for(const [code,row] of main.rows){const alt=other.rows.get(code);if(!alt)continue;
  if(main.gradeSheet||other.gradeSheet){if(row.grade&&alt.grade&&row.grade!==alt.grade)result[row.index]+=' [[OCR conflict: '+row.grade+' / '+alt.grade+']]';else if(!row.grade&&alt.grade)result[row.index]+=' '+alt.grade+' [[OCR recovered]]';}
  else if(row.score!=null&&alt.score!=null&&Number(row.score)!==Number(alt.score))result[row.index]+=' [[OCR conflict: '+row.score+' / '+alt.score+']]';
  else if(row.score==null&&alt.score!=null)result[row.index]+=' Marks Obtained: '+alt.score+' [[OCR recovered]]';
 }
 const added=[...other.rows].filter(([code,row])=>!main.rows.has(code)&&(other.gradeSheet?!!row.grade:row.score!=null)).map(([,r])=>r.line+' [[OCR recovered]]');if(added.length){const end=result.findIndex(l=>/^\s*(?:total\b|credits\s*earned\b|grading\s*system\b)/i.test(l));result.splice(end<0?result.length:end,0,...added)}
 return result;
}
function contrastCanvas(input){if(!input?.getContext||typeof document==='undefined')return null;const canvas=document.createElement('canvas');canvas.width=input.width;canvas.height=input.height;const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(input,0,0);const frame=context.getImageData(0,0,canvas.width,canvas.height),data=frame.data,hist=new Uint32Array(256);for(let i=0;i<data.length;i+=4){const v=Math.round(.299*data[i]+.587*data[i+1]+.114*data[i+2]);hist[v]++}const pixels=data.length/4;let lo=0,hi=255,sum=0;for(;lo<255;lo++){sum+=hist[lo];if(sum>=pixels*.005)break}sum=0;for(;hi>0;hi--){sum+=hist[hi];if(sum>=pixels*.05)break}if(hi-lo>25){for(let i=0;i<data.length;i+=4){const v=Math.max(0,Math.min(255,Math.round((.299*data[i]+.587*data[i+1]+.114*data[i+2]-lo)*255/(hi-lo))));data[i]=data[i+1]=data[i+2]=v}context.putImageData(frame,0,0)}return canvas}
export async function recognizeDocument(worker,image,{onRetry=()=>{}}={}){
 const first=await worker.recognize(image,{psm:3});const coverage=academicCoverage(first);
 if(coverage.gradeSheet&&coverage.missing>0){onRetry();const enhanced=contrastCanvas(image);try{const second=await worker.recognize(enhanced||image,{psm:6});return mergeAcademicLines(first,second)}finally{if(enhanced)enhanced.width=enhanced.height=0}}
 return first;
}
export async function createOCR({signal,onProgress=()=>{},config={},load=uri=>import(uri)}={}){
 if(signal?.aborted)throw cancelled();const urls={...defaults,...config};let worker,closed=false;
 const close=async()=>{closed=true;signal?.removeEventListener('abort',onAbort);if(worker){const w=worker;worker=null;await w.terminate().catch(()=>{})}};
 const onAbort=()=>void close();signal?.addEventListener('abort',onAbort,{once:true});
 try{
  const lib=await abortable(load(urls.moduleUrl),signal);
  const createWorker=lib.createWorker||lib.default?.createWorker;
  if(!createWorker)throw Error('OCR module unavailable.');
  const pending=Promise.resolve(createWorker('eng',1,{workerPath:urls.workerPath,corePath:urls.corePath,langPath:urls.langPath,logger:m=>onProgress(m.status||'Recognizing text',Number(m.progress)||0)})).then(async w=>{if(closed||signal?.aborted){await w.terminate().catch(()=>{});throw cancelled()}worker=w;return w});
  await abortable(pending,signal);
  return {async recognize(image,{psm=3}={}){if(closed||signal?.aborted)throw cancelled();if(worker.setParameters)await abortable(worker.setParameters({tessedit_pageseg_mode:String(psm),preserve_interword_spaces:'1',user_defined_dpi:'300',tessedit_char_whitelist:''}),signal);const result=await abortable(worker.recognize(image,{}, {text:true,tsv:true}),signal);const plain=String(result.data?.text||'').split(/\r?\n/).map(s=>s.trim()).filter(Boolean),geometry=tsvLines(result.data?.tsv);return geometry.length?mergeAcademicLines(plain,geometry):plain},async readWord(image){if(closed||signal?.aborted)throw cancelled();const recognizeWord=async(img,mode)=>{if(worker.setParameters)await abortable(worker.setParameters({tessedit_pageseg_mode:String(mode),tessedit_char_whitelist:'ABCDEFOPSUWNI+-abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ',user_defined_dpi:'300'}),signal);const result=await abortable(worker.recognize(img),signal);const token=String(result.data?.text||'').trim().toUpperCase();return Number(result.data?.confidence)>=70&&/^(?:[A-F][+-]?|PASS|FAIL|O|S|U|P|NP|ABS|AB|I|W)$/.test(token)?token:null};const first=await recognizeWord(image,8);if(first)return first;const enhanced=contrastCanvas(image);try{return await recognizeWord(enhanced||image,10)}finally{if(enhanced)enhanced.width=enhanced.height=0}},close};
 }catch(error){await close();if(signal?.aborted||error.name==='AbortError')throw cancelled();throw Error('OCR could not start. Connect to the internet to download the OCR engine and English model, or paste extracted text.')}
}
export async function ocrImage(file,{signal,onProgress,config}={}){
 if(file.size>20*1024*1024)throw Error('Image exceeds 20 MB.');
 if(!/\.(png|jpe?g|webp|bmp)$/i.test(file.name))throw Error('Choose a PDF, PNG, JPEG, WebP or BMP image.');
 const bitmap=await createImageBitmap(file);const canvas=document.createElement('canvas');const ratio=Math.min(1,3600/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
 let worker;try{worker=await createOCR({signal,onProgress,config});const lines=await recognizeDocument(worker,canvas,{onRetry:()=>onProgress?.('Retrying grade columns',0)});if(!lines.length)throw Error('No readable text found. Try a clearer image or manual entry.');return {lines,ocrPages:1}}finally{await worker?.close();canvas.width=canvas.height=0}
}
