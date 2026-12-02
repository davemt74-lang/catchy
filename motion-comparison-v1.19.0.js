/** Recorded movement comparison only. No camera, storage, DOM, network or live event authority. */
import { validateMotionSample, validateMotionLabel, validateExtractor, validMotionId, motionId, MotionContractError, BODY_LANDMARK_NAMES } from './motion-contract-v1.19.0.js';
import { bodyFeatures, JumpingJackCounter, motionFingerprint, RECOGNITION_DEFAULTS } from './motion-recognition-v1.19.0.js';

export const COMPARISON_VERSION = 'pinch.motion.comparison.v1';
export const COMPARISON_ALGORITHM = 'pose33-jumping-jack-phase-compare-v1';
export const COMPARISON_LIMITS = Object.freeze({ maxFrameGapMs:250, maxFrameAgeMs:250, pointsPerPhase:17, maxReportBytes:512*1024, maxCycles:24 });
const PHASES = ['opening','open','returning'];
const ANCHORS = ['start','open','return','end'];
const JOINT_METRICS = Object.freeze([
  ['leftArm','Left wrist height','torso lengths'],['rightArm','Right wrist height','torso lengths'],
  ['legRatio','Ankle separation','shoulder widths'],['leftElbow','Left elbow angle','degrees'],
  ['rightElbow','Right elbow angle','degrees'],['leftKnee','Left knee angle','degrees'],['rightKnee','Right knee angle','degrees'],
]);
const WEIGHTS = [1,1,1,.3,.3,.2,.2,.25,.25];
const clone = value => structuredClone(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const bound = (value,min,max) => finite(value) && value >= min && value <= max;
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value) && [Object.prototype,null].includes(Object.getPrototypeOf(value));
const byteLength = text => new TextEncoder().encode(text).length;
const fail = (message,code='invalid-comparison') => { throw new MotionContractError(message,code); };
const exact = (value,keys,where) => { if(!plain(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))fail(`${where} has missing or unsupported fields.`); };
const fp = value => typeof value==='string' && /^fnv1a64-[a-f0-9]{16}$/.test(value);
const near = (a,b) => finite(a)&&finite(b)&&Math.abs(a-b)<=1e-8;
const mean = values => values.reduce((total,value)=>total+value,0)/values.length;
const evidenceKey = sample => motionFingerprint({topology:sample.topology,coordinates:sample.coordinates,image_aspect:sample.image_aspect,
  frames:sample.frames.map(({t_ms,body})=>({t_ms,body}))});
const timestamp = (value,where) => {if(typeof value!=='string'||value.length>40||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!finite(Date.parse(value)))fail(`${where} must be an ISO timestamp.`);};
const jointIndices = (value,where) => {if(!Array.isArray(value)||value.length>33||new Set(value).size!==value.length||value.some(index=>!Number.isInteger(index)||!bound(index,0,32)))fail(`${where} needs unique pose33 indices.`);};
const reasonCode = value => typeof value==='string'&&/^[a-z][a-z0-9-]{0,79}$/.test(value);
const token = value => typeof value==='string'&&/^[a-zA-Z0-9_.:+/-]{1,128}$/.test(value);

function observation(frame,aspect) {
  if(frame.t_ms-frame.body.t_ms>COMPARISON_LIMITS.maxFrameAgeMs)return {valid:false,reason:'stale-body-evidence',missingJoints:[]};
  return bodyFeatures(frame,{imageAspect:aspect});
}
function interval(intervals,start,end,reason,missing=[]) {
  const indices=[...new Set(missing)].sort((a,b)=>a-b),previous=intervals.at(-1);
  if(previous&&previous.reason===reason&&previous.end_ms===start&&JSON.stringify(previous.missing_joints)===JSON.stringify(indices))previous.end_ms=end;
  else intervals.push({start_ms:start,end_ms:end,reason,missing_joints:indices});
}
function phaseCycle(frames,features,raw,index) {
  const inside=frames.map((frame,i)=>({frame,feature:features[i]})).filter(row=>row.frame.t_ms>=raw.start_ms&&row.frame.t_ms<=raw.end_ms);
  const opened=inside.filter(row=>row.feature.valid&&row.feature.open);
  if(opened.length<2)return null;
  const open=opened[0].frame.t_ms,returned=opened.at(-1).frame.t_ms;
  const anchors=[raw.start_ms,open,returned,raw.end_ms];
  if(anchors.some((value,i)=>i&&value<=anchors[i-1]))return null;
  return {index,start_ms:anchors[0],open_ms:anchors[1],return_ms:anchors[2],end_ms:anchors[3],duration_ms:raw.duration_ms,
    phases:PHASES.map((id,i)=>({id,start_ms:anchors[i],end_ms:anchors[i+1],duration_ms:anchors[i+1]-anchors[i]}))};
}

