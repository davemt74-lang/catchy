// Directional translation of a stable pinch-plus-three-fingers pose. This
// module reports recognition events only; it never activates a UI action.
export const SWIPE_ENERGY_RANGE = Object.freeze({ min: 1, max: 200, default: 10, step: 1 });

/** Direct percentage of the unchanged wrist-travel meter; never coerce input. */
export function normalizeSwipeEnergy(value) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(SWIPE_ENERGY_RANGE.min, Math.min(SWIPE_ENERGY_RANGE.max, value))
    : SWIPE_ENERGY_RANGE.default;
}

export const HAND_SWIPE_DEFAULTS = Object.freeze({
  minimumEnergy: SWIPE_ENERGY_RANGE.default,
  claimDistanceRatio: 0.28,
  minDistanceRatio: 1,
  minSpeedRatio: 2.6,
  maxSpeedRatio: 20,
  minDurationMs: 80,
  // Match the pose recognizer's supported 250 ms cadence. Four independent
  // samples need three intervals, so that cadence needs a 750 ms stroke window.
  maxDurationMs: 750,
  claimWindowMs: 180,
  maxGapMs: 250,
  continuityGraceMs: 250,
  axisDominance: 2,
  minStraightness: 0.85,
  maxReverseRatio: 0.12,
  maxStepRatio: 0.85,
  maxPalmScale: 1.6,
  claimSamples: 3,
  minSamples: 4,
});

const SIDES = ['left', 'right'];
const MIN_PALM_SIZE = 0.018;
const MOTION_EPSILON = 0.015;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const number = (value, fallback, low, high) => clamp(Number.isFinite(value) ? value : fallback, low, high);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const scaleDifference = (a, b) => Math.max(a / b, b / a);
const validHand = hand => hand?.tracked === true && hand.known === true
  && typeof hand.pinched === 'boolean'
  && Number.isFinite(hand.x) && hand.x >= 0 && hand.x <= 1
  && Number.isFinite(hand.y) && hand.y >= 0 && hand.y <= 1;
const trackedHand = hand => hand?.tracked === true
  && Number.isFinite(hand.x) && hand.x >= 0 && hand.x <= 1
  && Number.isFinite(hand.y) && hand.y >= 0 && hand.y <= 1;
const validSample = sample => sample && Number.isFinite(sample.x) && sample.x >= 0
  && Number.isFinite(sample.y) && sample.y >= 0 && sample.y <= 1
  && Number.isFinite(sample.palmSize) && sample.palmSize >= MIN_PALM_SIZE;
const copySample = (sample, time) => ({ x: sample.x, y: sample.y, palmSize: sample.palmSize, time });
const projection = (dx, dy, direction) => direction === 'right' ? dx
  : direction === 'left' ? -dx : direction === 'down' ? dy : -dy;
const perpendicular = (dx, dy, direction) => direction === 'left' || direction === 'right' ? Math.abs(dy) : Math.abs(dx);
const directionOf = (dx, dy) => Math.abs(dx) >= Math.abs(dy) ? dx >= 0 ? 'right' : 'left' : dy >= 0 ? 'down' : 'up';

