import { LivePracticeSession, practiceExtractorMatches } from './live-practice-v1.19.0.js';
import { customBodyEvidence, prepareCustomBodyRecognizer, validateCustomBodyModel } from './custom-body-recognition-v1.19.0.js';
import { prepareHandRecognizer, validateHandRecognizer } from './personal-hand-training-v1.19.0.js';
import { motionFingerprint } from './motion-recognition-v1.19.0.js';
import { validateMotionSample } from './motion-contract-v1.19.0.js';
import { sampleFromContribution } from './training-program-v1.19.0.js';

const geometryKey = kind => kind==='hand' ? 'geometry_fingerprint' : 'geometry';
const checkModel = (kind,value) => kind==='hand' ? validateHandRecognizer(value) : validateCustomBodyModel(value);

function handTemplate(sample, base) {
  return prepareHandRecognizer([sample],{
    profileId:base.profile_id,threshold:base.threshold,margin:base.margin,
  }).training[0];
}

export function buildRecognizerDraft(program, reviewed) {
  const hand=program.kind==='hand',base=checkModel(program.kind,program.model);
  const geometry=geometryKey(program.kind);
  const templates=[...base.training],known=new Set(templates.map(row=>row[geometry]));
  const added=[];
  for(const take of reviewed){
    if(take.kind!==program.kind||take.channel!==program.channel||
       !practiceExtractorMatches(program.kind,take.extractor,base.extractor,true)||
       !program.steps.some(step=>step.label===take.example.label)) {
      throw Error('Choose reviewed takes recorded for this routine’s movements and camera tracker.');
    }
    const sample=sampleFromContribution(take,base.profile_id);
    const template=hand ? handTemplate(sample,base) :
      prepareCustomBodyRecognizer([sample],base.settings).training[0];
    if(known.has(template[geometry])||templates.some(row=>row.sample_id===template.sample_id))continue;
    if(templates.length>=100)throw Error('This recognizer already uses the supported 100 templates. Choose fewer new examples.');
    templates.push(template);
    known.add(template[geometry]);
    added.push(take.example.id);
  }
  if(!added.length)throw Error('Select a reviewed example that has not already been used in this recognizer.');
  if(!hand)templates.sort((a,b)=>a.sample_id.localeCompare(b.sample_id));
  const {model_id:previous,...settings}=base;
  const draft={...settings,training:templates};
  draft.model_id=(hand?'hand-revision-':'custom-body-')+motionFingerprint(draft);
  if(draft.model_id===previous)throw Error('This teaching is already in the published recognizer.');
  return {model:checkModel(program.kind,draft),examples:added};
}

function frameFor(sample, row, kind) {
  if (kind==='hand') {
    const hands={left:null,right:null};
    for(const side of ['left','right']){
      const hand=row.hands[side];
      if(hand)hands[side]={...hand,landmarks:hand.landmarks.map(p=>({...p,x:1-p.x}))};
    }
    return {source:'camera',timestamp:row.t_ms,sessionId:sample.session_ref,
      imageAspect:sample.image_aspect,displayMirrored:sample.display_mirrored,extractor:sample.extractor,hands};
  }
  return {schema:'pinch.motion.capture-frame.v1',source:'camera',timestamp_ms:row.t_ms,session_id:'paired-validation',
    participant_count:1,participant_ref:sample.participant_ref,image_aspect:sample.image_aspect,display_mirrored:sample.display_mirrored,
    extractor:sample.extractor,body:{timestamp_ms:row.body.t_ms,landmarks:row.body.landmarks},hands:{left:null,right:null}};
}

function replay(kind, hand, model, sample, label) {
  const recognition=new LivePracticeSession({kind,hand:hand||undefined,model,program:true,now:0});
  for(const frame of sample.frames){
    recognition.observe(frameFor(sample,frame,kind),frame.t_ms);
    if(recognition.phase==='paused')throw Error('Tracking interrupted this take. Capture a continuous test recording.');
  }
  const detected=label===null?recognition.detections:recognition.counts[label];
  return {detected,wrong:label===null?0:recognition.detections-detected};
}

export function compareRecognizerTake(program, candidate, raw, label) {
  const {kind,channel}=program, hand=kind==='hand';
  const base=checkModel(kind,program.model), next=checkModel(kind,candidate);
  const sample=hand?raw:validateMotionSample(raw);
  if(sample?.source!=='camera'||(hand&&sample.hand!==channel)||
     !practiceExtractorMatches(kind,sample.extractor,base.extractor,true)||
     (label!==null&&!program.steps.some(step=>step.label===label))) {
    throw Error('Record a new camera take for this routine and tracking channel.');
  }
  const geometry=geometryKey(kind);
  const fingerprint=hand?handTemplate({...sample,profile_id:base.profile_id},base)[geometry]:customBodyEvidence(sample,{timing:false});
  if([...base.training,...next.training].some(row=>row[geometry]===fingerprint||row.sample_id===sample.sample_id)) {
    throw Error('This example was used for teaching. Record a fresh test take.');
  }
  return {geometry:fingerprint,current:replay(kind,channel,base,sample,label),candidate:replay(kind,channel,next,sample,label)};
}