/** Analyze one original reviewed v2 sample. Bad evidence interrupts immediately;
 * a later clean complete cycle can still be selected without hiding earlier loss. */
export function analyzeComparisonSample(input) {
  const sample=validateMotionSample(input),frames=sample.frames;
  const features=frames.map(frame=>observation(frame,sample.image_aspect));
  const counter=new JumpingJackCounter(),cycles=[],intervals=[],missing=new Set();let valid=0,previous=null;
  const context={participantRef:sample.participant_ref,source:'replay',imageAspect:sample.image_aspect,participantCount:1};
  for(let index=0;index<frames.length;index++) {
    const frame=frames[index],feature=features[index],next=frames[index+1]?.t_ms??frame.t_ms;
    if(previous!==null&&frame.t_ms-previous>COMPARISON_LIMITS.maxFrameGapMs) {
      interval(intervals,previous,frame.t_ms,'sparse-pose-gap');counter.interrupt('sparse-pose-gap');
    } else if(index>0&&features[index-1].valid&&frame.t_ms-frames[index-1].body.t_ms>COMPARISON_LIMITS.maxFrameAgeMs) {
      interval(intervals,previous,frame.t_ms,'body-freshness-gap');counter.interrupt('body-freshness-gap');
    }
    if(!feature.valid) {
      for(const joint of feature.missingJoints||[])missing.add(joint);
      interval(intervals,frame.t_ms,next,feature.reason||'tracking-quality',feature.missingJoints||[]);
      counter.interrupt(feature.reason||'tracking-quality');
    } else {
      valid++;const result=counter.update(frame,context);
      if(result.completed) {
        const cycle=phaseCycle(frames,features,result.cycle,cycles.length);
        if(cycle&&!intervals.some(item=>item.start_ms<cycle.end_ms&&item.end_ms>cycle.start_ms))cycles.push(cycle);
      }
    }
    previous=frame.t_ms;
  }
  return {sample_id:sample.sample_id,label:sample.label,source:sample.source,participant_ref:sample.participant_ref,
    image_aspect:sample.image_aspect,display_mirrored:sample.display_mirrored,extractor:clone(sample.extractor),
    duration_ms:frames.at(-1).t_ms,frame_count:frames.length,fingerprint:motionFingerprint(sample),evidence_fingerprint:evidenceKey(sample),cycles,
    quality:{valid_frames:valid,total_frames:frames.length,coverage:valid/frames.length,intervals,missing_joints:[...missing].sort((a,b)=>a-b)}};
}

/** Floor lookup, never generated coordinates or a future pose. The full sample
 * must be validated at the import/capture boundary; this per-paint helper only
 * checks bounded shape and selected observation freshness to avoid O(n) copies. */
export function comparisonFrameAt(sample,timeMs) {
  if(sample?.contract!=='vp3.motion.sample.v2'||sample.topology!=='pose33'||sample.coordinates!=='camera_image_normalized')fail('Comparison playback requires an original v2 pose33 sample.','unsupported-version');
  if(!finite(timeMs)||!Array.isArray(sample.frames)||sample.frames.length<5||sample.frames.length>901)fail('Invalid comparison playback time or frame list.');
  const frames=sample.frames;
  if(timeMs<0||timeMs>frames.at(-1).t_ms)return null;
  let low=0,high=frames.length-1,found=-1;
  while(low<=high){const mid=(low+high)>>1;if(frames[mid].t_ms<=timeMs){found=mid;low=mid+1;}else high=mid-1;}
  if(found<0)return null;
  const frame=frames[found];
  if(!finite(frame.t_ms)||!frame.body||!finite(frame.body.t_ms)||!Array.isArray(frame.body.landmarks)||frame.body.landmarks.length!==33||timeMs-frame.t_ms>COMPARISON_LIMITS.maxFrameAgeMs||timeMs-frame.body.t_ms>COMPARISON_LIMITS.maxFrameAgeMs||frame.body.t_ms>frame.t_ms)return null;
  return clone(frame);
}

