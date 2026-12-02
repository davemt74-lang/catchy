// Optional pose feedback layered on top of the existing debounced pinch signal.
// This module never clicks, changes tools, or changes pinch calibration.
export const HAND_POSE_DEFAULTS = Object.freeze({ stabilityMs: 120, releaseMs: 120, maxGapMs: 250 });

const SIDES = ['left', 'right'];
const FINGERS = Object.freeze({
  middle: [9, 10, 11, 12],
  ring: [13, 14, 15, 16],
  pinky: [17, 18, 19, 20],
});
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const unknownPose = () => ({ pose: 'unknown', known: false, threeUp: null, supported: false, retained: false });
const unknownFingers = () => ({
  known: false, threeUp: null, fingers: { middle: null, ring: null, pinky: null },
});

function jointAngle(a, joint, b) {
  const ax = a.x - joint.x;
  const ay = a.y - joint.y;
  const bx = b.x - joint.x;
  const by = b.y - joint.y;
  const length = Math.hypot(ax, ay) * Math.hypot(bx, by);
  if (!(length > 0)) return null;
  const cosine = Math.max(-1, Math.min(1, (ax * bx + ay * by) / length));
  return Math.acos(cosine) * 180 / Math.PI;
}

function extendedFinger(points, indices, palmSize) {
  const [mcp, pip, dip, tip] = indices.map(index => points[index]);
  const segments = [distance(mcp, pip), distance(pip, dip), distance(dip, tip)];
  const chainLength = segments.reduce((sum, value) => sum + value, 0);

  // Very short projected bones do not provide enough evidence to distinguish
  // an extended finger pointing toward the camera from a folded finger.
  if (segments.some(length => length < palmSize * 0.075)
    || chainLength < palmSize * 0.5) return null;

  const pipAngle = jointAngle(mcp, pip, dip);
  const dipAngle = jointAngle(pip, dip, tip);
  const reach = distance(mcp, tip);
  if (pipAngle < 155 || dipAngle < 150 || reach / chainLength < 0.82) return false;

  // "Up" means extended away from the palm, independent of screen orientation.
  // Short/foreshortened or inward projections are uncertain, never a match.
  const outwardReach = distance(points[0], tip) - distance(points[0], pip);
  if (reach < palmSize * 0.45 || outwardReach < palmSize * 0.12) return null;
  return true;
}

/**
 * Estimate extension of the middle, ring, and pinky fingers from one raw hand.
 *
 * Input landmarks use the tracker's normalized image x/y coordinates. `aspect`
 * must be videoWidth / videoHeight, not the canvas aspect. Horizontal mirroring
 * and in-plane rotation do not affect the result. Depth is deliberately ignored:
 * the MediaPipe Tasks and TFJS adapters expose incompatible z units.
 *
 * This is a conservative geometric estimate, not a trained gesture category.
 * `threeUp` is null when the image does not supply sufficient evidence. This
 * function does not decide whether the thumb and index finger are pinching.
 */
