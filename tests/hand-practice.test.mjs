import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandTrainingDemo, prepareHandRecognizer } from '../personal-hand-training.js';
import { analyzeHandPractice, handPracticeProgress } from '../hand-practice.js';
import { readFileSync } from 'node:fs';

const sample = (options = {}) => makeHandTrainingDemo({ variant: 4, ...options });
const setup = (hand = 'right') => { const reference = sample({ hand }); return { reference, model: prepareHandRecognizer([reference], { profileId: reference.profile_id }), attempt: sample({ hand, variant: 13 }) }; };
const analyze = (model, attempt, extra = {}) => analyzeHandPractice(model, attempt, { expectedLabel: 'Pinch', ...extra });
const row = (model, i, extra = {}) => ({ profileId: model.profile_id, modelId: model.model_id, source: model.source, hand: 'right', expectedKind: 'positive', expectedLabel: 'Pinch', sampleId: `attempt-${i}`, similarity: .9, accepted: true, label: 'Pinch', predictedLabel: 'Pinch', origin: 'simulated', created_at: new Date(1700000000000 + i * 1000).toISOString(), ...extra });

test('practice modules and feature exports match published copies', () => {
  for (const name of ['hand-practice', 'personal-hand-training']) assert.equal(readFileSync(new URL(`../${name}-v1.19.0.js`, import.meta.url),'utf8'),readFileSync(new URL(`../${name}.js`, import.meta.url),'utf8').replace(/(from\s*['"]\.\/[^'"]+?)(\.js['"])/g,'$1-v1.19.0$2'));
});
for (const hand of ['left','right','both']) test(`a fresh ${hand} attempt can match without inventing a correction`, () => {
  const {model,attempt}=setup(hand), result=analyze(model,attempt);
  assert.equal(result.title,'Movement matched'); assert.equal(result.metric,null); assert.equal(result.momentMs,null);
  assert.equal(result.source,'simulated'); assert.match(result.boundary,/not a physical/);
});
test('practice does not mutate templates, thresholds, input landmarks or labels', () => {
  const {model,attempt}=setup(),before=JSON.stringify({model,attempt});analyze(model,attempt);assert.equal(JSON.stringify({model,attempt}),before);
});
test('reused teaching geometry is rejected as fresh practice', () => {
  const {model,reference}=setup();assert.throws(()=>analyze(model,{...reference,sample_id:'copied-id'}),/training evidence/);
});
for(const field of ['profile_id','source'])test(`practice rejects a changed ${field}`,()=>{
  const {model,attempt}=setup();attempt[field]=field==='source'?'camera':'another-profile';assert.throws(()=>analyze(model,attempt));
});
test('expected movement must belong to the frozen model',()=>{const {model,attempt}=setup();assert.throws(()=>analyze(model,attempt,{expectedLabel:'Unknown'}));});
for(const value of ['replay','',null])test(`invalid intention ${value} is rejected`,()=>{const {model,attempt}=setup();assert.throws(()=>analyze(model,attempt,{expectedKind:value}));});
test('a different selected hand requests teaching rather than fabricating a comparison',()=>{
  const {model}=setup(),attempt=sample({hand:'left',variant:13}),result=analyze(model,attempt);assert.equal(result.title,'Teach this hand channel first');assert.equal(result.metric,null);
});
test('negative checks do not prescribe a desired pose or permit a reference comparison',()=>{
  const {model,attempt}=setup(),r=analyze(model,attempt,{expectedKind:'negative',expectedLabel:''});assert.equal(r.referenceId,null);assert.match(r.adjustment,/No particular pose/);
});
test('a sparse capture receives quality recovery before movement advice',()=>{
  const {model,attempt}=setup();attempt.frames=attempt.frames.filter((f,i)=>i%3===0||i===32);const r=analyze(model,attempt);assert.equal(r.title,'Get a clearer recording first');assert.equal(r.metric,null);
});
test('duration feedback reports original observed times and a real frame',()=>{
  const {model,attempt}=setup();attempt.frames.forEach(f=>{f.t_ms*=1.8;});
  const r=analyze(model,attempt);assert.equal(r.metric.kind,'timing');assert.match(r.adjustment,/shorter/);assert.ok(attempt.frames.some(f=>f.t_ms===r.momentMs));
});
test('finger-gap feedback names the observed side and uses an observed moment',()=>{
  const {model,attempt}=setup();for(const f of attempt.frames)f.hands.right.landmarks[8].x+=.06;
  const r=analyze(model,attempt);assert.equal(r.metric.kind,'finger-gap');assert.match(r.observation,/right thumb-to-index/);assert.ok(attempt.frames.some(f=>f.t_ms===r.momentMs));
});
test('image travel feedback remains a relative 2D observation',()=>{
  const reference=sample({kind:'swipe-right'}),model=prepareHandRecognizer([reference],{profileId:reference.profile_id}),attempt=sample({kind:'swipe-right',variant:13});
  for(const f of attempt.frames)for(const p of f.hands.right.landmarks)p.x-=.12*f.t_ms/attempt.frames.at(-1).t_ms;
  const r=analyze(model,attempt);assert.equal(r.metric.kind,'travel');assert.match(r.observation,/in the image/);
});
test('progress starts without a fabricated score',()=>assert.equal(handPracticeProgress([],null).count,0));
test('progress compares two chronological groups only after six fresh attempts',()=>{
  const {model}=setup(),rows=Array.from({length:6},(_,i)=>row(model,i,{accepted:i>=3,label:i>=3?'Pinch':null}));
  const r=handPracticeProgress(rows,model,{expectedLabel:'Pinch'});assert.equal(r.count,6);assert.equal(r.matched,3);assert.equal(r.trend,'Last 3 attempts: 3 matched. Previous 3: 0 matched.');
});
for(const [key,value] of [['profileId','other'],['modelId','older'],['source','camera'],['hand','left'],['expectedLabel','Fist'],['expectedKind','negative'],['origin','replay'],['origin','imported'],['similarity',NaN]])test(`progress isolates ${key}=${value}`,()=>{
  const {model}=setup(),r=handPracticeProgress([row(model,1,{[key]:value})],model,{expectedLabel:'Pinch'});assert.equal(r.count,0);
});
test('duplicate summaries cannot inflate progress or teaching suggestions',()=>{
  const {model}=setup(),r=handPracticeProgress(Array.from({length:8},()=>row(model,1,{accepted:false,label:null})),model,{expectedLabel:'Pinch'});assert.equal(r.count,1);assert.equal(r.suggestion,null);
});
test('high scores for a wrong movement are not counted as intended matches',()=>{
  const {model}=setup(),r=handPracticeProgress([row(model,1,{label:'Fist',similarity:1})],model,{expectedLabel:'Pinch'});assert.equal(r.matched,0);
});
test('targeted teaching requires repeated failures and describes a supported confusion',()=>{
  const {reference}=setup(),other=sample({kind:'fist',label:'Fist'}),model=prepareHandRecognizer([reference,other],{profileId:reference.profile_id});
  const rows=Array.from({length:3},(_,i)=>row(model,i,{accepted:false,label:null,predictedLabel:'Fist'})),r=handPracticeProgress(rows,model,{expectedLabel:'Pinch'});
  assert.equal(r.suggestion.confusedWith,'Fist');assert.match(r.suggestion.detail,/distinct example/);
});
test('bounded recent progress leaves input history untouched',()=>{
  const {model}=setup(),rows=Array.from({length:200},(_,i)=>row(model,i)),before=JSON.stringify(rows),r=handPracticeProgress(rows,model,{expectedLabel:'Pinch'});assert.equal(r.count,20);assert.equal(JSON.stringify(rows),before);
});
