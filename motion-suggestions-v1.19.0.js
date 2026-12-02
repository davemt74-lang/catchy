import { motionId, validMotionId, validateMotionLabel, MotionContractError } from './motion-contract-v1.19.0.js';

/** Suggestions are proposals for a later manual skeleton recording. This pure
 * queue cannot acquire a camera, grant consent, record, save, or send data. */
export const RECORDING_SUGGESTION_VERSION = 'pinch.motion.recording-suggestion.v1';
const clone=value=>structuredClone(value);
const fail=(message,code='invalid-suggestion')=>{throw new MotionContractError(message,code);};
const token=value=>typeof value==='string'&&/^[a-zA-Z0-9_.:+/-]{1,128}$/.test(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value)&&value>=0;
const text=value=>typeof value==='string'&&value.trim().length>0&&value.length<=240&&!/[\u0000-\u001f\u007f]/.test(value);
function request(input) {
  if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(key=>!['requestId','label','reason','source'].includes(key)))fail('A recording suggestion has unsupported fields.');
  if(!token(input.requestId))fail('A recording suggestion needs a bounded request reference.');
  validateMotionLabel(input.label);
  if(!text(input.reason))fail('A recording suggestion needs a short printable reason.');
  if(!['agent','local-diagnostics'].includes(input.source))fail('Unknown recording suggestion source.');
  return {requestId:input.requestId,label:input.label,reason:input.reason,source:input.source};
}
export function validateRecordingSuggestion(value) {
  const fields=['contract','suggestion_id','request_id','kind','label','reason','source','created_at_ms','expires_at_ms'];
  if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==fields.length||fields.some(k=>!Object.hasOwn(value,k)))fail('Malformed recording suggestion.');
  if(value.contract!==RECORDING_SUGGESTION_VERSION)fail('Unsupported recording suggestion version.','unsupported-version');
  if(!validMotionId(value.suggestion_id)||value.kind!=='skeleton')fail('Only bounded skeleton recording proposals are supported.');
  request({requestId:value.request_id,label:value.label,reason:value.reason,source:value.source});
  if(!finite(value.created_at_ms)||!finite(value.expires_at_ms)||value.expires_at_ms<=value.created_at_ms||value.expires_at_ms-value.created_at_ms>300000)fail('Invalid recording suggestion expiry.');
  return clone(value);
}

export class RecordingSuggestions {
  constructor({clock=()=>Date.now(),id=motionId,cooldownMs=30000,maxPending=3,expiryMs=300000}={}) {
    if(typeof clock!=='function'||typeof id!=='function'||!finite(cooldownMs)||cooldownMs<1000||cooldownMs>300000
      ||!Number.isInteger(maxPending)||maxPending<1||maxPending>10||!finite(expiryMs)||expiryMs<1000||expiryMs>300000)fail('Invalid recording suggestion limits.');
    this.clock=clock;this.id=id;this.cooldownMs=cooldownMs;this.maxPending=maxPending;this.expiryMs=expiryMs;
    this.pending=new Map();this.seen=new Map();this.lastByMotion=new Map();this.lastNow=null;
  }
  _now() {
    const now=this.clock();
    if(!finite(now)||this.lastNow!==null&&now<this.lastNow)fail('The suggestion clock moved backwards.','invalid-timing');
    this.lastNow=now;
    for(const [id,suggestion] of this.pending)if(now>=suggestion.expires_at_ms)this.pending.delete(id);
    return now;
  }
  list() {this._now();return [...this.pending.values()].map(clone);}
  suggest(input) {
    const proposal=request(input),now=this._now();
    const previous=this.seen.get(proposal.requestId);
    if(previous){
      if(JSON.stringify(previous.request)!==JSON.stringify(proposal))fail('A suggestion request reference cannot change its proposal.','suggestion-conflict');
      return {status:'duplicate',suggestion:this.pending.has(previous.id)?clone(this.pending.get(previous.id)):null};
    }
    const key=`${proposal.source}:${proposal.label.trim().toLocaleLowerCase('en-US')}`;
    const last=this.lastByMotion.get(key);
    if(last!==undefined&&now-last<this.cooldownMs)return {status:'cooldown',suggestion:null,retryAfterMs:this.cooldownMs-(now-last)};
    if(this.pending.size>=this.maxPending)return {status:'full',suggestion:null};
    const suggestion=validateRecordingSuggestion({contract:RECORDING_SUGGESTION_VERSION,suggestion_id:this.id(),request_id:proposal.requestId,
      kind:'skeleton',label:proposal.label,reason:proposal.reason,source:proposal.source,created_at_ms:now,expires_at_ms:now+this.expiryMs});
    if(this.pending.has(suggestion.suggestion_id)||[...this.seen.values()].some(row=>row.id===suggestion.suggestion_id))fail('Recording suggestion identifiers must be unique.','duplicate-id');
    this.pending.set(suggestion.suggestion_id,suggestion);this.seen.set(proposal.requestId,{request:proposal,id:suggestion.suggestion_id});this.lastByMotion.set(key,now);
    while(this.seen.size>256)this.seen.delete(this.seen.keys().next().value);
    while(this.lastByMotion.size>256)this.lastByMotion.delete(this.lastByMotion.keys().next().value);
    return {status:'pending',suggestion:clone(suggestion)};
  }
  accept(suggestionId) {
    this._now();const suggestion=this.pending.get(suggestionId);
    if(!suggestion)fail('This recording suggestion is no longer available.','suggestion-unavailable');
    this.pending.delete(suggestionId);
    // A return value is only a proposal. The UI still needs explicit recording
    // consent followed by its separate Record action.
    return validateRecordingSuggestion(suggestion);
  }
  dismiss(suggestionId) {this._now();return this.pending.delete(suggestionId);}
  clear() {this.pending.clear();}
}

export const newRecordingSuggestions=options=>new RecordingSuggestions(options);
