import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, hand } from './helpers/catch-harness.mjs';

test('both contacts opening captures the visible origin immediately; finger spread alone cannot launch', () => {
  const h = harness(); h.pickup(); h.send(400, hand());
  const before = h.app.game.getSnapshot();
  const raw = hand({ index: .8, middle: .8 }); raw.x = .65;
  const onset = h.send(500, raw);
  assert.equal(onset.game.ball.x, before.ball.x, 'first opening freezes the last actual held position');
  assert.equal(onset.hand.metrics.releaseLifecycle, 'release-candidate');
  const released = h.send(600, raw);
  assert.equal(released.game.phase, 'outbound');
  assert.equal(released.game.lastThrow.power, 0);
  assert.equal(released.game.stats.throws, 0);
  assert.equal(released.game.lastThrow.onsetAt, 500);
  assert.equal(released.game.lastThrow.releasePoint.x, before.ball.x);
  assert.equal(h.send(700, raw).game.stats.throws, 0);
});

test('index-only finger spread and regrip cannot create power while the middle grip stays held', () => {
  const h = harness(); h.pickup(); h.send(400, hand());
  for (const at of [500, 600, 700]) {
    const raw = hand({ index: .8 }); raw.x = .65;
    const out = h.send(at, raw);
    assert.equal(out.game.phase, 'held'); assert.equal(out.hand.metrics.power, 0);
  }
  assert.equal(h.send(800, hand()).hand.metrics.power, 0);
});

test('gradual palm foreshortening followed by unrotation never creates depth power', () => {
  const h = harness(); h.pickup();
  for (let t = 400; t <= 2200; t += 100) {
    const width = t <= 1300 ? 1 - (t - 400) * .00045 : .595 + (t - 1300) * .00055;
    const out = h.send(t, hand({ width }));
    assert.equal(out.hand.metrics.power, 0, `rotation-only sample ${t}`);
  }
});

test('old planar and depth movement cannot power a late release', () => {
  for (const depth of [false, true]) {
    const h = harness(); h.pickup();
    for (const [at, scale, x] of [[400,1,.52],[500,.9,.56],[600,.8,.61],[700,.9,.66],[800,1.1,.72]])
      h.send(at, hand(depth ? { scale } : { x }));
    for (let at = 900; at <= 2000; at += 100) h.send(at, hand(depth ? { scale: 1.1 } : { x: .72 }));
    let out;
    for (const at of [2100, 2200, 2300]) out = h.send(at, hand({
      ...(depth ? { scale: 1.1 } : { x: .72 }), index: .8, middle: .8 }));
    assert.equal(out.game.lastThrow.power, 0); assert.equal(out.game.stats.throws, 0);
  }
});

test('a canceled opening requires fresh motion and never duplicates a confirmed release', () => {
  const h = harness(); h.pickup();
  h.send(400, hand({ x: .56 })); h.send(480, hand({ x: .68 }));
  h.send(560, hand({ x: .72, index: .8, middle: .8 }));
  h.send(600, hand({ x: .72 }));
  assert.equal(h.app.game.getSnapshot().stats.throws, 0);
  h.send(700, hand({ x: .78 })); h.send(800, hand({ x: .85 }));
  const start = h.send(900, hand({ x: .86, index: .8, middle: .8 }));
  const out = h.send(1000, hand({ x: .9, index: .8, middle: .8 }));
  assert.equal(out.game.stats.throws, 1);
  assert.equal(out.game.lastThrow.releasePoint.x, start.game.ball.x);
  for (const at of [1100, 1200, 1300]) assert.equal(h.send(at, hand({ index: .8, middle: .8 })).game.stats.throws, 1);
});

test('stationary confirmation frames cannot renew the original motion deadline', () => {
  const h = harness(); h.pickup();
  for (const [at, scale] of [[400,.9],[500,.8],[600,.72],[700,.86],[800,1.04]]) h.send(at, hand({ scale }));
  for (const at of [900,1000,1100,1200]) h.send(at, hand({ scale: 1.04 }));
  assert.equal(h.app.hands.right.metrics.motionValidUntil, 1300);
  h.send(1380, hand({ scale: 1.04, index: .8, middle: .8 }));
  const out = h.send(1480, hand({ scale: 1.04, index: .8, middle: .8 }));
  assert.equal(out.game.lastThrow.power, 0);
  assert.equal(out.game.lastThrow.energy, 0);
});

test('backpull release reports zero launch energy rather than preparation percent', () => {
  const h = harness(); h.pickup();
  h.send(400, hand({ scale: .9 })); h.send(500, hand({ scale: .75 }));
  h.send(600, hand({ scale: .75, index: .8, middle: .8 }));
  const out = h.send(700, hand({ scale: .75, index: .8, middle: .8 }));
  assert.equal(out.game.lastThrow.power, 0); assert.equal(out.game.lastThrow.energy, 0);
  assert.equal(out.game.lastThrow.decision, 'no-recent-motion');
});
