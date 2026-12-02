// Feedback for visible fist roll in the camera image. This is not a 3D wrist
// twist estimate and never emits a click or changes canvas geometry.
export const FIST_ROTATION_DEFAULTS = Object.freeze({
  deadzoneDegrees: 12,
  maxGapMs: 250,
  lossTimeoutMs: 250,
  recentMs: 1500,
  maxStepDegrees: 55,
  maxSpeedDegrees: 720,
  stepAllowanceDegrees: 5,
  maxPalmScale: 1.6,
  maxShapeChange: 1.5,
});

const SIDES = ['left', 'right'];
const DEGREES = 180 / Math.PI;
const finite = Number.isFinite;
const bound = (value, fallback, low, high) => Math.max(low, Math.min(high, finite(value) ? value : fallback));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const ratio = (a, b) => Math.max(a / b, b / a);
const deltaAngle = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));

function optionsFrom(input = {}, previous = FIST_ROTATION_DEFAULTS) {
  return Object.freeze({
    deadzoneDegrees: bound(input.deadzoneDegrees, previous.deadzoneDegrees, 3, 45),
    maxGapMs: bound(input.maxGapMs, previous.maxGapMs, 80, 1000),
    lossTimeoutMs: bound(input.lossTimeoutMs, previous.lossTimeoutMs, 80, 1000),
    recentMs: bound(input.recentMs, previous.recentMs, 0, 10000),
    maxStepDegrees: bound(input.maxStepDegrees, previous.maxStepDegrees, 15, 100),
    maxSpeedDegrees: bound(input.maxSpeedDegrees, previous.maxSpeedDegrees, 120, 1440),
    stepAllowanceDegrees: bound(input.stepAllowanceDegrees, previous.stepAllowanceDegrees, 0, 12),
    maxPalmScale: bound(input.maxPalmScale, previous.maxPalmScale, 1.15, 3),
    maxShapeChange: bound(input.maxShapeChange, previous.maxShapeChange, 1.15, 2.5),
  });
}

/**
 * Read the wrist→middle-knuckle axis in aspect-corrected image coordinates.
 * The tracker already mirrors x, so increasing atan2 angle is screen-clockwise.
 * Reject cropped/degenerate or strongly foreshortened palms rather than infer
 * angle from a nearly collapsed axis. Depth units are intentionally unused.
 */
