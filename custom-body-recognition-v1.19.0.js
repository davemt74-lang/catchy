import { validateMotionSample, validateExtractor, validMotionId } from './motion-contract-v1.19.0.js';
import { motionFingerprint } from './motion-recognition-v1.19.0.js';

export const CUSTOM_BODY_VERSION='pinch.body.custom-recognizer.v1';
export const CUSTOM_BODY_ALGORITHM='pose33-custom-shape-path-dtw-v1';
export const CUSTOM_BODY_DEFAULTS=Object.freeze({threshold:.78,margin:.06,frames:32});
const JOINTS=Object.freeze([0,11,12,13,14,15,16,23,24,25,26,27,28]);
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const copy=value=>structuredClone(value);
const freeze=value=>{if(value&&typeof value==='object'){Object.values(value).forEach(freeze);Object.freeze(value);}return value;};
const canonical=value=>Array.isArray(value)?'['+value.map(canonical).join(',')+']':value&&typeof value==='object'?'{'+Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+canonical(value[key])).join(',')+'}':JSON.stringify(value);
const fail=(message,code='invalid-custom-body')=>{const error=new Error(message);error.code=code;throw error;};
const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
const fingerprint=value=>motionFingerprint(value);

export function customBodyEvidence(input,{timing=true}={}){
  const sample=validateMotionSample(input);
  if(sample.topology!=='pose33')fail('Custom body teaching requires pose33 examples.');
  return fingerprint({topology:sample.topology,image_aspect:sample.image_aspect,frames:sample.frames.map(frame=>({...(timing?{t_ms:frame.t_ms}:{}),points:frame.body.landmarks}))});
}
export function customBodyFeatures(input){
  const sample=validateMotionSample(input);if(sample.topology!=='pose33')fail('Use a recorded body sample.');
  let previous=null,origin=null;const rows=[];
  for(const frame of sample.frames){
    if(previous!==null&&frame.t_ms-previous>250)fail('The recording contains a tracking gap. Record a continuous example.','tracking-quality');
    previous=frame.t_ms;
    const points=frame.body.landmarks;
    if(frame.t_ms-frame.body.t_ms>250||JOINTS.some(i=>!points[i]||points[i].visibility<.55||points[i].presence<.55||points[i].x<0||points[i].x>1||points[i].y<0||points[i].y>1))fail('Keep head, arms, hips, knees and feet visible throughout the recording.','tracking-quality');
    const p=i=>({x:points[i].x*sample.image_aspect,y:points[i].y});
    const midpoint=(a,b)=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
    const hip=midpoint(p(23),p(24)),shoulder=midpoint(p(11),p(12)),scale=Math.hypot(hip.x-shoulder.x,hip.y-shoulder.y),width=Math.hypot(p(11).x-p(12).x,p(11).y-p(12).y);
    if(scale<.04||width<.03)fail('Face the camera with the whole body clearly in view.','insufficient-geometry');
    origin??={hip,scale};const vector=[];
    for(const i of JOINTS){const point=p(i);vector.push((point.x-hip.x)/scale,(point.y-hip.y)/scale);}
    vector.push((hip.x-origin.hip.x)/origin.scale,(hip.y-origin.hip.y)/origin.scale,Math.log(scale/origin.scale));
    if(vector.some(v=>!finite(v)||Math.abs(v)>100))fail('The body geometry is not usable.','insufficient-geometry');
    rows.push({at:frame.t_ms,vector});
  }
  const start=rows[0].at,duration=rows.at(-1).at-start,frames=[];let cursor=0;
  for(let i=0;i<32;i++){const target=start+duration*i/31;while(cursor+1<rows.length-1&&rows[cursor+1].at<target)cursor++;const a=rows[cursor],b=rows[Math.min(cursor+1,rows.length-1)],weight=b.at===a.at?0:(target-a.at)/(b.at-a.at);frames.push(a.vector.map((v,j)=>v+(b.vector[j]-v)*weight));}
  return {duration_ms:duration,frames};
}
function pointDistance(a,b){
  const distances=JOINTS.map((_,i)=>Math.hypot(a[i*2]-b[i*2],a[i*2+1]-b[i*2+1])).sort((a,b)=>b-a);
  return .65*distances.reduce((sum,v)=>sum+v,0)/JOINTS.length+.35*distances.slice(0,3).reduce((sum,v)=>sum+v,0)/3+.2*Math.hypot(a[26]-b[26],a[27]-b[27])+.1*Math.abs(a[28]-b[28]);
}
function distance(a,b){
  const costs=Array.from({length:33},()=>new Float64Array(33).fill(Infinity)),lengths=Array.from({length:33},()=>new Uint16Array(33));costs[0][0]=0;
  for(let i=1;i<=32;i++)for(let j=Math.max(1,i-8);j<=Math.min(32,i+8);j++){
    let previous=[i-1,j-1];for(const candidate of [[i-1,j],[i,j-1]])if(costs[candidate[0]][candidate[1]]<costs[previous[0]][previous[1]])previous=candidate;
    costs[i][j]=costs[previous[0]][previous[1]]+pointDistance(a.frames[i-1],b.frames[j-1]);lengths[i][j]=lengths[previous[0]][previous[1]]+1;
  }
  const excursions=frames=>JOINTS.map((_,i)=>{const xs=frames.map(row=>row[i*2]),ys=frames.map(row=>row[i*2+1]);return Math.hypot(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys));});
  const aa=excursions(a.frames),bb=excursions(b.frames),motion=aa.map((v,i)=>Math.abs(v-bb[i])).sort((a,b)=>b-a).slice(0,3).reduce((s,v)=>s+v,0)/3;
  return .75*costs[32][32]/lengths[32][32]+.25*(pointDistance(a.frames[0],b.frames[0])+pointDistance(a.frames[31],b.frames[31]))/2+.35*motion;
}
function validFeatures(f){return exact(f,['duration_ms','frames'])&&finite(f.duration_ms)&&f.duration_ms>=2000&&f.duration_ms<=15000&&Array.isArray(f.frames)&&f.frames.length===32&&Object.keys(f.frames).length===32&&Array.from(f.frames).every(row=>Array.isArray(row)&&row.length===29&&Object.keys(row).length===29&&Array.from(row).every(v=>finite(v)&&Math.abs(v)<=100));}
/** Read-only distance for the teaching conflict review; same metric as recognition. */
export function customBodyDistance(a,b){if(!validFeatures(a)||!validFeatures(b))fail('Invalid bounded body features.');return distance(a,b);}
export function validateCustomBodyModel(input){
  if(!exact(input,['contract','algorithm','model_id','source','extractor','settings','labels','training'])||input.contract!==CUSTOM_BODY_VERSION||input.algorithm!==CUSTOM_BODY_ALGORITHM||!['camera','simulated'].includes(input.source)
    ||!exact(input.settings,['threshold','margin','frames'])||!finite(input.settings.threshold)||input.settings.threshold<.5||input.settings.threshold>.99||!finite(input.settings.margin)||input.settings.margin<0||input.settings.margin>.3||input.settings.frames!==32
    ||!Array.isArray(input.training)||input.training.length<1||input.training.length>100)fail('Unsupported or malformed custom body recognizer.');
  validateExtractor(input.extractor);
  if(Object.keys(input.training).length!==input.training.length)fail('Sparse templates are not supported.');
  const ids=new Set(),evidence=new Set();
  for(const row of input.training){if(!exact(row,['sample_id','label','fingerprint','geometry','features'])||!validMotionId(row.sample_id)||ids.has(row.sample_id)||typeof row.label!=='string'||!row.label.trim()||row.label.length>80||/[\u0000-\u001f\u007f]/.test(row.label)||!/^fnv1a64-[a-f0-9]{16}$/.test(row.fingerprint)||!/^fnv1a64-[a-f0-9]{16}$/.test(row.geometry)||evidence.has(row.geometry)||!validFeatures(row.features))fail('Custom body templates must be distinct, bounded reviewed examples.');ids.add(row.sample_id);evidence.add(row.geometry);}
  const labels=[...new Set(input.training.map(row=>row.label))].sort();if(labels.length>32||canonical(input.labels)!==canonical(labels))fail('Custom body labels disagree with the templates.');
  const {model_id,...content}=input;if(model_id!==`custom-body-${fingerprint(content)}`)fail('The model identity does not match its frozen templates.');return copy(input);
}
export function prepareCustomBodyRecognizer(inputs,{threshold=.78,margin=.06}={}){
  if(!Array.isArray(inputs)||inputs.length<1||inputs.length>100)fail('Save at least one reviewed body example; a guided session recommends 3–5.');
  const samples=inputs.map(validateMotionSample),first=samples[0];
  if(samples.some(sample=>sample.source!==first.source||canonical(sample.extractor)!==canonical(first.extractor)))fail('Use examples from the same source and tracking extractor.');
  const content={contract:CUSTOM_BODY_VERSION,algorithm:CUSTOM_BODY_ALGORITHM,source:first.source,extractor:copy(first.extractor),settings:{threshold,margin,frames:32},labels:[...new Set(samples.map(s=>s.label))].sort(),
    training:samples.map(sample=>({sample_id:sample.sample_id,label:sample.label,fingerprint:customBodyEvidence(sample),geometry:customBodyEvidence(sample,{timing:false}),features:customBodyFeatures(sample)})).sort((a,b)=>a.sample_id.localeCompare(b.sample_id))};
  return freeze(validateCustomBodyModel({...content,model_id:`custom-body-${fingerprint(content)}`}));
}
export function classifyCustomBodyAttempt(modelInput,input){
  const model=validateCustomBodyModel(modelInput),sample=validateMotionSample(input);
  if(sample.source!==model.source||canonical(sample.extractor)!==canonical(model.extractor))fail('This attempt belongs to another source or tracking extractor.');
  const fp=customBodyEvidence(sample),geometry=customBodyEvidence(sample,{timing:false});
  if(model.training.some(row=>row.sample_id===sample.sample_id||row.fingerprint===fp||row.geometry===geometry))fail('Record a fresh attempt. Teaching evidence cannot be used as a test.','training-evidence');
  const features=customBodyFeatures(sample),ranked=new Map();
  for(const row of model.training){const similarity=Math.exp(-4.5*distance(row.features,features));if(!ranked.has(row.label)||similarity>ranked.get(row.label))ranked.set(row.label,similarity);}
  const labels=[...ranked].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])),best=labels[0],runnerUp=labels[1]||null;
  const enough=best[1]>=model.settings.threshold,distinct=!runnerUp||best[1]-runnerUp[1]>=model.settings.margin;
  return {accepted:enough&&distinct,label:enough&&distinct?best[0]:null,predictedLabel:best[0],similarity:best[1],runnerUp:runnerUp?{label:runnerUp[0],similarity:runnerUp[1]}:null,
    reason:!enough?'below-threshold':!distinct?'ambiguous':'matched',source:sample.source,modelId:model.model_id,sampleId:sample.sample_id,calibrated:false};
}
