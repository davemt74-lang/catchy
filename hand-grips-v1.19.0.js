import { classifyThreeFingers } from './hand-poses-v1.19.0.js';
import { smoothPointer } from './pointer-smoothing-v1.19.0.js';

// This is conservative 2D evidence, not a trained gesture or an accuracy score.
export const HAND_GRIP_DEFAULTS = Object.freeze({
  closeRatio: 0.38,
  releaseRatio: 0.62,
  unusedClearRatio: 0.65,
  outwardReachRatio: 0.2,
  fingerReachRatio: 0.45,
  stabilityMs: 120,
  releaseMs: 70,
  maxGapMs: 250,
  transitionMs: 500,
  contactJitterMs: 80,
  smoothingMs: 38,
  minSamples: 2,
});

const SIDES = ['left', 'right'];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const number = (value, fallback, low, high) => clamp(Number.isFinite(value) ? value : fallback, low, high);
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const frozen = value => {
  if (!value || typeof value !== 'object') return value;
  for (const child of Object.values(value)) frozen(child);
  return Object.freeze(value);
};

function optionsFrom(input = {}) {
  const defaults = HAND_GRIP_DEFAULTS;
  const closeRatio = number(input.closeRatio, defaults.closeRatio, 0.15, 0.55);
  return Object.freeze({
    closeRatio,
    releaseRatio: number(input.releaseRatio, defaults.releaseRatio, closeRatio + 0.1, 1),
    unusedClearRatio: number(input.unusedClearRatio, defaults.unusedClearRatio, 0.45, 1.2),
    outwardReachRatio: number(input.outwardReachRatio, defaults.outwardReachRatio, 0.1, 0.5),
    fingerReachRatio: number(input.fingerReachRatio, defaults.fingerReachRatio, 0.3, 0.8),
    stabilityMs: number(input.stabilityMs, defaults.stabilityMs, 60, 500),
    releaseMs: number(input.releaseMs, defaults.releaseMs, 40, 300),
    maxGapMs: number(input.maxGapMs, defaults.maxGapMs, 80, 500),
    transitionMs: number(input.transitionMs, defaults.transitionMs, 200, 1000),
    contactJitterMs: number(input.contactJitterMs, defaults.contactJitterMs, 0, 120),
    smoothingMs: number(input.smoothingMs, defaults.smoothingMs, 0, 120),
    minSamples: Math.floor(number(input.minSamples, defaults.minSamples, 2, 6)),
  });
}

function evidence(values = {}) {
  return frozen({
    known: false, closed: null, fingers: null, pose: 'unknown', point: null,
    ratios: null, palmSize: null, baseClosed: false,
    transitioning: false, candidateFingers: null, candidatePose: null,
    clear: { ring: false, pinky: false }, reason: 'landmarks-unavailable',
    ...values,
  });
}

/**
 * Classify thumb + index + middle, or the same cluster with the ring finger.
 *
 * Landmarks are normalized mirrored image x/y. aspect is camera width/height.
 * All distances use the projected palm size. Depth is not mixed across tracker
 * adapters. A missing, cropped, foreshortened, or ambiguous hand is unknown:
 * closed:null never means that a held object should be released.
 *
 * Unused fingertips must be clear of the cluster and outside the palm. They
 * may be bent if their outward reach is clear; perfectly straight fingers are
 * not required. This rejects a closed fist but can miss a heavily occluded or
 * edge-on intentional grip. The three-finger variant is evidence only.
 *
 * holdingFingers (2 or 3) selects the release boundary for an already stable
 * grip. Callers doing temporal recognition should use HandGripRecognizer.
 * The point always averages landmarks 4/8/12, even when the ring joins.
 */