function optionsFrom(input = {}, previous = HAND_SWIPE_DEFAULTS) {
  const claimDistanceRatio = number(input.claimDistanceRatio, previous.claimDistanceRatio, 0.1, 1);
  const minDistanceRatio = number(input.minDistanceRatio, previous.minDistanceRatio, claimDistanceRatio + 0.15, 4);
  const minSpeedRatio = number(input.minSpeedRatio, previous.minSpeedRatio, 0.5, 10);
  const minDurationMs = number(input.minDurationMs, previous.minDurationMs, 20, 300);
  const maxDurationMs = number(input.maxDurationMs, previous.maxDurationMs, minDurationMs + 40, 1500);
  const minSamples = Math.floor(number(input.minSamples, previous.minSamples, 3, 10));
  return Object.freeze({
    minimumEnergy: Object.hasOwn(input, 'minimumEnergy') ? normalizeSwipeEnergy(input.minimumEnergy) : previous.minimumEnergy,
    claimDistanceRatio, minDistanceRatio, minSpeedRatio, minDurationMs, maxDurationMs, minSamples,
    maxSpeedRatio: number(input.maxSpeedRatio, previous.maxSpeedRatio, minSpeedRatio * 2, 60),
    claimWindowMs: number(input.claimWindowMs, previous.claimWindowMs, 50, maxDurationMs),
    maxGapMs: number(input.maxGapMs, previous.maxGapMs, 40, 500),
    continuityGraceMs: number(input.continuityGraceMs, previous.continuityGraceMs, 100, 400),
    axisDominance: number(input.axisDominance, previous.axisDominance, 1.3, 5),
    minStraightness: number(input.minStraightness, previous.minStraightness, 0.6, 1),
    maxReverseRatio: number(input.maxReverseRatio, previous.maxReverseRatio, 0.02, 1),
    maxStepRatio: number(input.maxStepRatio, previous.maxStepRatio, 0.2, 3),
    maxPalmScale: number(input.maxPalmScale, previous.maxPalmScale, 1.15, 3),
    claimSamples: Math.floor(number(input.claimSamples, previous.claimSamples, 3, minSamples)),
  });
}

/**
 * Read wrist translation in camera-height units from mirrored tracker landmarks.
 * `aspect` is videoWidth / videoHeight, never the canvas aspect. Input x already
 * follows the mirrored screen; no second horizontal flip is applied. Depth and
 * handedness confidence are deliberately ignored. Missing/cropped palm anchors
 * or a very small/edge-on projected palm cannot supply an initial motion sample.
 * Finger extension is separately required by the pose recognizer before arming.
 */
