import test from 'node:test';
import assert from 'node:assert/strict';
import { CatchMotionTracker } from '../catch-motion.js';
import { CatchGame, CATCH_GAME_RULES } from '../catch-game.js';
import { CatchFeedback } from '../catch-feedback.js';

const aspect = 4 / 3;
function hand(x = .5, y = .5, ratio = .18) {
  const landmarks = Array.from({ length: 21 }, () => ({ x, y, z: 0 }));
  landmarks[0] = { x, y: y + .13 };
  landmarks[9] = { x, y: y - .07 };
  landmarks[5] = { x: x - .05, y };
  landmarks[17] = { x: x + .05, y };
  const palm = (.20 + .10 * aspect) / 2;
  landmarks[4] = { x: x - .045, y: y - .015 };
  landmarks[8] = { x: x - .045 + palm * ratio / aspect, y: y - .015 };
  return { x, y, ratio, landmarks };
}
const point = p => p ? { x: (p.x - .5) * 4, y: 1.1 + (.5 - p.y) * 4, z: 0 } : null;
function step(t, raw, game, motion) {
  const before = game.getSnapshot();
  const s = motion.update({ right: raw, left: null }, null, t,
    { aspect, sourceTimestamp: t, heldBy: before.heldBy, heldPhase: before.phase });
  const h = s.right;
  const right = h ? { ...h, point: point(h.point),
    pinchOnset: h.pinchOnset ? { ...h.pinchOnset, point: point(h.pinchOnset.point) } : null,
    release: h.release ? { ...h.release, releasePoint: point(h.release.onsetPoint) } : null,
    observedAt: t, receivedAt: t } : null;
  game.observe({ right }, t);
  return { game: game.getSnapshot(), hand: h, right };
}
function make() {
  const game = new CatchGame({ activeHand: 'right' }); game.reset(0);
  return { game, motion: new CatchMotionTracker({ naturalThrow: true }) };
}
function pickup(game, motion, at = 0) {
  step(at + 10, hand(.5, .5, .78), game, motion);
  step(at + 100, hand(.5, .5, .78), game, motion);
  step(at + 200, hand(.5, .5, .18), game, motion);
  const result = step(at + 300, hand(.5, .5, .18), game, motion);
  assert.equal(result.game.phase, 'held', 'fresh closed pinch picks up the ball');
}
function toss(game, motion, at = 0) {
  const results = [];
  for (const [dt, x, y, ratio] of [
    [400, .56, .49, .18], [480, .65, .48, .18], [560, .74, .46, .18],
    [640, .79, .44, .78], [720, .82, .43, .78], [800, .85, .40, .78]
  ]) results.push(step(at + dt, hand(x, y, ratio), game, motion));
  return results;
}

test('a fast continuous pinch follows the shared pointer', () => {
  const { game, motion } = make(); pickup(game, motion);
  for (const [t, x] of [[400,.56],[470,.64],[540,.72],[610,.80]]) {
    const result = step(t, hand(x, .48, .18), game, motion);
    assert.equal(result.game.phase, 'held');
    assert.ok(Math.abs(result.game.ball.x - (x - .5) * 4) < .01);
  }
});
test('two erroneous open observations during movement cannot drop the ball', () => {
  const { game, motion } = make(); pickup(game, motion);
  step(400, hand(.58,.49,.18),game,motion);
  step(480, hand(.66,.48,.18),game,motion);
  for (const [t, x] of [[560,.72],[640,.78]]) {
    const result = step(t, hand(x,.46,.78),game,motion);
    assert.equal(result.game.phase,'held');
    assert.equal(result.game.heldBy,'right');
  }
  assert.equal(step(720,hand(.81,.45,.18),game,motion).game.phase,'held');
  assert.equal(game.getSnapshot().stats.throws,0);
});
test('brief loss of fingertip evidence does not count as release', () => {
  const { game, motion } = make(); pickup(game,motion);
  step(390,hand(.55,.5,.18),game,motion);
  const uncertain=step(470,{...hand(.62,.49,.18),landmarks:[]},game,motion);
  assert.equal(uncertain.game.phase,'held');
  assert.equal(uncertain.game.stats.throws,0);
  step(540,hand(.68,.47,.18),game,motion);
  assert.equal(game.getSnapshot().phase,'held');
});
test('a lost camera hand remains recoverable without a phantom throw', () => {
  const {game,motion}=make();pickup(game,motion);
  step(400,hand(.58,.5,.18),game,motion);
  const lost=step(500,null,game,motion);
  assert.equal(lost.game.phase,'paused');
  assert.equal(lost.game.pauseKind,'tracking');
  step(650,hand(.63,.49,.18),game,motion);
  const restored=step(750,hand(.65,.49,.18),game,motion);
  assert.equal(restored.game.phase,'held');
  assert.equal(restored.game.stats.throws,0);
});
test('three observed open samples release preopening momentum exactly once',()=>{
  const {game,motion}=make();pickup(game,motion);
  const outputs=toss(game,motion);
  assert.equal(outputs[3].game.phase,'held');
  assert.equal(outputs[4].game.phase,'held');
  assert.equal(outputs[3].game.ball.x, outputs[4].game.ball.x,
    'opening confirmation must keep the ball at the release onset');
  assert.equal(outputs[5].game.phase,'outbound');
  assert.equal(outputs[4].game.ball.x, outputs[5].game.lastThrow.releasePoint.x,
    'release must continue from the same visible ball position');
  assert.equal(outputs[5].game.stats.throws,1);
  assert.ok(outputs[5].game.lastThrow.power>.01);
  assert.ok(outputs[5].game.lastThrow.releasePoint.x < point(outputs[5].hand.point).x);
});
test('an unmoving hand releases a drop without fabricated power',()=>{
  const {game,motion}=make();pickup(game,motion);
  for(const t of [400,480,560])step(t,hand(.5,.5,.18),game,motion);
  for(const t of [640,720])assert.equal(step(t,hand(.5,.5,.78),game,motion).game.phase,'held');
  const result=step(800,hand(.5,.5,.78),game,motion);
  assert.equal(result.game.phase,'outbound');
  assert.equal(result.game.lastThrow.power,0);
});
test('pickup remains fresh over twelve successive exchange restarts',()=>{
  const {game,motion}=make();
  for(let round=0;round<12;round++){
    const base=round*950;
    pickup(game,motion,base);
    const output=toss(game,motion,base);
    assert.equal(output[5].game.phase,'outbound','throw '+round);
    assert.equal(output[5].game.stats.throws,round+1,'throw count '+round);
    game._toReady(base+810,'Next rally');
  }
});
test('bounded recovery tolerates serial-camera cadence',()=>{
  assert.ok(CATCH_GAME_RULES.heldLossGraceMs>=1000);
  assert.ok(CATCH_GAME_RULES.handPresenceMs>500);
  assert.ok(CATCH_GAME_RULES.handFreshMs>=650);
});


