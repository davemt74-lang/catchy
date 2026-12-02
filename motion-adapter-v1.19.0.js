import { validateExtractor, MotionContractError } from './motion-contract-v1.19.0.js';

export const PINCH_MOTION_EXTRACTOR = Object.freeze({ name: 'mediapipe-pose-landmarker',
  version: '0.10.22-rc.20250304', model: 'pose_landmarker_lite-float16-1', adapter: 'pinch-motion-mediapipe-v1' });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const unit = (value, fallback) => finite(value) ? Math.max(0, Math.min(1, value)) : fallback;
const point = (p, mirrored, hand = false) => {
  if (!p || !finite(p.x) || !finite(p.y)) return null;
  return { x: mirrored ? 1 - p.x : p.x, y: p.y, z: hand ? null : finite(p.z) ? p.z : null,
    visibility: hand ? null : unit(p.visibility,0), presence: hand ? null : unit(p.presence,1) };
};
function isMirrored(coordinates) {
  if (coordinates === 'mirrored_image_xy') return true;
  if (coordinates === 'camera_image_normalized') return false;
  throw new MotionContractError('Unsupported Pinch input coordinate convention.', 'unsupported-coordinates');
}
const distance = (a,b,aspect) => Math.hypot((a.x - b.x) * aspect,a.y - b.y);
const visible = p => p && p.visibility >= .55 && p.presence >= .55 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;

/**
 * Convert the existing Pinch observation, never the drawing cursor. Existing
 * hand slots are only control slots; associate detailed hands to pose wrists
 * geometrically. An ambiguous/far hand remains absent rather than relabelled.
 */
export function captureFrameFromPinch(observation, { participantRef, sessionId,
  displayMirrored = true, extractor = PINCH_MOTION_EXTRACTOR } = {}) {
  if (observation?.schema !== 'pinch.motion.frame.v1') throw new MotionContractError('Expected a Pinch body observation.', 'unsupported-version');
  const width = observation.image?.width, height = observation.image?.height;
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) throw new MotionContractError('Camera dimensions are required.');
  const aspect = width / height;
  if (!finite(observation.timestamp) || observation.timestamp < 0 || !['camera','simulated'].includes(observation.source)) throw new MotionContractError('Invalid observation source or timestamp.');
  const rawBody = observation.body;
  const body = rawBody?.fresh && finite(rawBody.timestamp) && rawBody.timestamp <= observation.timestamp
    && observation.timestamp - rawBody.timestamp <= 600 && Array.isArray(rawBody.landmarks) && rawBody.landmarks.length === 33
    ? { timestamp_ms: rawBody.timestamp, landmarks: rawBody.landmarks.map(p => point(p,isMirrored(rawBody.coordinates))) } : null;
  const hands = { left: null, right: null };
  const candidates = [];
  for (const hand of Object.values(observation.hands || {})) {
    if (!hand || !finite(hand.timestamp) || hand.timestamp > observation.timestamp || observation.timestamp - hand.timestamp > 600
      || !Array.isArray(hand.landmarks) || hand.landmarks.length !== 21 || !finite(hand.confidence) || hand.confidence < .5) continue;
    const landmarks = hand.landmarks.map(p => point(p,isMirrored(hand.coordinates),true));
    if (!landmarks[0]) continue;
    candidates.push({ timestamp_ms: hand.timestamp, landmarks, confidence: unit(hand.confidence,0) });
  }
  if (body && rawBody.bodyCount === 1) {
    const joints = body.landmarks;
    const shoulderWidth = visible(joints[11]) && visible(joints[12]) ? distance(joints[11],joints[12],aspect) : .2;
    const maxDistance = Math.min(.3,Math.max(.10,shoulderWidth * .8));
    const assignments = [];
    for (const candidate of candidates) {
      const wrist = candidate.landmarks[0];
      const left = visible(joints[15]) ? distance(wrist,joints[15],aspect) : Infinity;
      const right = visible(joints[16]) ? distance(wrist,joints[16],aspect) : Infinity;
      if (Math.min(left,right) > maxDistance || Math.abs(left-right) < .035) continue;
      assignments.push({ candidate, side: left < right ? 'left' : 'right', distance: Math.min(left,right) });
    }
    for (const side of ['left','right']) {
      const matches = assignments.filter(value => value.side === side).sort((a,b) => a.distance - b.distance);
      if (matches.length === 1 || matches.length > 1 && matches[1].distance - matches[0].distance >= .035) hands[side] = matches[0].candidate;
    }
  }
  const actualSession = sessionId || observation.sessionId;
  return { schema: 'pinch.motion.capture-frame.v1', timestamp_ms: observation.timestamp,
    source: observation.source, session_id: actualSession, participant_ref: participantRef || `track-${actualSession}`,
    participant_count: rawBody?.bodyCount || 0, image_aspect: aspect, display_mirrored: !!displayMirrored,
    extractor: validateExtractor(extractor), body, hands };
}

/** Display is the only place canonical x is mirrored. Anatomical indices do not change. */
export function displayMotionPoint(p, mirrored = true) {
  return p && finite(p.x) && finite(p.y) ? { ...p, x: mirrored ? 1 - p.x : p.x } : null;
}

/** A future Human adapter must map named Human joints, not treat 17 joints as pose33. */
export function unsupportedHumanBodyAdapter() {
  throw new MotionContractError('Human 3.3.6 body conversion is not installed. VP3 must implement and test an explicit topology adapter before accepting v2.', 'adapter-not-installed');
}
