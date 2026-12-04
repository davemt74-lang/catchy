import { validateHandRecognizer, handPracticeFeatures, handPracticeDistance } from './personal-hand-training-v1.19.0.js';
import { validateCustomBodyModel, customBodyFeatures, customBodyDistance } from './custom-body-recognition-v1.19.0.js';
import { validateLandmarks } from './motion-contract-v1.19.0.js';

export const LIVE_PRACTICE_VERSION = 'pinch.live-practice.v1';
export const LIVE_PRACTICE_LIMITS = Object.freeze({ steps:12, reps:30, totalReps:120, events:100, detections:500, minutes:30, intervalMs:350, maxGapMs:250, workoutExamples:8 });
const finite = n => typeof n === 'number' && Number.isFinite(n);
const copy = value => structuredClone(value);
const canonical = value => JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])) : v);
const freeze = v => { if (v && typeof v === 'object') {Object.values(v).forEach(freeze);Object.freeze(v);} return v; };
const fail = message => {throw new Error(message);};
const id = () => globalThis.crypto.randomUUID();
const text = (value,max=160) => typeof value==='string' && value.length>0 && value.length<=max && !/[\u0000-\u001f\u007f]/.test(value);
const number = (value,min,max) => Number.isInteger(value)&&value>=min&&value<=max;
const selected = hand => hand==='both'?['left','right']:[hand];
const required = [0,11,12,13,14,15,16,23,24,25,26,27,28];
export function practiceExtractorMatches(kind,actual,expected,portable=false){
  if(portable&&kind==='body'&&actual&&expected){
    // Named body templates use pose33. The optional hand detector can differ by device.
    const pose=({name,version,model,adapter})=>({name,version,model,adapter});
    return canonical(pose(actual))===canonical(pose(expected));
  }
  return canonical(actual)===canonical(expected);
}
function excursion(rows) {
  const first=rows[0];return Math.max(...rows.map(row=>Math.sqrt(row.reduce((s,v,i)=>s+(v-first[i])**2,0)/row.length)));
}
function signatureDistance(a,b) {
  if(!a||a.length!==b.length)return 0;
  let maximum=0;for(let i=0;i<a.length;i+=2)maximum=Math.max(maximum,Math.hypot(a[i]-b[i],a[i+1]-b[i+1]));return maximum;
}

export function livePracticeSetup(kind,input,hand='right') {
  if(!['hand','body'].includes(kind))fail('Choose hand or body practice.');
  const model=kind==='hand'?validateHandRecognizer(input):validateCustomBodyModel(input);
  if(model.source!=='camera')fail('Live practice uses camera teaching. Switch to your camera examples first.');
  if(kind==='hand'&&!['left','right','both'].includes(hand))fail('Choose a trained hand channel.');
  const training=model.training.filter(row=>kind==='body'||row.hand===hand);
  if(!training.length)fail('Teach an example for this hand channel first.');
  const labels=[...new Set(training.map(row=>row.label))].sort();
  const durations=training.map(row=>row.features.duration_ms).sort((a,b)=>a-b);
  const minimum=kind==='hand'?1000:2000,maximum=kind==='hand'?8000:15000;
  const durationMs=Math.min(maximum,Math.max(minimum,Math.round(durations[Math.floor(durations.length/2)]/50)*50));
  return {model,training,labels,durationMs,minimum,maximum,kind,hand:kind==='hand'?hand:null};
}
export function validateLiveRoutine(steps,labels) {
  if(!Array.isArray(steps)||!steps.length||steps.length>LIVE_PRACTICE_LIMITS.steps||Object.keys(steps).length!==steps.length)fail('Choose 1–12 movements for the routine.');
  let total=0;
  const routine=steps.map(row=>{
    if(!row||Object.keys(row).sort().join(',')!=='label,reps'||!labels.includes(row.label)||!number(Number(row.reps),1,LIVE_PRACTICE_LIMITS.reps))fail('Choose a taught movement and 1–30 reps for each step.');
    total+=Number(row.reps);return {label:row.label,reps:Number(row.reps)};
  });
  if(total>LIVE_PRACTICE_LIMITS.totalReps)fail('Keep this routine to 120 reps or fewer.');
  return routine;
}

