import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CatchDepthGesture, catchApparentPalm } from '../catch-natural-throw.js';
import { CatchMotionTracker } from '../catch-motion.js';
import { CatchGame } from '../catch-game.js';
import { CatchFeedback } from '../catch-feedback.js';

const aspect = 4 / 3;
const finite = Number.isFinite;
function hand(scale = 1, ratio = .18, middleRatio = .18) {
  const x = .5, y = .5;
  const p = Array.from({ length: 21 }, () => ({ x, y, z: 0 }));
  p[0] = { x, y: y + .13 };
  p[9] = { x, y: y - .07 };
  p[5] = { x: x - .05, y };
  p[17] = { x: x + .05, y };
  const palm = (.20 + .10 * aspect) / 2;
  p[4] = { x: x - .045, y: y - .015 };
  p[8] = { x: p[4].x + palm * ratio / aspect, y: p[4].y };
  p[12] = { x: p[4].x + palm * middleRatio / aspect, y: p[4].y };
  for (const v of p) { v.x = x + (v.x - x) * scale; v.y = y + (v.y - y) * scale; }
  return { x, y, ratio, landmarks: p };
}
const point = p => ({ x: (p.x - .5) * 4, y: 1.1 + (.5 - p.y) * 4, z: 0 });
function step(t, raw, game, motion) {
  const phase = game.getSnapshot();
  const frame = motion.update({ left: null, right: raw }, null, t,
    { aspect, sourceTimestamp: t, heldBy: phase.heldBy, heldPhase: phase.phase });
  const hand = frame.right;
  const right = hand ? { ...hand, point: point(hand.point),
    pinchOnset: hand.pinchOnset ? { ...hand.pinchOnset, point: point(hand.pinchOnset.point) } : null,
    release: hand.release ? { ...hand.release, releasePoint: point(hand.release.onsetPoint) } : null,
    observedAt: t, receivedAt: t } : null;
  game.observe({ right }, t);
  return { snapshot: game.getSnapshot(), frame: hand, right };
}
function setup() {
  const game = new CatchGame({ activeHand: 'right' });
  game.reset(0);
  const motion = new CatchMotionTracker({ naturalThrow: true });
  for (const [t, ratio] of [[10,.78],[100,.78],[200,.18],[300,.18]])
    step(t,hand(1,ratio,ratio),game,motion);
  assert.equal(game.getSnapshot().phase, 'held', 'three-finger pinch retains pickup');
  return { game, motion };
}