export function wristMotionSample(rawHand, aspect = 1) {
  const landmarks = rawHand?.landmarks;
  if (!Array.isArray(landmarks) || landmarks.length < 21 || !Number.isFinite(aspect) || aspect <= 0) return null;
  const visible = [0, 5, 9, 17].map(index => landmarks[index]);
  if (!visible.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return null;
  const points = visible.map(point => ({ x: point.x * aspect, y: point.y }));
  const palmLength = distance(points[0], points[2]);
  const palmWidth = distance(points[1], points[3]);
  const palmSize = (palmLength + palmWidth) / 2;
  const proportion = palmWidth / palmLength;
  if (!Number.isFinite(palmSize) || !Number.isFinite(proportion) || palmSize < MIN_PALM_SIZE
    || proportion < 0.25 || proportion > 3) return null;
  return { x: points[0].x, y: points[0].y, palmSize };
}

/**
 * Continuation only: use a current in-frame wrist with the palm scale measured
 * when the supported swipe pose latched. A turn may hide fingertip/palm detail.
 * The caller must obtain referencePalmSize from that same active swipe snapshot;
 * this sampler cannot establish readiness and does not retain missing wrists.
 */
export function wristContinuationSample(rawHand, referencePalmSize, aspect = 1) {
  const landmarks = rawHand?.landmarks, wrist = landmarks?.[0];
  if (!Array.isArray(landmarks) || landmarks.length < 21 || !Number.isFinite(aspect) || aspect <= 0
    || !Number.isFinite(referencePalmSize) || referencePalmSize < MIN_PALM_SIZE
    || !wrist || !Number.isFinite(wrist.x) || !Number.isFinite(wrist.y)
    || wrist.x < 0 || wrist.x > 1 || wrist.y < 0 || wrist.y > 1) return null;
  return { x: wrist.x * aspect, y: wrist.y, palmSize: referencePalmSize, continuation: true };
}

function emptyHand(armed = false, previous = null) {
  return { armed, state: 'idle', owned: false, progress: 0, energy: 0, peakEnergy: 0,
    distanceRatio: 0, speedRatio: 0, direction: null, reason: armed ? 'pinch-three-up' : 'open-to-arm',
    active: false, window: false, paused: false, graceRemainingMs: 0, palmSize: null,
    outcome: previous?.outcome || null, outcomeReason: previous?.outcomeReason || null,
    samples: [], last: null, motion: null, uncertainSince: null, strokeStartedAt: null,
    ...(previous?.outcome ? { peakEnergy: previous.peakEnergy } : {}) };
}

function trajectory(samples, direction, motionEpsilon) {
  const origin = samples[0], current = samples.at(-1);
  const dx = (current.x - origin.x) / origin.palmSize;
  const dy = (current.y - origin.y) / origin.palmSize;
  const motion = { origin, last: current, direction, distanceRatio: projection(dx, dy, direction),
    perpendicularRatio: perpendicular(dx, dy, direction), pathRatio: 0, reverseRatio: 0, forwardSteps: 0 };
  for (let index = 1; index < samples.length; index += 1) {
    const a = samples[index - 1], b = samples[index];
    const along = projection(b.x - a.x, b.y - a.y, direction) / origin.palmSize;
    motion.pathRatio += distance(a, b) / origin.palmSize;
    motion.reverseRatio += Math.max(0, -along);
    if (along >= motionEpsilon) motion.forwardSteps += 1;
  }
  return motion;
}

// Tiny direction changes while waiting are not part of the user's next stroke.
// Rebase only an unclaimed, bounded noise prefix to an observed turning point;
// never trim an established stroke or a larger reversal. The remaining samples
// must still pass the same travel, timing and path-coherence requirements.
function readyNoiseStart(samples, direction, noiseSpan, motionEpsilon) {
  const origin = samples[0];
  let minX = origin.x, maxX = origin.x, minY = origin.y, maxY = origin.y, start = 0;
  for (let index = 1; index < samples.length - 1; index += 1) {
    const previous = samples[index - 1], point = samples[index];
    minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
    minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
    if (Math.hypot(maxX - minX, maxY - minY) / origin.palmSize > noiseSpan + 1e-10) break;
    const along = projection(point.x - previous.x, point.y - previous.y, direction) / origin.palmSize;
    if (along < -motionEpsilon) start = index;
  }
  return start;
}

/**
 * Independent per-hand swipe recognition downstream of the pinch and pose
 * recognizers. Samples are {x,y,palmSize} in aspect-corrected camera-height
 * units; poses[side].pose must be 'pinch-three-up'. Speeds/distances are measured
 * in projected palm lengths, not pixels. Defaults are starting thresholds, not
 * a claim of physical gesture accuracy.
 *
 * Observe an open hand before a fresh supported pinch-three-up pose. That pose
 * latches active input; deliberate coherent motion additionally sets owned.
 * Consumers must suppress competing actions while active OR owned, including
 * apparent opens during the bounded continuity window. A stationary supported
 * ready pose has no timeout. One event is possible per attempt.
 *
 * `blocked[side]` prevents transferring a captured button/hold into a swipe.
 * `suppressed` prevents both hands from swiping during drawing/editing. Either
 * requires a fresh open after the block ends. Stale/duplicate clocks never
 * advance evidence or release ownership. reset() preserves the monotonic clock.
 *
 * energy is directional wrist travel / minDistanceRatio (0..2), not physical
 * energy or detection confidence. This meter scale never changes with the
 * selected minimumEnergy percentage. Recognition uses that percentage of the
 * scale, with proportional speed/step evidence below 100%. The duration and
 * sample proof scale with that same fraction, with floors of 60 ms and three
 * observations (two actual forward steps); an explicitly shorter configured
 * duration is respected. The original proof applies at 100% and above. All
 * pose, fresh movement and coherence checks still apply. Below the original claim distance,
 * ownership waits for the selected target instead of lower-energy noise.
 * Energy is visible before ownership is
 * claimed. peakEnergy holds the largest safe sample until open/reset; cancelled
 * live energy and progress are zero. A detected stroke may grow to 2x during
 * its original time window, then holds its peak without emitting another event.
 * Reasons explain insufficient travel/speed/evidence and required rearming.
 * After readiness, brief apparent opens/uncertain fingers may use measured wrist
 * translation for continuityGraceMs. Missing wrist/hand evidence pauses live
 * energy and events. Recovery starts a fresh trajectory and cannot credit
 * unseen travel or emit merely because time elapsed. A fresh forward step is
 * still required. Continuous uncertainty expires the attempt; a later observed
 * open is required to rearm. Hard blocks, reset and invalid time cancel at once.
 * outcome/outcomeReason and the safe peak remain after release until the next
 * supported attempt (or explicit reset), so the UI can explain unsuccessful work.
 */
export class HandSwipeRecognizer {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._lastTime = null;
    this._generation = 0;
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
      this._cancel(this._hands[side], reason);
      this._hands[side].peakEnergy = 0;
      this._hands[side].outcome = this._hands[side].outcomeReason = null;
    }
    this._generation += 1;
    return this.getSnapshot();
  }

  getSnapshot() {
    return Object.freeze(Object.fromEntries(SIDES.map(side => {
      const { armed, state, owned, active, window, paused, graceRemainingMs, palmSize,
        progress, energy, peakEnergy, distanceRatio, speedRatio, direction, reason, outcome, outcomeReason } = this._hands[side];
      return [side, Object.freeze({ armed, state, owned, active, window, paused, graceRemainingMs, palmSize,
        progress, energy, peakEnergy, distanceRatio, speedRatio, direction, reason, outcome, outcomeReason })];
    })));
  }

  update(samples = {}, hands = {}, poses = {}, timestampMs, { enabled = true, blocked = {}, suppressed = false } = {}) {
    const freshTime = Number.isFinite(timestampMs) && timestampMs >= 0
      && (this._lastTime === null || timestampMs > this._lastTime);
    if (!freshTime) {
      for (const side of SIDES) this._cancel(this._hands[side], !enabled ? 'disabled'
        : suppressed ? 'suppressed' : blocked?.[side] ? 'blocked' : 'invalid-time');
      return this.getSnapshot();
    }
    const previousTime = this._lastTime;
    const gap = previousTime !== null && timestampMs - previousTime > this.options.maxGapMs;
    this._lastTime = timestampMs;
    const events = [];
    for (const side of SIDES) {
      const hand = this._hands[side], observation = hands?.[side];
      const known = validHand(observation), open = known && !observation.pinched;
      const sample = samples?.[side], pose = poses?.[side];
      const supported = known && observation.pinched && pose?.known !== false
        && pose?.pose === 'pinch-three-up' && pose.supported !== false;
      const blockReason = !enabled ? 'disabled' : suppressed ? 'suppressed' : blocked?.[side] ? 'blocked' : null;
      if (blockReason) {
        this._cancel(hand, blockReason);
        if (open) hand.owned = false;
        continue;
      }
      if (hand.active) {
        // Explicit frame silence cannot be mistaken for observed movement.
        if (gap) {
          hand.uncertainSince ??= previousTime;
          this._pause(hand, 'frame-gap');
        }
        const reliable = trackedHand(observation) && validSample(sample);
        if (!supported || !reliable) hand.uncertainSince ??= timestampMs;
        if (hand.uncertainSince !== null
          && timestampMs - hand.uncertainSince >= this.options.continuityGraceMs) {
          const reason = gap ? 'frame-gap' : !reliable ? 'tracking-lost'
            : open ? hand.outcome === 'detected' ? 'released' : 'released-before-threshold' : 'pose-changed';
          this._cancel(hand, reason, hand.outcome === 'detected' ? 'detected' : 'insufficient');
          continue;
        }
        if (hand.state !== 'detected' && hand.strokeStartedAt !== null
          && timestampMs - hand.strokeStartedAt > this.options.maxDurationMs) {
          this._cancel(hand, 'timeout', 'insufficient'); continue;
        }
        if (!reliable) {
          this._pause(hand, trackedHand(observation) ? 'invalid-sample' : 'tracking-lost');
          this._setWindow(hand, timestampMs);
          continue;
        }
        if (supported) hand.uncertainSince = null;
        this._setWindow(hand, timestampMs);
        const point = copySample(sample, timestampMs);
        if (hand.paused) {
          // Discard the incomplete path. Neither the return position nor time
          // spent unseen supplies distance, samples or a recognition event.
          hand.paused = false;
          if (hand.state !== 'detected') {
            // The previous segment's peak must not satisfy a later sidebar
            // threshold. Only the new contiguous segment is actionable.
            hand.peakEnergy = 0;
            hand.state = hand.owned ? 'tracking' : 'ready';
            hand.samples = [point]; hand.last = point; hand.reason = 'tracking-rebased';
          }
          continue;
        }
        if (hand.state === 'detected') this._followDetected(hand, sample, timestampMs);
        else this._consume(hand, point, side, events);
        continue;
      }
      if (open) {
        this._hands[side] = emptyHand(true, hand);
        continue;
      }
      if (gap || !known) {
        this._cancel(hand, gap ? 'frame-gap' : 'tracking-lost');
        continue;
      }
      if (!hand.armed) continue;
      // A continuation-only sample may never establish a new swipe attempt.
      if (!validSample(sample) || sample.continuation === true) {
        this._cancel(hand, 'invalid-sample');
        continue;
      }
      if (!pose || pose.known === false || !['pinch', 'pinch-three-up'].includes(pose.pose)) {
        this._cancel(hand, 'pose-unavailable');
        continue;
      }
      if (!supported) { hand.reason = 'pose-settling'; continue; }
      const point = copySample(sample, timestampMs);
      hand.active = true; hand.palmSize = sample.palmSize;
      hand.outcome = hand.outcomeReason = null; hand.peakEnergy = 0;
      hand.state = 'ready'; hand.reason = 'not-enough-travel';
      hand.samples = [point]; hand.last = point;
    }
    // Both sides finish before callbacks. A callback can reset/configure the
    // recognizer without a queued event from the previous generation escaping.
    const generation = this._generation;
    for (const event of events) {
      if (generation !== this._generation) break;
      this.onEvent(event);
    }
    return this.getSnapshot();
  }

  _setWindow(hand, timestampMs) {
    hand.window = hand.uncertainSince !== null;
    hand.graceRemainingMs = hand.window
      ? Math.max(0, this.options.continuityGraceMs - (timestampMs - hand.uncertainSince)) : 0;
  }

  _pause(hand, reason) {
    hand.paused = true; hand.reason = reason;
    hand.energy = hand.progress = hand.distanceRatio = hand.speedRatio = 0;
    hand.samples = []; hand.last = null; hand.motion = null;
  }

  _cancel(hand, reason, outcome = null) {
    if (hand.active) {
      hand.outcome = hand.outcome === 'detected' ? 'detected' : outcome || 'cancelled';
      hand.outcomeReason = reason;
    }
    if (hand.armed || hand.owned || hand.state !== 'idle') hand.state = 'cancelled';
    hand.armed = false; hand.progress = 0; hand.energy = 0;
    hand.distanceRatio = 0; hand.speedRatio = 0; hand.direction = null; hand.reason = reason;
    hand.active = hand.window = hand.paused = false; hand.graceRemainingMs = 0;
    hand.samples = []; hand.last = null; hand.motion = null; hand.uncertainSince = null;
  }

  _consume(hand, point, side, events) {
    const options = this.options, previous = hand.last;
    const sensitivityScale = Math.min(1, options.minimumEnergy / 100);
    const triggerDistanceRatio = options.minDistanceRatio * options.minimumEnergy / 100;
    const claimDistanceRatio = Math.min(options.claimDistanceRatio, triggerDistanceRatio);
    const minSpeedRatio = options.minSpeedRatio * sensitivityScale;
    const motionEpsilon = MOTION_EPSILON * sensitivityScale;
    // A short target should not be forced to travel another frame merely to
    // meet proof calibrated for a full-palm stroke. Keep two independently
    // observed forward steps and at least 60 ms; elapsed time alone never fires.
    const minSamples = Math.max(3, Math.ceil(options.minSamples * sensitivityScale));
    const claimSamples = Math.min(options.claimSamples, minSamples);
    const minDurationMs = Math.min(options.minDurationMs, Math.max(60, options.minDurationMs * sensitivityScale));
    // Match the action layer's 1e-8 percentage tolerance without using the
    // rounded display value or accepting meaningfully sub-threshold motion.
    const distanceTolerance = options.minDistanceRatio * 1e-10;
    const palmSize = hand.motion?.origin.palmSize ?? (previous.palmSize + point.palmSize) / 2;
    const stepRatio = distance(previous, point) / palmSize;
    const stepSpeed = stepRatio * 1000 / (point.time - previous.time);
    if (stepRatio > options.maxStepRatio || stepSpeed > options.maxSpeedRatio) {
      this._cancel(hand, 'discontinuous-motion'); return;
    }
    if (scaleDifference(previous.palmSize, point.palmSize) > options.maxPalmScale
      || (hand.motion && scaleDifference(hand.motion.origin.palmSize, point.palmSize) > options.maxPalmScale)) {
      this._cancel(hand, 'palm-changed'); return;
    }
    hand.last = point;

    if (!hand.motion) {
      hand.samples.push(point);
      // Preserve the minimum evidence count at slower, still-valid frame rates.
      // The duration and per-frame gap limits still bound that retained history.
      while (hand.samples.length > 1 && (hand.samples.length > 64
        || point.time - hand.samples[0].time > options.maxDurationMs
        || (hand.samples.length > options.claimSamples && point.time - hand.samples[0].time > options.claimWindowMs))) hand.samples.shift();
      if (!hand.owned) {
        const first = hand.samples[0];
        const direction = directionOf(point.x - first.x, point.y - first.y);
        const noiseSpan = Math.min(options.minDistanceRatio * .04, triggerDistanceRatio / 2);
        const start = readyNoiseStart(hand.samples, direction, noiseSpan, motionEpsilon);
        if (start) {
          hand.samples.splice(0, start);
          hand.peakEnergy = 0;
        }
      }
      const origin = hand.samples[0];
      const dx = (point.x - origin.x) / origin.palmSize, dy = (point.y - origin.y) / origin.palmSize;
      const along = Math.max(Math.abs(dx), Math.abs(dy));
      const durationMs = point.time - origin.time;
      const direction = directionOf(dx, dy);
      this._measure(hand, along, durationMs, along >= motionEpsilon ? direction : null);
      if (along + distanceTolerance < claimDistanceRatio || durationMs <= 0) { hand.reason = 'not-enough-travel'; return; }
      if (hand.speedRatio < minSpeedRatio) { hand.reason = 'too-slow'; return; }
      if (scaleDifference(origin.palmSize, point.palmSize) > options.maxPalmScale) {
        this._cancel(hand, 'palm-changed'); return;
      }
      const motion = trajectory(hand.samples, direction, motionEpsilon);
      if (!this._coherent(hand, motion)) return;
      if (motion.forwardSteps < claimSamples - 1) { hand.reason = 'insufficient-samples'; return; }
      hand.motion = motion; hand.samples = [];
      hand.owned = true; hand.state = 'tracking'; hand.direction = motion.direction;
      hand.strokeStartedAt ??= motion.origin.time;
    } else {
      const motion = hand.motion, origin = motion.origin;
      const along = projection(point.x - previous.x, point.y - previous.y, motion.direction) / origin.palmSize;
      const dx = (point.x - origin.x) / origin.palmSize, dy = (point.y - origin.y) / origin.palmSize;
      motion.last = point;
      motion.distanceRatio = projection(dx, dy, motion.direction);
      motion.perpendicularRatio = perpendicular(dx, dy, motion.direction);
      motion.pathRatio += stepRatio;
      motion.reverseRatio += Math.max(0, -along);
      if (along >= motionEpsilon) motion.forwardSteps += 1;
      if (!this._coherent(hand, motion)) return;
    }

    const motion = hand.motion;
    const durationMs = point.time - motion.origin.time;
    if (durationMs > options.maxDurationMs) {
      this._cancel(hand, 'timeout'); return;
    }
    this._measure(hand, motion.distanceRatio, durationMs, motion.direction);
    hand.progress = clamp(motion.distanceRatio / triggerDistanceRatio, 0, 1);
    if (motion.distanceRatio + distanceTolerance < triggerDistanceRatio) { hand.reason = 'not-enough-travel'; return; }
    if (durationMs < minDurationMs) { hand.reason = 'insufficient-time'; return; }
    if (motion.forwardSteps < minSamples - 1) { hand.reason = 'insufficient-samples'; return; }
    if (hand.speedRatio < minSpeedRatio) { hand.reason = 'too-slow'; return; }
    // Waiting still (including after a tracking gap) cannot turn an incomplete
    // stroke into recognition just by aging it past the minimum duration.
    const freshAdvance = projection(point.x - previous.x, point.y - previous.y, motion.direction) / motion.origin.palmSize;
    if (freshAdvance < motionEpsilon) { hand.reason = 'insufficient-motion'; return; }
    hand.state = 'detected'; hand.armed = false; hand.progress = 1; hand.reason = null;
    hand.outcome = 'detected'; hand.outcomeReason = null;
    // Keep the original trajectory only to measure a farther follow-through.
    // It can never emit again: armed stays false until a definite open sample.
    hand.samples = [];
    events.push(Object.freeze({ type: 'swipe', hand: side, direction: motion.direction,
      durationMs, distanceRatio: motion.distanceRatio, timestamp: point.time }));
  }

  _measure(hand, distanceRatio, durationMs, direction, holdPeak = false) {
    const amount = Math.max(0, distanceRatio);
    hand.distanceRatio = holdPeak ? Math.max(hand.distanceRatio, amount) : amount;
    hand.speedRatio = durationMs > 0 ? amount * 1000 / durationMs : 0;
    const energy = clamp(amount / this.options.minDistanceRatio, 0, 2);
    hand.energy = holdPeak ? Math.max(hand.peakEnergy, energy) : energy;
    hand.peakEnergy = Math.max(hand.peakEnergy, hand.energy);
    hand.direction = direction;
  }

  _followDetected(hand, sample, timestampMs) {
    const motion = hand.motion;
    if (!motion) return;
    // Recognition is already final. Uncertain follow-through freezes the safe
    // peak; it does not undo that result, release ownership, or start a new one.
    if (!validSample(sample) || timestampMs - motion.origin.time > this.options.maxDurationMs) { hand.motion = null; return; }
    const point = copySample(sample, timestampMs), previous = hand.last, origin = motion.origin;
    const stepRatio = distance(previous, point) / origin.palmSize;
    if (stepRatio > this.options.maxStepRatio
      || stepRatio * 1000 / (timestampMs - previous.time) > this.options.maxSpeedRatio
      || scaleDifference(previous.palmSize, point.palmSize) > this.options.maxPalmScale
      || scaleDifference(origin.palmSize, point.palmSize) > this.options.maxPalmScale) { hand.motion = null; return; }
    const along = projection(point.x - previous.x, point.y - previous.y, motion.direction) / origin.palmSize;
    const dx = (point.x - origin.x) / origin.palmSize, dy = (point.y - origin.y) / origin.palmSize;
    motion.last = point;
    motion.distanceRatio = projection(dx, dy, motion.direction);
    motion.perpendicularRatio = perpendicular(dx, dy, motion.direction);
    motion.pathRatio += stepRatio;
    motion.reverseRatio += Math.max(0, -along);
    if (this._coherenceReason(motion)) { hand.motion = null; return; }
    hand.last = point;
    this._measure(hand, motion.distanceRatio, timestampMs - origin.time, motion.direction, true);
  }

  _coherenceReason(motion) {
    const options = this.options;
    if (motion.reverseRatio > options.maxReverseRatio || motion.distanceRatio <= 0) return 'reversal';
    if (motion.perpendicularRatio * options.axisDominance > motion.distanceRatio) return 'diagonal';
    if (motion.pathRatio > 0 && motion.distanceRatio / motion.pathRatio < options.minStraightness) return 'incoherent-motion';
    return null;
  }

  _coherent(hand, motion) {
    const reason = this._coherenceReason(motion);
    if (reason) { this._cancel(hand, reason); return false; }
    return true;
  }
}