function threeFinger(x=.5,y=.5,indexRatio=.18,middleRatio=.18) {
  const raw=hand(x,y,indexRatio);
  const palm=(.20+.10*aspect)/2;
  raw.landmarks[12]={x:raw.landmarks[4].x+palm*middleRatio/aspect,
    y:raw.landmarks[4].y,z:0};
  return raw;
}
function pickupThree(game,motion,start=0){
  step(start+10,threeFinger(.5,.5,.78,.18),game,motion);
  step(start+100,threeFinger(.5,.5,.78,.18),game,motion);
  step(start+200,threeFinger(.5,.5,.18,.18),game,motion);
  const result=step(start+300,threeFinger(.5,.5,.18,.18),game,motion);
  assert.equal(result.game.phase,'held','the existing three-finger hold picks up normally');
}
test('three-finger grip remains owned when the index finger lifts',()=>{
  const {game,motion}=make();pickupThree(game,motion);
  const moves=[[400,.55],[480,.65],[560,.75]];
  for(const [t,x] of moves){
    const result=step(t,threeFinger(x,.48,.18,.18),game,motion);
    assert.equal(result.game.phase,'held');
  }
  for(const [t,x] of [[640,.79],[720,.82],[800,.86]]){
    const result=step(t,threeFinger(x,.46,.78,.18),game,motion);
    assert.equal(result.game.phase,'held','thumb-middle still owns the three-finger grip');
    assert.equal(result.game.stats.throws,0);
  }
  const outputs=[880,960,1040,1120].map((t,i)=>step(t,
    threeFinger(.87+i*.005,.46,.78,.85),game,motion));
  assert.ok(outputs.some(r=>r.game.phase==='outbound'),
    'opening the last two contacts intentionally releases the held ball');
  assert.equal(game.getSnapshot().stats.throws,1);
});
test('recent fast movement produces visible power and holds through release confirmation',()=>{
  const {game,motion}=make();pickupThree(game,motion);
  const feedback=new CatchFeedback();
  let visible=0,observed=0;
  for(const [t,x] of [[400,.55],[480,.67],[560,.81]]){
    const r=step(t,threeFinger(x,.49,.18,.18),game,motion);
    const f=feedback.update(r.game,{hands:{right:r.right},side:'right',now:t});
    visible=f.energy;observed=r.hand.metrics.power;
  }
  assert.ok(observed>.06,'real motion must generate scored energy');
  assert.ok(visible>3,'the on-screen gauge must display measured energy');
  const firstOpen=step(640,threeFinger(.84,.48,.78,.85),game,motion);
  const shown=feedback.update(firstOpen.game,{hands:{right:firstOpen.right},side:'right',now:640});
  assert.equal(firstOpen.game.phase,'held');
  assert.ok(shown.energy>3,'the gauge must not instantly blank while release is confirmed');
});
test('large but physically coherent fast movement is not treated as a detector jump',()=>{
  const {game,motion}=make();pickupThree(game,motion);
  step(400,threeFinger(.57,.5,.18,.18),game,motion);
  const fast=step(480,threeFinger(.86,.48,.18,.18),game,motion);
  assert.equal(fast.game.phase,'held');
  assert.ok(fast.hand.metrics.power>.02,'fast coherent hand motion must charge the power meter');
});
test('stationary three-finger hold does not accumulate throw energy',()=>{
  const {game,motion}=make();pickupThree(game,motion);
  const feedback=new CatchFeedback();
  let last;
  for(const t of [400,480,560,640,720,800]){
    last=step(t,threeFinger(.5,.5,.18,.18),game,motion);
    const ui=feedback.update(last.game,{hands:{right:last.right},side:'right',now:t});
    assert.ok(ui.energy<.01,'stationary hand cannot gain energy');
  }
});
