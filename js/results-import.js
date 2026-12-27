import {semesterNumber} from './pdf-import.js';
import {internalMax,externalMax,maxGP} from './calc.js';

// The parser accepts only explicitly labelled scores, recognized transcript grade
// columns, or a reviewed pipe-separated layout. It never infers marks from grades.
const key=s=>String(s??'').toUpperCase().replace(/[^A-Z0-9]/g,'');
const number=s=>s==null||String(s).trim()===''?null:Number(String(s).trim());
const field=(line,labels)=>{const m=line.match(new RegExp('(?:^|\\b)(?:'+labels+')\\s*[:=]\\s*(\\d+(?:\\.\\d+)?)(?:\\s*/\\s*(\\d+(?:\\.\\d+)?))?','i'));return m?{value:Number(m[1]),max:m[2]==null?null:Number(m[2])}:null};
const gradePattern=/^(?:[A-F][+-]?|O|S|U|P|NP|PASS|FAIL|ABS|AB|I|W|PENDING)$/i;
const validGrade=(s,scale)=>gradePattern.test(s)||scale.some(g=>g.grade.toUpperCase()===s.toUpperCase());
function score(v,max){return v&&v.max!=null&&v.max>0?Number((v.value/v.max*max).toFixed(6)):v?.value??null}
function locateCode(line,courses){
 for(const c of [...courses].sort((a,b)=>key(b.code).length-key(a.code).length)){
  const normalized=key(c.code);
  if(!normalized)continue;
  const pattern=new RegExp('(?:^|[^A-Z0-9])('+normalized.split('').join('[\\s-]*')+')(?![A-Z0-9])','i');
  const m=line.match(pattern);if(m)return {course:c,code:m[1],after:line.slice(m.index+m[0].length).trim()};
 }
 for(const c of courses){const name=String(c.name||'').trim();if(name.length>=5&&line.toLowerCase().startsWith(name.toLowerCase()))return {course:c,code:c.code,after:line.slice(name.length).trim()}}
 const m=line.match(/^(?:(?:subject|course)\s+code\s*:\s*)?([A-Z]{2,8}\s*[- ]?\d{3,5}[A-Z]?)\b/i);
 return m?{course:null,code:m[1],after:line.slice(m.index+m[0].length).trim()}:null;
}
// Only stitch unmistakable continuation lines. A missing grade is never inferred from GPA.
const cleanLine=raw=>String(raw??'').replace(/[\uE000-\uF8FF]/g,' ').replace(/\s+/g,' ').trim();
const explicitCode=/^(?:(?:subject|course)\s*code\s*:\s*)?[A-Z]{2,8}\s*[- ]?\d{3,5}[A-Z]?\b/i;
const tableEnd=/^(?:total\b|credits\s*earned\b|grading\s*system\b|letter\s*grade\b|grade\s*points\b|entered\s*by\b|verified\s*by\b|\*\s*credits)/i;
export function stitchResultLines(lines,scale){
 const out=[];let gradeTable=false;
 for(const raw of lines){
  const text=cleanLine(raw);if(!text)continue;
  if(/^(?:<PARSED TEXT FOR PAGE|--- PAGE BREAK)/i.test(text)){gradeTable=false;out.push({text});continue}
  if(tableEnd.test(text))gradeTable=false;
  if(/(?:subject|course)\s*(?:code|name|title).*\bgrade\b/i.test(text)&&!text.includes(':'))gradeTable=true;
  const prev=out.at(-1);
  if(prev&&explicitCode.test(prev.text)&&!prev.text.includes('[[OCR conflict')) {
   if(/^marks\s*obtained\s*[:=]\s*\d+(?:\.\d+)?(?:\s*\/\s*\d+(?:\.\d+)?)?$/i.test(text)&&!/:\s*\d+(?:\.\d+)?\s*$/.test(prev.text)){prev.text+=' '+text;prev.review='Score recovered from continuation line';continue}
   const orphan=text.match(/^(?:(\d+(?:\.\d+)?\*?)\s+)?([A-Z][A-Z+-]*)$/i);
   const tail=prev.text.match(/(?:\s|^)([A-Za-z][A-Za-z+-]*)$/)?.[1];
   if(gradeTable&&orphan&&validGrade(orphan[2],scale)&&(!tail||!validGrade(tail,scale))){prev.text+=' '+text;prev.review='Grade recovered from adjacent line; verify placement';continue}
  }
  out.push({text});
 }
 return out;
}
export function parseResults(lines,courses,scale,selectedSemester,{otherCourses=[]}={}){
 const rows=[],warnings=[],summary=[];let sem=null,header='unknown',columns=[],termFootnotes=[];
 const term=line=>semesterNumber(line.replace(/\b(FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)(SEMESTER)\b/gi,'$1 $2'));
 for(const raw of stitchResultLines(lines,scale)){
  const hasConflict=/\[\[OCR conflict/i.test(raw.text),hasRecovery=/\[\[OCR recovered/i.test(raw.text),line=raw.text.replace(/\s*\[\[OCR[^\]]*\]\]/g,'');if(/^(?:<PARSED TEXT FOR PAGE|--- PAGE BREAK)/i.test(line)){header='unknown';columns=[];continue}
  const heading=term(line);if(heading){sem=heading;header='unknown';columns=[]}
  if(/(?:grade\s*sheet|subject\s*code.*(?:credits?\s*)grade\b)/i.test(line))header='grades';
  if(/\binternal marks\b/i.test(line)&&!line.includes(':'))header='internal';
  if(/(?:subject|course)\s*(?:code|name|title)/i.test(line)&&!line.includes(':')&&/\b(?:credits?|grade|marks|internal|total|exam|achieved|external)\b/i.test(line)){const labels=[...line.matchAll(/\b(grade\s*points?|credits?|internal(?:\s+marks)?|coursework|external(?:\s+marks)?|end[- ]?sem(?:ester)?(?:\s+marks)?|exam(?:\s+marks)?|total(?:\s+marks)?|achieved(?:\s+score)?|grade)\b/gi)].map(m=>m[0].toLowerCase());columns=labels.map(v=>/^grade\s*points?/.test(v)?'gp':v.startsWith('grade')?'grade':v.startsWith('credit')?'credit':/internal|coursework/.test(v)?'internal':/external|exam|end/.test(v)?'external':'total');continue}
  if(sem!=null&&sem!==Number(selectedSemester))continue;
  termFootnotes.push(line);
  const gpa=line.match(/(?:^|\b)(?:SGPA|GPA|Semester\s+GPA)\s*[:=]\s*(\d+(?:\.\d+)?)/i);
  if(gpa&&!/\bCGPA\b/i.test(line))summary.push(Number(gpa[1]));
  if(tableEnd.test(line)||gpa){columns=[];if(header==='grades')header='closed';continue}if(header==='closed')continue;
  let match=locateCode(line,courses);if(!match&&!columns.length)continue;
  if(!match&&!/^[A-Z][A-Z0-9 &()\/-]+(?:\s+[A-Z][A-Z0-9 &()\/-]+)+/i.test(line))continue;
  const {course:c,code,after}=match||{course:null,code:'',after:line},im=c?internalMax(c):100,em=c?externalMax(c):100;
  const elsewhere=!c&&code?otherCourses.filter(x=>key(x.code)===key(code)):[];const moveCandidate=elsewhere.length===1?elsewhere[0]:null;
  const row={courseId:c?.id||'',code:c?.code||code,moveCandidate:moveCandidate?{id:moveCandidate.id,semester:moveCandidate.semester,name:moveCandidate.name,credits:moveCandidate.credits,internalMax:internalMax(moveCandidate),type:moveCandidate.type||'Theory'}:null,move:false,internal:null,external:null,total:null,grade:'',gp:null,exclude:!!c?.excludeGPA,selected:!!c,warning:c?'':'Unmatched course - add it or match existing',create:false,newCode:code,newName:c?.name||'',newCredits:'',newType:'Theory',newInternalMax:''};
  const pipe=line.split('|').map(x=>x.trim());
  if(pipe.length>=3&&key(pipe[0])===key(code)){
   [row.internal,row.external,row.total]=pipe.slice(1,4).map(number);row.grade=pipe[4]||'';row.gp=number(pipe[5]);row.exclude=pipe[6]?.toLowerCase()==='yes'||row.exclude;
  }else{
   const intern=field(after,'internal(?: marks)?|coursework|sessional'),exam=field(after,'external(?: marks)?|exam(?: marks)?|end[- ]?sem(?:ester)?(?: marks)?'),total=field(after,'total(?: marks)?|overall(?: marks)?|achieved(?: score)?|final(?: score)?');
   row.internal=c?score(intern,im):intern?.value??null;row.external=c?score(exam,em):exam?.value??null;row.sourceInternalMax=intern?.max??null;row.sourceInternalValue=intern?.value??null;row.sourceExternalMax=exam?.max??null;row.sourceExternalValue=exam?.value??null;row.total=score(total,100);
   if(header==='internal'||/\bsubject\s+code\s*:/i.test(line)){const m=field(after,'marks obtained');if(m&&row.internal==null){row.internal=c?score(m,im):m.value;row.sourceInternalMax=m.max;row.sourceInternalValue=m.value}}
   const gp=field(after,'grade points?|GP');row.gp=gp?.value??null;
   const explicit=after.match(/\bgrade\s*[:=]\s*([A-Za-z0-9+-]+)/i);
   const tail=after.match(/(?:\s|^)([A-Za-z][A-Za-z+-]*)$/)?.[1];
   if(explicit)row.grade=explicit[1].toUpperCase();
   else if(header==='grades'&&tail&&validGrade(tail,scale))row.grade=tail.toUpperCase();
   if(header==='grades'&&/\d\*\s+(?:PASS|P|S)\s*$/i.test(after))row.exclude=true;
   if(columns.length>=2&&!after.includes(':')){const cells=after.split(/\s+/).slice(-columns.length);const parsed={};let valid=cells.length===columns.length;for(let i=0;i<columns.length&&valid;i++){const v=cells[i],col=columns[i];if(col==='grade'){valid=validGrade(v,scale);parsed.grade=v.toUpperCase()}else if(v==='-'){parsed[col]=null}else if(/^\d+(?:\.\d+)?\*?$/.test(v)){parsed[col]=Number(v.replace('*',''));if(col==='credit'&&v.endsWith('*'))parsed.exclude=true}else valid=false}if(valid){if(parsed.credit!=null)row.newCredits=parsed.credit;delete parsed.credit;Object.assign(row,parsed);if(!c)row.newName=after.split(/\s+/).slice(0,-columns.length).join(' ')}}
  }
  if(!c&&!row.newName&&code){row.newName=after.split(/\b(?:marks obtained|internal(?: marks)?|coursework|external(?: marks)?|exam(?: marks)?|total(?: marks)?|grade(?: points)?)\s*[:=]/i)[0].replace(/\s+\d+(?:\.\d+)?\*?\s+[A-Za-z][A-Za-z+-]*$/,'').trim();if(row.newName.includes('|'))row.newName=''}
  if(!c){row.newType=/\b(lab|laboratory|practical|workshop)\b/i.test(row.newName)?'Lab':'Theory';if(row.sourceInternalMax!=null&&row.sourceExternalMax!=null&&row.sourceInternalMax+row.sourceExternalMax===100)row.newInternalMax=row.sourceInternalMax;if(!match&&[row.internal,row.external,row.total,row.gp].every(v=>v==null)&&!row.grade)continue}
  if(moveCandidate){row.newName=moveCandidate.name;row.newCredits=row.newCredits===''?moveCandidate.credits:row.newCredits;row.newInternalMax=internalMax(moveCandidate);row.newType=moveCandidate.type||'Theory';row.warning='Existing course in semester '+moveCandidate.semester+'; move or match it instead of duplicating.'}
  if(row.grade&&row.gp==null){const band=scale.find(g=>g.grade.toUpperCase()===row.grade.toUpperCase());if(band&&!row.exclude)row.gp=band.gp;else if(!row.exclude)row.warning='Confirm grade points or exclusion'}
  if([row.internal,row.external,row.total,row.gp].every(v=>v==null)&&!row.grade){row.selected=false;row.warning='No readable score or grade; enter manually'}
  if(row.internal>im||row.external>em||row.total>100||row.gp>maxGP(scale)){row.selected=false;row.warning='Score exceeds configured maximum; review'}
  if(raw.review){row.warning=[row.warning,raw.review].filter(Boolean).join(' | ');if(raw.review.includes('Grade'))row.selected=false}
  if(hasConflict){row.selected=false;row.warning='Text and OCR disagree; verify the original document.'}else if(hasRecovery){row.selected=false;row.warning=[row.warning,'Recovered by OCR; verify against the document'].filter(Boolean).join(' | ')}
  if(rows.some(r=>r.courseId&&r.courseId===row.courseId)){row.selected=false;row.warning='Duplicate course - review before importing'}
  rows.push(row);if(rows.length>=300){warnings.push('Preview limited to 300 rows. Import smaller sections.');break}
 }
 const footnotes=termFootnotes.join(' ').replace(/\s+/g,' ');for(const row of rows){const codeKey=key(row.code);if(!codeKey)continue;const codePattern=codeKey.split('').join('\\s*');if(new RegExp('credits\\s*of\\s*'+codePattern+'\\s*(?:subject)?\\s*are\\s*not\\s*considered\\s*for\\s*GPA','i').test(footnotes)){row.exclude=true;if(/^(?:PASS|P|S)$/i.test(row.grade))row.gp=null;if(row.warning==='Confirm grade points or exclusion')row.warning='GPA exclusion detected in transcript footnote';}}
 const values=[...new Set(summary)];
 if(values.length>1)warnings.push('Multiple semester GPA values detected; enter the correct value manually.');
 if(!rows.length)warnings.push('No identifiable course rows. Choose the correct semester, paste structured text, or add a row manually.');
 if(rows.some(r=>r.warning))warnings.push('Review unreadable, unmatched or duplicate rows.');
 return {rows,gpa:values.length===1?values[0]:null,warnings};
}

export function prepareResults(rows,courses,scale,{gpa=null,completed=false,createId=()=>globalThis.crypto.randomUUID(),otherCourses=[]}={}){
 const entries=[],created=[],moves=[],seen=new Set(),codes=new Set(courses.map(c=>key(c.code))),limit=maxGP(scale);
 const checked=(v,max,label)=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);if(!Number.isFinite(n)||n<0||n>max)throw Error(label+' must be between 0 and '+max+'.');return n};
 for(const row of rows.filter(r=>r.selected)){
  let c=courses.find(c=>c.id===row.courseId);if(row.move){if(row.create)throw Error('Choose either move or create.');c=otherCourses.find(x=>x.id===row.moveCandidate?.id&&x.semester===row.moveCandidate?.semester&&key(x.code)===key(row.code));if(!c)throw Error('Course move is no longer available. Reopen the importer.');if(codes.has(key(c.code)))throw Error('Course '+c.code+' already exists in this semester.');codes.add(key(c.code));moves.push({id:c.id,from:c.semester})}if(row.create){const code=String(row.newCode||'').trim(),name=String(row.newName||'').trim();if(!code||!name||!key(code)||code.length>40||name.length>240)throw Error('New courses need a valid code and name.');if(codes.has(key(code)))throw Error('Course '+code+' already exists; match the existing course instead.');const credits=checked(row.newCredits,40,code+' credits'),weight=checked(row.newInternalMax,100,code+' internal weight');if(credits==null||weight==null)throw Error(code+': enter credits and coursework weight.');c={id:createId(),code,name,credits,type:row.newType==='Lab'?'Lab':'Theory',internalMax:weight,externalMinimum:0,externalStep:row.newType==='Lab'?1:.5,internal:null,external:null,excludeGPA:!!row.exclude};codes.add(key(code));created.push(c)}if(!c)throw Error('Match every selected row or choose Add as new course.');
  if(seen.has(c.id))throw Error('Duplicate result for '+c.code+'.');seen.add(c.id);
  const internal=checked(row.internal,internalMax(c),c.code+' internal');
  const external=checked(row.external,externalMax(c),c.code+' exam');
  const total=checked(row.total,100,c.code+' total');
  const gp=checked(row.gp,limit,c.code+' grade points'),grade=String(row.grade||'').trim().slice(0,16),exclude=!!row.exclude;
  if(grade&&gp==null&&!exclude)throw Error(c.code+': enter grade points or confirm GPA exclusion.');
  if(internal!=null&&external!=null&&total!=null&&Math.abs(internal+external-total)>.01)throw Error(c.code+': component marks do not add up to the achieved total.');
  if([internal,external,total,gp].every(v=>v==null)&&!grade&&!row.create&&!row.move)throw Error(c.code+': enter a result or deselect the row.');
  const patch={};if(internal!=null)patch.internal=internal;if(external!=null)patch.external=external;if(total!=null)patch.officialTotal=total;
  if(grade)patch.officialGrade=grade;if(gp!=null)patch.officialGP=gp;if(grade||gp!=null||exclude)patch.excludeGPA=exclude;
  entries.push({id:c.id,patch});
 }
 const override=checked(gpa,limit,'Semester GPA');
 if(!entries.length&&override==null&&!completed)throw Error('Select at least one result or enter a semester GPA.');
 return {entries,created,moves,override,completed:!!completed};
}