export function fistRotationSample(rawHand, aspect = 1) {
  const landmarks = rawHand?.landmarks;
  if (!Array.isArray(landmarks) || landmarks.length < 21 || !finite(aspect) || aspect <= 0) return null;
  const visible = Array.from({ length: 21 }, (_, index) => landmarks[index]);
  if (!visible.every(point => point && finite(point.x) && finite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return null;
  const [wrist, middle, index, pinky] = [0, 9, 5, 17].map(i => ({ x: visible[i].x * aspect, y: visible[i].y }));
  const length = distance(wrist, middle), width = distance(index, pinky);
  const shape = width / length;
  const axisX = middle.x - wrist.x, axisY = middle.y - wrist.y;
  const acrossX = pinky.x - index.x, acrossY = pinky.y - index.y;
  const orthogonality = Math.abs(axisX * acrossY - axisY * acrossX) / (length * width);
  if (length < .018 || width < .018 || !finite(shape) || shape < .35 || shape > 2.2
    || !finite(orthogonality) || orthogonality < .4) return null;
  return Object.freeze({ angle: Math.atan2(axisY, axisX), palmSize: (length + width) / 2, shape, orthogonality });
}

function emptyHand(needsOpen = false, reason = 'make-fist') {
  return {
    active: false, known: false, state: needsOpen ? 'waiting-open' : 'idle',
    direction: null, angleDegrees: 0, reason, needsOpen,
    last: null, reference: null, lastAt: null, lossSince: null, rebase: false, recentUntil: null,
  };
}

/**
 * update(rawHands, stableSignals, now, {aspect, enabled, blocked})
 *
 * stableSignals is HandSignalRecognizer's snapshot. A known stable fist
 * (known:true, fist:true, pose:'fist') establishes zero. A definite known
 * fist:false ends it. Unknown/pending poses never count as opening.
 *
 * The net, unwrapped angle from that baseline sets direction after a 12°
 * deadzone. Moving back toward zero reduces the angle; crossing zero by more
 * than the deadzone changes direction. Each hand has independent state.
 *
 * Brief uncertainty freezes feedback and rebases on recovery, excluding unseen
 * motion. A >250 ms frame gap, >=250 ms loss, implausible angle step or changed
 * palm shape resets the attempt and requires a definite non-fist before a new
 * stable fist. Opening retains the last result for recentMs. No action events
 * or scene dependencies are part of this recognizer.
 */
export class FistRotationRecognizer {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._lastTime = null;
  }

  configure(options = {}) {
    const next = optionsFrom(options, this.options);
    if (Object.keys(next).some(key => next[key] !== this.options[key])) {
      this.reset('settings-changed');
      this.options = next;
    }
    return this.getSnapshot();
  }

  reset(reason = 'reset') {
    for (const side of SIDES) {
      const hand = this._hands[side];
      this._hands[side] = emptyHand(hand.active || hand.needsOpen, reason);
    }
    return this.getSnapshot();
  }

  getSnapshot() {
    return Object.freeze(Object.fromEntries(SIDES.map(side => {
      const { active, known, state, direction, angleDegrees, reason } = this._hands[side];
      return [side, Object.freeze({ active, known, state, direction, angleDegrees, reason })];
    })));
  }

  update(rawHands = {}, signals = {}, timestampMs, { aspect = 1, enabled = true, blocked = {} } = {}) {
    const fresh = finite(timestampMs) && timestampMs >= 0 && (this._lastTime === null || timestampMs > this._lastTime);
    if (!fresh) {
      for (const side of SIDES) {
        if (!enabled || blocked?.[side]) this._clear(side, !enabled ? 'disabled' : 'blocked', true);
        else if (this._hands[side].active) this._pause(this._hands[side], this._lastTime, 'invalid-time');
      }
      return this.getSnapshot();
    }
    const gap = this._lastTime !== null && timestampMs - this._lastTime > this.options.maxGapMs;
    this._lastTime = timestampMs;
    for (const side of SIDES) {
      const signal = signals?.[side];
      if (!enabled || blocked?.[side]) {
        const old = this._hands[side];
        this._clear(side, !enabled ? 'disabled' : 'blocked', old.active || old.needsOpen || signal?.fist === true);
        continue;
      }
      if (gap) {
        const old = this._hands[side];
        this._clear(side, 'frame-gap', old.active || old.needsOpen || signal?.fist === true);
      }
      let hand = this._hands[side];
      if (hand.active && hand.lossSince !== null && timestampMs - hand.lossSince >= this.options.lossTimeoutMs) {
        this._clear(side, 'tracking-lost', true);
        hand = this._hands[side];
      }
      if (signal?.known === true && signal.fist === false) {
        this._open(hand, timestampMs);
        continue;
      }
      const fist = signal?.known === true && signal.fist === true && signal.pose === 'fist';
      const sample = fist ? fistRotationSample(rawHands?.[side], aspect) : null;
      if (!fist || !sample) {
        const reason = fist ? 'palm-uncertain' : 'tracking-uncertain';
        if (hand.active) this._pause(hand, timestampMs, reason);
        else {
          hand.known = false;
          if (hand.recentUntil !== null && timestampMs < hand.recentUntil) hand.state = 'recent';
          else if (!hand.needsOpen) {
            hand.state = 'idle'; hand.direction = null; hand.angleDegrees = 0; hand.recentUntil = null;
          }
          hand.reason = hand.needsOpen ? 'open-to-rearm' : reason;
        }
        continue;
      }
      hand.known = true;
      if (hand.needsOpen) { hand.state = 'waiting-open'; hand.reason = 'open-to-rearm'; continue; }
      if (!hand.active) {
        hand.active = true; hand.state = 'ready'; hand.reason = 'turn-fist';
        hand.angleDegrees = 0; hand.direction = null; hand.recentUntil = null;
        hand.last = sample; hand.reference = sample; hand.lastAt = timestampMs;
        hand.lossSince = null; hand.rebase = false;
        continue;
      }
      if (ratio(sample.shape, hand.reference.shape) > this.options.maxShapeChange
        || ratio(sample.orthogonality, hand.reference.orthogonality) > this.options.maxShapeChange
        || ratio(sample.palmSize, hand.last.palmSize) > this.options.maxPalmScale) {
        this._clear(side, 'palm-shape-changed', true);
        continue;
      }
      if (hand.rebase || hand.lossSince !== null) {
        hand.last = sample; hand.lastAt = timestampMs; hand.lossSince = null; hand.rebase = false;
        this._describe(hand);
        continue;
      }
      const step = deltaAngle(sample.angle, hand.last.angle) * DEGREES;
      const speedLimit = this.options.maxSpeedDegrees * (timestampMs - hand.lastAt) / 1000
        + this.options.stepAllowanceDegrees;
      if (Math.abs(step) > Math.min(this.options.maxStepDegrees, speedLimit)) {
        this._clear(side, 'turn-too-fast', true);
        continue;
      }
      hand.angleDegrees += step;
      hand.last = sample; hand.lastAt = timestampMs;
      this._describe(hand);
    }
    return this.getSnapshot();
  }

  _clear(side, reason, needsOpen) { this._hands[side] = emptyHand(needsOpen, reason); }

  _pause(hand, now, reason) {
    hand.lossSince ??= now;
    hand.known = false; hand.state = 'paused'; hand.reason = reason; hand.rebase = true;
  }

  _open(hand, now) {
    if (hand.active) hand.recentUntil = now + this.options.recentMs;
    hand.active = false; hand.known = true; hand.needsOpen = false;
    hand.last = null; hand.reference = null; hand.lastAt = null; hand.lossSince = null; hand.rebase = false;
    if (hand.recentUntil !== null && now < hand.recentUntil) {
      hand.state = 'recent'; hand.reason = 'fist-opened';
    } else {
      hand.state = 'idle'; hand.reason = 'make-fist';
      hand.direction = null; hand.angleDegrees = 0; hand.recentUntil = null;
    }
  }

  _describe(hand) {
    const beyondDeadzone = Math.abs(hand.angleDegrees) >= this.options.deadzoneDegrees;
    hand.direction = beyondDeadzone ? hand.angleDegrees > 0 ? 'clockwise' : 'counterclockwise' : null;
    hand.state = beyondDeadzone ? 'rotating' : 'ready';
    hand.reason = beyondDeadzone ? null : 'turn-fist';
  }
}