function anchorsFor(reference,attempt) {
  return ANCHORS.map((phase,index)=>({phase,reference_ms:[reference.start_ms,reference.open_ms,reference.return_ms,reference.end_ms][index],attempt_ms:[attempt.start_ms,attempt.open_ms,attempt.return_ms,attempt.end_ms][index]}));
}
function mappedTime(alignment,progress) {
  const position=Math.min(3,Math.max(0,progress*3)),index=Math.min(2,Math.floor(position)),fraction=position-index;
  const a=alignment[index],b=alignment[index+1];
  return {reference_ms:a.reference_ms+(b.reference_ms-a.reference_ms)*fraction,
    attempt_ms:a.attempt_ms+(b.attempt_ms-a.attempt_ms)*fraction,phase:PHASES[index],progress};
}
function selectedValues(sample,cycle) {
  return sample.frames.filter(frame=>frame.t_ms>=cycle.start_ms&&frame.t_ms<=cycle.end_ms)
    .map(frame=>({t_ms:frame.t_ms,...observation(frame,sample.image_aspect)})).filter(value=>value.valid);
}
function armArrival(values,cycle) {
  const raised=side=>values.find(row=>row.t_ms>=cycle.start_ms&&row.t_ms<=cycle.open_ms&&row[`${side}Raised`])?.t_ms;
  const left=raised('left'),right=raised('right');return finite(left)&&finite(right)?right-left:null;
}
function phaseMeasures(reference,attempt,refCycle,attCycle,alignment) {
  const distances=[],refMeasurements=[],attMeasurements=[];
  for(let phase=0;phase<3;phase++)for(let step=0;step<COMPARISON_LIMITS.pointsPerPhase;step++) {
    const progress=(phase+step/(COMPARISON_LIMITS.pointsPerPhase-1))/3;
    const times=mappedTime(alignment,progress),rf=comparisonFrameAt(reference,times.reference_ms),af=comparisonFrameAt(attempt,times.attempt_ms);
    if(!rf||!af)fail('Selected cycle has insufficient observed timing evidence.','insufficient-evidence');
    const r=observation(rf,reference.image_aspect),a=observation(af,attempt.image_aspect);
    if(!r.valid||!a.valid)fail('Selected cycle contains missing required body evidence.','insufficient-evidence');
    distances.push(Math.sqrt(r.vector.reduce((sum,value,i)=>sum+WEIGHTS[i]*(value-a.vector[i])**2,0)/WEIGHTS.reduce((sum,value)=>sum+value,0)));
    if(phase===1){refMeasurements.push(r.metrics);attMeasurements.push(a.metrics);}
  }
  const referenceValues=selectedValues(reference,refCycle),attemptValues=selectedValues(attempt,attCycle);
  const rArrival=armArrival(referenceValues,refCycle),aArrival=armArrival(attemptValues,attCycle);
  return {similarity:{kind:'phase-aligned-similarity',value:Math.max(0,Math.min(1,1-mean(distances))),calibrated:false},
    differences:{timing:[...PHASES.map((phase,i)=>({phase,reference_ms:refCycle.phases[i].duration_ms,attempt_ms:attCycle.phases[i].duration_ms,delta_ms:attCycle.phases[i].duration_ms-refCycle.phases[i].duration_ms})),
      {phase:'complete-cycle',reference_ms:refCycle.duration_ms,attempt_ms:attCycle.duration_ms,delta_ms:attCycle.duration_ms-refCycle.duration_ms}],
    joints:JOINT_METRICS.map(([metric,label,unit])=>{const r=mean(refMeasurements.map(row=>row[metric])),a=mean(attMeasurements.map(row=>row[metric]));return {metric,label,unit,reference:r,attempt:a,delta:a-r};}),
    arm_timing:rArrival!==null&&aArrival!==null?{reference_ms:rArrival,attempt_ms:aArrival,delta_ms:aArrival-rArrival}:null}};
}
function suggestionsFor(reference,attempt) {
  const suggestions=[];
  for(const [side,analysis]of [['reference',reference],['attempt',attempt]])if(!analysis.cycles.length||analysis.quality.intervals.length) {
    const bad=analysis.quality.intervals[0];
    const names=bad?.missing_joints.slice(0,4).map(index=>BODY_LANDMARK_NAMES[index].replaceAll('_',' '));
    const detail=names?.length?`${names.join(', ')}${bad.missing_joints.length>4?' and other joints':''} were not reliably visible`:'body tracking evidence was incomplete';
    suggestions.push({side,label:analysis.label,reason:bad?`${analysis.cycles.length?'The selected cycle is usable. ':''}In the ${side}, ${detail} from ${(bad.start_ms/1000).toFixed(2)} to ${(bad.end_ms/1000).toFixed(2)} seconds. Record that segment again with the whole movement visible if you want to compare it.`:
      `Record another ${side}: begin closed, open both arms overhead with feet apart, then return closed. No complete jumping-jack cycle was observed.`,
    start_ms:bad?.start_ms??0,end_ms:bad?.end_ms??analysis.duration_ms});
  }
  return suggestions;
}

