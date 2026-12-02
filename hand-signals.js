// Fist and finger-wave feedback. No signal in this module executes a command.
export const HAND_SIGNAL_DEFAULTS = Object.freeze({
  poseStabilityMs: 120,
  phaseStabilityMs: 60,
  minSamples: 2,
  maxGapMs: 250,
  waveWindowMs: 2200,
  transitionMs: 400,
  wristTravelRatio: 0.45,
  maxPalmScale: 1.5,
  pinchRatio: 0.28,
  cooldownMs: 600,
  resetOpenMs: 300,
});

const SIDES = ['left', 'right'];
const FINGERS = { index: [5, 6, 7, 8], middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16], pinky: [17, 18, 19, 20] };
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const finite = (value, fallback, low, high) => clamp(Number.isFinite(value) ? value : fallback, low, high);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const frozen = object => {
  if (!object || typeof object !== 'object') return object;
  Object.values(object).forEach(frozen);
  return Object.freeze(object);
};
const unknownFingers = () => Object.fromEntries(Object.keys(FINGERS).map(name => [name, 'unknown']));

function optionsFrom(input = {}) {
  const d = HAND_SIGNAL_DEFAULTS;
  return Object.freeze({
    poseStabilityMs: finite(input.poseStabilityMs, d.poseStabilityMs, 60, 400),
    phaseStabilityMs: finite(input.phaseStabilityMs, d.phaseStabilityMs, 40, 200),
    minSamples: Math.floor(finite(input.minSamples, d.minSamples, 2, 6)),
    maxGapMs: finite(input.maxGapMs, d.maxGapMs, 80, 500),
    waveWindowMs: finite(input.waveWindowMs, d.waveWindowMs, 1000, 4000),
    transitionMs: finite(input.transitionMs, d.transitionMs, 150, 700),
    wristTravelRatio: finite(input.wristTravelRatio, d.wristTravelRatio, 0.2, 1),
    maxPalmScale: finite(input.maxPalmScale, d.maxPalmScale, 1.2, 2),
    pinchRatio: finite(input.pinchRatio, d.pinchRatio, 0.1, 0.5),
    cooldownMs: finite(input.cooldownMs, d.cooldownMs, 300, 1500),
    resetOpenMs: finite(input.resetOpenMs, d.resetOpenMs, 150, 800),
  });
}

function unknown(reason = 'landmarks-unavailable') {
  return frozen({ known: false, pose: 'unknown', fingers: unknownFingers(), wrist: null,
    palm: null, palmSize: null, angle: null, pinchRatio: null,
    curled: 0, extended: 0, wavePhase: null, reason });
}

function jointAngle(a, joint, b) {
  const ax = a.x - joint.x, ay = a.y - joint.y;
  const bx = b.x - joint.x, by = b.y - joint.y;
  const lengths = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return lengths > 0 ? Math.acos(clamp((ax * bx + ay * by) / lengths, -1, 1)) * 180 / Math.PI : null;
}

function classifyFinger(points, indices, palmSize) {
  const [base, pip, dip, tip] = indices.map(index => points[index]);
  const segments = [distance(base, pip), distance(pip, dip), distance(dip, tip)];
  const length = segments.reduce((sum, value) => sum + value, 0);
  if (segments.some(value => value < palmSize * .06) || length < palmSize * .4) return 'unknown';
  const pipAngle = jointAngle(base, pip, dip), dipAngle = jointAngle(pip, dip, tip);
  if (pipAngle === null || dipAngle === null) return 'unknown';
  const reach = distance(base, tip) / palmSize;
  const outward = (distance(points[0], tip) - distance(points[0], base)) / palmSize;
  const foldback = (distance(points[0], pip) - distance(points[0], tip)) / palmSize;
  if (pipAngle >= 155 && dipAngle >= 150 && distance(base, tip) / length >= .82
    && reach >= .45 && outward >= .12) return 'extended';
  if ((pipAngle <= 130 || dipAngle <= 130)
    && (foldback >= .08 || (reach <= .6 && outward <= .2))) return 'curled';
  return 'bent';
}

