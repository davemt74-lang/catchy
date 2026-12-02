import { CatchThrowMotion } from './catch-throw-motion-v1.19.0.js';
import { CatchNaturalThrow } from './catch-natural-throw-v1.19.0.js';
import { CatchAssistedToss } from './catch-assisted-toss-v1.19.0.js';

/**
 * Camera observations for Catch Lab. No camera, DOM, timers or game state live
 * here. Ball motion uses the same mirrored, filtered contact point as Canvas.
 * Raw wrist and body observations are optional diagnostics, never power inputs.
 * Image-z values are unused. Opt-in staged throws accept explicitly identified
 * metric world landmarks for palm-turn evidence in the separate interpreter.
 *
 * Energy is a relative game input, never a physical energy/speed measurement.
 * Arm extension and shoulder angles are projected 2D geometry. The alignment
 * score compares contact travel with the visible forearm, not throw accuracy.
 * Assisted toss adds an optional palm-motion boost to a fixed gentle launch;
 * no body or perspective measurement is required to release that launch.
 */
export const CATCH_MOTION_DEFAULTS = Object.freeze({
  closeRatio: .28,
  releaseRatio: .43,
  closeMs: 80,
  releaseMs: 80,
  openMs: 80,
  maxGapMs: 500,
  maxFrameAgeMs: 500,
  maxBodyAgeMs: 500,
  velocityWindowMs: 220,
  stagedThrow: false,
  naturalThrow: false,
  assistedToss: false,
  smoothingMs: 38,
});

const SIDES = ['left', 'right'];
const ARM = { left: [11, 13, 15], right: [12, 14, 16] };
const CLOSED_RECOVERY_MS = 400;
const CONTACT_REFERENCE = .28;
const DIRECTION_TRAVEL = .01;
const MOVING_STEP = .002;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const number = (value, fallback, low, high) => clamp(finite(value) ? value : fallback, low, high);
const pointOkay = point => point && finite(point.x) && finite(point.y)
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const copyAim = aim => ({ x: aim.x, y: aim.y });
const ramp = (low, high, value) => {
  const t = clamp((value - low) / (high - low), 0, 1);
  return t * t * (3 - 2 * t);
};
const copyMetrics = metrics => ({ ...metrics, aim: copyAim(metrics.aim), handVelocity: copyAim(metrics.handVelocity),
  wristVelocity: metrics.wristVelocity ? copyAim(metrics.wristVelocity) : null,
  energyBreakdown: { ...metrics.energyBreakdown },
  ...(metrics.onsetPoint ? { onsetPoint: { ...metrics.onsetPoint } } : {}) });
const copyReport = report => report ? copyMetrics(report) : null;
const angleDifference = (a, b) => ((a - b + 270) % 180 + 180) % 180 - 90;

function optionsFrom(input = {}) {
  const defaults = CATCH_MOTION_DEFAULTS;
  const closeRatio = number(input.closeRatio, defaults.closeRatio, .1, .5);
  return Object.freeze({
    closeRatio,
    releaseRatio: number(input.releaseRatio, defaults.releaseRatio, closeRatio + .08, 1.1),
    closeMs: number(input.closeMs, defaults.closeMs, 25, 150),
    releaseMs: number(input.releaseMs, defaults.releaseMs, 20, 100),
    openMs: number(input.openMs, defaults.openMs, 20, 100),
    maxGapMs: number(input.maxGapMs, defaults.maxGapMs, 100, 500),
    maxFrameAgeMs: number(input.maxFrameAgeMs, defaults.maxFrameAgeMs, 100, 500),
    maxBodyAgeMs: number(input.maxBodyAgeMs, defaults.maxBodyAgeMs, 100, 700),
    velocityWindowMs: number(input.velocityWindowMs, defaults.velocityWindowMs, 120, 300),
    stagedThrow: input.stagedThrow === true,
    naturalThrow: input.naturalThrow === true,
    assistedToss: input.assistedToss === true,
    smoothingMs: number(input.smoothingMs, defaults.smoothingMs, 0, 120),
  });
}

function emptyHand(recovery = null) {
  return { closed: null, candidate: null, history: [], gestureSince: null,
    shoulderBaseline: null, releaseCandidate: null, lastAt: null, lastObservation: null, recovery, pinchOnset: null };
}

function emptySnapshot(reason = 'waiting-for-observations') {
  return { left: null, right: null, timestamp: null, fresh: false, reason };
}

