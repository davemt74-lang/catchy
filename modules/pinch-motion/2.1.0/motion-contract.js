/** Portable, detector-independent motion data boundary. No camera, DOM or network. */
export const MOTION_CONTRACT_VERSION = 'vp3.motion.sample.v2';
export const MOTION_EVENT_VERSION = 'vp3.motion.observation.v2';
export const MOTION_MODULE_VERSION = '2.0.0';
export const MOTION_LIMITS = Object.freeze({ minDurationMs: 2000, maxDurationMs: 15000, maxGapMs: 600, maxFrames: 901, maxBytes: 12 * 1024 * 1024 });
export const BODY_LANDMARK_NAMES = Object.freeze(['nose','left_eye_inner','left_eye','left_eye_outer','right_eye_inner','right_eye','right_eye_outer','left_ear','right_ear','mouth_left','mouth_right','left_shoulder','right_shoulder','left_elbow','right_elbow','left_wrist','right_wrist','left_pinky','right_pinky','left_index','right_index','left_thumb','right_thumb','left_hip','right_hip','left_knee','right_knee','left_ankle','right_ankle','left_heel','right_heel','left_foot_index','right_foot_index']);
export const HAND_LANDMARK_NAMES = Object.freeze(['wrist','thumb_cmc','thumb_mcp','thumb_ip','thumb_tip','index_mcp','index_pip','index_dip','index_tip','middle_mcp','middle_pip','middle_dip','middle_tip','ring_mcp','ring_pip','ring_dip','ring_tip','pinky_mcp','pinky_pip','pinky_dip','pinky_tip']);
export class MotionContractError extends Error {
  constructor(message, code = 'invalid-data') { super(message); this.name = 'MotionContractError'; this.code = code; }
}
const fail = (message, code) => { throw new MotionContractError(message, code); };
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const bound = (value, min, max) => finite(value) && value >= min && value <= max;
const clone = value => structuredClone(value);
export function motionId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if (!globalThis.crypto?.getRandomValues) fail('A secure random generator is required for sample identifiers.');
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16)); bytes[6] = bytes[6] & 15 | 64; bytes[8] = bytes[8] & 63 | 128;
  const hex = [...bytes].map(value => value.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0,8)}-${hex.slice(8,12)}-${hex.slice(12,16)}-${hex.slice(16,20)}-${hex.slice(20)}`;
}
export const validMotionId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
export function validateMotionLabel(value) {
  if (typeof value !== 'string' || value.trim().length < 1 || value.length > 80 || /[\u0000-\u001f\u007f]/.test(value)) fail('A motion label must contain 1–80 printable characters.', 'invalid-label');
  return value;
}
function exact(value, keys, where) {
  if (!plain(value) || Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) fail(`${where} has missing or unsupported fields.`);
}
function token(value, where, limit = 160) {
  if (typeof value !== 'string' || !value.length || value.length > limit || !/^[a-zA-Z0-9_.:+/-]+$/.test(value)) fail(`${where} is invalid.`);
}
function iso(value, where) {
  if (typeof value !== 'string' || value.length > 40 || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value) || !Number.isFinite(Date.parse(value))) fail(`${where} must be an ISO timestamp.`);
}
export function validateExtractor(extractor) {
  exact(extractor, Object.hasOwn(extractor || {}, 'hands') ? ['name','version','model','adapter','hands'] : ['name','version','model','adapter'], 'extractor');
  for (const key of ['name','version','model','adapter']) token(extractor[key], `extractor.${key}`);
  if (Object.hasOwn(extractor,'hands')) {
    exact(extractor.hands,['name','version','model','adapter'],'extractor.hands');
    for (const [key,value] of Object.entries(extractor.hands)) token(value,`extractor.hands.${key}`);
  }
  return clone(extractor);
}
export function validateLandmarks(points, count, { hand = false, where = 'landmarks' } = {}) {
  if (!Array.isArray(points) || points.length !== count) fail(`${where} must contain exactly ${count} slots.`);
  for (let i = 0; i < points.length; i++) {
    const point = points[i]; if (point === null) continue;
    exact(point, ['x','y','z','visibility','presence'], `${where}[${i}]`);
    if (!bound(point.x, -4, 4) || !bound(point.y, -4, 4) || point.z !== null && !bound(point.z, -100, 100)) fail(`${where}[${i}] coordinates must be finite bounded numbers or an explicit null depth.`);
    for (const key of ['visibility','presence']) if (!(hand && point[key] === null) && !bound(point[key], 0, 1)) fail(`${where}[${i}].${key} must be in [0,1]${hand ? ' or null when unavailable' : ''}.`);
  }
  return points;
}
function sampleHeader(sample) {
  exact(sample, ['contract','sample_id','label','source','topology','coordinates','image_aspect','display_mirrored','extractor','participant_ref','captured_at','consent','frames'], 'sample');
  if (!validMotionId(sample.sample_id)) fail('sample_id must be a UUID.');
  validateMotionLabel(sample.label);
  if (!['camera','simulated'].includes(sample.source)) fail('Examples must have camera or simulated provenance; replay cannot become training.', 'invalid-source');
  if (sample.topology !== 'pose33' || sample.coordinates !== 'camera_image_normalized') fail('Body samples require pose33 in unmirrored camera_image_normalized coordinates.', 'unsupported-topology');
  if (!bound(sample.image_aspect, .25, 4)) fail('image_aspect must be in [0.25,4].');
  if (typeof sample.display_mirrored !== 'boolean') fail('display_mirrored must be explicit.');
  validateExtractor(sample.extractor); token(sample.participant_ref, 'participant_ref', 128); iso(sample.captured_at, 'captured_at');
  if (sample.consent !== true) fail('Explicit recording consent is required.', 'consent-required');
}
/** Validates without normalizing or rounding so export/import retains the exact evidence. */
export function validateMotionSample(sample) {
  if (sample?.contract !== MOTION_CONTRACT_VERSION) fail(`Unsupported motion sample contract: ${String(sample?.contract)}.`, 'unsupported-version');
  sampleHeader(sample);
  if (!Array.isArray(sample.frames) || sample.frames.length < 5 || sample.frames.length > MOTION_LIMITS.maxFrames) fail('A body example needs 5–901 frames.');
  let previous = -1, previousBody = -1;
  for (let i = 0; i < sample.frames.length; i++) {
    const frame = sample.frames[i]; exact(frame, ['t_ms','body','hands'], `frames[${i}]`);
    if (!bound(frame.t_ms, 0, MOTION_LIMITS.maxDurationMs) || i === 0 && frame.t_ms !== 0 || i > 0 && (frame.t_ms <= previous || frame.t_ms - previous > MOTION_LIMITS.maxGapMs)) fail('Frame times must start at zero, increase, and have no gap over 600 ms.', 'invalid-timing');
    exact(frame.body, ['t_ms','landmarks'], `frames[${i}].body`);
    if (!bound(frame.body.t_ms, 0, frame.t_ms) || frame.t_ms - frame.body.t_ms > MOTION_LIMITS.maxGapMs || frame.body.t_ms <= previousBody) fail('Body capture times must be fresh and strictly increasing.', 'invalid-timing');
    validateLandmarks(frame.body.landmarks, 33, { where: `frames[${i}].body.landmarks` });
    exact(frame.hands, ['left','right'], `frames[${i}].hands`);
    for (const side of ['left','right']) {
      const hand = frame.hands[side]; if (hand === null) continue;
      exact(hand, ['t_ms','landmarks','confidence'], `frames[${i}].hands.${side}`);
      if (!bound(hand.t_ms, -MOTION_LIMITS.maxGapMs, frame.t_ms + MOTION_LIMITS.maxGapMs) || Math.abs(frame.t_ms - hand.t_ms) > MOTION_LIMITS.maxGapMs) fail('Hand capture time must be separately represented and within 600 ms of the body capture.', 'invalid-timing');
      if (!bound(hand.confidence, 0, 1)) fail('Hand confidence must be in [0,1].');
      validateLandmarks(hand.landmarks, 21, { hand: true, where: `frames[${i}].hands.${side}.landmarks` });
    }
    previous = frame.t_ms; previousBody = frame.body.t_ms;
  }
  if (previous < MOTION_LIMITS.minDurationMs) fail('A reviewed body example must last at least 2 seconds.', 'too-short');
  if (JSON.stringify(sample).length > MOTION_LIMITS.maxBytes) fail('The body example exceeds the size limit.', 'too-large');
  return clone(sample);
}
/** Read-only compatibility: old hand21 examples keep their bytes and interpretation. */
export function validateLegacyHandSample(sample) {
  if (sample?.contract !== 'vp3.motion.sample.v1') fail('Unsupported legacy hand contract.', 'unsupported-version');
  exact(sample, ['contract','sample_id','label','source','topology','coordinates','image_aspect','extractor','consent','frames'], 'v1 sample');
  if (!validMotionId(sample.sample_id)) fail('v1 sample_id must be a UUID.');
  validateMotionLabel(sample.label);
  if (sample.source !== 'camera' || sample.topology !== 'hand21' || sample.coordinates !== 'mirrored_image_xy' || sample.extractor !== 'human-3.3.6' || sample.consent !== true || !bound(sample.image_aspect,.25,4)) fail('Invalid v1 hand metadata.');
  if (!Array.isArray(sample.frames) || sample.frames.length < 10 || sample.frames.length > 81) fail('Invalid v1 frame count.');
  let previous = null;
  for (const frame of sample.frames) {
    exact(frame, ['t_ms','points'], 'v1 frame');
    if (!bound(frame.t_ms,0,12000) || previous === null && frame.t_ms !== 0 || previous !== null && !bound(frame.t_ms - previous,150,600)) fail('Invalid v1 frame timing.');
    if (!Array.isArray(frame.points) || frame.points.length !== 21 || frame.points.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(v => bound(v,0,1)))) fail('Invalid v1 hand21 coordinates.');
    previous = frame.t_ms;
  }
  if (previous < 2000) fail('The v1 example is too short.');
  return clone(sample);
}
export function importMotionSample(text) {
  if (typeof text !== 'string' || text.length > MOTION_LIMITS.maxBytes) fail('The motion file is too large or not text.');
  let parsed; try { parsed = JSON.parse(text); } catch { fail('The motion file is not valid JSON.', 'invalid-json'); }
  return parsed?.contract === 'vp3.motion.sample.v1' ? validateLegacyHandSample(parsed) : validateMotionSample(parsed);
}
export function exportMotionSample(sample) {
  const validated = sample?.contract === 'vp3.motion.sample.v1' ? validateLegacyHandSample(sample) : validateMotionSample(sample);
  return JSON.stringify(validated, null, 2);
}
export function createRecognitionEvent({ motion, score, source, participantRef, observedAt = new Date().toISOString(), modelId, eventId = motionId() } = {}) {
  const event = { contract: MOTION_EVENT_VERSION, event_id: eventId, observed_at: observedAt,
    motion: { label: validateMotionLabel(typeof motion === 'string' ? motion : motion?.label) },
    score: { kind: 'similarity', value: score, calibrated: false }, source,
    participant_ref: participantRef, identity_verified: false, observation_only: true, model_id: modelId };
  return validateRecognitionEvent(event);
}
export function validateRecognitionEvent(event) {
  if (event?.contract !== MOTION_EVENT_VERSION) fail('Unsupported motion observation contract.', 'unsupported-version');
  exact(event, ['contract','event_id','observed_at','motion','score','source','participant_ref','identity_verified','observation_only','model_id'], 'event');
  if (!validMotionId(event.event_id)) fail('event_id must be a UUID.');
  iso(event.observed_at,'observed_at'); exact(event.motion,['label'],'motion'); validateMotionLabel(event.motion.label);
  exact(event.score,['kind','value','calibrated'],'score');
  if (event.score.kind !== 'similarity' || event.score.calibrated !== false || !bound(event.score.value,0,1)) fail('This release reports an uncalibrated similarity score in [0,1].');
  if (!['camera','replay','simulated'].includes(event.source)) fail('Invalid observation source.');
  token(event.participant_ref,'participant_ref',128); token(event.model_id,'model_id');
  if (event.identity_verified !== false || event.observation_only !== true) fail('Motion observations do not verify identity or authorize actions.');
  return clone(event);
}