/** A result compares a chosen recorded cycle; it never recognizes a live motion,
 * adds training, counts activity, verifies identity, or certifies sample freshness. */
export function compareMovements(referenceInput,attemptInput,{referenceCycle=0,attemptCycle=0,comparisonId=motionId(),createdAt=new Date().toISOString()}={}) {
  const reference=validateMotionSample(referenceInput),attempt=validateMotionSample(attemptInput);
  if(reference.sample_id===attempt.sample_id||evidenceKey(reference)===evidenceKey(attempt))fail('Record a fresh attempt; the reference sample or identical skeleton evidence cannot compare against itself.','reference-reused');
  if(reference.source!==attempt.source)fail('Camera and simulated recordings must remain separate.','source-isolation');
  if(!validMotionId(comparisonId))fail('comparisonId must be a UUID.');timestamp(createdAt,'createdAt');
  if(![referenceCycle,attemptCycle].every(index=>Number.isInteger(index)&&bound(index,0,COMPARISON_LIMITS.maxCycles-1)))fail('Cycle selection must use a bounded zero-based index.','invalid-cycle');
  const ref=analyzeComparisonSample(reference),att=analyzeComparisonSample(attempt);
  if(ref.cycles.length&&referenceCycle>=ref.cycles.length||att.cycles.length&&attemptCycle>=att.cycles.length)fail('The selected complete cycle is not available.','invalid-cycle');
  if(!ref.cycles.length&&referenceCycle!==0||!att.cycles.length&&attemptCycle!==0)fail('Only the default cycle index is valid when no complete cycle exists.','invalid-cycle');
  const ready=ref.cycles.length>0&&att.cycles.length>0;
  const qualityFailure=(!ref.cycles.length&&ref.quality.intervals.length>0)||(!att.cycles.length&&att.quality.intervals.length>0);
  const report={contract:COMPARISON_VERSION,algorithm:COMPARISON_ALGORITHM,comparison_id:comparisonId,created_at:createdAt,kind:'jumping-jacks',
    source:'recorded-comparison',origin:reference.source,identity_verified:false,observation_only:true,reference:ref,attempt:att,
    selected:{reference_cycle:referenceCycle,attempt_cycle:attemptCycle},status:ready?'compared':qualityFailure?'insufficient-evidence':'incomplete-motion',
    reason:ready?null:qualityFailure?'tracking-quality':'no-complete-movement',similarity:{kind:'phase-aligned-similarity',value:null,calibrated:false},
    alignment:[],differences:{timing:[],joints:[],arm_timing:null},suggestions:suggestionsFor(ref,att)};
  if(ready){const rc=ref.cycles[referenceCycle],ac=att.cycles[attemptCycle];report.alignment=anchorsFor(rc,ac);Object.assign(report,phaseMeasures(reference,attempt,rc,ac,report.alignment));}
  return validateComparisonReport(report);
}

