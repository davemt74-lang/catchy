import test from 'node:test';
import assert from 'node:assert/strict';
import {makeHandTrainingDemo, prepareHandRecognizer} from '../personal-hand-training.js';
import {makeMotionSample} from '../motion-fixtures.js';
import {prepareCustomBodyRecognizer} from '../custom-body-recognition.js';
import {LivePracticeSession, practiceExtractorMatches} from '../live-practice.js';
import {practiceSummary} from '../training-history.js';
import {contributionClip, programDraft, programReference, sampleFromContribution} from '../training-program.js';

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
    const {model,sample,channel}=evidence(kind),steps=[{label:sample.label,reps:1}];
    const frameRows=sample.frames.map(frame=>({
      at:frame.t_ms,header:{...sample,frames:undefined},
      frame:kind==='hand'?{hands:frame.hands}:{body:frame.body,hands:frame.hands},
    }));
    for(const [captureExamples,captured,want] of [[true,0,1],[false,0,0],[true,8,0]]){
      const workout=new LivePracticeSession({kind,model,hand:channel||undefined,mode:'routine',routine:steps,captureExamples,captured});
      workout.buffer=frameRows;
      const end=frameRows.at(-1).at;
      const wrong=model.labels.find(label=>label!==sample.label);
      workout.processMatch({label:wrong,start:0,endAt:end},{at:end});
      workout.processMatch({label:wrong,start:0,endAt:end},{at:end+350});
      assert.equal(workout.stepReps,0);
      assert.deepEqual(workout.drainExamples(),[]);
      workout.buffer=frameRows;
      workout.processMatch({label:sample.label,start:0,endAt:end},{at:end+400});
      workout.processMatch({label:sample.label,start:0,endAt:end},{at:end+750});
      assert.equal(workout.phase,'complete');
      const saved=workout.drainExamples();
      assert.equal(saved.length,want);
      if(want)assert.equal(contributionClip({...programDraft(kind,channel,model,steps)},saved[0],'workout').label,sample.label);
      const reference=programReference({name:'Saved',revision:1,version_id:'ab'.repeat(16),assignment_id:null,model});
      const summary=practiceSummary(workout.snapshot(),reference);
      assert.deepEqual(summary.program,reference);
      assert.doesNotMatch(JSON.stringify(summary),/landmarks|example|frames|model_id/);
    }
  });
}