function readHand(raw, aspect) {
  // Match Canvas's accepted control observation. The shared tracker already
  // owns detection quality, hand identity and pointer smoothing. An optional
  // elbow, palm joint or raw wrist cannot invalidate its usable contact point.
  if (!raw || !finite(raw.x) || !finite(raw.y) || !finite(raw.ratio) || raw.ratio < 0) return null;
  const point = { x: clamp(raw.x, 0, 1), y: clamp(raw.y, 0, 1) };
  const wrist = raw.landmarks?.[0];
  return { point, contact: { x: point.x * aspect, y: -point.y }, ratio: raw.ratio,
    wrist: pointOkay(wrist) ? { x: wrist.x * aspect, y: -wrist.y } : null };
}

function bodyPoint(pose, index, aspect) {
  const point = pose.landmarks?.[index];
  return point?.visible === true && pointOkay(point)
    ? { x: point.x * aspect, y: -point.y } : null;
}

function armGeometry(pose, side, aspect) {
  const [shoulder, elbow, wrist] = ARM[side].map(index => bodyPoint(pose, index, aspect));
  if (!shoulder || !elbow || !wrist) return null;
  const upper = distance(shoulder, elbow), lower = distance(elbow, wrist);
  if (upper < .012 || lower < .012) return null;
  const cosine = clamp(((shoulder.x - elbow.x) * (wrist.x - elbow.x)
    + (shoulder.y - elbow.y) * (wrist.y - elbow.y)) / (upper * lower), -1, 1);
  return {
    extension: clamp(distance(shoulder, wrist) / (upper + lower), 0, 1),
    elbowAngle: Math.acos(cosine) * 180 / Math.PI,
    forearm: { x: (wrist.x - elbow.x) / lower, y: (wrist.y - elbow.y) / lower },
  };
}

function readBody(pose, aspect) {
  const left = bodyPoint(pose, 11, aspect), right = bodyPoint(pose, 12, aspect);
  let shoulders = null;
  if (left && right) {
    const width = distance(left, right);
    if (width >= .06) {
      let angle = Math.atan2(right.y - left.y, right.x - left.x) * 180 / Math.PI;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      shoulders = { width, angle };
    }
  }
  return { timestamp: pose.timestamp, shoulders, left: armGeometry(pose, 'left', aspect),
    right: armGeometry(pose, 'right', aspect), shoulderSpeed: null };
}

// Fit only actual source observations. The constant camera-height reference
// keeps one visible movement at one power regardless of palm size or body loss.
function velocity(history, minimumSamples = 2, minimumSpanMs = 15) {
  if (history.length < minimumSamples) return { x: 0, y: 0, speed: 0, coherence: 0, travel: 0, durationMs: 0 };
  const first = history[0], last = history.at(-1), durationMs = last.at - first.at;
  if (durationMs < minimumSpanMs) return { x: 0, y: 0, speed: 0, coherence: 0, travel: 0, durationMs };
  let weights = 0, time = 0, x = 0, y = 0, path = 0;
  for (let i = 0; i < history.length; i += 1) {
    const sample = history[i], t = (sample.at - first.at) / 1000;
    const weight = 1 + (sample.at - first.at) / durationMs;
    weights += weight; time += t * weight;
    x += sample.x * weight; y += sample.y * weight;
    if (i) path += distance(history[i - 1], sample);
  }
  time /= weights; x /= weights; y /= weights;
  let denominator = 0, vx = 0, vy = 0;
  for (const sample of history) {
    const weight = 1 + (sample.at - first.at) / durationMs;
    const t = (sample.at - first.at) / 1000 - time;
    denominator += weight * t * t;
    vx += weight * t * (sample.x - x); vy += weight * t * (sample.y - y);
  }
  if (denominator <= 0) return { x: 0, y: 0, speed: 0, coherence: 0, travel: 0, durationMs };
  vx /= denominator * CONTACT_REFERENCE; vy /= denominator * CONTACT_REFERENCE;
  const travel = distance(first, last);
  const coherence = path > 0 ? clamp(travel / path, 0, 1) : 0;
  return { x: vx, y: vy, speed: Math.hypot(vx, vy),
    coherence, travel, durationMs };
}