function validateAnalysis(value,where,origin) {
  exact(value,['sample_id','label','source','participant_ref','image_aspect','display_mirrored','extractor','duration_ms','frame_count','fingerprint','evidence_fingerprint','cycles','quality'],where);
  if(!validMotionId(value.sample_id)||!fp(value.fingerprint)||!fp(value.evidence_fingerprint))fail(`${where} is missing valid sample references.`);
  validateMotionLabel(value.label);validateExtractor(value.extractor);
  if(value.source!==origin||!token(value.participant_ref)||!bound(value.image_aspect,.25,4)||typeof value.display_mirrored!=='boolean')fail(`${where} provenance is invalid.`);
  if(!bound(value.duration_ms,2000,15000)||!Number.isInteger(value.frame_count)||!bound(value.frame_count,5,901))fail(`${where} duration or frame count is invalid.`);
  if(!Array.isArray(value.cycles)||value.cycles.length>COMPARISON_LIMITS.maxCycles)fail(`${where} has too many cycles.`);
  let previous=-1;
  for(const [index,cycle]of value.cycles.entries()) {
    exact(cycle,['index','start_ms','open_ms','return_ms','end_ms','duration_ms','phases'],`${where}.cycle`);
    const times=[cycle.start_ms,cycle.open_ms,cycle.return_ms,cycle.end_ms];
    if(cycle.index!==index||times.some((time,i)=>!bound(time,0,value.duration_ms)||i&&time<=times[i-1])||cycle.start_ms<previous||!near(cycle.duration_ms,cycle.end_ms-cycle.start_ms)||!bound(cycle.duration_ms,RECOGNITION_DEFAULTS.minCycleMs,RECOGNITION_DEFAULTS.maxCycleMs))fail(`${where} has invalid cycle timing.`,'invalid-timing');
    if(!Array.isArray(cycle.phases)||cycle.phases.length!==3)fail(`${where} needs three observed movement phases.`);
    cycle.phases.forEach((phase,i)=>{exact(phase,['id','start_ms','end_ms','duration_ms'],'phase');if(phase.id!==PHASES[i]||phase.start_ms!==times[i]||phase.end_ms!==times[i+1]||!near(phase.duration_ms,times[i+1]-times[i]))fail('Phase anchors and duration disagree.','invalid-timing');});previous=cycle.end_ms;
  }
  const q=value.quality;exact(q,['valid_frames','total_frames','coverage','intervals','missing_joints'],`${where}.quality`);
  if(q.total_frames!==value.frame_count||!Number.isInteger(q.valid_frames)||!bound(q.valid_frames,0,q.total_frames)||!near(q.coverage,q.valid_frames/q.total_frames))fail('Comparison visibility coverage is inconsistent.');
  jointIndices(q.missing_joints,'quality missing joints');
  if(!Array.isArray(q.intervals)||q.intervals.length>1802)fail('Comparison quality intervals exceed the supported bound.');
  const missing=new Set();let lastStart=-1;
  for(const item of q.intervals) {
    exact(item,['start_ms','end_ms','reason','missing_joints'],'quality interval');
    if(!bound(item.start_ms,0,value.duration_ms)||!bound(item.end_ms,item.start_ms,value.duration_ms)||item.start_ms<lastStart||!reasonCode(item.reason))fail('Comparison quality interval is invalid.','invalid-timing');
    jointIndices(item.missing_joints,'quality interval missing joints');item.missing_joints.forEach(i=>missing.add(i));lastStart=item.start_ms;
    if(value.cycles.some(cycle=>item.start_ms<cycle.end_ms&&item.end_ms>cycle.start_ms))fail('A complete comparison cycle cannot cross a quality interruption.','insufficient-evidence');
  }
  if(JSON.stringify([...missing].sort((a,b)=>a-b))!==JSON.stringify(q.missing_joints))fail('Missing-joint summary disagrees with intervals.');
  if(q.valid_frames<q.total_frames&&!q.intervals.length)fail('Missing evidence needs an explicit quality interval.');
}

