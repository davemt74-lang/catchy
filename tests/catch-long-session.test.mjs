import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, hand } from './helpers/catch-harness.mjs';
import { CatchCameraSession } from '../catch-camera.js';

test('1,000 complete simulated rallies: throws, drops, retrievals, return catches and fresh pickups', () => {
  const h = harness(); h.pickup();
  let now = 340, freshPickups = 1, intentionallyMissed = 0;
  const send = raw => h.send(now += 100, raw);
  const open = () => hand({ index: .8, middle: .8 });
  for (let rally = 0; rally < 1000; rally++) {
    const mode = rally % 6;
    send(hand()); send(hand());
    if (mode === 1) { send(hand({ scale: .9 })); send(hand({ scale: .75 })); }
    else if (mode === 2) {
      send(hand({ x: .52 })); send(hand({ x: .55 })); send(hand({ x: .58 }));
    } else if (mode !== 3) {
      for (const scale of [.9,.8,.72,.84,1.04]) send(hand({ scale }));
      if (mode === 4) {
        h.send(now += 40, null, { timestamp: undefined });
      } else if (mode === 5) {
        send({ ...hand(), landmarks: [] });
        for (const scale of [1,.9,.78,.9,1.08]) send(hand({ scale }));
      }
    } else {
      for (let i = 0; i < 9; i++) send(hand());
    }
    const end = mode === 1 ? { scale: .75 } : mode === 2 ? { x: .58 }
      : mode === 3 ? {} : mode === 5 ? { scale: 1.08 } : { scale: 1.04 };
    for (let i = 0; i < 3 && h.app.game.getSnapshot().phase !== 'outbound'; i++)
      send(hand({ ...end, index: .8, middle: .8 }));
    assert.equal(h.app.game.getSnapshot().phase, 'outbound', `release ${rally}`);
    assert.equal((h.app.diagnostics.counts.throw || 0) + (h.app.diagnostics.counts.drop || 0), rally + 1);
    const miss = rally % 25 === 24;
    if (miss) intentionallyMissed++;
    let closed = false, returned = false;
    for (let frame = 0; frame < 220; frame++) {
      const state = h.app.game.getSnapshot();
      if (state.phase === 'held') { returned = true; break; }
      if (state.phase === 'ready') {
        assert.ok(miss, `unexpected missed return ${rally}`);
        send(open()); send(open()); send(hand()); send(hand());
        assert.equal(h.app.game.getSnapshot().phase, 'held', `fresh pickup ${rally}`);
        freshPickups++; returned = true; break;
      }
      if (!miss && state.phase === 'returning' && state.ball.z < .45) closed = true;
      const out = send(closed ? hand() : open());
      assert.ok(Object.values(out.game.ball.velocity).every(Number.isFinite));
      assert.ok([out.game.ball.x,out.game.ball.y,out.game.ball.z].every(Number.isFinite));
    }
    assert.ok(returned, `Orbit completes rally ${rally}`);
    const state = h.app.game.getSnapshot();
    assert.equal(state.heldBy, 'right');
    assert.ok(h.app.motion._hands.right.history.length <= 32);
    assert.ok(h.app.motion._natural.closedTimes.length <= 8);
    assert.ok(h.app.motion._natural.depth.history.length <= 32);
    assert.ok(h.app.game._returnHistory.length <= 180);
    assert.ok(state.trail.length <= 100);
  }
  const state = h.app.game.getSnapshot();
  assert.equal(state.stats.catches, 1000 - intentionallyMissed);
  assert.equal(freshPickups, 41);
  assert.ok(state.stats.partnerCatches > 100);
  assert.ok(state.stats.retrievals > 100);
  assert.equal(h.app.diagnostics.frames.count, 240);
  assert.equal(h.app.diagnostics.events.count, 100);
  console.log(JSON.stringify({ simulatedRallies: 1000, freshPickups, intentionallyMissed,
    simulatedMinutes: now / 60000, stats: state.stats,
    diagnosticFrames: h.app.diagnostics.frames.count, diagnosticEvents: h.app.diagnostics.events.count }));
});

for (const fps of [10,15,20,30,60]) test(`three-finger acquisition is repeatable at ${fps} FPS`, () => {
  const h = harness(); let now = 10;
  for (let round = 0; round < 20; round++) {
    if (round) h.app.game._toReady(now, 'Next acquisition fixture');
    for (let i = 0; i < Math.ceil(fps * .3); i++) h.send(now += 1000/fps, hand({ index: .8, middle: .8 }));
    for (let i = 0; i < Math.ceil(fps * .3); i++) h.send(now += 1000/fps, hand());
    assert.equal(h.app.game.getSnapshot().phase, 'held');
    assert.equal(h.app.game.getSnapshot().stats.throws, 0);
  }
});

test('100 camera stop/restart and pause/resume cycles leave no active or stale session', async () => {
  let active = 0, maximum = 0, deliveries = 0, hands = [];
  class Hand {
    constructor(options) { this.options = options; hands.push(this); }
    async start() { this.active = true; active++; maximum = Math.max(maximum,active); }
    stop() { if (this.active) { active--; this.active = false; } }
    pauseProcessing() {} resumeProcessing() {}
  }
  class Body { async start() {} stop() {} pauseProcessing() {} resumeProcessing() {} requestFrame() {} }
  const session = new CatchCameraSession({ video: {}, now: () => 1000,
    HandTrackerClass: Hand, BodyTrackerClass: Body, onHands: () => deliveries++ });
  for (let i = 0; i < 100; i++) {
    assert.equal(await session.start(), true);
    const hand = hands.at(-1);
    hand.options.onFrame({}, { timestamp: 900 });
    assert.equal(deliveries, i * 2 + 1);
    session.pause(); hand.options.onFrame({}, { timestamp: 910 });
    assert.equal(deliveries, i * 2 + 1);
    session.resume(); hand.options.onFrame({}, { timestamp: 920 });
    session.stop(); hand.options.onFrame({}, { timestamp: 930 });
    assert.equal(deliveries, i * 2 + 2); assert.equal(active, 0);
  }
  assert.equal(maximum, 1); session.dispose(); assert.equal(active, 0);
});
