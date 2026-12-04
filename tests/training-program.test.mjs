import test from 'node:test';
import assert from 'node:assert/strict';
import {makeHandTrainingDemo, prepareHandRecognizer} from '../personal-hand-training.js';
import {makeMotionSample} from '../motion-fixtures.js';
import {prepareCustomBodyRecognizer} from '../custom-body-recognition.js';
import {LivePracticeSession, practiceExtractorMatches} from '../live-practice.js';
import {practiceSummary} from '../training-history.js';
import {contributionClip, programDraft, programReference, sampleFromContribution} from '../training-program.js';
import {buildRecognizerDraft, compareRecognizerTake} from '../recognizer-revision.js';

const practiceSample=(kind, label, variant, body='waving', gesture='pinch')=>kind==='hand'
  ? {...makeHandTrainingDemo({kind:gesture,label,profileId:'portable-hand',variant}),source:'camera'}
  : makeMotionSample({kind:body,label,seed:variant,source:'camera',durationMs:2600,cycles:1});

function evidence(kind) {
  if (kind==='hand') {
    const profileId='portable-hand';
    const hand=(kind,label,variant)=>({...makeHandTrainingDemo({kind,label,profileId,variant}),source:'camera'});
    const samples=[hand('pinch','Pinch',1), hand('fist','Fist',4)];
    return {sample:samples[0],model:prepareHandRecognizer(samples,{profileId}),channel:'right'};
  }
  const samples=[
    makeMotionSample({kind:'waving',label:'Wave',seed:2,source:'camera',durationMs:2600,cycles:1}),
    makeMotionSample({kind:'squats',label:'Squat',seed:5,source:'camera',durationMs:2600,cycles:1}),
  ];
  return {sample:samples[0],model:prepareCustomBodyRecognizer(samples),channel:null};
}

test('portable body recognizers use matching pose geometry across optional hand detectors',()=>{
  const {model,sample}=evidence('body');
  const hands={name:'another-hand-tracker',version:'2',model:'hand21',adapter:'camera'};
  const differentHands={...sample,extractor:{...sample.extractor,hands}};
  const program=programDraft('body',null,model,[{label:sample.label,reps:1}]);
  assert.equal(practiceExtractorMatches('body',differentHands.extractor,model.extractor),false);
  assert.equal(practiceExtractorMatches('body',differentHands.extractor,model.extractor,true),true);
  assert.equal(contributionClip(program,differentHands,'teaching').label,sample.label);
  assert.throws(()=>contributionClip(program,{...sample,extractor:{...sample.extractor,model:'different-pose-model'}},'teaching'));
});

