import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, hand } from './helpers/catch-harness.mjs';
import { CatchDiagnostics } from '../catch-diagnostics.js';
import { CatchCameraSession } from '../catch-camera.js';
import { HandTracker } from '../hand-tracker.js';

test('untimestamped inference interruption preserves bounded closed motion through actual app callback', () => {
  const { app, send, pickup } = harness(); pickup();
  send(400, hand({ x: .55 })); send(480, hand({ x: .65 }));
  const before = send(560, hand({ x: .75 }));
  assert.ok(before.hand.metrics.power > .05);
  send(600, null, { timestamp: undefined });
  assert.equal(app.motion._lastSource, 560, 'a watchdog notification is not a camera observation');
  send(640, hand({ x: .78, index: .8, middle: .8 }));
  send(740, hand({ x: .79, index: .8, middle: .8 }));
  const out = send(840, hand({ x: .8, index: .8, middle: .8 }));
  assert.equal(out.game.phase, 'outbound');
  assert.equal(out.game.stats.throws, 1);
});

test('the actual shared tracker watchdog emits an untimestamped notification', () => {
  const prior = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  try {
    const tracker = Object.create(HandTracker.prototype), now = performance.now();
    let seen;
    Object.assign(tracker, { running: true, _processingPaused: false, _generation: 1,
      _processingEpoch: 1, _busy: true, _lastSubmitted: now - 800,
      _lastFreshVideoAt: now, _lastEmptyAt: now - 200, _observeCameraFrame() {},
      onFrame: (hands, meta) => { seen = { hands, meta }; } });
    tracker._loop(1, 1);
    assert.deepEqual(seen.hands, { left: null, right: null });
    assert.equal(seen.meta.timestamp, undefined);
  } finally { globalThis.requestAnimationFrame = prior; }
});

test('timestamped missing detections discard motion and never release', () => {
  const { send, pickup } = harness(); pickup();
  send(400, hand({ x: .58 })); send(480, hand({ x: .7 }));
  assert.equal(send(560, null).game.phase, 'paused');
  for (const at of [640, 740, 840, 940]) {
    const out = send(at, hand({ index: .8, middle: .8 }));
    assert.equal(out.game.stats.throws, 0);
    assert.equal(out.game.lastThrow, null);
  }
});

test('a prolonged stall expires both motion and held authority', () => {
  const { app, send, pickup, tick } = harness(); pickup();
  send(400, hand({ x: .58 })); send(480, hand({ x: .7 }));
  for (let at = 600; at < 2400; at += 100) {
    send(at, null, { timestamp: undefined }); tick(at);
  }
  assert.equal(app.game.getSnapshot().phase, 'ready');
  for (const at of [2400, 2500, 2600, 2700]) send(at, hand({ index: .8, middle: .8 }));
  assert.equal(app.game.getSnapshot().stats.throws, 0);
});

test('duplicate, reordered and stale frames cannot refresh app delivery or add motion', () => {
  const { app, send, pickup } = harness(); pickup();
  send(400, hand({ x: .6 }));
  const oldDelivery = app.lastInputReceivedAt;
  for (const [at, timestamp] of [[450, 400], [480, 350], [1000, 410]]) {
    send(at, hand({ x: .8 }), { timestamp });
    assert.equal(app.lastInputReceivedAt, oldDelivery);
    assert.equal(app.game.getSnapshot().stats.throws, 0);
  }
});

test('Reset rejects in-flight pre-reset captures', () => {
  const { app, send, pickup } = harness(); pickup();
  app.resetInputs(); app.game.reset(340);
  send(400, hand(), { timestamp: 300 });
  assert.equal(app.motion._lastSource, null);
  assert.equal(app.game.getSnapshot().phase, 'ready');
});

test('a fresh post-Reset hand cannot revive a pre-Reset body pose', () => {
  const { app, send, pickup } = harness(); pickup();
  app.resetInputs(); app.game.reset(340);
  send(400, hand({ index: .8, middle: .8 }), {}, { timestamp: 300, source: 'camera' });
  assert.equal(app.pose, null);
});

test('diagnostics retain bounded scalar metadata and distinguish unavailable estimates', () => {
  const d = new CatchDiagnostics({ frames: 4, events: 3 });
  for (let at = 0; at < 1000; at++) {
    d.observe({ timestamp: at, inferenceMs: 12 }, at + 13,
      { fresh: true, right: { metrics: { power: .2 } } }, { right: hand() }, { phase: 'held', heldBy: 'right' });
    d.interruption('inference-stall', at);
  }
  const report = d.report({ now: 1013 });
  assert.equal(report.frames.length, 4); assert.equal(report.events.length, 3);
  assert.equal(report.frames[0].sourceTimestamp, 996);
  assert.equal(report.frames[3].captureToResultMs, 13);
  assert.equal(report.frames[3].palmShape, null);
  assert.equal(report.counts.interruption, 1000);
  assert.ok(report.estimates.includes('relative game power'));
  assert.doesNotMatch(JSON.stringify(report), /"landmarks"|"worldLandmarks"|"deviceId"|"pixels"|"x"|"y"/);
});

test('camera session fences delayed callbacks and a canceled asynchronous start', async () => {
  const trackers = [], bodies = [], callbacks = [];
  let resolve;
  class Hand {
    constructor(options) { this.options = options; this.stops = 0; trackers.push(this); }
    start() { return new Promise(r => { resolve = r; }); }
    stop() { this.stops++; }
    diagnostics() { return { pendingAgeMs: 800, cameraAgeMs: 0, cameraRate: 30, handRate: 10 }; }
  }
  class Body {
    constructor() { this.stops = 0; bodies.push(this); }
    async start() {}
    stop() { this.stops++; }
    requestFrame() {}
  }
  const session = new CatchCameraSession({ video: {}, HandTrackerClass: Hand, BodyTrackerClass: Body,
    onHands: (...args) => callbacks.push(args), now: () => 1000 });
  const canceled = session.start(); session.stop(); resolve();
  assert.equal(await canceled, false); assert.equal(session.running, false);
  trackers[0].options.onFrame({ right: hand() }, { timestamp: 1000 });
  assert.equal(callbacks.length, 0);
  const restarted = session.start(); resolve(); assert.equal(await restarted, true);
  trackers[1].options.onFrame({ right: null }, {});
  assert.equal(callbacks[0][2].interruptionReason, 'inference-stall');
  session.stop(); trackers[1].options.onFrame({ right: hand() }, { timestamp: 1000 });
  assert.equal(callbacks.length, 1);
  assert.ok(trackers.every(t => t.stops > 0)); assert.ok(bodies.every(t => t.stops > 0));
});

test('Copy Diagnostic Report writes JSON with a selectable fallback on clipboard failure', async () => {
  const { app } = harness();
  const node = { hidden: true, focus() { this.focused = true; }, select() { this.selected = true; } };
  let text;
  app.$ = () => node; app.text = () => {};
  app.win = { navigator: { clipboard: { writeText: async value => { text = value; } } } };
  await app.copyDiagnosticReport();
  assert.equal(JSON.parse(text).schema, 'pinch.catch.diagnostics.v1');
  app.win.navigator.clipboard.writeText = async () => { throw new Error('blocked'); };
  await app.copyDiagnosticReport();
  assert.equal(node.hidden, false); assert.equal(node.focused, true); assert.equal(node.selected, true);
  assert.equal(JSON.parse(node.value).schema, 'pinch.catch.diagnostics.v1');
});
