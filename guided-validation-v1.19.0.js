import { validReliabilityEvidence } from './movement-reliability-v1.19.0.js';

export const VALIDATION_SESSION_CONTRACT='pinch.guided-validation.v1';
export const VALIDATION_ATTEMPT_CONTRACT='pinch.validation-attempt.v1';
const copy=value=>structuredClone(value);
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const id=value=>typeof value==='string'&&value.length>0&&value.length<=160&&!/[\u0000-\u001f\u007f]/.test(value);
const label=value=>id(value)&&value.trim()&&value.length<=80;
const date=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value));
const key=()=>globalThis.crypto?.randomUUID?.()||`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
const scopeFields=['kind','modelId','source','profileId','hand','revisionKey','extractorKey','labels','teachingKeys'];
const receiptFields=['requestId','stepIndex','attemptId','evidenceKey','at','expected','actual'];
const issueFields=['requestId','stepIndex','message','at'];
const planFields=['contract','id','scope','labels','takes','negatives','startedAt','endedAt','receipts','issues'];
export function validValidationTag(value){return exact(value,['contract','sessionId','requestId','stepIndex'])&&value.contract===VALIDATION_ATTEMPT_CONTRACT&&id(value.sessionId)&&id(value.requestId)&&Number.isInteger(value.stepIndex)&&value.stepIndex>=0&&value.stepIndex<100;}
function validScope(s){return exact(s,scopeFields)&&['hand','body'].includes(s.kind)&&id(s.modelId)&&['camera','simulated'].includes(s.source)
  &&(s.kind==='hand'?id(s.profileId)&&['left','right','both'].includes(s.hand):s.profileId===null&&s.hand===null)
  &&id(s.revisionKey)&&id(s.extractorKey)&&Array.isArray(s.labels)&&s.labels.length<=32&&s.labels.every(label)&&new Set(s.labels).size===s.labels.length
  &&Array.isArray(s.teachingKeys)&&s.teachingKeys.length<=100&&s.teachingKeys.every(id);}
function coreScope(a,b){return !!a&&!!b&&['kind','source','profileId','hand'].every(k=>a[k]===b[k]);}
function steps(p){const result=[];for(let round=0;round<p.takes;round++)for(const name of p.labels)result.push({expected:name,round:round+1});for(let i=0;i<p.negatives;i++)result.push({expected:null,round:i+1});return result;}
function validPlan(p){
  if(!exact(p,planFields)||p.contract!==VALIDATION_SESSION_CONTRACT||!id(p.id)||!validScope(p.scope)||!Array.isArray(p.labels)||!p.labels.length||p.labels.length>32
    ||!p.labels.every(name=>p.scope.labels.includes(name))||new Set(p.labels).size!==p.labels.length||![p.takes,p.negatives].every(v=>Number.isInteger(v)&&v>=1&&v<=10)
    ||p.labels.length*p.takes+p.negatives>100||!date(p.startedAt)||!(p.endedAt===null||date(p.endedAt)&&p.endedAt>=p.startedAt)
    ||!Array.isArray(p.receipts)||!Array.isArray(p.issues)||p.issues.length>40)return false;
  const sequence=steps(p),ids=new Set(),requests=new Set(),evidence=new Set();let previous=p.startedAt;
  if(p.receipts.length>sequence.length)return false;
  for(let i=0;i<p.receipts.length;i++){const r=p.receipts[i];if(!exact(r,receiptFields)||r.stepIndex!==i||!id(r.requestId)||!id(r.attemptId)||!id(r.evidenceKey)||ids.has(r.attemptId)||requests.has(r.requestId)||evidence.has(r.evidenceKey)||p.scope.teachingKeys.includes(r.evidenceKey)
    ||!date(r.at)||r.at<previous||r.expected!==sequence[i].expected||!(r.actual===null||p.scope.labels.includes(r.actual)))return false;ids.add(r.attemptId);requests.add(r.requestId);evidence.add(r.evidenceKey);previous=r.at;}
  return p.issues.every(r=>exact(r,issueFields)&&id(r.requestId)&&Number.isInteger(r.stepIndex)&&r.stepIndex>=0&&r.stepIndex<sequence.length&&typeof r.message==='string'&&r.message.length<=300&&date(r.at)&&r.at>=p.startedAt);
}
function outcome(r){return r.expected===null?(r.actual?`Other movement matched ${r.actual}. This counts as an unwanted match.`:'Other movement stayed separate.')
  :r.actual===r.expected?`${r.expected} matched.`:r.actual?`Expected ${r.expected}; recognized ${r.actual}. This counts as a wrong-name match.`:`${r.expected} was not recognized. This valid test counts as a miss.`;}

/** A guided session owns a bounded sequence of fresh test summaries. It has no
 * camera, teaching, threshold, event or action authority. */
export class GuidedValidationSession {
  constructor({storage,key:storageKey='pinch-guided-validation-v1',clock=()=>new Date().toISOString(),idFactory=key}={}){
    this.storage=storage;this.key=storageKey;this.clock=clock;this.idFactory=idFactory;this.plan=null;this.error=null;this.readOnly=false;
    try{this.storage=storage===undefined?globalThis.localStorage:storage;this.reload();}catch(error){this.error=error;this.readOnly=true;}
  }
  reload(){try{const raw=this.storage?.getItem(this.key);if(!raw){this.plan=null;this.error=null;this.readOnly=false;return;}if(raw.length>200000)throw Error('Saved validation session is too large.');const plan=JSON.parse(raw);if(!validPlan(plan))throw Error('Saved validation session could not be read. Existing data was preserved.');this.plan=plan;this.error=null;this.readOnly=false;}catch(error){this.error=error;this.readOnly=true;if(this.plan&&!this.plan.endedAt)this.plan.endedAt=this.now();}return this.plan;}
  now(){const values=[this.clock(),this.plan?.startedAt,this.plan?.receipts.at(-1)?.at,this.plan?.issues.at(-1)?.at].map(Date.parse).filter(Number.isFinite);return new Date(Math.max(...values)).toISOString();}
  persist(){try{if(this.readOnly)throw Error('Saved session is unreadable; export this visit before leaving.');if(!this.storage)throw Error('Session storage is unavailable; export before leaving.');this.storage.setItem(this.key,JSON.stringify(this.plan));this.error=null;}catch(error){this.error=error;}}
  start(scope,{labels=scope?.labels,takes=3,negatives=3}={}){
    if(!validScope(scope))throw Error('Teach a named movement before starting validation.');
    const plan={contract:VALIDATION_SESSION_CONTRACT,id:`validation-${this.idFactory()}`,scope:copy(scope),labels:Array.isArray(labels)?[...labels].sort():labels,takes:Number(takes),negatives:Number(negatives),startedAt:this.clock(),endedAt:null,receipts:[],issues:[]};
    if(!validPlan(plan))throw Error('Choose taught movements, 1–10 takes per movement and 1–10 other-movement tests, up to 100 tests total.');
    this.plan=plan;this.persist();return this.status(scope);
  }
  end(){if(this.plan&&!this.plan.endedAt){this.plan.endedAt=this.now();this.persist();}return this.plan;}
  status(scope){
    const p=this.plan;if(!p)return {phase:'empty',active:false,completed:0,total:0,next:null,movements:[],negative:{attempts:0,unwanted:0},feedback:'Choose movements and a test count to begin.',issues:[],persistence:this.error?.message||null};
    const sequence=steps(p),complete=p.receipts.length===sequence.length;
    const phase=p.endedAt?'ended':!coreScope(p.scope,scope)?'scope-mismatch':p.scope.modelId!==scope?.modelId||p.scope.revisionKey!==scope?.revisionKey||p.scope.extractorKey!==scope?.extractorKey?'model-changed':complete?'complete':'active';
    const movements=p.labels.map(name=>{const rows=p.receipts.filter(r=>r.expected===name),correct=rows.filter(r=>r.actual===name).length;return {label:name,attempts:rows.length,correct,missed:rows.length-correct,unknown:rows.filter(r=>r.actual===null).length,confused:rows.filter(r=>r.actual!==null&&r.actual!==name).length};});
    const negative=p.receipts.filter(r=>r.expected===null),last=p.receipts.at(-1),issue=p.issues.at(-1);
    return {phase,active:phase==='active',sessionId:p.id,source:p.scope.source,scope:copy(p.scope),labels:[...p.labels],takes:p.takes,negatives:p.negatives,completed:p.receipts.length,total:sequence.length,
      next:phase==='active'?{...sequence[p.receipts.length],index:p.receipts.length}:null,movements,negative:{attempts:negative.length,unwanted:negative.filter(r=>r.actual!==null).length},issues:copy(p.issues),
      feedback:phase==='scope-mismatch'?'This session belongs to another source, profile or hand. Return to it, or start a new session here.':phase==='model-changed'?'Teaching examples changed. Keep these results and start a fresh session with the new model.':issue&&(!last||issue.at>=last.at)?`${issue.message} This take did not advance the session.`:last?outcome(last):'Record the prompted movement after your saved countdown.',
      boundary:'Observed test counts only. Unknown and wrong-name results are misses; they still count as completed valid tests. Tests never teach automatically or trigger actions.',persistence:this.error?.message||null};
  }
  request(scope){const state=this.status(scope);if(!state.active)throw Error(state.phase==='model-changed'?state.feedback:'Start a guided session in the current context first.');return {contract:VALIDATION_ATTEMPT_CONTRACT,sessionId:this.plan.id,requestId:`test-${this.idFactory()}`,stepIndex:state.next.index};}
  forCapture(scope){return this.plan&&!this.plan.endedAt&&this.plan.receipts.length<steps(this.plan).length&&coreScope(this.plan.scope,scope)?this.request(scope):null;}
  isCurrent(tag,scope){if(!tag)return true;const state=this.status(scope);return validValidationTag(tag)&&state.active&&tag.sessionId===state.sessionId&&tag.stepIndex===state.next.index;}
  noteIssue(tag,message,{persist=true}={}){const p=this.plan;if(!p||!validValidationTag(tag)||tag.sessionId!==p.id||tag.stepIndex>=steps(p).length||p.receipts.some(r=>r.requestId===tag.requestId)||p.issues.some(r=>r.requestId===tag.requestId))return false;
    p.issues.push({requestId:tag.requestId,stepIndex:tag.stepIndex,message:String(message).slice(0,300),at:this.now()});p.issues=p.issues.slice(-40);if(persist)this.persist();return true;}
  normalize(row,{strict=true}={}){
    const p=this.plan,s=p?.scope;if(!s||!row||row.source!==s.source||s.kind==='hand'&&(row.profileId!==s.profileId||row.hand!==s.hand||row.origin!==(s.source==='camera'?'live-capture':'simulated')))return null;
    const at=s.kind==='hand'?row.created_at:row.createdAt,attemptId=s.kind==='hand'?row.sampleId:row.attemptId;
    if(!date(at)||!id(attemptId)||typeof row.similarity!=='number'||!Number.isFinite(row.similarity)||row.similarity<0||row.similarity>1||s.kind==='body'&&row.interrupted!==false||!validReliabilityEvidence(row.reliability)||row.reliability.extractorKey!==s.extractorKey||strict&&(row.modelId!==s.modelId||row.reliability.revisionKey!==s.revisionKey))return null;
    const expected=row.expectedKind==='negative'?null:row.expectedKind==='positive'?row.expectedLabel:undefined;
    const actual=s.kind==='hand'?(row.accepted===true?row.label:row.accepted===false?null:undefined):row.recognizedLabel;
    if(!(expected===null||label(expected))||!(actual===null||label(actual)))return null;
    return {attemptId,evidenceKey:row.reliability.evidenceKey,at,expected,actual};
  }
  accept(row,{history=[],persist=true}={}){
    const p=this.plan,tag=row?.validation;if(!p||p.endedAt||!validValidationTag(tag)||tag.sessionId!==p.id)return {counted:false};
    if(row.modelId!==p.scope.modelId||row.source!==p.scope.source||p.scope.kind==='hand'&&(row.profileId!==p.scope.profileId||row.hand!==p.scope.hand||row.origin!==(p.scope.source==='camera'?'live-capture':'simulated')))return {counted:false};
    if(p.receipts.some(r=>r.requestId===tag.requestId))return {counted:false,duplicate:true};
    if(row.interrupted===true){this.noteIssue(tag,row.reason||'Tracking was interrupted.',{persist});return {counted:false,excluded:true};}
    const r=this.normalize(row),sequence=steps(p),next=p.receipts.length;
    let issue=null;
    if(!r||r.at<p.startedAt)issue='The fresh test context could not be verified. Record another take.';
    else if(tag.stepIndex!==next||r.expected!==sequence[next]?.expected)issue='The result did not match the current guided step. Record another take.';
    else if(r.actual!==null&&!p.scope.labels.includes(r.actual))issue='The recognized name does not belong to the frozen model.';
    else if(p.scope.teachingKeys.includes(r.evidenceKey)||p.receipts.some(v=>v.attemptId===r.attemptId||v.evidenceKey===r.evidenceKey))issue='Copied teaching or test evidence was excluded. Record a fresh take.';
    else if(p.receipts.length&&r.at<p.receipts.at(-1).at)issue='Test timing could not be verified. Record a fresh take.';
    else if(history.some(old=>{const prior=this.normalize(old,{strict:false});return prior&&(prior.at<r.at||prior.at===r.at&&old.validation?.requestId!==tag.requestId)&&(prior.attemptId===r.attemptId||prior.evidenceKey===r.evidenceKey);}))issue='Earlier test evidence was reused. Record a new take for this session.';
    if(issue){this.noteIssue(tag,issue,{persist});return {counted:false,excluded:true};}
    p.receipts.push({requestId:tag.requestId,stepIndex:tag.stepIndex,...r});if(persist)this.persist();return {counted:true};
  }
  reconcile(rows){if(!this.plan||this.plan.endedAt)return;const before=JSON.stringify(this.plan);const timestamp=r=>this.plan.scope.kind==='hand'?r.created_at:r.createdAt;
    for(const row of (Array.isArray(rows)?rows:[]).filter(r=>r?.validation?.sessionId===this.plan.id).sort((a,b)=>String(timestamp(a)||'').localeCompare(String(timestamp(b)||''))||a.validation.stepIndex-b.validation.stepIndex))this.accept(row,{history:rows,persist:false});
    if(before!==JSON.stringify(this.plan))this.persist();
  }
  export(scope){return JSON.stringify({contract:VALIDATION_SESSION_CONTRACT,session:this.plan?copy(this.plan):null,summary:this.status(scope)},null,2);}
}
