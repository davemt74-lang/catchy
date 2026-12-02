import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, hand, aspect } from './helpers/catch-harness.mjs';
import { CatchDepthGesture } from '../catch-natural-throw.js';
import { CatchFeedback } from '../catch-feedback.js';

const rates = [10, 15, 20, 30, 60, 'irregular'];
export function trace(mode, fps, delay = 0, renderFps = 60) {
  const h = harness(); h.pickup();
  let at = 400, index = 0, out, rendered = 340;
  const stages = new Set();
  const interval = () => fps === 'irregular' ? [270,470,330,410][index++ % 4] : 1000 / fps;
  const observe = (sourceAt, raw) => {
    const received = sourceAt + delay;
    while (rendered + 1000 / renderFps < received) {
      rendered += 1000 / renderFps;
      h.app.feedbackFor(h.tick(rendered), rendered);
    }
    rendered = received;
    return h.send(received, raw, { timestamp: sourceAt });
  };
  while (at <= 3400.01) {
    const t = at - 400;
    const log = t <= 1400 ? -.18 * t / 1000 : -.252 + .25 * (t - 1400) / 1000;
    const x = t <= 1400 ? .5 : .5 + .20 * (t - 1400) / 1000;
    out = observe(at, hand({ scale: mode === 'planar' ? 1 : Math.exp(log), x: mode === 'depth' ? .5 : x }));
    assert.equal(out.game.phase, 'held', 'maintained grip never releases');
    stages.add(out.hand.metrics.throwStage);
    const next = at + interval();
    at = next > 3400.01 && at < 3400 ? 3400 : next;
  }
  const power = out.hand.metrics.power, meter = out.feedback.energy;
  let sourceAt = h.app.motion._lastSource, releases = 0, candidate;
  for (let i = 0; i < 16 && !out.game.lastThrow; i++) {
    sourceAt += fps === 'irregular' ? 470 : 1000 / fps;
    out = observe(sourceAt, hand({ scale: mode === 'planar' ? 1 : Math.exp(.148),
      x: mode === 'depth' ? .5 : .82, index: .8, middle: .8 }));
    if (out.hand?.release) releases++;
    else if (!candidate) candidate = out.game.ball;
  }
  assert.equal(out.game.stats.throws, 1, 'one confirmed opening launches once');
  assert.equal(releases, 1); assert.equal(out.game.lastThrow.releaseLifecycle, 'released');
  assert.equal(out.game.lastThrow.releasePoint.x, candidate.x);
  assert.equal(out.game.lastThrow.releasePoint.y, candidate.y);
  return { power, meter, launch: out.game.lastThrow.power, stages };
}

for (const mode of ['planar', 'depth', 'combined']) {
  const reference = trace(mode, 10);
  for (const fps of rates) for (const delay of [0, 300]) {
    test(`${mode} ${fps} FPS, ${delay}ms inference delay: real app/game power within 10%`, () => {
      const out = trace(mode, fps, delay, fps === 60 ? 10 : 120);
      assert.ok(out.power > .05);
      assert.ok(Math.abs(out.power / reference.power - 1) <= .1);
      assert.ok(Math.abs(out.launch / reference.launch - 1) <= .1);
      assert.ok(Math.abs(out.meter - out.power * 100) < .001);
      if (mode !== 'planar') {
        assert.ok(out.stages.has('pulling-back')); assert.ok(out.stages.has('throwing'));
      }
    });
  }
}

test('perspective estimates are independent of distance, framing and in-plane palm rotation', () => {
  const powers = [];
  for (const base of [.65, 1, 1.4]) for (const rotation of [0, .4, -.6]) {
    const d = new CatchDepthGesture();
    for (let at = 0; at <= 2400; at += 50) {
      const log = at <= 1000 ? -.22 * at / 1000 : -.22 + .3 * (at - 1000) / 1000;
      d.observe(hand({ scale: base * Math.exp(log), rotation }), at, true, aspect);
    }
    powers.push(d.read(2400).power);
  }
  assert.ok(powers.every(p => Math.abs(p / powers[0] - 1) < .1));
});

test('coherent fast depth movement is retained; a huge single-frame scale discontinuity is rejected', () => {
  const d = new CatchDepthGesture();
  for (const [at, scale] of [[0,1],[100,.85],[200,.72],[280,1.1]]) d.observe(hand({ scale }), at, true, aspect);
  assert.equal(d.read(280).stage, 'throwing'); assert.ok(d.read(280).power > .5);
  const out = d.observe(hand({ scale: .4 }), 290, true, aspect);
  assert.equal(out.power, 0); assert.equal(out.confidence, 0);
});

test('natural meter reports 20% consistently at 10/30/60/120 render FPS', () => {
  for (const fps of [10,30,60,120]) {
    const feedback = new CatchFeedback();
    const snapshot = { phase: 'held', heldBy: 'right' };
    const right = { known: true, closed: true, point: { x: 0, y: 1, z: 0 }, observedAt: 100,
      receivedAt: 100, metrics: { throwMode: 'natural', throwStage: 'throwing', power: .2, energy: 20,
        releaseGraceUntil: 400, releaseWindowUntil: 600 } };
    for (let now = 100; now < 350; now += 1000 / fps) {
      const shown = feedback.update(snapshot, { hands: { right }, now });
      assert.equal(shown.energy, 20); assert.equal(shown.metrics.power, .2);
    }
  }
});

test('preparation is visible with zero launch power; interruption immediately removes displayed power', () => {
  const h = harness(); h.pickup();
  h.send(400, hand({ scale: .9 }));
  const prepared = h.send(500, hand({ scale: .8 }));
  assert.ok(prepared.feedback.energy > 0); assert.equal(prepared.feedback.metrics.power, 0);
  h.send(600, hand({ scale: .72 })); h.send(700, hand({ scale: .86 }));
  const throwing = h.send(800, hand({ scale: 1.04 })); assert.ok(throwing.feedback.energy > 0);
  const interrupted = h.send(850, null, { timestamp: undefined });
  assert.equal(interrupted.feedback.energy, 0); assert.equal(interrupted.feedback.metrics.trackingInterrupted, true);
  assert.equal(h.app.lastInputReceivedAt, 800);
});