export function classifyThreeFingers(rawHand, aspect = 1) {
  const landmarks = rawHand?.landmarks;
  if (!Array.isArray(landmarks) || landmarks.length < 21
    || !Number.isFinite(aspect) || aspect <= 0) return unknownFingers();

  // Array.from also exposes holes as undefined, so sparse/missing keypoints
  // cannot be skipped by Array.prototype.every and reach geometry unchecked.
  const visible = Array.from({ length: 21 }, (_, index) => landmarks[index]);
  if (!visible.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return unknownFingers();

  // x and y are normalized separately by image width and height. Restore their
  // proportions before taking angles, otherwise a wide camera distorts bends.
  const points = visible.map(point => ({ x: point.x * aspect, y: point.y }));
  const palmLength = distance(points[0], points[9]);
  const palmWidth = distance(points[5], points[17]);
  const palmSize = (palmLength + palmWidth) / 2;
  const palmProportion = palmWidth / palmLength;
  if (!Number.isFinite(palmProportion) || palmSize < 0.018
    || palmProportion < 0.25 || palmProportion > 3) return unknownFingers();

  const fingers = Object.fromEntries(Object.entries(FINGERS)
    .map(([name, indices]) => [name, extendedFinger(points, indices, palmSize)]));
  const values = Object.values(fingers);
  const threeUp = values.includes(false) ? false : values.includes(null) ? null : true;
  return { known: threeUp !== null, threeUp, fingers };
}

/**
 * Independent, temporally stabilized pose feedback for the anatomical hands.
 *
 * `debouncedHands` is GestureEngine.getSnapshot().hands. Existing `known` and
 * `pinched` values remain authoritative; this recognizer never recalculates the
 * pinch. Handedness confidence is not used as finger/landmark confidence.
 *
 * Snapshot `known` describes that pinch observation. `threeUp` is true after
 * stable pinch-plus-extension evidence. A brief valid finger bend retains the
 * stable label for at most releaseMs, marked supported:false / retained:true;
 * consumers must not treat those retained frames as fresh motion evidence.
 * `supported` reflects current extension evidence, including while a new pose
 * is settling. Missing/cropped/uncertain geometry clears the label immediately.
 */
export class HandPoseRecognizer {
  constructor(options = {}) {
    this.options = {
      stabilityMs: Number.isFinite(options.stabilityMs) && options.stabilityMs >= 0
        ? options.stabilityMs : HAND_POSE_DEFAULTS.stabilityMs,
      releaseMs: Number.isFinite(options.releaseMs)
        ? Math.max(0, Math.min(150, options.releaseMs)) : HAND_POSE_DEFAULTS.releaseMs,
      maxGapMs: Number.isFinite(options.maxGapMs) && options.maxGapMs > 0
        ? options.maxGapMs : HAND_POSE_DEFAULTS.maxGapMs,
    };
    this.reset();
  }

  reset() {
    this._lastTime = null;
    this._candidateSince = { left: null, right: null };
    this._unsupportedSince = { left: null, right: null };
    this._poses = { left: unknownPose(), right: unknownPose() };
    return this.getSnapshot();
  }

  getSnapshot() {
    return { left: { ...this._poses.left }, right: { ...this._poses.right } };
  }

  update(rawHands = {}, debouncedHands = {}, timestampMs, { aspect = 1, enabled = true } = {}) {
    if (!enabled) return this.reset();

    // Stale/invalid time cannot mature a candidate or preserve a claimed pose.
    // Keep the latest valid time so a later stale packet cannot reset the clock.
    if (!Number.isFinite(timestampMs) || timestampMs < 0
      || (this._lastTime !== null && timestampMs < this._lastTime)) {
      this._candidateSince = { left: null, right: null };
      this._unsupportedSince = { left: null, right: null };
      this._poses = { left: unknownPose(), right: unknownPose() };
      return this.getSnapshot();
    }
    const gap = this._lastTime !== null && timestampMs - this._lastTime > this.options.maxGapMs;
    this._lastTime = timestampMs;

    for (const side of SIDES) {
      const rawHand = rawHands?.[side];
      const hand = debouncedHands?.[side];
      if (!rawHand || hand?.tracked !== true || hand?.known !== true
        || typeof hand.pinched !== 'boolean') {
        this._candidateSince[side] = null;
        this._unsupportedSince[side] = null;
        this._poses[side] = unknownPose();
        continue;
      }
      if (!hand.pinched) {
        this._candidateSince[side] = null;
        this._unsupportedSince[side] = null;
        this._poses[side] = { pose: 'open', known: true, threeUp: false, supported: false, retained: false };
        continue;
      }

      const evidence = classifyThreeFingers(rawHand, aspect);
      if (evidence.threeUp !== true) {
        // Only a geometrically valid, temporarily bent finger may retain the
        // label. Unknown geometry or a tracking gap never gets this grace.
        if (!gap && evidence.threeUp === false && Object.values(evidence.fingers).every(value => typeof value === 'boolean')
          && this._poses[side].pose === 'pinch-three-up') {
          this._unsupportedSince[side] ??= timestampMs;
          if (timestampMs - this._unsupportedSince[side] < this.options.releaseMs) {
            this._poses[side] = { pose: 'pinch-three-up', known: true, threeUp: true, supported: false, retained: true };
            continue;
          }
        }
        this._candidateSince[side] = null;
        this._unsupportedSince[side] = null;
        this._poses[side] = { pose: 'pinch', known: true, threeUp: evidence.threeUp, supported: false, retained: false };
        continue;
      }

      if (this._unsupportedSince[side] !== null
        && timestampMs - this._unsupportedSince[side] >= this.options.releaseMs) this._candidateSince[side] = null;
      this._unsupportedSince[side] = null;
      if (gap || this._candidateSince[side] === null) this._candidateSince[side] = timestampMs;
      const stable = timestampMs - this._candidateSince[side] >= this.options.stabilityMs;
      this._poses[side] = { pose: stable ? 'pinch-three-up' : 'pinch', known: true, threeUp: stable, supported: true, retained: false };
    }
    return this.getSnapshot();
  }
}