/** Strict report validation. A report binds evidence fingerprints; a host with
 * the two original samples should also recompute before accepting an import. */
export function validateComparisonReport(input) {
  if(input?.contract!==COMPARISON_VERSION)fail('Unsupported movement comparison contract.','unsupported-version');
  exact(input,['contract','algorithm','comparison_id','created_at','kind','source','origin','identity_verified','observation_only','reference','attempt','selected','status','reason','similarity','alignment','differences','suggestions'],'comparison');
  if(input.algorithm!==COMPARISON_ALGORITHM||input.kind!=='jumping-jacks')fail('Unsupported movement comparison algorithm.','unsupported-version');
  if(!validMotionId(input.comparison_id))fail('Comparison identifier must be a UUID.');timestamp(input.created_at,'created_at');
  if(input.source!=='recorded-comparison'||!['camera','simulated'].includes(input.origin)||input.identity_verified!==false||input.observation_only!==true)fail('Comparison must remain recorded observation data with unverified participants.','invalid-source');
  validateAnalysis(input.reference,'reference',input.origin);validateAnalysis(input.attempt,'attempt',input.origin);
  if(input.reference.sample_id===input.attempt.sample_id||input.reference.evidence_fingerprint===input.attempt.evidence_fingerprint)fail('Reference evidence cannot be reused as the attempt.','reference-reused');
  exact(input.selected,['reference_cycle','attempt_cycle'],'selected');
  for(const side of ['reference','attempt']){const index=input.selected[`${side}_cycle`],cycles=input[side].cycles;if(!Number.isInteger(index)||index<0||(cycles.length?index>=cycles.length:index!==0))fail('Selected cycle is unavailable.','invalid-cycle');}
  if(!['compared','insufficient-evidence','incomplete-motion'].includes(input.status))fail('Unknown comparison state.');
  exact(input.similarity,['kind','value','calibrated'],'similarity');
  if(input.similarity.kind!=='phase-aligned-similarity'||input.similarity.calibrated!==false)fail('A comparison score is uncalibrated phase-aligned similarity.');
  exact(input.differences,['timing','joints','arm_timing'],'differences');
  if(!Array.isArray(input.alignment)||!Array.isArray(input.differences.timing)||!Array.isArray(input.differences.joints)||!Array.isArray(input.suggestions)||input.suggestions.length>2)fail('Comparison arrays are malformed.');
  const ready=input.reference.cycles.length>0&&input.attempt.cycles.length>0;
  const bad=(!input.reference.cycles.length&&input.reference.quality.intervals.length>0)||(!input.attempt.cycles.length&&input.attempt.quality.intervals.length>0);
  const expectedState=ready?'compared':bad?'insufficient-evidence':'incomplete-motion';
  if(input.status!==expectedState||input.reason!==(ready?null:bad?'tracking-quality':'no-complete-movement'))fail('Comparison outcome disagrees with available complete evidence.');
  if(ready) {
    if(!bound(input.similarity.value,0,1)||input.alignment.length!==4||input.differences.timing.length!==4||input.differences.joints.length!==JOINT_METRICS.length)fail('A complete comparison needs bounded measures and alignment.');
    const rc=input.reference.cycles[input.selected.reference_cycle],ac=input.attempt.cycles[input.selected.attempt_cycle],expected=anchorsFor(rc,ac);
    input.alignment.forEach((a,i)=>{exact(a,['phase','reference_ms','attempt_ms'],'alignment');if(a.phase!==expected[i].phase||a.reference_ms!==expected[i].reference_ms||a.attempt_ms!==expected[i].attempt_ms)fail('Alignment must use original observed phase anchors.','invalid-timing');});
    input.differences.timing.forEach((row,i)=>{exact(row,['phase','reference_ms','attempt_ms','delta_ms'],'timing difference');const r=i<3?rc.phases[i].duration_ms:rc.duration_ms,a=i<3?ac.phases[i].duration_ms:ac.duration_ms;if(row.phase!==[...PHASES,'complete-cycle'][i]||row.reference_ms!==r||row.attempt_ms!==a||!near(row.delta_ms,a-r))fail('Phase timing differences are inconsistent.','invalid-timing');});
    input.differences.joints.forEach((row,i)=>{exact(row,['metric','label','unit','reference','attempt','delta'],'joint difference');const [metric,label,unit]=JOINT_METRICS[i],limits=unit==='degrees'?[0,180]:unit==='shoulder widths'?[0,160]:[-40,40];if(row.metric!==metric||row.label!==label||row.unit!==unit||!bound(row.reference,...limits)||!bound(row.attempt,...limits)||!near(row.delta,row.attempt-row.reference))fail('Joint differences must contain bounded observed 2D measures.');});
    if(input.differences.arm_timing!==null){const a=input.differences.arm_timing;exact(a,['reference_ms','attempt_ms','delta_ms'],'arm timing');if(!bound(a.reference_ms,-5000,5000)||!bound(a.attempt_ms,-5000,5000)||!near(a.delta_ms,a.attempt_ms-a.reference_ms))fail('Arm arrival timing is inconsistent.','invalid-timing');}
  } else if(input.similarity.value!==null||input.alignment.length||input.differences.timing.length||input.differences.joints.length||input.differences.arm_timing!==null)fail('Incomplete evidence cannot receive a score or generated alignment.','insufficient-evidence');
  const expectedSuggestions=suggestionsFor(input.reference,input.attempt);
  if(input.suggestions.length!==expectedSuggestions.length)fail('Recording suggestions must describe the observed evidence gap.');
  input.suggestions.forEach((row,index)=>{exact(row,['side','label','reason','start_ms','end_ms'],'suggestion');if(Object.keys(row).some(key=>row[key]!==expectedSuggestions[index][key]))fail('Recording suggestions must describe the observed evidence gap.');});
  if(byteLength(JSON.stringify(input))>COMPARISON_LIMITS.maxReportBytes)fail('Comparison report exceeds the size bound.','too-large');
  return clone(input);
}