for(const kind of ['hand','body']){
  test(kind+' routine runs with its saved camera model and original rep targets',()=>{
    const {model,sample,channel}=evidence(kind),steps=[{label:sample.label,reps:2}];
    const program=JSON.parse(JSON.stringify(programDraft(kind,channel,model,steps)));
    const live=new LivePracticeSession({...program,hand:channel||undefined,mode:'routine',routine:program.steps});
    assert.deepEqual(live.routine,steps);
    assert.equal(live.model.model_id,model.model_id);
    assert.throws(()=>programDraft(kind,channel,model,[{label:'Unknown',reps:1}]));
    assert.throws(()=>programDraft(kind,channel,{...model,source:'simulated'},steps));
  });
  test(kind+' contribution round-trips motion and drops capture identifiers and media',()=>{
    const {model,sample,channel}=evidence(kind),program=programDraft(kind,channel,model,[{label:sample.label,reps:2}]);
    const clip=contributionClip(program,sample,'teaching');
    assert.deepEqual(Object.keys(clip),['id','label','origin','aspect','frames']);
    assert.doesNotMatch(JSON.stringify(clip),/participant|source|profile|video|session/);
    assert.ok(clip.frames.length>=5&&clip.frames.length<=380);
    const restored=sampleFromContribution({kind,channel,extractor:model.extractor,example:clip},'reviewer');
    assert.equal(restored.sample_id,clip.id);
    assert.equal(restored.label,sample.label);
    assert.equal(restored.frames.at(-1).t_ms,sample.frames.at(-1).t_ms);
    assert.throws(()=>contributionClip(program,{...sample,label:'Unknown'},'teaching'));
    assert.throws(()=>contributionClip(program,{...sample,source:'simulated'},'workout'));
  });
  test(kind+' workout opt-in saves only counted rep excerpts outside the summary',()=>{
    const {model,sample,channel}=evidence(kind),steps=[{label:sample.label,reps:12}];
    const frameRows=start=>sample.frames.map(frame=>({
      at:start+frame.t_ms,header:{...sample,frames:undefined},
      frame:kind==='hand'?{hands:frame.hands}:{body:frame.body,hands:frame.hands},
    }));
    for(const captureExamples of [true,false]){
      const workout=new LivePracticeSession({kind,model,hand:channel||undefined,mode:'routine',routine:steps,captureExamples});
      const duration=sample.frames.at(-1).t_ms;
      const wrong=model.labels.find(label=>label!==sample.label);
      workout.buffer=frameRows(0);
      workout.processMatch({label:wrong,start:0,endAt:duration},{at:duration});
      workout.processMatch({label:wrong,start:0,endAt:duration},{at:duration+350});
      assert.equal(workout.stepReps,0);
      assert.deepEqual(workout.drainExamples(),[]);
      for(let i=1;i<=steps[0].reps;i++){
        const start=i*(duration+2000),end=start+duration;
        workout.processMatch(null,{at:start-800});
        workout.processMatch(null,{at:start-100});
        workout.buffer=frameRows(start);
        const match={label:sample.label,start,endAt:end,moving:true};
        workout.processMatch(match,{at:end});
        workout.processMatch(match,{at:end+350});
      }
      assert.equal(workout.phase,'complete');
      const saved=workout.drainExamples();
      assert.equal(saved.length,captureExamples?12:0);
      for(const take of saved)assert.equal(contributionClip(programDraft(kind,channel,model,steps),take,'workout').label,sample.label);
      const reference=programReference({name:'Saved',revision:1,version_id:'ab'.repeat(16),assignment_id:null,model});
      const summary=practiceSummary(workout.snapshot(),reference);
      assert.deepEqual(summary.program,reference);
      assert.doesNotMatch(JSON.stringify(summary),/landmarks|example|frames|model_id/);
    }
  });
  test(kind+' revision adds reviewed templates to a copy of the published recognizer',()=>{
    const {model,sample,channel}=evidence(kind);
    const program=programDraft(kind,channel,model,[{label:sample.label,reps:1}]);
    const clip=contributionClip(program,practiceSample(kind,sample.label,71),'teaching');
    const take={kind,channel,extractor:model.extractor,example:clip};
    const baseline=structuredClone(program.model);
    const draft=buildRecognizerDraft(program,[take,take]);
    assert.deepEqual(draft.examples,[clip.id]);
    assert.equal(draft.model.training.length,baseline.training.length+1);
    assert.deepEqual(draft.model.training.filter(row=>row.sample_id!==clip.id),baseline.training);
    assert.notEqual(draft.model.model_id,baseline.model_id);
    assert.deepEqual(program.model,baseline);
    assert.throws(()=>buildRecognizerDraft({...program,model:draft.model},[take]),/already been used/);
    assert.throws(()=>buildRecognizerDraft(program,[{...take,extractor:{...take.extractor,model:'different'}}]),/camera tracker/);
  });
  test(kind+' compares one fresh recording with both recognizers and excludes teaching evidence',()=>{
    const {model,sample,channel}=evidence(kind);
    const program=programDraft(kind,channel,model,[{label:sample.label,reps:1}]);
    const clip=contributionClip(program,practiceSample(kind,sample.label,71),'teaching');
    const take={kind,channel,extractor:model.extractor,example:clip};
    const draft=buildRecognizerDraft(program,[take]);
    const fresh=practiceSample(kind,sample.label,89);
    const last=fresh.frames.at(-1);
    for(let i=1;i<=20;i++){
      const t=last.t_ms+i*50;
      fresh.frames.push({...last,t_ms:t,...(kind==='body'?{body:{...last.body,t_ms:t}}:{})});
    }
    const result=compareRecognizerTake(program,draft.model,fresh,sample.label);
    assert.equal(result.current.detected,1);
    assert.equal(result.candidate.detected,1);
    assert.equal(result.current.wrong+result.candidate.wrong,0);
    const negative=compareRecognizerTake(program,draft.model,fresh,null);
    assert.deepEqual(negative,{...result,current:{detected:1,wrong:0},candidate:{detected:1,wrong:0}});
    assert.throws(()=>compareRecognizerTake(program,draft.model,sample,sample.label),/used for teaching/);
    assert.throws(()=>compareRecognizerTake(program,draft.model,sampleFromContribution(take,model.profile_id),sample.label),/used for teaching/);
    assert.throws(()=>compareRecognizerTake(program,draft.model,{...fresh,source:'simulated'},sample.label),/new camera take/);
  });
}