function contactStroke(history, windowMs, maximumGapMs) {
  const still = { ...velocity([]), power: 0, confidence: 0, sampleCount: history.length,
    observedFrom: history[0]?.at, observedTo: history.at(-1)?.at };
  if (history.length < 2) return still;
  const last = history.at(-1);
  // At a slow serial inference cadence, use the latest two real points. Do
  // not demand three frames inside a window shorter than one inference job.
  let firstInWindow = history.findIndex(sample => last.at - sample.at <= windowMs);
  // Keep the real observation immediately before the window boundary. An
  // irregular 410ms result followed by a 40ms result must not lose a coherent
  // stroke merely because the terminal pair traveled less than 35px.
  if (firstInWindow > 0) firstInWindow -= 1;
  let candidates = history.slice(Math.max(0, firstInWindow));
  if (candidates.length < 2) candidates = history.slice(-2);
  if (last.at - candidates[0].at > maximumGapMs) return still;
  let movingAt = null;
  for (let index = candidates.length - 1; index > 0; index -= 1) {
    if (distance(candidates[index], candidates[index - 1]) >= MOVING_STEP) { movingAt = candidates[index].at; break; }
  }
  if (movingAt === null) return still;
  // A small terminal tremor cannot replace a stroke. Form its recent direction
  // from several points when needed, then trim an actual opposing backswing.
  let start = candidates.length - 2;
  while (start > 0 && distance(candidates[start], last) < DIRECTION_TRAVEL) start -= 1;
  const direction = { x: last.x - candidates[start].x, y: last.y - candidates[start].y };
  const length = Math.hypot(direction.x, direction.y);
  while (start > 0 && length > 0) {
    const segment = { x: candidates[start].x - candidates[start - 1].x,
      y: candidates[start].y - candidates[start - 1].y };
    const segmentLength = Math.hypot(segment.x, segment.y);
    if (segmentLength >= MOVING_STEP && (segment.x * direction.x + segment.y * direction.y)
      / (segmentLength * length) < .2) break;
    start -= 1;
  }
  candidates = candidates.slice(start);
  const observed = velocity(candidates);
  // Continuous confidence removes the old 11.9px -> 0%, 12.1px -> 22% cliff.
  // Power is a current stroke, not the maximum of earlier speeds. Repeated
  // closed observations at rest reach zero within 150ms of observed movement.
  const quality = ramp(.003, .035, observed.travel) * ramp(.35, .85, observed.coherence)
    * ramp(10, 35, observed.durationMs);
  // Sparse evidence is reported with lower confidence, but the same measured
  // speed must not gain/lose 25% power when cadence changes the sample count.
  const confidence = quality * (candidates.length === 2 ? .75 : 1);
  const rest = 1 - ramp(45, 150, last.at - movingAt);
  const gain = clamp((observed.speed * CONTACT_REFERENCE - .12) / .9, 0, 1);
  return { ...observed, power: gain * quality * rest, confidence,
    movementAt: movingAt,
    sampleCount: candidates.length, observedFrom: candidates[0].at, observedTo: last.at };
}

/**
 * update(rawHands, normalizedBodyPose, receivedNow, {aspect, sourceTimestamp})
 *
 * The returned fresh flag is authoritative. Do not feed fresh:false snapshots
 * into a game as new input. Known:false is a real hand still waiting for a
 * confirmed opening; it can be displayed, but cannot pick up or throw a ball.
 */