/** Session-only observations. No camera ownership, persistence, actions, or test ledger. */
export class LivePracticeSession {
  constructor({kind,model,hand='right',mode='free',routine=[],now=0,restore=null,captureExamples=false,captured=0,program=null}={}) {
    const setup=livePracticeSetup(kind,model,hand);Object.assign(this,setup);this.model=freeze(setup.model);
    if(!['free','routine'].includes(mode)||!finite(now)||now<0)fail('Invalid practice setup.');
    this.mode=mode;this.routine=mode==='routine'?validateLiveRoutine(routine,this.labels):[];
    this.captureExamples=captureExamples===true&&mode==='routine';this.captured=captured;this.examples=[];
    this.portable=!!program;
    this.sessionId=id();this.startedAt=new Date().toISOString();this.elapsedMs=0;this.lastClock=now;this.captureStart=now;
    this.phase='active';this.reason='';this.detections=0;this.counts=Object.fromEntries(this.labels.map(label=>[label,0]));
    this.events=[];this.interruptions=0;this.stepIndex=0;this.stepReps=0;this.lastLabel=null;this.locked=false;
    this.status='warming';this.label=null;this.detail='Perform one complete movement, then relax before repeating.';
    this.resetEvidence();
    if(restore)this.restore(restore);
  }
  resetEvidence() {this.buffer=[];this.context=null;this.lastAt=null;this.lastSampleAt=null;this.lastEvaluation=-Infinity;this.candidate=null;this.clearSince=null;this.departed=false;this.departureSince=null;this.lockSignature=null;this.lockShapeSignature=null;this.quietTail=null;this.motionScales={};}
  restore(value) {
    if(value?.contract!==LIVE_PRACTICE_VERSION||value.kind!==this.kind||value.modelId!==this.model.model_id||value.hand!==this.hand||value.mode!==this.mode||canonical(value.routine)!==canonical(this.routine)
      ||!text(value.sessionId,128)||!text(value.startedAt,40)||!Number.isFinite(Date.parse(value.startedAt))||!finite(value.elapsedMs)||value.elapsedMs<0||value.elapsedMs>1800000
      ||!number(value.detections,0,500)||!number(value.interruptions,0,10000)||!value.counts||canonical(Object.keys(value.counts).sort())!==canonical(this.labels)
      ||Object.values(value.counts).some(n=>!number(n,0,500))||Object.values(value.counts).reduce((a,b)=>a+b,0)!==value.detections
      ||!Array.isArray(value.events)||value.events.length>100||!number(value.stepIndex,0,this.routine.length)||!number(value.stepReps,0,30)
      ||typeof value.lastMoving!=='boolean'||value.lastLabel!==null&&!this.labels.includes(value.lastLabel))fail('This practice summary cannot resume this teaching revision.');
    if(this.mode==='routine'&&(value.stepIndex>=this.routine.length||value.stepReps>=this.routine[value.stepIndex].reps))fail('This routine has already finished.');
    for(const event of value.events)if(!event||Object.keys(event).sort().join(',')!=='at,counted,expected,label,number'||!text(event.at,40)||!Number.isFinite(Date.parse(event.at))||!this.labels.includes(event.label)||typeof event.counted!=='boolean'||event.expected!==null&&!this.labels.includes(event.expected)||!number(event.number,1,value.detections))fail('Invalid practice event summary.');
    if(this.mode==='routine'&&this.routine.slice(0,value.stepIndex).reduce((n,row)=>n+row.reps,0)+value.stepReps>value.detections)fail('Routine progress exceeds the observed detections.');
    for(const key of ['sessionId','startedAt','elapsedMs','detections','counts','events','interruptions','stepIndex','stepReps','lastLabel','lastMoving'])this[key]=copy(value[key]);
    this.locked=!!this.lastLabel;this.detail='Practice resumed. Relax or change pose before the next repetition.';
  }
  tick(now) {
    if(this.phase!=='active')return this.snapshot();
    if(!finite(now)||now<this.lastClock)return this.pause('clock-changed');
    this.elapsedMs+=now-this.lastClock;this.lastClock=now;
    if(this.elapsedMs>=1800000)return this.end('Session reached 30 minutes.');
    if(this.lastAt!==null&&now-this.lastAt>600)return this.pause('tracking-gap');
    return this.snapshot();
  }
  pause(reason='paused') {
    if(this.phase!=='active')return this.snapshot();
    this.phase='paused';this.reason=String(reason).slice(0,160);this.interruptions++;this.status='paused';this.label=null;
    this.detail='Practice paused: '+this.reason.replaceAll('-', ' ')+'. Completed reps are kept; the unfinished movement was discarded. Resume after your countdown when tracking is clear.';this.resetEvidence();return this.snapshot();
  }
  end(reason='Practice ended.') {this.phase='ended';this.reason=String(reason).slice(0,160);this.status='ended';this.detail=this.reason;this.label=null;this.resetEvidence();return this.snapshot();}
  observation(frame,now) {
    if(this.kind==='hand') {
      const at=frame?.timestamp;
      if(!finite(at)||at>now||now-at>600||frame.source!=='camera')fail('stale-or-non-camera-input');
      if(frame.participantCount>1||frame.participant_count>1||frame.ownership==='ambiguous')fail('multiple-people');
      if(!practiceExtractorMatches(this.kind,frame.extractor,this.model.extractor,this.portable))fail('extractor-changed');
      if(!text(frame.sessionId,128)||!finite(frame.imageAspect)||frame.imageAspect<.25||frame.imageAspect>4||typeof frame.displayMirrored!=='boolean')fail('camera-context-changed');
      const hands={left:null,right:null},signature=[],shapeSignature=[];
      for(const side of selected(this.hand)) {
        const hand=frame.hands?.[side];if(!hand?.landmarks||hand.landmarks.length!==21)fail('hand-not-in-view');
        const landmarks=hand.landmarks.map(p=>{if(!finite(p?.x)||!finite(p?.y)||p.x<0||p.x>1||p.y<0||p.y>1)fail('hand-not-in-view');return {x:1-p.x,y:p.y,z:null};});
        const score=hand.handedness_score??hand.confidence??null;if(score!==null&&(!finite(score)||score<0||score>1))fail('invalid-hand-frame');
        const wrist=landmarks[0],scale=Math.hypot((wrist.x-landmarks[9].x)*frame.imageAspect,wrist.y-landmarks[9].y);if(scale<.008)fail('hand-too-small');
        const angle=Math.atan2(landmarks[9].y-wrist.y,(landmarks[9].x-wrist.x)*frame.imageAspect),cos=Math.cos(-angle),sin=Math.sin(-angle);
        for(const p of landmarks){const x=(p.x-wrist.x)*frame.imageAspect/scale,y=(p.y-wrist.y)/scale;signature.push(x,y);shapeSignature.push(x*cos-y*sin,x*sin+y*cos);}
        const originScale=this.motionScales[side]??=scale;signature.push(wrist.x*frame.imageAspect/originScale,wrist.y/originScale,Math.log(scale/originScale),0);
        hands[side]={landmarks,handedness_score:score};
      }
      return {at,signature,shapeSignature,frame:{hands},context:{sessionId:frame.sessionId,imageAspect:frame.imageAspect,displayMirrored:frame.displayMirrored},header:{contract:'pinch.hand-training.sample.v1',sample_id:'live-'+id(),profile_id:this.model.profile_id,label:'Live practice',control_id:'live-practice',hand:this.hand,source:'camera',topology:'hand21',coordinates:'camera_image_normalized',image_aspect:frame.imageAspect,display_mirrored:frame.displayMirrored,extractor:copy(frame.extractor),session_ref:frame.sessionId,captured_at:new Date().toISOString(),consent:true}};
    }
    const at=frame?.body?.timestamp_ms;
    if(frame?.schema!=='pinch.motion.capture-frame.v1'||frame.source!=='camera'||!finite(frame.timestamp_ms)||!finite(at)||at>frame.timestamp_ms||frame.timestamp_ms>now||now-at>250)fail('stale-or-non-camera-input');
    if(frame.participant_count!==1||!text(frame.participant_ref,128)||frame.ownership==='ambiguous')fail('multiple-or-missing-people');
    if(!practiceExtractorMatches(this.kind,frame.extractor,this.model.extractor,this.portable))fail('extractor-changed');
    if(!text(frame.session_id,128)||!finite(frame.image_aspect)||frame.image_aspect<.25||frame.image_aspect>4||typeof frame.display_mirrored!=='boolean')fail('camera-context-changed');
    validateLandmarks(frame.body.landmarks,33);const points=frame.body.landmarks;
    if(required.some(i=>points[i].visibility<.55||points[i].presence<.55||points[i].x<0||points[i].x>1||points[i].y<0||points[i].y>1))fail('body-not-fully-in-view');
    const hip={x:(points[23].x+points[24].x)/2,y:(points[23].y+points[24].y)/2},shoulder={x:(points[11].x+points[12].x)/2,y:(points[11].y+points[12].y)/2};
    const scale=Math.hypot((hip.x-shoulder.x)*frame.image_aspect,hip.y-shoulder.y);if(scale<.04)fail('body-too-small');
    const shapeSignature=required.flatMap(i=>[(points[i].x-hip.x)*frame.image_aspect/scale,(points[i].y-hip.y)/scale]),signature=[...shapeSignature];
    const originScale=this.motionScales.body??=scale;signature.push(hip.x*frame.image_aspect/originScale,hip.y/originScale,Math.log(scale/originScale),0);
    return {at,signature,shapeSignature,frame:{body:{landmarks:copy(points)},hands:{left:null,right:null}},context:{sessionId:frame.session_id,participant:frame.participant_ref,imageAspect:frame.image_aspect,displayMirrored:frame.display_mirrored},header:{contract:'vp3.motion.sample.v2',sample_id:id(),label:'Live practice',source:'camera',topology:'pose33',coordinates:'camera_image_normalized',image_aspect:frame.image_aspect,display_mirrored:frame.display_mirrored,extractor:copy(frame.extractor),participant_ref:frame.participant_ref,captured_at:new Date().toISOString(),consent:true}};
  }
  observe(frame,now,deferEvaluation=false) {
    if(this.phase!=='active')return this.snapshot();this.tick(now);if(this.phase!=='active')return this.snapshot();
    let row;try{row=this.observation(frame,now);}catch(error){return this.pause(error.message);}
    if(row.at<this.captureStart)return this.snapshot();
    if(this.lastAt!==null&&row.at<this.lastAt)return this.pause('capture-clock-changed');
    if(this.lastAt===row.at)return this.snapshot();
    if(this.lastAt!==null&&row.at-this.lastAt>250)return this.pause('tracking-gap');
    if(this.context&&canonical(row.context)!==canonical(this.context))return this.pause('camera-or-person-changed');
    this.context??=row.context;this.lastAt=row.at;
    if(!this.quietTail||signatureDistance(this.quietTail.signature,row.signature)>.08)this.quietTail={at:row.at,signature:copy(row.signature)};
    // A moving template may rearm after an actually observed quiet reset.
    // Stationary windows cannot substitute for its required motion excursion.
    if(this.locked&&this.lastMoving&&row.at-this.quietTail.at>=600){const previous=this.lastLabel;this.locked=false;this.lastLabel=null;this.clearSince=null;if(this.candidate?.label===previous)this.candidate=null;}
    // A complete matching window must finish in a stable, freshly observed
    // endpoint. Sliding that window forward must not erase a completed move.
    if(this.candidate?.signature){
      if(signatureDistance(this.candidate.signature,row.signature)>.08)this.candidate=null;
      else if(row.at-this.candidate.since>=300){this.processMatch(this.candidate.match,{at:row.at,signature:row.signature,shapeSignature:row.shapeSignature});return this.snapshot();}
    }
    if(this.locked) {
      this.lockShapeSignature??=row.shapeSignature;
      if(signatureDistance(this.lockShapeSignature,row.shapeSignature)>.18){this.departureSince??=row.at;if(row.at-this.departureSince>=200)this.departed=true;}else this.departureSince=null;
    }
    if(this.lastSampleAt!==null&&row.at-this.lastSampleAt<45)return this.snapshot();
    this.lastSampleAt=row.at;this.buffer.push(row);while(this.buffer.length>340||row.at-this.buffer[0].at>this.maximum+400)this.buffer.shift();
    if(deferEvaluation)return this.snapshot();
    const expected=this.routine[this.stepIndex]?.label||null;
    const durations=this.training.filter(t=>!expected||t.label===expected).map(t=>t.features.duration_ms).sort((a,b)=>a-b);
    const nominal=durations[Math.floor(durations.length/2)]||this.durationMs;
    const windows=[...new Set([.85,.9,.95,1,1.05,1.1,1.15].map(f=>Math.min(this.maximum,Math.max(this.minimum,Math.round(nominal*f/50)*50))))];
    if(row.at-this.lastEvaluation<350||row.at-this.buffer[0].at<windows[0])return this.snapshot();this.lastEvaluation=row.at;
    let best=null;let sawAmbiguous=false;const across=new Map();
    const endpoints=[row.at];
    // Keep a completed movement aligned even when the next scheduled check
    // lands in its resting tail. Every endpoint is an actual observed sample.
    if(row.at-this.quietTail.at>=350){const end=this.buffer.find(r=>r.at>=this.quietTail.at);if(end&&row.at-end.at>=300)endpoints.push(end.at);}
    for(const endAt of endpoints)for(const duration of windows) {
      const target=endAt-duration;let start=this.buffer.findIndex(item=>item.at>=target);if(start<0||this.buffer[start].at-target>100)continue;
      const frames=this.buffer.slice(start).filter(r=>r.at<=endAt);if(!frames.length)continue;const actual=frames.at(-1).at-frames[0].at;if(actual<this.minimum||frames.length<3)continue;
      const packet=this.packet(frames);
      let features;try{features=this.kind==='hand'?handPracticeFeatures(packet):customBodyFeatures(packet);}catch{return this.pause('unusable-tracking-geometry');}
      const ranked=new Map();
      for(const template of this.training) {
        const distance=this.kind==='hand'?handPracticeDistance(template.features,features):customBodyDistance(template.features,features);
        const similarity=Math.exp(-(this.kind==='hand'?3.2:4.5)*distance);
        const motion=excursion(template.features.frames),observed=excursion(features.frames);
        if(!ranked.has(template.label)||similarity>ranked.get(template.label).similarity)ranked.set(template.label,{label:template.label,similarity,moving:motion>.12,eligible:motion<=.12||observed>=motion*.6,start:frames[0].at,endAt});
      }
      for(const [label,value]of ranked)if(!across.has(label)||value.similarity>across.get(label).similarity)across.set(label,value);
    }
    const ranked=[...across.values()].sort((a,b)=>b.similarity-a.similarity||a.label.localeCompare(b.label)),top=ranked[0];
    const threshold=this.kind==='hand'?this.model.threshold:this.model.settings.threshold,margin=this.kind==='hand'?this.model.margin:this.model.settings.margin;
    if(top&&top.similarity>=threshold){if(ranked[1]&&top.similarity-ranked[1].similarity<margin)sawAmbiguous=true;else if(top.eligible)best=top;}
    if(best&&best.endAt<row.at&&row.at-best.endAt>=300&&(!this.locked||best.label!==this.lastLabel))this.candidate={label:best.label,since:best.endAt,start:best.start,signature:copy(row.signature),match:copy(best)};
    this.processMatch(best,{at:row.at,signature:row.signature,shapeSignature:row.shapeSignature,ambiguous:sawAmbiguous});return this.snapshot();
  }
  packet(frames,label=frames[0].header.label) {
    const start=frames[0].at;
    return {...frames[0].header,label,frames:frames.map(row=>({t_ms:row.at-start,...copy(row.frame),
      ...(this.kind==='body'?{body:{...copy(row.frame.body),t_ms:row.at-start}}:{})}))};
  }
  drainExamples() {const examples=this.examples;this.examples=[];return examples;}
  processMatch(match,{at,signature=[],shapeSignature=signature,ambiguous=false}={}) {
    if(this.phase!=='active')return;
    this.label=match?.label||null;
    if(!match) {
      this.candidate=null;this.status=ambiguous?'uncertain':'unknown';this.detail=ambiguous?'Two learned movements are too similar. Try a clearer movement.':'Movement not recognized. Perform a full taught movement at your natural pace.';
      if(!ambiguous){this.clearSince??=at;if(at-this.clearSince>=600&&(!this.locked||this.lastMoving||this.departed)){this.locked=false;this.lastLabel=null;}}
      else this.clearSince=null;
      return;
    }
    if(this.locked&&this.clearSince!==null&&at-this.clearSince>=600&&(this.lastMoving||this.departed)){this.locked=false;this.lastLabel=null;}
    this.clearSince=null;
    if(!this.labels.includes(match.label)||!finite(match.start)||!finite(at)||at<match.start)return;
    if(this.locked&&match.label===this.lastLabel){this.candidate=null;this.status='held';this.detail='Recognized '+match.label+'. Relax or change pose before repeating.';return;}
    if(this.candidate?.label!==match.label){this.candidate={label:match.label,since:at,start:match.start,signature:copy(signature),match:copy(match)};this.status='uncertain';this.detail='Checking '+match.label+'…';return;}
    if(at-this.candidate.since<300)return;
    this.detections++;this.counts[match.label]++;const expected=this.routine[this.stepIndex]?.label||null,counted=this.mode==='free'||match.label===expected;
    if(this.captureExamples&&counted&&this.captured<LIVE_PRACTICE_LIMITS.workoutExamples){
      const frames=this.buffer.filter(row=>row.at>=match.start&&row.at<=match.endAt);
      if(frames.length>=5&&frames.at(-1).at-frames[0].at>=this.minimum){
        this.examples.push(this.packet(frames,match.label));this.captured++;
      }
    }
    const event={number:this.detections,label:match.label,expected,counted,at:new Date().toISOString()};this.events.push(event);if(this.events.length>100)this.events.shift();
    this.locked=true;this.lastLabel=match.label;this.lastMoving=!!match.moving;this.lockSignature=copy(signature);this.lockShapeSignature=copy(shapeSignature);this.departed=false;this.departureSince=null;this.candidate=null;this.buffer=[];this.quietTail??={at,signature:copy(signature)};
    this.status='recognized';this.detail='Recognized '+match.label+'. Relax before the next repetition.';
    if(this.mode==='routine') {
      if(counted) {
        this.stepReps++;
        if(this.stepReps===this.routine[this.stepIndex].reps){this.stepIndex++;this.stepReps=0;}
        if(this.stepIndex===this.routine.length){this.phase='complete';this.status='complete';this.detail='Routine complete. Review your observed reps below.';this.resetEvidence();}
      }else this.detail='Recognized '+match.label+'. The current move is '+expected+'; this did not add a routine rep.';
    }
    if(this.detections>=500&&this.phase==='active')this.end('Session reached 500 detections.');
  }
  snapshot() {
    return {contract:LIVE_PRACTICE_VERSION,sessionId:this.sessionId,kind:this.kind,modelId:this.model.model_id,hand:this.hand,mode:this.mode,source:'camera',phase:this.phase,status:this.status,label:this.label,detail:this.detail,reason:this.reason,
      startedAt:this.startedAt,elapsedMs:Math.min(1800000,this.elapsedMs),detections:this.detections,counts:copy(this.counts),events:copy(this.events),interruptions:this.interruptions,routine:copy(this.routine),stepIndex:this.stepIndex,stepReps:this.stepReps,lastLabel:this.lastLabel,
      lastMoving:!!this.lastMoving,bufferCount:this.buffer.length,windowMs:this.durationMs};
  }
}