/** Validate once at the report boundary, then retain immutable numeric anchors
 * for per-paint review. Mutating the input later cannot change this timeline. */
export function createComparisonTimeline(report) {
  const validated=validateComparisonReport(report),alignment=validated.alignment.map(point=>Object.freeze({...point}));
  Object.freeze(alignment);
  return Object.freeze({status:validated.status,source:validated.source,origin:validated.origin,comparison_id:validated.comparison_id,alignment,
    timeAt(progress){if(!bound(progress,0,1))fail('Comparison progress must be between zero and one.');return validated.status==='compared'?mappedTime(alignment,progress):null;},
    progressAt(side,timeMs){
      if(!['reference','attempt'].includes(side)||!finite(timeMs))fail('Inverse comparison mapping requires a side and finite original time.');
      if(validated.status!=='compared')return null;
      const key=`${side}_ms`;if(timeMs<alignment[0][key]||timeMs>alignment[3][key])return null;
      const phase=timeMs<=alignment[1][key]?0:timeMs<=alignment[2][key]?1:2;
      return (phase+(timeMs-alignment[phase][key])/(alignment[phase+1][key]-alignment[phase][key]))/3;
    }});
}
export function comparisonTimeAt(report,progress){return createComparisonTimeline(report).timeAt(progress);}
export function exportComparisonReport(report){return JSON.stringify(validateComparisonReport(report),null,2);}
export function importComparisonReport(text){
  // Allow the whitespace overhead of our readable export; compact UTF-8 size
  // remains bounded by validateComparisonReport after parsing.
  if(typeof text!=='string'||byteLength(text)>COMPARISON_LIMITS.maxReportBytes*3)fail('Comparison report is not bounded text.','too-large');
  let parsed;try{parsed=JSON.parse(text);}catch{fail('Comparison report is not valid JSON.','invalid-json');}
  return validateComparisonReport(parsed);
}
