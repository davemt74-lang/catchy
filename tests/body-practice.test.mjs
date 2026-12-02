import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMotionSample } from '../motion-fixtures.js';
import { compareMovements } from '../motion-comparison.js';
import { guideBodyPractice, BodyPracticeSession } from '../body-practice.js';
import { readFileSync } from 'node:fs';
const fixture = (extra = {}) => compareMovements(makeMotionSample({seed:1,cycles:1}),makeMotionSample({seed:2,cycles:1,...extra}));
const provenance={loadedFrom:'simulated',attemptOrigin:'simulated'};
const distinct=(r,i)=>{const v=structuredClone(r);v.attempt.evidence_fingerprint=`fnv1a64-${i.toString(16).padStart(16,'0')}`;return v;};

test('body practice publishes the same regular and versioned behavior',()=>assert.equal(readFileSync(new URL('../body-practice-v1.19.0.js',import.meta.url),'utf8'),readFileSync(new URL('../body-practice.js',import.meta.url),'utf8').replace(/(from\s*['"]\.\/[^'"]+?)(\.js['"])/g,'$1-v1.19.0$2')));
test('close measurements do not force a correction or claim physical accuracy',()=>{const r=guideBodyPractice(fixture());assert.equal(r.kind,null);assert.match(r.title,/close/);assert.match(r.boundary,/2D/);});
test('incomplete movement requests a complete capture instead of inventing scores',()=>{const r=guideBodyPractice(fixture({kind:'standing'}));assert.equal(r.kind,'capture-quality');assert.match(r.adjustment,/Start closed/);});
test('timing advice identifies an existing recorded phase',()=>{
  const a=makeMotionSample({seed:1,cycles:1}),b=makeMotionSample({seed:2,cycles:1});for(const f of b.frames){f.t_ms*=1.7;f.body.t_ms=f.t_ms;}
  const report=compareMovements(a,b),cue=guideBodyPractice(report);assert.match(cue.kind,/timing-/);assert.ok(b.frames.some(f=>f.t_ms===cue.timeMs));assert.match(cue.adjustment,/shorter/);
});
test('guidance cannot mutate reports, comparison metrics or source labels',()=>{const report=fixture({rightArmLagMs:200}),before=JSON.stringify(report);guideBodyPractice(report);assert.equal(JSON.stringify(report),before);});
test('malformed comparison metrics are rejected',()=>{const report=fixture();report.differences.timing[0].delta_ms=NaN;assert.throws(()=>guideBodyPractice(report));});
test('one fresh attempt produces one bounded summary without skeletons',()=>{const s=new BodyPracticeSession(),r=fixture();assert.equal(s.record(r,provenance),true);assert.equal(s.progress(r).count,1);assert.doesNotMatch(JSON.stringify(s.rows),/landmarks|frames|participant|sample_id/);});
test('repeated Compare clicks and changed comparison IDs cannot inflate progress',()=>{const s=new BodyPracticeSession(),r=fixture();s.record(r,provenance);r.comparison_id='12345678-1234-4234-8234-123456789abc';assert.equal(s.record(r,provenance),false);assert.equal(s.progress(r).count,1);});
for(const origin of ['imported','saved-comparison','replay',undefined])test(`${origin} cannot become a fresh practice attempt`,()=>{const s=new BodyPracticeSession(),r=fixture();assert.equal(s.record(r,{loadedFrom:origin,attemptOrigin:'simulated'}),false);assert.equal(s.progress(r).count,0);});
test('acquisition provenance must agree with the report source',()=>{const s=new BodyPracticeSession(),r=fixture();assert.equal(s.record(r,{loadedFrom:'live-capture',attemptOrigin:'live-capture'}),false);});
test('a new reference starts separate progress despite identical movement labels',()=>{const s=new BodyPracticeSession(),r=fixture();s.record(r,provenance);const next=structuredClone(r);next.reference.evidence_fingerprint='fnv1a64-1111111111111111';assert.equal(s.progress(next).count,0);});
test('camera and simulated attempts stay separate',()=>{const s=new BodyPracticeSession(),r=fixture();s.record(r,provenance);const camera=compareMovements(makeMotionSample({seed:1,cycles:1,source:'camera'}),makeMotionSample({seed:2,cycles:1,source:'camera'}));assert.equal(s.progress(camera).count,0);});
test('six complete attempts enable a measured timing trend, not an accuracy percentage',()=>{const s=new BodyPracticeSession(),r=fixture();for(let i=1;i<=6;i++)s.record(distinct(r,i),provenance);const p=s.progress(r);assert.equal(p.complete,6);assert.match(p.text,/recent 3 average \d+ ms; previous 3 average/);assert.doesNotMatch(p.text,/%|accuracy/);});
test('incomplete attempts never enter the complete-cycle timing average',()=>{const s=new BodyPracticeSession(),r=fixture({kind:'standing'});for(let i=1;i<=6;i++)s.record(distinct(r,i),provenance);assert.equal(s.progress(r).complete,0);assert.doesNotMatch(s.progress(r).text,/recent 3 average/);});
test('targeted reference suggestion requires the same difference to repeat',()=>{const s=new BodyPracticeSession(),r=fixture({rightArmLagMs:200});s.record(distinct(r,1),provenance);s.record(distinct(r,2),provenance);assert.equal(s.progress(r).suggestion,null);s.record(distinct(r,3),provenance);assert.match(s.progress(r).suggestion,/natural movement/);});
test('clearing progress preserves original recordings and cannot recount an old take',()=>{const s=new BodyPracticeSession(),r=fixture(),before=JSON.stringify(r);s.record(r,provenance);s.clear(r);assert.equal(s.progress(r).count,0);assert.equal(s.record(r,provenance),false);assert.equal(JSON.stringify(r),before);});
test('session retention and recent progress are bounded',()=>{const s=new BodyPracticeSession(),r=fixture();for(let i=1;i<=105;i++)s.record(distinct(r,i),provenance);assert.equal(s.rows.length,100);assert.equal(s.seen.size,100);assert.equal(s.progress(r).count,20);});

test('joint advice names a measured open-phase difference from a complete cycle',()=>{
 const a=makeMotionSample({seed:6,cycles:1,durationMs:3200}),b=makeMotionSample({seed:6,cycles:1,durationMs:2600});b.sample_id='12345678-1234-4234-8234-123456789abc';for(const f of b.frames)f.body.landmarks[13].x+=.03;
 const r=compareMovements(a,b),cue=guideBodyPractice(r);assert.equal(r.status,'compared');assert.equal(cue.kind,'leftElbow');assert.match(cue.observation,/Across the open phase/);assert.ok(b.frames.some(f=>f.t_ms===cue.timeMs));
});
