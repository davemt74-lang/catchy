import { validateMotionSample, validMotionId, validateMotionLabel } from './motion-contract-v1.19.0.js';

/** Detector-independent, single-person temporal recognition. No camera, DOM,
 * storage, account identity, executable actions, or network is owned here. */
export const RECOGNIZER_VERSION = 'pinch.motion.recognizer.v1';
export const RECOGNIZER_ALGORITHM = 'pose33-jumping-jack-cycle-dtw-v2';
export const RECOGNITION_DEFAULTS = Object.freeze({ threshold: .72, margin: .06,
  minVisibility: .55, maxGapMs: 600, closedDwellMs: 120, openDwellMs: 100,
  minCycleMs: 650, maxCycleMs: 5000, maxOpenMs: 2500,
  closedLegRatio: .95, openLegRatio: 1.55, openArmHeight: .65, maxBilateralLagMs: 250,
  closedArmHeight: -.40, minKneeAngle: 145, minElbowAngle: 125 });
const JOINTS = Object.freeze([11,12,13,14,15,16,23,24,25,26,27,28]);
const finite = n => typeof n === 'number' && Number.isFinite(n);
const clamp = (n, a = 0, b = 1) => Math.max(a, Math.min(b, n));
const copy = value => JSON.parse(JSON.stringify(value));
const id = value => typeof value === 'string' && value.length > 0 && value.length <= 160;
const verifiedFrozenModels = new WeakSet();
const deepFreeze = value => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.values(value).forEach(deepFreeze); Object.freeze(value);
  }
  return value;
};
function stable(value) {
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stable(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}
/** Reproducibility fingerprint, not an integrity/authentication signature. */
export function motionFingerprint(value) {
  let hash = 14695981039346656037n;
  for (const char of stable(value)) { hash ^= BigInt(char.codePointAt(0)); hash = BigInt.asUintN(64, hash * 1099511628211n); }
  return `fnv1a64-${hash.toString(16).padStart(16, '0')}`;
}
function settings(input = {}) {
  const result = { ...RECOGNITION_DEFAULTS };
  const bounds = { threshold: [.4,.98], margin: [0,.3], minVisibility: [.3,.95],
    maxGapMs: [100,600], closedDwellMs: [60,400], openDwellMs: [60,400],
    minCycleMs: [500,1200], maxCycleMs: [2000,6000], maxOpenMs: [800,3000],
    closedLegRatio: [.6,1.1], openLegRatio: [1.35,2.2], openArmHeight: [.6,1], maxBilateralLagMs: [150,400],
    closedArmHeight: [-.8,-.2], minKneeAngle: [130,170], minElbowAngle: [110,165] };
  for (const [key, [min, max]] of Object.entries(bounds)) if (input[key] !== undefined) {
    if (!finite(input[key]) || input[key] < min || input[key] > max) throw new RangeError(`Invalid recognition setting: ${key}.`);
    result[key] = input[key];
  }
  return Object.freeze(result);
}
const distance = (a,b) => Math.hypot(a.x-b.x,a.y-b.y);
const midpoint = (a,b) => ({ x:(a.x+b.x)/2, y:(a.y+b.y)/2 });
function angle(a,b,c) {
  const u={x:a.x-b.x,y:a.y-b.y}, v={x:c.x-b.x,y:c.y-b.y};
  const denominator=Math.hypot(u.x,u.y)*Math.hypot(v.x,v.y);
  return denominator>1e-8 ? Math.acos(clamp((u.x*v.x+u.y*v.y)/denominator,-1,1))*180/Math.PI : 0;
}

/** The recorder and recognizer share this detector-independent capture boundary.
 * Capture times may be absolute monotonic milliseconds; a saved example uses
 * times relative to its first capture. Neither changes temporal geometry. */
function normalizedInput(frame, context = {}) {
  if (frame?.schema !== 'pinch.motion.capture-frame.v1') return {frame,context};
  return { frame:{t_ms:frame.timestamp_ms,body:frame.body ? {t_ms:frame.body.timestamp_ms,landmarks:frame.body.landmarks} : null},
    context:{participantRef:frame.participant_ref,source:frame.source,imageAspect:frame.image_aspect,
      participantCount:frame.participant_count,ambiguous:frame.ownership==='ambiguous',...context} };
}

/** Coordinates are unmirrored camera-image xy; anatomy stays in pose33 slots.
 * Image aspect corrects horizontal distances before normalization. Display
 * mirroring has no effect on this geometry. */
export function bodyFeatures(frame, { imageAspect = 4/3, ...options } = {}) {
  if(frame?.schema==='pinch.motion.capture-frame.v1') {imageAspect=frame.image_aspect;frame=normalizedInput(frame).frame;}
  const config=settings(options), landmarks=frame?.body?.landmarks;
  if (!finite(imageAspect) || imageAspect < .25 || imageAspect > 4) return { valid:false, reason:'invalid-image-aspect' };
  if (!Array.isArray(landmarks) || landmarks.length !== 33) return { valid:false, reason:'body-missing' };
  const absent = JOINTS.filter(i => { const p=landmarks[i]; return !p || !finite(p.x) || !finite(p.y)
    || p.x<0 || p.x>1 || p.y<0 || p.y>1 || !finite(p.visibility) || !finite(p.presence)
    || p.visibility<config.minVisibility || p.presence<config.minVisibility; });
  if (absent.length) return { valid:false, reason:'required-joints-not-visible', missingJoints:absent };
  const head=[0,7,8].filter(i=>{const p=landmarks[i];return p&&finite(p.x)&&finite(p.y)&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1
    &&finite(p.visibility)&&finite(p.presence)&&p.visibility>=config.minVisibility&&p.presence>=config.minVisibility;});
  if(head.length<2)return {valid:false,reason:'head-reference-not-visible',missingJoints:[0,7,8].filter(i=>!head.includes(i))};
  const p=landmarks.map(q=>q&&({x:q.x*imageAspect,y:q.y}));
  const shoulders=midpoint(p[11],p[12]), hips=midpoint(p[23],p[24]);
  const torso=distance(shoulders,hips), shoulderWidth=distance(p[11],p[12]);
  if (torso<.045 || shoulderWidth<.025 || shoulderWidth/torso<.25) return { valid:false, reason:'body-too-small-or-sideways' };
  const upright=(hips.y-shoulders.y)/torso>.65;
  const leftArm=(p[11].y-p[15].y)/torso, rightArm=(p[12].y-p[16].y)/torso;
  const legRatio=Math.abs(p[27].x-p[28].x)/shoulderWidth;
  const leftKnee=angle(p[23],p[25],p[27]), rightKnee=angle(p[24],p[26],p[28]);
  const leftElbow=angle(p[11],p[13],p[15]), rightElbow=angle(p[12],p[14],p[16]);
  const kneesStraight=Math.min(leftKnee,rightKnee)>=config.minKneeAngle;
  const headY=Math.min(...head.map(i=>p[i].y));
  const leftRaised=leftArm>=config.openArmHeight&&p[15].y<headY&&leftElbow>=config.minElbowAngle;
  const rightRaised=rightArm>=config.openArmHeight&&p[16].y<headY&&rightElbow>=config.minElbowAngle;
  const leftLowered=leftArm<=config.closedArmHeight,rightLowered=rightArm<=config.closedArmHeight;
  const closed=upright && kneesStraight && leftArm<=config.closedArmHeight && rightArm<=config.closedArmHeight && legRatio<=config.closedLegRatio;
  const open=upright && kneesStraight && leftRaised && rightRaised && legRatio>=config.openLegRatio;
  const vector=[clamp((leftArm+1.5)/3),clamp((rightArm+1.5)/3),clamp(legRatio/3),
    leftKnee/180,rightKnee/180,leftElbow/180,rightElbow/180,
    clamp(Math.abs(p[15].x-p[11].x)/torso/2),clamp(Math.abs(p[16].x-p[12].x)/torso/2)];
  return { valid:true, closed, open, leftRaised,rightRaised,leftLowered,rightLowered,vector, metrics:{ leftArm,rightArm,legRatio,leftKnee,rightKnee,leftElbow,rightElbow,torso,shoulderWidth,upright,headY },
    visibleRequired:JOINTS.length, visibleLandmarks:landmarks.filter(q=>q&&q.visibility>=config.minVisibility&&q.presence>=config.minVisibility).length };
}

/** Every count requires observed closed -> open -> closed, with dwell at both
 * ends. Interruptions never complete a cycle. Open-on-entry cannot arm one. */
export class JumpingJackCounter {
  constructor(options = {}) { this.options=settings(options); this.reset(); }
  reset(reason='reset') {
    this.count=0; this.participantRef=null; this.source=null; this.lastTime=null; this.lastGood=null;
    this.lastBodyTime=null; this._pending(reason); return this.snapshot();
  }
  _pending(reason) {
    this.phase='waiting-closed'; this.closedSince=null; this.openSince=null; this.openAt=null;
    this.startedAt=null; this.lastClosed=null; this.frames=[]; this.reason=reason;
    this.armArrival={left:null,right:null};
  }
  interrupt(reason='interrupted') { this._pending(reason); this.lastGood=null; this.lastBodyTime=null; return this.snapshot(); }
  snapshot(extra = {}) { return { count:this.count,phase:this.phase,completed:false,cycle:null,reason:this.reason, ...extra }; }
  _armsSynchronized(features,now,lowering=false) {
    for(const side of ['left','right']) {
      const arrived=features[`${side}${lowering?'Lowered':'Raised'}`];
      this.armArrival[side]=arrived?(this.armArrival[side]??now):null;
    }
    const {left,right}=this.armArrival;
    if(left!==null&&right!==null)return Math.abs(left-right)<=this.options.maxBilateralLagMs;
    const first=left??right;return first===null||now-first<=this.options.maxBilateralLagMs;
  }
  update(frame, context = {}) {
    ({frame,context}=normalizedInput(frame,context));
    const now=frame?.t_ms, bodyTime=frame?.body?.t_ms;
    const participant=context.participantRef ?? frame?.participant_ref, source=context.source ?? frame?.source;
    if (!finite(now) || now<0 || !finite(bodyTime) || bodyTime<0 || bodyTime>now) {
      this.interrupt('invalid-timestamp'); return this.snapshot({tracking:false});
    }
    if (!id(participant) || !['camera','simulated','replay'].includes(source) || context.ambiguous === true
      || context.participantCount!==undefined && context.participantCount!==1) {
      this.interrupt('participant-ambiguous'); return this.snapshot({tracking:false});
    }
    if (this.participantRef!==null && (this.participantRef!==participant || this.source!==source)) {
      this.interrupt('participant-or-source-changed');
      this.count=0;
      this.lastTime=null;
    }
    this.participantRef=participant; this.source=source;
    if (this.lastTime!==null && now<=this.lastTime) {
      this.interrupt('non-increasing-time'); return this.snapshot({tracking:false});
    }
    if (this.lastTime!==null && now-this.lastTime>this.options.maxGapMs) this.interrupt('tracking-gap');
    this.lastTime=now;
    if (now-bodyTime>this.options.maxGapMs || this.lastGood!==null && now-this.lastGood>this.options.maxGapMs) this.interrupt('tracking-gap');
    if (this.lastBodyTime!==null && bodyTime<=this.lastBodyTime) return this.snapshot({tracking:false,reason:'no-new-pose'});
    const features=bodyFeatures(frame,{...this.options,imageAspect:context.imageAspect??4/3});
    if (!features.valid || now-bodyTime>this.options.maxGapMs) {
      this.closedSince=this.openSince=null;
      if (this.lastGood===null || now-this.lastGood>this.options.maxGapMs) this.interrupt(features.reason || 'tracking-gap');
      return this.snapshot({tracking:false,reason:features.reason || 'tracking-gap',diagnostics:features});
    }
    this.lastGood=now; this.lastBodyTime=bodyTime;
    const current={t_ms:now,vector:[...features.vector]};
    this.reason=null;
    if (features.closed) this.closedSince ??= now; else this.closedSince=null;
    if (features.open) this.openSince ??= now; else this.openSince=null;
    const closedStable=this.closedSince!==null && now-this.closedSince>=this.options.closedDwellMs;
    const openStable=this.openSince!==null && now-this.openSince>=this.options.openDwellMs;
    if (this.startedAt!==null && (now-this.startedAt>this.options.maxCycleMs || this.openAt!==null && now-this.openAt>this.options.maxOpenMs)) {
      this._pending('movement-timed-out');
      if (features.closed) this.closedSince=now;
      return this.snapshot({tracking:true,diagnostics:features});
    }
    if (this.phase==='waiting-closed') {
      if (closedStable) { this.phase='ready'; this.lastClosed=current; }
      return this.snapshot({tracking:true,diagnostics:features});
    }
    if (this.phase==='ready') {
      if (features.closed) this.lastClosed=current;
      else {
        this.phase='opening'; this.startedAt=this.lastClosed?.t_ms ?? now;
        this.frames=this.lastClosed?[copy(this.lastClosed),current]:[current];
        this.armArrival={left:null,right:null};this._armsSynchronized(features,now);
      }
      return this.snapshot({tracking:true,diagnostics:features});
    }
    this.frames.push(current);
    if(!this._armsSynchronized(features,now,this.phase==='closing')) {
      this._pending('arms-out-of-sync');if(features.closed)this.closedSince=now;
      return this.snapshot({tracking:true,diagnostics:features});
    }
    if (this.phase==='opening') {
      if (openStable) { this.phase='closing'; this.openAt=now; this.closedSince=null;this.armArrival={left:null,right:null}; }
      else if (closedStable) { this.phase='ready'; this.lastClosed=current; this.startedAt=null; this.frames=[];this.armArrival={left:null,right:null}; }
    } else if (this.phase==='closing' && closedStable) {
      const duration=now-this.startedAt;
      const cycle={ start_ms:this.startedAt,end_ms:now,duration_ms:duration,participant_ref:participant,source,
        frames:this.frames.map(copy),image_aspect:context.imageAspect??4/3 };
      const accepted=duration>=this.options.minCycleMs;
      this.phase='ready'; this.lastClosed=current; this.startedAt=null; this.openAt=null; this.frames=[];
      this.armArrival={left:null,right:null};
      if (accepted) { this.count++; return this.snapshot({completed:true,cycle,tracking:true,diagnostics:features}); }
      this.reason='movement-too-fast';
    }
    return this.snapshot({tracking:true,diagnostics:features});
  }
}

function resample(frames, count=32) {
  if (frames.length<2) throw new Error('A cycle needs at least two observed feature frames.');
  const first=frames[0].t_ms,last=frames.at(-1).t_ms, result=[];
  if (!(last>first)) throw new Error('A cycle must advance in time.');
  let cursor=0;
  for(let i=0;i<count;i++) {
    const t=first+(last-first)*i/(count-1);
    while(cursor<frames.length-2&&frames[cursor+1].t_ms<t)cursor++;
    const a=frames[cursor],b=frames[cursor+1], f=clamp((t-a.t_ms)/(b.t_ms-a.t_ms));
    result.push(a.vector.map((v,j)=>v+(b.vector[j]-v)*f));
  }
  return result;
}
const WEIGHTS=[1,1,1,.3,.3,.2,.2,.25,.25];
const validVector=vector=>Array.isArray(vector)&&vector.length===9&&vector.every(value=>finite(value)&&value>=0&&value<=1);
function featureDistance(a,b) { return Math.sqrt(a.reduce((s,v,i)=>s+WEIGHTS[i]*(v-b[i])**2,0)/WEIGHTS.reduce((a,b)=>a+b,0)); }
/** Bounded dynamic time warping over normalized geometry, not probabilities. */
export function cycleSimilarity(a,b) {
  if([a,b].some(cycle=>!cycle||!finite(cycle.duration_ms)||cycle.duration_ms<=0||!Array.isArray(cycle.features)
    ||cycle.features.length!==32||!cycle.features.every(validVector)))return 0;
  const n=a.features.length,m=b.features.length, width=8;
  let previous=Array(m+1).fill(Infinity); previous[0]=0;
  for(let i=1;i<=n;i++) {
    const row=Array(m+1).fill(Infinity);
    for(let j=Math.max(1,i-width);j<=Math.min(m,i+width);j++) row[j]=featureDistance(a.features[i-1],b.features[j-1])+Math.min(previous[j],row[j-1],previous[j-1]);
    previous=row;
  }
  const geometry=previous[m]/Math.max(n,m), tempo=Math.abs(Math.log(a.duration_ms/b.duration_ms));
  return clamp(Math.exp(-5*geometry-.08*tempo));
}
const skeletonFingerprint=sample=>motionFingerprint({ image_aspect:sample.image_aspect,frames:sample.frames.map(frame=>({t_ms:frame.t_ms,body:frame.body})) });
function sampleCycles(sample, config) {
  const counter=new JumpingJackCounter(config), cycles=[]; let invalidFrames=0, maxGap=0, previous=null;
  for(const frame of sample.frames) {
    if(previous!==null)maxGap=Math.max(maxGap,frame.t_ms-previous); previous=frame.t_ms;
    const result=counter.update(frame,{participantRef:sample.participant_ref,source:sample.source,imageAspect:sample.image_aspect});
    if(!result.tracking)invalidFrames++;
    if(result.completed)cycles.push(result.cycle);
  }
  return {cycles,diagnostics:{frames:sample.frames.length,invalidFrames,maxGapMs:maxGap,completeCycles:cycles.length,finalPhase:counter.phase}};
}

/** Freeze before evaluation. All templates come from reviewed saved samples;
 * the host enforces the review/store boundary. Simulations require opt-in and
 * produce a practice-only model that cannot accept camera attempts. */
export function prepareRecognizer(samples, options = {}) {
  if (!Array.isArray(samples) || samples.length<1 || samples.length>100) throw new Error('Choose between one and 100 saved examples. Five distinct examples are recommended.');
  if (options.kind!==undefined && options.kind!=='jumping-jacks') throw new Error('This release prepares complete jumping-jack motions only. Other motion labels may be recorded for later recognizers.');
  const config=settings(options), rows=[],templates=[], seen=new Set(), contents=new Set();
  const practice=options.allowSimulated===true;
  for(const input of samples) {
    const sample=validateMotionSample(input);
    if (sample.contract!=='vp3.motion.sample.v2') throw new Error('The body recognizer requires v2 pose33 examples; v1 hand examples remain separate.');
    if(sample.source!==(practice?'simulated':'camera'))throw new Error(practice?'Practice models use simulated examples only.':'Only reviewed camera examples can prepare a live recognizer.');
    if(seen.has(sample.sample_id))throw new Error('The same sample ID cannot appear twice in training.'); seen.add(sample.sample_id);
    const fingerprint=skeletonFingerprint(sample);
    if(contents.has(fingerprint))throw new Error('Duplicate skeleton sequences are not distinct training examples.'); contents.add(fingerprint);
    const extracted=sampleCycles(sample,config);
    if(extracted.diagnostics.invalidFrames>0 || !extracted.cycles.length)throw new Error(`“${sample.label}” needs visible full-body tracking and at least one complete jumping jack.`);
    rows.push({sample_id:sample.sample_id,label:sample.label,source:sample.source,fingerprint,cycles:extracted.cycles.length});
    for(const cycle of extracted.cycles)templates.push({label:sample.label,sample_id:sample.sample_id,duration_ms:cycle.duration_ms,features:resample(cycle.frames)});
  }
  const payload={version:RECOGNIZER_VERSION,algorithm:RECOGNIZER_ALGORITHM,kind:'jumping-jacks',score_kind:'similarity',
    calibrated_probability:false,source:practice?'simulated':'camera',settings:{...config},training:rows,templates};
  if(JSON.stringify(payload).length>1_999_900)throw new Error('The prepared recognizer is too large. Use fewer reviewed examples.');
  const model=deepFreeze({...payload,model_id:`personal-${motionFingerprint(payload)}`});
  verifiedFrozenModels.add(model); return model;
}

function validateModel(model) {
  if(model&&typeof model==='object'&&verifiedFrozenModels.has(model))return model;
  if(model?.version!==RECOGNIZER_VERSION || model?.algorithm!==RECOGNIZER_ALGORITHM || !Array.isArray(model.templates) || !model.templates.length || !Array.isArray(model.training))throw new Error('Unsupported or incomplete personal recognizer.');
  const exact=(value,keys)=>value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
  if(!exact(model,['version','algorithm','kind','score_kind','calibrated_probability','source','settings','training','templates','model_id'])
    || model.kind!=='jumping-jacks'||model.score_kind!=='similarity'||model.calibrated_probability!==false
    || !['camera','simulated'].includes(model.source)||!exact(model.settings,Object.keys(RECOGNITION_DEFAULTS)))throw new Error('Malformed personal recognizer metadata.');
  const config=settings(model.settings),manifest=new Map();
  if(model.training.length<1||model.training.length>100||model.templates.length>3100)throw new Error('Recognizer examples exceed supported bounds.');
  for(const row of model.training){
    if(!exact(row,['sample_id','label','source','fingerprint','cycles'])||!validMotionId(row.sample_id)||manifest.has(row.sample_id)
      || row.source!==model.source||!/^fnv1a64-[0-9a-f]{16}$/.test(row.fingerprint)
      || !Number.isInteger(row.cycles)||row.cycles<1||row.cycles>31)throw new Error('Malformed recognizer training manifest.');
    validateMotionLabel(row.label);manifest.set(row.sample_id,{...row,observed:0});
  }
  for(const template of model.templates){
    const row=manifest.get(template?.sample_id);
    if(!exact(template,['label','sample_id','duration_ms','features'])||!row||row.label!==template.label
      || !finite(template.duration_ms)||template.duration_ms<config.minCycleMs||template.duration_ms>config.maxCycleMs
      || !Array.isArray(template.features)||template.features.length!==32
      || !template.features.every(validVector))throw new Error('Malformed or non-finite recognizer features.');
    row.observed++;
  }
  if([...manifest.values()].some(row=>row.observed!==row.cycles))throw new Error('Recognizer templates do not match their training manifest.');
  const {model_id,...payload}=model;
  if(model_id!==`personal-${motionFingerprint(payload)}`)throw new Error('The frozen recognizer changed. Prepare a new evaluation model.');
  return model;
}
const outcome=(model,state,reason,extra={})=>({state,accepted:state==='recognized',predictedMotion:null,score:0,scoreKind:'similarity',calibratedProbability:false,
  repetitions:0,candidates:[],source:model?.source||'unknown',modelId:model?.model_id||null,reason,...extra});

export function recognizeCycle(model, cycle) {
  validateModel(model);
  if(cycle?.source!==model.source || !Array.isArray(cycle.frames) || cycle.frames.length<2) return outcome(model,'rejected','source-mismatch-or-invalid-cycle');
  if(cycle.frames.length>901||!finite(cycle.start_ms)||cycle.start_ms<0||!finite(cycle.end_ms)
    ||!finite(cycle.duration_ms)||cycle.duration_ms<model.settings.minCycleMs||cycle.duration_ms>model.settings.maxCycleMs
    ||Math.abs(cycle.end_ms-cycle.start_ms-cycle.duration_ms)>1e-6||!id(cycle.participant_ref)
    ||!finite(cycle.image_aspect)||cycle.image_aspect<.25||cycle.image_aspect>4
    ||cycle.frames[0]?.t_ms!==cycle.start_ms||cycle.frames.at(-1)?.t_ms!==cycle.end_ms
    ||cycle.frames.some((frame,index)=>!frame||!finite(frame.t_ms)||frame.t_ms<0||!validVector(frame.vector)
      ||index>0&&(frame.t_ms<=cycle.frames[index-1].t_ms||frame.t_ms-cycle.frames[index-1].t_ms>model.settings.maxGapMs)))return outcome(model,'rejected','invalid-cycle');
  const input={features:resample(cycle.frames),duration_ms:cycle.duration_ms}, scores=new Map();
  for(const template of model.templates) {
    const score=cycleSimilarity(input,template);
    scores.set(template.label,Math.max(scores.get(template.label)||0,score));
  }
  const candidates=[...scores].map(([motion,score])=>({motion,score})).sort((a,b)=>b.score-a.score||a.motion.localeCompare(b.motion));
  const best=candidates[0], margin=candidates.length>1?best.score-candidates[1].score:1;
  const accepted=best.score>=model.settings.threshold && margin>=model.settings.margin;
  return outcome(model,accepted?'recognized':'unknown',accepted?null:best.score<model.settings.threshold?'below-similarity-threshold':'ambiguous-labels',
    {predictedMotion:best.motion,score:best.score,repetitions:accepted?1:0,candidates,diagnostics:{margin,durationMs:cycle.duration_ms}});
}

/** An evaluation sample may never be a training example, even with a new ID. */
export function recognizeAttempt(model, input) {
  validateModel(model);
  let sample; try {sample=validateMotionSample(input);} catch(error){return outcome(model,'rejected','invalid-sample',{diagnostics:{message:error.message}});}
  if(sample.contract!=='vp3.motion.sample.v2')return outcome(model,'rejected','unsupported-topology');
  if(sample.source!==model.source)return outcome(model,'rejected','source-mismatch');
  const fingerprint=skeletonFingerprint(sample);
  if(model.training.some(row=>row.sample_id===sample.sample_id||row.fingerprint===fingerprint))return outcome(model,'rejected','training-example-reused');
  const extracted=sampleCycles(sample,model.settings);
  if(extracted.diagnostics.invalidFrames>0)return outcome(model,'rejected','tracking-quality',{diagnostics:extracted.diagnostics});
  if(!extracted.cycles.length)return outcome(model,'unknown','no-complete-movement',{diagnostics:extracted.diagnostics});
  const results=extracted.cycles.map(cycle=>recognizeCycle(model,cycle));
  const labels=[...new Set(results.filter(r=>r.accepted).map(r=>r.predictedMotion))];
  const accepted=results.every(r=>r.accepted)&&labels.length===1;
  const ranked=[...results].sort((a,b)=>a.score-b.score), weakest=ranked[0];
  return {...weakest,state:accepted?'recognized':'unknown',accepted,predictedMotion:labels.length===1?labels[0]:weakest.predictedMotion,
    score:results.reduce((s,r)=>s+r.score,0)/results.length,repetitions:results.filter(r=>r.accepted).length,
    reason:accepted?null:'inconsistent-or-unrecognized-cycles',diagnostics:{...extracted.diagnostics,cycleResults:results.map(({score,accepted,predictedMotion,reason})=>({score,accepted,predictedMotion,reason}))}};
}

/** Same counter + same classifier as batch recognition, with a live session
 * count that includes only accepted complete cycles. Replay never becomes live. */
export class PersonalMotionSession {
  constructor(model) { this.model=validateModel(model); this.counter=new JumpingJackCounter(model.settings); this.count=0; this.participantRef=null; this.source=null; }
  reset(reason='reset') {this.count=0;this.participantRef=this.source=null;this.counter.reset(reason);return {count:0,phase:this.counter.phase,cycleResult:null};}
  interrupt(reason='interrupted') {this.counter.interrupt(reason);return {count:this.count,phase:this.counter.phase,cycleResult:null,reason};}
  update(frame,context={}) {
    ({frame,context}=normalizedInput(frame,context));
    const participant=context.participantRef??frame?.participant_ref,source=context.source??frame?.source;
    if(this.participantRef!==null&&(participant!==this.participantRef||source!==this.source))this.count=0;
    this.participantRef=participant;this.source=source;
    const result=this.counter.update(frame,context); let cycleResult=null;
    if(result.completed) {
      cycleResult=recognizeCycle(this.model,result.cycle);
      if(cycleResult.accepted)this.count++;
    }
    return {...result,count:this.count,geometricCount:result.count,cycleResult};
  }
}

export function exportRecognizer(model) {return JSON.stringify(validateModel(model));}
export function importRecognizer(json) {
  if(typeof json!=='string'||json.length>2_000_000)throw new Error('Recognizer export is missing or too large.');
  const model=deepFreeze(validateModel(JSON.parse(json)));verifiedFrozenModels.add(model);return model;
}