export function classifyHandGrip(rawHand, aspect = 1, input = {}) {
  const options = optionsFrom(input), landmarks = rawHand?.landmarks;
  if (!Array.isArray(landmarks) || landmarks.length < 21
    || !Number.isFinite(aspect) || aspect <= 0) return evidence();
  const visible = Array.from({ length: 21 }, (_, index) => landmarks[index]);
  if (!visible.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return evidence();
  const points = visible.map(point => ({ x: point.x * aspect, y: point.y }));
  const palmLength = distance(points[0], points[9]), palmWidth = distance(points[5], points[17]);
  const palmSize = (palmLength + palmWidth) / 2, proportion = palmWidth / palmLength;
  if (!Number.isFinite(palmSize) || palmSize < 0.018 || !Number.isFinite(proportion)
    || proportion < 0.25 || proportion > 3) return evidence({ reason: 'palm-not-clear' });

  const tips = [4, 8, 12];
  const point = {
    x: tips.reduce((sum, index) => sum + visible[index].x, 0) / tips.length,
    y: tips.reduce((sum, index) => sum + visible[index].y, 0) / tips.length,
  };
  const ratios = {
    index: distance(points[4], points[8]) / palmSize,
    middle: distance(points[4], points[12]) / palmSize,
    ring: distance(points[4], points[16]) / palmSize,
    pinky: distance(points[4], points[20]) / palmSize,
  };
  ratios.cluster = Math.max(ratios.index, ratios.middle, distance(points[8], points[12]) / palmSize);
  ratios.ringCluster = Math.max(...tips.map(index => distance(points[16], points[index]) / palmSize));
  const meta = { point, ratios, palmSize };
  // Middle opening is authoritative even when the ordinary index pinch remains
  // closed. Opening is also independent of the unused-finger fist guard.
  if (ratios.cluster >= options.releaseRatio) {
    return evidence({ ...meta, known: true, closed: false, pose: 'none', reason: 'cluster-open' });
  }
  const holding = input.holdingFingers === 2 || input.holdingFingers === 3;
  const closeThreshold = holding ? options.releaseRatio : options.closeRatio;
  const betweenThresholds = ratios.cluster > closeThreshold;

  const extension = classifyThreeFingers(rawHand, aspect).fingers;
  // Coincident projected tips on an extended/foreshortened middle finger are
  // insufficient evidence of contact; require a visible bend for this grip.
  if (extension.middle !== false) {
    return evidence({ ...meta, reason: extension.middle === true ? 'middle-still-extended' : 'middle-not-clear' });
  }
  const clearFinger = (name, base, tip) => {
    const separation = Math.min(...tips.map(index => distance(points[tip], points[index]))) / palmSize;
    const outward = (distance(points[0], points[tip]) - distance(points[0], points[base])) / palmSize;
    const reach = distance(points[base], points[tip]) / palmSize;
    return separation >= options.unusedClearRatio
      && (extension[name] === true || (outward >= options.outwardReachRatio && reach >= options.fingerReachRatio));
  };
  const clear = { ring: clearFinger('ring', 13, 16), pinky: clearFinger('pinky', 17, 20) };
  const closedMeta = { ...meta, clear, baseClosed: !betweenThresholds };
  if (!clear.pinky) return evidence({ ...closedMeta, reason: 'unused-fingers-not-clear' });
  const ringThreshold = input.holdingFingers === 3 ? options.releaseRatio : options.closeRatio;
  const contact = fingers => betweenThresholds
    ? evidence({ ...closedMeta, transitioning: true, candidateFingers: fingers,
      candidatePose: fingers === 3 ? 'thumb-three' : 'thumb-two', reason: 'cluster-between-thresholds' })
    : evidence({ ...closedMeta, known: true, closed: true, fingers,
      pose: fingers === 3 ? 'thumb-three' : 'thumb-two', reason: null });
  if (ratios.ringCluster <= ringThreshold && extension.ring === false) {
    return contact(3);
  }
  if (clear.ring) {
    return contact(2);
  }
  return evidence({ ...closedMeta, reason: 'ring-not-clear' });
}

function unknownSnapshot(reason = 'waiting-for-hand', extra = {}) {
  return frozen({ ...evidence({ reason }), stable: false, settling: false,
    candidate: null, candidateFingers: null, progress: 0, ...extra });
}

function emptyState(reason) {
  return { closed: null, fingers: null, point: null, filteredPoint: null,
    candidate: null, transitionSince: null, snapshot: unknownSnapshot(reason) };
}

// Only the output anchor is filtered. The contact test continues to use the
// current raw landmarks, including its release boundary and finger guards.
// A loss creates a new state; an opening candidate keeps the last held anchor.
function stablePoint(state, current, timestamp, options, aspect) {
  const previous = state.filteredPoint?.smoothingMs === options.smoothingMs ? state.filteredPoint : null;
  const filtered = smoothPointer(current.point, timestamp, previous,
    { smoothingMs: options.smoothingMs, aspect });
  state.filteredPoint = filtered ? { ...filtered, smoothingMs: options.smoothingMs } : null;
  return state.filteredPoint ? { x: state.filteredPoint.x, y: state.filteredPoint.y } : current.point;
}

/**
 * Per-hand temporal contact evidence. Consumers start a grab only when
 * known && closed && stable && fingers===2; stable fingers===3 is unassigned.
 * An existing grab can stay held through either closed contact count.
 *
 * The debounced hand supplies only tracked/known evidence; its index-pinch
 * boolean never hides a middle-finger release. Unknown input/gaps produce
 * known:false,closed:null and must pause, never drop, an existing grab.
 * settling:true marks only valid pending-close evidence; it may preserve prior
 * open-hand arming but never establishes arming. Gaps/loss/uncertain geometry
 * have settling:false. A bounded transitioning:true observation bridges only
 * valid bent-middle closing geometry after a stable open; it cannot arm an
 * initially closed hand or bridge an actual loss. Brief jitter back into that
 * valid closing band pauses a pending close for at most contactJitterMs. That
 * time never counts as contact, and only fresh contact can complete the close.
 * Opening freezes the last closed anchor while it settles. A reacquired grip
 * must stabilize again; consumers rebase motion. Only the output anchor uses
 * adaptive pointer smoothing; rawPoint and ratios retain the current evidence.
 */
export class HandGripRecognizer {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this._lastTime = null;
    this._hands = { left: emptyState(), right: emptyState() };
  }

  reset(reason = 'reset') {
    for (const side of SIDES) this._hands[side] = emptyState(reason);
    return this.getSnapshot();
  }

  getSnapshot() {
    return Object.freeze(Object.fromEntries(SIDES.map(side => [side, this._hands[side].snapshot])));
  }

  update(rawHands = {}, debouncedHands = {}, timestampMs, {
    aspect = 1, enabled = true, smoothingMs = this.options.smoothingMs,
  } = {}) {
    const fresh = Number.isFinite(timestampMs) && timestampMs >= 0
      && (this._lastTime === null || timestampMs > this._lastTime);
    if (!enabled || !fresh) {
      if (fresh) this._lastTime = timestampMs;
      return this.reset(enabled ? 'invalid-time' : 'disabled');
    }
    const gap = this._lastTime !== null && timestampMs - this._lastTime > this.options.maxGapMs;
    // Match the user's pointer calibration. A changed setting resets only the
    // coordinate filter; contact/debounce evidence is independent. Canvas
    // calibration changes already cancel active drawing/grab transactions.
    const pointerOptions = { smoothingMs: number(smoothingMs, this.options.smoothingMs, 0, 120) };
    this._lastTime = timestampMs;
    for (const side of SIDES) {
      if (gap) this._hands[side] = emptyState('frame-gap');
      const state = this._hands[side], observation = debouncedHands?.[side];
      if (!rawHands?.[side] || observation?.tracked !== true || observation?.known !== true
        || typeof observation.pinched !== 'boolean') {
        this._hands[side] = emptyState('tracking-lost');
        continue;
      }
      const current = classifyHandGrip(rawHands[side], aspect, {
        ...this.options, holdingFingers: state.closed === true ? state.fingers : null,
      });
      if (state.transitionSince !== null && timestampMs - state.transitionSince >= this.options.transitionMs
        && !(current.known && current.closed === false)) {
        this._hands[side] = emptyState('closing-transition-expired');
        continue;
      }
      if (!current.known) {
        // Ring membership may be uncertain without losing the already clear
        // base two-finger contact. It cannot establish a new grab or pose count.
        if (state.closed === true && current.baseClosed && current.clear.pinky && current.reason === 'ring-not-clear') {
          state.candidate = null; state.point = stablePoint(state, current, timestampMs, pointerOptions, aspect);
          state.snapshot = frozen({ ...current, point: state.point, rawPoint: current.point,
            known: true, closed: true, fingers: state.fingers,
            pose: state.fingers === 3 ? 'thumb-three' : 'thumb-two', stable: false,
            settling: false, candidate: null, candidateFingers: null,
            progress: 0, reason: 'grip-membership-uncertain' });
        } else if (!gap && state.closed === false && current.transitioning === true) {
          state.transitionSince ??= timestampMs;
          // The hand remains observed with the required bend/unused fingers.
          // It is not yet a pinch, but must not erase a prior definite open.
          // A short excursion across the close boundary must not perpetually
          // restart an otherwise valid close. Preserve only a matching contact
          // candidate; the interval outside contact is excluded below.
          if (state.candidate?.target === current.candidateFingers) {
            state.candidate.pausedAt ??= timestampMs;
            if (timestampMs - state.candidate.pausedAt > this.options.contactJitterMs) state.candidate = null;
          } else state.candidate = null;
          state.snapshot = unknownSnapshot('closing-transition', {
            ratios: current.ratios, palmSize: current.palmSize,
            point: stablePoint(state, current, timestampMs, pointerOptions, aspect), rawPoint: current.point,
            transitioning: true, candidate: current.candidatePose,
            candidateFingers: current.candidateFingers,
            progress: clamp((timestampMs - state.transitionSince) / this.options.transitionMs, 0, 1),
          });
        } else {
          this._hands[side] = emptyState(current.reason);
          this._hands[side].snapshot = unknownSnapshot(current.reason, { ratios: current.ratios, palmSize: current.palmSize });
        }
        continue;
      }
      const target = current.closed ? current.fingers : 0;
      if (target === 0) state.transitionSince = null;
      const stableTarget = state.closed === null ? null : state.closed ? state.fingers : 0;
      if (target === stableTarget) {
        state.candidate = null;
        if (current.closed) state.point = stablePoint(state, current, timestampMs, pointerOptions, aspect);
        else state.filteredPoint = null;
        state.snapshot = frozen({ ...current,
          point: current.closed ? state.point : current.point, rawPoint: current.point,
          stable: true, settling: false,
          candidate: null, candidateFingers: null, progress: 1 });
        continue;
      }
      if (state.candidate?.pausedAt !== undefined && state.candidate.pausedAt !== null) {
        const pausedFor = timestampMs - state.candidate.pausedAt;
        if (pausedFor > this.options.contactJitterMs) state.candidate = null;
        else {
          state.candidate.since += pausedFor;
          state.candidate.pausedAt = null;
        }
      }
      if (!state.candidate || state.candidate.target !== target) {
        state.candidate = { target, since: timestampMs, samples: 1 };
      } else state.candidate.samples += 1;
      const delay = target === 0 ? this.options.releaseMs : this.options.stabilityMs;
      const elapsed = timestampMs - state.candidate.since;
      const settled = elapsed >= delay && state.candidate.samples >= this.options.minSamples;
      if (settled) {
        state.closed = current.closed; state.fingers = current.fingers;
        state.point = current.closed ? stablePoint(state, current, timestampMs, pointerOptions, aspect) : null;
        if (!current.closed) state.filteredPoint = null;
        state.candidate = null; state.transitionSince = null;
        state.snapshot = frozen({ ...current,
          point: current.closed ? state.point : current.point, rawPoint: current.point,
          stable: true, settling: false,
          candidate: null, candidateFingers: null, progress: 1 });
      } else if (state.closed === true) {
        const opening = target === 0;
        if (!opening) state.point = stablePoint(state, current, timestampMs, pointerOptions, aspect);
        state.snapshot = frozen({ ...current, known: true, closed: true, fingers: state.fingers,
          pose: state.fingers === 3 ? 'thumb-three' : 'thumb-two', point: state.point,
          rawPoint: current.point, stable: false,
          settling: false, candidate: opening ? 'none' : current.pose,
          candidateFingers: opening ? null : current.fingers, progress: clamp(elapsed / delay, 0, 1),
          reason: opening ? 'opening' : 'grip-membership-settling' });
      } else {
        state.snapshot = unknownSnapshot(gap ? 'frame-gap' : target === 0 ? 'opening' : 'closing', {
          ratios: current.ratios, palmSize: current.palmSize, candidate: current.pose,
          candidateFingers: current.fingers, settling: !gap && target !== 0,
          // A positive, valid close candidate can preserve prior open arming.
          // Gaps, opening candidates and actual uncertainty expose no anchor.
          point: !gap && target !== 0 ? stablePoint(state, current, timestampMs, pointerOptions, aspect) : null,
          rawPoint: current.point,
          progress: clamp(elapsed / delay, 0, 1),
        });
      }
    }
    return this.getSnapshot();
  }
}