test('image palm size uses stable wrist/knuckles, not index/middle fingertips', () => {
  const a = catchApparentPalm(hand(1,.18,.18),aspect);
  const b = catchApparentPalm(hand(1,.85,.85),aspect);
  assert.ok(a && b);
  assert.equal(a.size, b.size);
  const smaller = catchApparentPalm(hand(.75,.18,.18),aspect);
  assert.ok(Math.abs(smaller.size/a.size - .75) < 1e-9);
});
test('hand gets smaller on backpull then larger on forward throw', () => {
  const d = new CatchDepthGesture();
  const stages = [
    d.observe(hand(1),300,true,aspect),
    d.observe(hand(.90),400,true,aspect),
    d.observe(hand(.80),500,true,aspect),
    d.observe(hand(.72),600,true,aspect),
  ];
  assert.equal(stages.at(-1).stage,'pulling-back');
  assert.ok(stages.at(-1).energy>0);
  const forward = [
    d.observe(hand(.79),700,true,aspect),
    d.observe(hand(.92),800,true,aspect),
    d.observe(hand(1.05),900,true,aspect),
  ];
  assert.equal(forward.at(-1).stage,'throwing');
  assert.ok(forward.at(-1).power>.05);
  assert.ok(forward.at(-1).energy>0);
  assert.equal(d.read(1600).power,0, 'past momentum cannot survive indefinitely');
});
test('stationary hand, finger opening, and rotation-only changes do not charge depth',()=>{
  const d=new CatchDepthGesture();
  d.observe(hand(1),300,true,aspect);
  for(const t of [400,500,600,700])assert.equal(d.observe(hand(1),t,true,aspect).energy,0);
  assert.equal(d.observe(hand(1,.85,.85),800,true,aspect).energy,0);
  const changed=hand(1);
  changed.landmarks[17].x=.7;
  assert.equal(d.observe(changed,900,true,aspect).power,0);
});
test('three-finger grip stays held through backpull and fast forward motion',()=>{
  const {game,motion}=setup();
  const statuses=[];
  for(const [t,scale] of [[400,.90],[500,.80],[600,.73],[700,.80],[800,.92],[900,1.07]]){
    const r=step(t,hand(scale,.18,.18),game,motion);
    assert.equal(r.snapshot.phase,'held');
    statuses.push(r.frame.metrics.throwStage);
  }
  assert.ok(statuses.includes('pulling-back'),JSON.stringify(statuses));
  assert.ok(statuses.includes('throwing'),JSON.stringify(statuses));
});
test('depth-only motion charges the live gauge even if screen x/y remain fixed',()=>{
  const {game,motion}=setup();
  const feedback=new CatchFeedback();
  let maxGauge=0;
  for(const [t,scale] of [[400,.92],[500,.81],[600,.72],[700,.78],[800,.90],[900,1.08]]){
    const r=step(t,hand(scale,.18,.18),game,motion);
    const shown=feedback.update(r.snapshot,{hands:{right:r.right},side:'right',now:t});
    maxGauge=Math.max(maxGauge,shown.energy);
    assert.equal(r.snapshot.phase,'held');
  }
  assert.ok(maxGauge>=10,'moving toward camera raises the visible power meter');
});
test('forward zoom followed by opening both contacts throws rather than dropping',()=>{
  const {game,motion}=setup();
  for(const [t,scale] of [[400,.90],[500,.80],[600,.72],[700,.80],[800,.92],[900,1.08]]){
    step(t,hand(scale,.18,.18),game,motion);
  }
  const before=game.getSnapshot();
  assert.equal(before.phase,'held');
  const first=step(1000,hand(1.09,.85,.85),game,motion);
  assert.equal(first.snapshot.phase,'held');
  const second=step(1100,hand(1.09,.85,.85),game,motion);
  assert.equal(second.snapshot.phase,'outbound', 'the same opening evidence confirms both contacts without double debounce');
  const final=step(1200,hand(1.09,.85,.85),game,motion);
  assert.equal(final.snapshot.phase,'outbound');
  assert.equal(final.snapshot.stats.throws,1,'a depth-based forward throw counts');
  assert.ok(final.snapshot.lastThrow.power>.05,'depth motion is preserved at release');
  assert.equal(final.snapshot.lastThrow.throwStage,'release');
});
test('backpull release without forward movement is a drop, not a powered throw',()=>{
  const {game,motion}=setup();
  for(const [t,scale] of [[400,.90],[500,.80],[600,.72]])step(t,hand(scale,.18,.18),game,motion);
  const a=step(700,hand(.72,.85,.85),game,motion);
  const b=step(800,hand(.72,.85,.85),game,motion);
  const c=step(900,hand(.72,.85,.85),game,motion);
  assert.equal(c.snapshot.phase,'outbound');
  assert.equal(c.snapshot.stats.throws,0);
  assert.ok(c.snapshot.lastThrow.power <= .01);
});
test('index lift alone maintains the three-finger attachment and resumes stage measurement',()=>{
  const {game,motion}=setup();
  step(400,hand(.90,.18,.18),game,motion);
  step(500,hand(.80,.18,.18),game,motion);
  const a=step(600,hand(.73,.85,.18),game,motion);
  const b=step(700,hand(.81,.85,.18),game,motion);
  const c=step(800,hand(.96,.85,.18),game,motion);
  assert.equal(a.snapshot.phase,'held');
  assert.equal(b.snapshot.phase,'held');
  assert.equal(c.snapshot.phase,'held');
  assert.equal(c.snapshot.stats.throws,0);
});
test('status IDs and four stage labels exist in the existing Catch HUD',()=>{
  const html=readFileSync(new URL('../catch-v1.19.0.html',import.meta.url),'utf8');
  const app=readFileSync(new URL('../catch-app-v1.19.0.js',import.meta.url),'utf8');
  assert.match(html,/id="throw-stage"/);
  for(const stage of ['HOLDING','PULLING BACK','THROWING','RELEASE'])
    assert.ok(app.includes(stage),stage+' stage must be reachable');
});

test('pulling-back stage fills the visible gauge without granting launch power',()=>{
  const { game, motion } = setup();
  const feedback=new CatchFeedback();
  let prepared=null;
  for(const [t,scale] of [[400,.90],[500,.80],[600,.72]]){
    const r=step(t,hand(scale,.18,.18),game,motion);
    prepared=feedback.update(r.snapshot,{hands:{right:r.right},side:'right',now:t});
  }
  assert.equal(prepared.metrics.throwStage,'pulling-back');
  assert.ok(prepared.energy>1,'backpull must be visible in the gauge');
  assert.equal(prepared.metrics.power,0, 'preparation is displayed separately from launch power');
  assert.equal(game.getSnapshot().stats.throws,0);
});
