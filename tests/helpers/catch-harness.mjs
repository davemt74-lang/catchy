import assert from 'node:assert/strict';
import { CatchLabApp, createCatchMotionTracker } from '../../catch-app.js';
import { CatchGame } from '../../catch-game.js';
import { CatchMotionTracker } from '../../catch-motion.js';
import { CatchFeedback } from '../../catch-feedback.js';
import { CatchDiagnostics } from '../../catch-diagnostics.js';

export const aspect = 4 / 3;
export function hand({ x = .5, y = .5, scale = 1, index = .18, middle = .18,
  width = 1, length = 1, rotation = 0 } = {}) {
  const p = Array.from({ length: 21 }, () => ({ x: .5, y: .5, z: 0 }));
  p[0].y += .13 * length; p[9].y -= .07 * length;
  p[5].x -= .05 * width; p[17].x += .05 * width;
  const palm = (.20 * length + .10 * width * aspect) / 2;
  p[4] = { x: .455, y: .485, z: 0 };
  p[8] = { x: .455 + palm * index / aspect, y: .485, z: 0 };
  p[12] = { x: .455 + palm * middle / aspect, y: .485, z: 0 };
  for (const v of p) {
    const dx = (v.x - .5) * aspect, dy = v.y - .5;
    v.x = x + (dx * Math.cos(rotation) - dy * Math.sin(rotation)) * scale / aspect;
    v.y = y + (dx * Math.sin(rotation) + dy * Math.cos(rotation)) * scale;
  }
  return { x, y, ratio: index, landmarks: p };
}
export function harness({ assisted = false } = {}) {
  let now = 0;
  const app = Object.create(CatchLabApp.prototype);
  Object.assign(app, { now: () => now, camera: { running: true, state: 'ready' },
    doc: { hidden: false }, hands: { left: null, right: null }, lastSide: 'right',
    lastInputAt: -Infinity, lastInputReceivedAt: -Infinity, manualPause: false,
    motion: assisted ? createCatchMotionTracker() : new CatchMotionTracker({ naturalThrow: true }), feedback: new CatchFeedback(),
    diagnostics: new CatchDiagnostics(),
    game: new CatchGame({ activeHand: 'right', onEvent: event => app.diagnostics?.event(event.type, event.at, event) }),
    scene: { width: 1000, height: 800, unproject: p => ({ x: (p.x / 1000 - .5) * 4,
      y: 1.1 + (.5 - p.y / 800) * 4, z: 0 }) },
  });
  app.game.reset(0);
  const send = (at, raw, meta = {}, pose = null) => {
    now = at;
    app.onCameraHands({ left: null, right: raw }, pose,
      { timestamp: at, width: 640, height: 480, ...meta });
    return { game: app.game.getSnapshot(), hand: app.hands.right,
      feedback: app.feedbackFor(app.game.getSnapshot(), at) };
  };
  const pickup = (start = 0) => {
    send(start + 10, hand({ index: .8, middle: .8 }));
    send(start + 100, hand({ index: .8, middle: .8 }));
    send(start + 200, hand());
    const out = send(start + 300, hand());
    assert.equal(out.game.phase, 'held');
    send(start + 340, hand());
  };
  return { app, send, pickup, tick: at => { now = at; return app.game.tick(at); } };
}