export class CatchMotionTracker {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this._natural = this.options.assistedToss ? new CatchAssistedToss(this.options, CONTACT_REFERENCE)
      : this.options.naturalThrow ? new CatchNaturalThrow(this.options, CONTACT_REFERENCE) : null;
    this._staged = !this._natural && this.options.stagedThrow ? new CatchThrowMotion(this.options, contactStroke) : null;
    this.reset();
  }

  reset() {
    this._natural?.reset();
    this._staged?.reset();
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._lastSource = null; this._lastNow = null; this._aspect = null;
    this._body = null; this._bodySession = null;
    this._snapshot = emptySnapshot();
    return this.getSnapshot();
  }

  getSnapshot() {
    const result = { ...this._snapshot };
    for (const side of SIDES) {
      const hand = this._snapshot[side];
      result[side] = hand ? { ...hand, point: { ...hand.point },
        metrics: copyMetrics(hand.metrics), release: copyReport(hand.release),
        pinchOnset: hand.pinchOnset ? { at: hand.pinchOnset.at, point: { ...hand.pinchOnset.point } } : null,
        pendingRelease: hand.pendingRelease ? { ...hand.pendingRelease,
          onsetPoint: { ...hand.pendingRelease.onsetPoint } } : null } : null;
    }
    return result;
  }

  _recoveryHint(state, at) {
    const hint = state.recovery || (state.closed === true && state.lastObservation
      ? { ...state.lastObservation, at: state.lastAt } : null);
    return hint && finite(at) && at >= hint.at && at - hint.at <= CLOSED_RECOVERY_MS
      ? { ...hint } : null;
  }

  interrupt() {
    this._natural?.interrupt();
    for (const side of SIDES) {
      this._hands[side].candidate = null;
      this._hands[side].releaseCandidate = null;
    }
  }

  diagnostics() {
    const n = this._natural, current = n?.current;
    return { indexEvidence: current?.index?.evidence ?? null,
      middleEvidence: current?.middle?.evidence ?? null,
      releaseSamples: n?.pending?.samples ?? 0, onsetAt: n?.pending?.at ?? null,
      palmShape: n?.depth?.last?.shape ?? null, depthConfidence: n?.depth?.confidence ?? null };
  }

  _loseHand(side, at) {
    // Only a previously confirmed closed pose can be remembered, and this
    // hint is not forwarded as input. Unknown packets never renew its clock.
    this._hands[side] = emptyHand(this._recoveryHint(this._hands[side], at));
    if (side === 'right') { this._staged?.lose(at); this._natural?.lose(); }
  }

  _clearEvidence(recoveryAt = null) {
    this._natural?.reset();
    this._staged?.reset();
    for (const side of SIDES) this._hands[side] = emptyHand(
      recoveryAt === null ? null : this._recoveryHint(this._hands[side], recoveryAt));
    this._body = null; this._bodySession = null;
  }

  _bodyAt(pose, now, aspect) {
    if (pose?.schema !== 'pinch.body.pose.v1' || pose.coordinates !== 'mirrored_image_xy'
      || !finite(pose.timestamp) || pose.timestamp < 0 || pose.timestamp > now
      || now - pose.timestamp > this.options.maxBodyAgeMs
      || (pose.visibleBodyCount ?? pose.bodyCount ?? 0) > 1) {
      this._body = null;
      return null;
    }
    const session = pose.sessionId ?? null;
    if (session !== this._bodySession) this._body = null;
    this._bodySession = session;
    if (this._body && pose.timestamp < this._body.timestamp) return null;
    // A body frame may be reused while fresh, but never advances motion twice.
    if (this._body?.timestamp === pose.timestamp) return this._body;
    const body = readBody(pose, aspect), previous = this._body;
    if (body.shoulders && previous?.shoulders) {
      const delta = body.timestamp - previous.timestamp;
      if (delta > 0 && delta <= this.options.maxBodyAgeMs) {
        body.shoulderSpeed = clamp(angleDifference(body.shoulders.angle, previous.shoulders.angle)
          / (delta / 1000), -300, 300);
      }
    }
    this._body = body;
    return body;
  }

  update(rawHands, normalizedBodyPose, nowMs, { aspect = 4 / 3, sourceTimestamp = nowMs,
    heldBy = null, heldPhase = null, profile = null } = {}) {
    if (!finite(nowMs) || nowMs < 0 || !finite(sourceTimestamp) || sourceTimestamp < 0
      || sourceTimestamp > nowMs || !finite(aspect) || aspect <= 0 || aspect > 5) {
      this._snapshot = emptySnapshot('invalid-observation');
      return this.getSnapshot();
    }
    if ((this._lastSource !== null && sourceTimestamp <= this._lastSource)
      || (this._lastNow !== null && nowMs < this._lastNow)) {
      this._snapshot = emptySnapshot('duplicate-or-reordered-observation');
      return this.getSnapshot();
    }
    if (nowMs - sourceTimestamp > this.options.maxFrameAgeMs) {
      this._clearEvidence();
      this._snapshot = emptySnapshot('stale-observation');
      return this.getSnapshot();
    }
    if (this._aspect !== null && aspect !== this._aspect) this._clearEvidence();
    else if ((this._lastSource !== null && sourceTimestamp - this._lastSource > this.options.maxGapMs)
      || (this._lastNow !== null && nowMs - this._lastNow > this.options.maxGapMs)) this._clearEvidence(sourceTimestamp);
    this._lastSource = sourceTimestamp; this._lastNow = nowMs; this._aspect = aspect;
    const body = this._bodyAt(normalizedBodyPose, nowMs, aspect);
    const snapshot = { left: null, right: null, timestamp: sourceTimestamp, fresh: true, reason: 'observed' };
    const context = { heldBy, heldPhase, profile };
    const prepared = this._natural?.prepare(rawHands, sourceTimestamp, aspect, context)
      ?? this._staged?.prepare(rawHands, sourceTimestamp, aspect, context);
    const hands = prepared?.hands ?? rawHands;
    if (prepared?.clearAuthority) this._hands.right = emptyHand(this._recoveryHint(this._hands.right, sourceTimestamp));
    if (prepared?.clearStroke) { this._hands.right.history = []; this._hands.right.gestureSince = sourceTimestamp; }
    else if (prepared?.trimStroke) {
      this._hands.right.history = this._hands.right.history.slice(-1);
      this._hands.right.gestureSince = this._hands.right.history[0]?.at ?? sourceTimestamp;
    }
    for (const side of SIDES) {
      const observation = readHand(hands?.[side], aspect);
      if (!observation) { this._loseHand(side, sourceTimestamp); continue; }
      snapshot[side] = this._observe(side, observation, body, sourceTimestamp);
    }
    this._snapshot = this._natural ? this._natural.decorate(snapshot)
      : this._staged ? this._staged.decorate(snapshot, context) : snapshot;
    return this.getSnapshot();
  }

  _observe(side, observation, body, at) {
    const state = this._hands[side];
    if (state.recovery) {
      const hint = state.recovery;
      // Recovery belongs to the same nearby contact, not to a noisy raw wrist.
      if (at - hint.at > CLOSED_RECOVERY_MS || distance(hint, observation.contact) > .12
        || observation.ratio >= this.options.releaseRatio) {
        state.recovery = null; state.candidate = null;
      }
    }
    const target = state.closed === null
      ? observation.ratio >= this.options.releaseRatio ? false
        : state.recovery && observation.ratio <= this.options.closeRatio ? true : null
      : state.closed ? observation.ratio < this.options.releaseRatio : observation.ratio <= this.options.closeRatio;
    const wasOpening = state.closed === true && state.candidate?.target === false;
    if (target === null || target === state.closed) {
      state.candidate = null; state.releaseCandidate = null;
    } else if (state.candidate?.target !== target) {
      state.candidate = { target, since: at, samples: 1,
        point: { ...observation.point }, shoulderBaseline: body?.shoulders?.angle ?? null };
    } else state.candidate.samples += 1;

    const opening = state.closed === true && target === false;
    if (opening) state.pinchOnset = null;
    if (!opening) {
      // Opening fingertips move the contact midpoint even when the hand is
      // stationary. Neither that frame nor later confirmation frames enter the
      // stroke. A cancelled opening starts new motion evidence at its return.
      if (wasOpening) state.history = [];
      const previous = state.history.at(-1);
      if (previous && at - previous.at <= 80 && distance(previous, observation.contact) > .85) {
        // Extremely large jumps can be detector identity swaps, but ordinary
        // fast arm movement must remain measurable. Earlier .35 cutoffs
        // silently reset genuine throw strokes and flattened the energy meter.
        // This only clears motion; a stable grip retains ball ownership.
        state.history = [];
      }
      state.history.push({ ...observation.contact, wrist: observation.wrist, at });
      state.history = state.history.filter(sample => at - sample.at <= this.options.maxGapMs);
    }
    state.lastAt = at;
    state.lastObservation = { ...observation.contact };

    let metrics = this._metrics(side, state, body, at);
    let release = null;
    if (opening && !state.releaseCandidate) {
      // Capture the last confirmed-closed stroke, while the first opening point
      // defines the visible launch origin. Confirmation cannot add finger-spread
      // motion, redirect a throw, or move its origin to a later follow-through.
      state.releaseCandidate = { ...copyMetrics(metrics), onsetAt: at,
        onsetPoint: { ...observation.point } };
    }
    if (opening && state.releaseCandidate) metrics = copyMetrics(state.releaseCandidate);
    if (state.candidate) {
      const delay = target ? this.options.closeMs : state.closed === null ? this.options.openMs : this.options.releaseMs;
      if (state.candidate.samples >= 2 && at - state.candidate.since >= delay) {
        const wasClosed = state.closed;
        state.closed = target;
        if (target) {
          // Pickup and closed recovery acquire ownership with zero charge.
          // Only movement captured after confirmation can power a throw.
          state.history = state.history.slice(-1);
          state.gestureSince = at;
          state.pinchOnset = { at: state.candidate.since, point: { ...state.candidate.point } };
          state.shoulderBaseline = state.candidate.shoulderBaseline;
          metrics = this._metrics(side, state, body, at);
        } else if (wasClosed === true) {
          const measured = state.releaseCandidate || metrics;
          release = { ...copyMetrics(measured), hand: side, releasedAt: at,
            source: 'camera', units: 'relative' };
          state.gestureSince = null; state.shoulderBaseline = null; state.history = [];
        }
        state.candidate = null; state.releaseCandidate = null; state.recovery = null;
      }
    }
    if (state.closed !== true) metrics = { ...metrics, power: 0, energy: 0, aim: { x: 0, y: 0 }, handVelocity: { x: 0, y: 0 },
      energyBreakdown: { ...metrics.energyBreakdown, hand: 0, total: 0 } };
    return {
      known: state.closed !== null, closed: state.closed, point: { ...observation.point }, observedAt: at,
      release, metrics, pinchRatio: observation.ratio, transitioning: !!state.candidate,
      pinchOnset: state.closed === true && state.pinchOnset
        ? { at: state.pinchOnset.at, point: { ...state.pinchOnset.point } } : null,
      pendingRelease: state.closed === true && state.candidate?.target === false && state.releaseCandidate
        ? { onsetAt: state.releaseCandidate.onsetAt, onsetPoint: { ...state.releaseCandidate.onsetPoint } } : null,
      reason: state.closed === null ? 'open-to-arm' : state.candidate
        ? state.candidate.target ? 'settling-pinch' : 'settling-open' : state.closed ? 'holding' : 'open',
    };
  }

  _metrics(side, state, body, at) {
    const active = state.closed === true;
    const history = state.gestureSince === null ? state.history
      : state.history.filter(sample => sample.at >= state.gestureSince);
    const stroke = contactStroke(history, this.options.velocityWindowMs, this.options.maxGapMs);
    const arm = body?.[side] ?? null, shoulders = body?.shoulders ?? null;
    if (active && state.shoulderBaseline === null && shoulders) state.shoulderBaseline = shoulders.angle;
    const bodyAvailable = !!(arm || shoulders);
    const shoulderSpeed = shoulders ? body.shoulderSpeed : null;
    const power = active ? stroke.power : 0;
    const energy = Math.round(power * 100);
    const handVelocity = power > 0 ? { x: stroke.x, y: stroke.y } : { x: 0, y: 0 };
    const aim = { x: clamp(handVelocity.x / 6, -.85, .85), y: clamp(handVelocity.y / 7, -.8, .8) };

    // Raw wrist geometry is available for inspection, but cannot charge the
    // ball or invalidate a contact accepted by the shared tracker. Missing
    // observations remain unavailable rather than being filled or predicted.
    let wristHistory = [];
    for (const sample of history) {
      if (!sample.wrist) wristHistory = [];
      else wristHistory.push({ ...sample.wrist, at: sample.at });
    }
    const wrist = wristHistory.length >= 2 ? velocity(wristHistory) : null;
    const wristVelocity = wrist ? { x: wrist.x, y: wrist.y } : null;
    const headingSpeed = Math.hypot(handVelocity.x, handVelocity.y);
    const alignment = arm && headingSpeed > .18
      ? clamp((handVelocity.x * arm.forearm.x + handVelocity.y * arm.forearm.y) / headingSpeed, 0, 1) * 100 : null;
    return {
      power, energy, aim, handVelocity, contactSpeed: stroke.speed, motionConfidence: stroke.confidence,
      motionAt: stroke.movementAt ?? null,
      motionSource: 'shared-pointer', wristSpeed: wrist?.speed ?? null, wristVelocity,
      energyBreakdown: { hand: energy, wrist: wrist ? 0 : null, arm: arm ? 0 : null, shoulders: shoulders ? 0 : null,
        total: energy, units: 'score-points', scaleSource: 'camera-height', source: 'shared-pointer' },
      armExtension: arm?.extension ?? null, elbowAngle: arm?.elbowAngle ?? null,
      shoulderTurn: shoulders && finite(state.shoulderBaseline)
        ? angleDifference(shoulders.angle, state.shoulderBaseline) : shoulders ? 0 : null,
      shoulderTilt: shoulders?.angle ?? null, shoulderSpeed, alignment, bodyAvailable,
      scaleSource: 'camera-height',
      quality: arm && shoulders ? 'arm-and-shoulders' : arm ? 'arm-only' : shoulders ? 'shoulders-only' : 'hand-only',
      sampleCount: stroke.sampleCount, durationMs: stroke.durationMs,
      observedFrom: stroke.observedFrom ?? at, observedTo: stroke.observedTo ?? at,
    };
  }
}