/**
 * Image-plane finger evidence. A fist requires four visibly curled non-thumb
 * fingers; thumb placement is unrestricted. An open palm requires all four
 * extended. Mixed/partly bent fingers are "other", not automatically unknown.
 * A missing, cropped or foreshortened finger is unknown, never a fake open hand.
 *
 * wrist/palm x use camera-height units (normalized image x * camera aspect).
 * angle is atan2(MCP9 - wrist), radians in the mirrored x/right, y/down image:
 * increasing angle is visible clockwise rotation. It is not 3D forearm twist.
 * No depth units or handedness confidence are used. This is conservative
 * geometry, not a physical recognition-accuracy claim.
 */
export function classifyHandSignal(rawHand, aspect = 1) {
  const landmarks = rawHand?.landmarks;
  if (!Array.isArray(landmarks) || landmarks.length < 21 || !Number.isFinite(aspect) || aspect <= 0) return unknown();
  const source = Array.from({ length: 21 }, (_, index) => landmarks[index]);
  if (!source.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return unknown();
  const points = source.map(point => ({ x: point.x * aspect, y: point.y }));
  const palmLength = distance(points[0], points[9]), palmWidth = distance(points[5], points[17]);
  const palmSize = (palmLength + palmWidth) / 2, proportion = palmWidth / palmLength;
  if (!Number.isFinite(palmSize) || palmSize < .018 || !Number.isFinite(proportion)
    || proportion < .25 || proportion > 3) return unknown('palm-not-clear');
  const fingers = Object.fromEntries(Object.entries(FINGERS).map(([name, indices]) => [name, classifyFinger(points, indices, palmSize)]));
  const values = Object.values(fingers), known = !values.includes('unknown');
  const curled = values.filter(value => value === 'curled').length;
  const extended = values.filter(value => value === 'extended').length;
  const pose = !known ? 'unknown' : curled === 4 ? 'fist' : extended === 4 ? 'open-palm' : 'other';
  const palmIndices = [0, 5, 9, 13, 17];
  return frozen({
    known, pose, fingers, wrist: points[0],
    palm: { x: palmIndices.reduce((sum, index) => sum + points[index].x, 0) / palmIndices.length,
      y: palmIndices.reduce((sum, index) => sum + points[index].y, 0) / palmIndices.length, size: palmSize },
    palmSize, angle: Math.atan2(points[9].y - points[0].y, points[9].x - points[0].x),
    pinchRatio: distance(points[4], points[8]) / palmSize, curled, extended,
    // A comfortable wave may leave one finger partly bent rather than making a
    // complete fist. An extended spare finger keeps two/three-finger grips out.
    wavePhase: !known ? null : extended === 4 ? 'open' : curled >= 3 && extended === 0 ? 'curl' : 'transition',
    reason: known ? null : 'fingers-not-clear',
  });
}

function freshHand(reason = 'waiting-for-hand') {
  return { pose: null, poseCandidate: null, sample: unknown(reason), poseKnown: false,
    phase: null, phaseCandidate: null, anchor: null, started: null, transitionSince: null,
    cycles: 0, progress: 0, waveState: 'idle', reason,
    lastWaveAt: null, latched: false, resetOpenSince: null, resetOpenSamples: 0 };
}

/** Stable pose feedback plus two genuine open/curl/open cycles per wave.
 * Pose feedback remains active while blocked; only wave recognition is blocked.
 * A quiet open hand after cooldown rearms a detected wave. Continuous flutter,
 * holding one pose, tracking loss, or repeated timestamps cannot repeat events.
 */
export class HandSignalRecognizer {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this._hands = { left: freshHand(), right: freshHand() };
    this._lastTime = null;
    this._generation = 0;
  }

  reset(reason = 'reset') {
    for (const side of SIDES) this._hands[side] = freshHand(reason);
    this._generation += 1;
    return this.getSnapshot();
  }

  getSnapshot() {
    return frozen(Object.fromEntries(SIDES.map(side => {
      const hand = this._hands[side], raw = hand.sample;
      const pose = hand.poseKnown ? hand.pose : 'unknown';
      return [side, { known: hand.poseKnown, pose, fist: hand.poseKnown ? pose === 'fist' : null,
        rawPose: raw.pose, fingers: raw.fingers, wrist: raw.wrist, palm: raw.palm,
        palmSize: raw.palmSize, angle: raw.angle, waveState: hand.waveState,
        progress: hand.progress, cycles: hand.cycles, lastWaveAt: hand.lastWaveAt,
        reason: hand.reason, poseReason: hand.poseKnown ? null : raw.reason || 'pose-settling' }];
    })));
  }

  update(rawHands = {}, debouncedHands = {}, timestampMs, { aspect = 1, enabled = true, blocked = {} } = {}) {
    const freshTime = Number.isFinite(timestampMs) && timestampMs >= 0
      && (this._lastTime === null || timestampMs > this._lastTime);
    if (!enabled || !freshTime) {
      if (freshTime) this._lastTime = timestampMs;
      for (const side of SIDES) this._invalidate(this._hands[side], enabled ? 'invalid-time' : 'disabled');
      return this.getSnapshot();
    }
    const gap = this._lastTime !== null && timestampMs - this._lastTime > this.options.maxGapMs;
    this._lastTime = timestampMs;
    const events = [];
    for (const side of SIDES) {
      const hand = this._hands[side], observed = debouncedHands?.[side];
      if (gap) this._invalidate(hand, 'frame-gap');
      if (!rawHands?.[side] || observed?.tracked !== true || observed?.known !== true
        || typeof observed.pinched !== 'boolean') {
        this._invalidate(hand, 'tracking-lost'); continue;
      }
      const sample = classifyHandSignal(rawHands[side], aspect);
      hand.sample = sample;
      if (!sample.known) { this._invalidate(hand, sample.reason || 'fingers-not-clear', sample); continue; }
      this._pose(hand, sample.pose, timestampMs);
      if (blocked?.[side]) { this._clearWave(hand, 'gesture-owned'); continue; }
      if (observed.pinched || sample.pinchRatio <= this.options.pinchRatio) {
        this._clearWave(hand, 'release-index-pinch'); continue;
      }
      this._wave(hand, sample, timestampMs, side, events);
    }
    const generation = this._generation;
    for (const event of events) {
      if (generation !== this._generation) break;
      this.onEvent(event);
    }
    return this.getSnapshot();
  }

  _invalidate(hand, reason, sample = unknown(reason)) {
    hand.pose = null; hand.poseCandidate = null; hand.poseKnown = false; hand.sample = sample;
    this._clearWave(hand, reason);
  }

  _clearWave(hand, reason) {
    hand.phase = null; hand.phaseCandidate = null; hand.anchor = null; hand.started = null;
    hand.transitionSince = null; hand.cycles = 0; hand.progress = hand.latched ? 1 : 0;
    hand.resetOpenSince = null; hand.resetOpenSamples = 0;
    hand.waveState = hand.latched ? 'cooldown' : 'idle'; hand.reason = reason;
  }

  _pose(hand, target, now) {
    if (hand.pose === target) { hand.poseKnown = true; hand.poseCandidate = null; return; }
    hand.poseKnown = false;
    if (!hand.poseCandidate || hand.poseCandidate.target !== target) hand.poseCandidate = { target, since: now, samples: 1 };
    else hand.poseCandidate.samples += 1;
    if (now - hand.poseCandidate.since >= this.options.poseStabilityMs && hand.poseCandidate.samples >= this.options.minSamples) {
      hand.pose = target; hand.poseKnown = true; hand.poseCandidate = null;
    }
  }

  _wave(hand, sample, now, side, events) {
    const phase = sample.wavePhase, options = this.options;
    if (hand.latched) {
      hand.waveState = now - hand.lastWaveAt < options.cooldownMs ? 'detected' : 'cooldown';
      hand.reason = 'hold-open-to-reset'; hand.progress = 1;
      if (phase === 'open') {
        hand.resetOpenSince ??= now; hand.resetOpenSamples += 1;
        if (now - hand.lastWaveAt >= options.cooldownMs && now - hand.resetOpenSince >= options.resetOpenMs
          && hand.resetOpenSamples >= options.minSamples) {
          hand.latched = false; this._clearWave(hand, 'ready');
          hand.phase = 'open'; hand.anchor = { ...sample.wrist, palmSize: sample.palmSize };
          hand.waveState = 'armed';
        }
      } else { hand.resetOpenSince = null; hand.resetOpenSamples = 0; }
      return;
    }
    if (hand.started !== null && now - hand.started > options.waveWindowMs) this._clearWave(hand, 'wave-timeout');
    if (hand.anchor && (phase !== 'open' || hand.cycles > 0 || hand.phase !== 'open')) {
      const movement = distance(sample.wrist, hand.anchor) / hand.anchor.palmSize;
      const scale = Math.max(sample.palmSize / hand.anchor.palmSize, hand.anchor.palmSize / sample.palmSize);
      if (movement > options.wristTravelRatio || scale > options.maxPalmScale) {
        this._clearWave(hand, movement > options.wristTravelRatio ? 'keep-wrist-still' : 'palm-changed'); return;
      }
    }
    if (phase === 'transition') {
      hand.phaseCandidate = null; hand.transitionSince ??= now;
      if (now - hand.transitionSince > options.transitionMs) this._clearWave(hand, 'finger-motion-not-clear');
      return;
    }
    hand.transitionSince = null;
    if (phase === hand.phase) {
      hand.phaseCandidate = null;
      // An open resting hand may reposition before its first curl.
      if (phase === 'open' && hand.cycles === 0) hand.anchor = { ...sample.wrist, palmSize: sample.palmSize };
      return;
    }
    if (!hand.phaseCandidate || hand.phaseCandidate.target !== phase) hand.phaseCandidate = { target: phase, since: now, samples: 1 };
    else hand.phaseCandidate.samples += 1;
    const candidate = hand.phaseCandidate;
    if (now - candidate.since < options.phaseStabilityMs || candidate.samples < options.minSamples) return;
    hand.phaseCandidate = null;
    if (phase === 'open') {
      if (hand.phase === 'curl' && hand.started !== null) hand.cycles += 1;
      hand.phase = 'open';
      if (!hand.anchor) hand.anchor = { ...sample.wrist, palmSize: sample.palmSize };
      if (hand.cycles >= 2) {
        hand.waveState = 'detected'; hand.progress = 1; hand.reason = null;
        hand.lastWaveAt = now; hand.latched = true;
        hand.resetOpenSince = now; hand.resetOpenSamples = 1;
        events.push(frozen({ type: 'fingerwave', hand: side, timestamp: now, cycles: 2, durationMs: now - hand.started }));
      } else {
        hand.waveState = hand.cycles ? 'waving' : 'armed';
        hand.progress = hand.cycles * .5; hand.reason = hand.cycles ? 'curl-again' : 'ready';
      }
    } else if (phase === 'curl' && hand.phase === 'open' && hand.anchor) {
      hand.phase = 'curl'; hand.started ??= candidate.since;
      hand.waveState = 'waving'; hand.progress = hand.cycles * .5 + .25; hand.reason = 'open-fingers';
    } else {
      // A stationary fist is never a wave and cannot arm one.
      hand.phase = 'curl'; hand.waveState = 'idle'; hand.reason = 'show-open-hand';
    }
  }
}
