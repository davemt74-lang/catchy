/**
 * Personal hand-motion examples and template recognition. No DOM, camera,
 * persistence, network, canvas commands, identity inference or model training
 * service lives here. Templates describe this profile's reviewed examples.
 */
export const HAND_TRAINING_VERSION = 'pinch.hand-training.sample.v1';
export const HAND_RECOGNIZER_VERSION = 'pinch.hand-training.recognizer.v1';
export const HAND_TRAINING_LIMITS = Object.freeze({ minDurationMs: 1000, maxDurationMs: 8000, maxGapMs: 600, maxFrames: 600, maxExamples: 100 });
export const HAND_TRAINING_DEFAULTS = Object.freeze({ threshold: .78, margin: .06, featureFrames: 32 });
const SIDES = Object.freeze(['left', 'right']);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const clone = value => structuredClone(value);
const nowClock = () => globalThis.performance?.now?.() ?? Date.now();
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : plain(value) ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
    : JSON.stringify(value);
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_.:\-]{0,127}$/.test(value);
const selectedSides = hand => hand === 'both' ? SIDES : [hand];
const validText = (value, max = 80) => typeof value === 'string' && value === value.trim()
  && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);
const freeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); } return value; };
let fallbackId = 0;
export function handTrainingId(prefix = 'hand') {
  const label = typeof prefix === 'string' && /^[a-zA-Z][a-zA-Z0-9-]{0,24}$/.test(prefix) ? prefix : 'hand';
  return `${label}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${++fallbackId}-${Math.random().toString(36).slice(2, 10)}`}`;
}
export class HandTrainingError extends Error {
  constructor(message, code = 'invalid-sample') { super(message); this.name = 'HandTrainingError'; this.code = code; }
}
const reject = (message, code) => { throw new HandTrainingError(message, code); };
function keys(value, required, context) {
  if (!plain(value) || Object.keys(value).length !== required.length || required.some(key => !Object.hasOwn(value, key))) {
    reject(`${context} has missing or unsupported fields.`, 'invalid-fields');
  }
}
function extractorValue(value) {
  keys(value, ['name', 'version', 'model', 'adapter'], 'Extractor');
  if (Object.values(value).some(item => !validText(item, 160))) reject('Extractor name, version, model and adapter are required.', 'invalid-extractor');
  return clone(value);
}
function validatePoints(points) {
  if (!Array.isArray(points) || points.length !== 21 || Object.keys(points).length !== 21) reject('Each observed hand requires exactly 21 landmarks.', 'invalid-landmarks');
  for (const point of points) {
    keys(point, ['x', 'y', 'z'], 'Hand landmark');
    if (!finite(point.x) || !finite(point.y) || point.x < 0 || point.x > 1 || point.y < 0 || point.y > 1 || point.z !== null) {
      reject('Hand coordinates must be finite in-frame x/y; depth is explicitly unavailable.', 'invalid-landmarks');
    }
  }
}
function validHand(hand) {
  keys(hand, ['landmarks', 'handedness_score'], 'Hand');
  validatePoints(hand.landmarks);
  if (hand.handedness_score !== null && (!finite(hand.handedness_score) || hand.handedness_score < 0 || hand.handedness_score > 1)) {
    reject('Handedness score must be null or between zero and one.', 'invalid-handedness');
  }
}

/** Strict, round-trip preserving validation. No fields or timestamps are repaired. */
export function validateHandSample(value) {
  if (!plain(value) || value.contract !== HAND_TRAINING_VERSION) reject('Unsupported hand-training sample version.', 'unsupported-version');
  keys(value, ['contract', 'sample_id', 'profile_id', 'label', 'control_id', 'hand', 'source', 'topology', 'coordinates',
    'image_aspect', 'display_mirrored', 'extractor', 'session_ref', 'captured_at', 'frames', 'consent'], 'Hand sample');
  if (!validId(value.sample_id) || !validId(value.profile_id) || !validId(value.control_id) || !validId(value.session_ref)) reject('Invalid sample, profile, control or session identifier.', 'invalid-identifier');
  if (!validText(value.label)) reject('Motion name must contain 1–80 printable characters.', 'invalid-label');
  if (!['left', 'right', 'both'].includes(value.hand) || !['camera', 'simulated'].includes(value.source)) reject('Unsupported hand channel or source.', 'invalid-source');
  if (value.topology !== 'hand21' || value.coordinates !== 'camera_image_normalized') reject('Expected hand21 in unmirrored camera-image coordinates.', 'invalid-topology');
  if (!finite(value.image_aspect) || value.image_aspect < .25 || value.image_aspect > 4 || typeof value.display_mirrored !== 'boolean') reject('Invalid image geometry.', 'invalid-geometry');
  if (value.consent !== true) reject('Explicit recording consent is required.', 'consent-required');
  if (typeof value.captured_at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value.captured_at)
    || !Number.isFinite(Date.parse(value.captured_at))) reject('A UTC capture timestamp is required.', 'invalid-timing');
  extractorValue(value.extractor);
  if (!Array.isArray(value.frames) || value.frames.length < 3 || value.frames.length > HAND_TRAINING_LIMITS.maxFrames
    || Object.keys(value.frames).length !== value.frames.length) reject('Invalid or unbounded frame sequence.', 'invalid-frames');
  let previous = null;
  for (const frame of value.frames) {
    keys(frame, ['t_ms', 'hands'], 'Frame');
    if (!finite(frame.t_ms) || frame.t_ms < 0 || previous === null && frame.t_ms !== 0
      || previous !== null && frame.t_ms <= previous) reject('Frames must begin at zero with strictly increasing observed timestamps.', 'invalid-timing');
    if (previous !== null && frame.t_ms - previous > HAND_TRAINING_LIMITS.maxGapMs) reject('The sequence contains a tracking interruption.', 'tracking-gap');
    if (frame.t_ms > HAND_TRAINING_LIMITS.maxDurationMs) reject('Hand examples are limited to eight seconds.', 'too-long');
    keys(frame.hands, SIDES, 'Hand channels');
    for (const side of SIDES) {
      if (selectedSides(value.hand).includes(side)) validHand(frame.hands[side]);
      else if (frame.hands[side] !== null) reject('Only the explicitly selected hand channels may be retained.', 'unexpected-hand');
    }
    previous = frame.t_ms;
  }
  if (previous < HAND_TRAINING_LIMITS.minDurationMs) reject('Record at least one second of observed hand movement.', 'too-short');
  return clone(value);
}

/**
 * The existing HandTracker delivers mirrored coordinates regardless of display
 * preference. This adapter reverses x exactly once and omits incompatible depth.
 * A handedness category score is retained under its honest name, not visibility.
 */
function trackedHand(value) {
  if (!value || !Array.isArray(value.landmarks) || value.landmarks.length !== 21) return null;
  if (!Array.from({ length: 21 }, (_, index) => value.landmarks[index]).every(point => point && finite(point.x) && finite(point.y)
    && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) return null;
  const score = value.handedness_score ?? value.confidence ?? null;
  if (score !== null && (!finite(score) || score < 0 || score > 1)) return null;
  return { landmarks: value.landmarks.map(point => ({ x: 1 - point.x, y: point.y, z: null })), handedness_score: score };
}

/** Explicit transaction: begin → observe → finish → separately review and save. */
export class HandTrainingRecorder {
  constructor({ clock = nowClock, allowSimulated = false } = {}) {
    this.clock = clock; this.allowSimulated = allowSimulated; this.discard();
  }
  get durationMs() { return this.frames.at(-1)?.t_ms || 0; }
  snapshot() { return { state: this.state, reason: this.reason, frameCount: this.frames.length, durationMs: this.durationMs,
    sampleId: this.header?.sample_id || null, profileId: this.header?.profile_id || null,
    label: this.header?.label || null, hand: this.header?.hand || null, source: this.header?.source || null }; }
  begin({ profileId, label, controlId, hand = 'right', consent, source = 'camera', sessionId, extractor,
    imageAspect, displayMirrored = true, now = this.clock(), sampleId = handTrainingId(), capturedAt = new Date().toISOString() } = {}) {
    if (['recording', 'review'].includes(this.state)) reject('Save or discard the current recording before starting another.', 'capture-busy');
    if (consent !== true) reject('Give recording consent before pressing Record.', 'consent-required');
    if (!validId(profileId) || !validId(controlId) || !validId(sessionId) || !validId(sampleId)) reject('A profile, control, session and sample identifier are required.', 'invalid-identifier');
    if (!validText(label)) reject('Enter a motion name of 1–80 printable characters.', 'invalid-label');
    if (!['left', 'right', 'both'].includes(hand)) reject('Choose the left hand, right hand or both.', 'invalid-hand');
    if (source !== 'camera' && !(source === 'simulated' && this.allowSimulated)) reject('Simulated capture requires an explicitly enabled practice recorder.', 'invalid-source');
    if (!finite(now) || now < 0 || !finite(imageAspect) || imageAspect < .25 || imageAspect > 4 || typeof displayMirrored !== 'boolean') reject('Invalid capture clock or image geometry.', 'invalid-geometry');
    if (typeof capturedAt !== 'string' || !Number.isFinite(Date.parse(capturedAt))) reject('A capture wall-clock timestamp is required.', 'invalid-timing');
    const extractorCopy = extractorValue(extractor);
    this.header = { contract: HAND_TRAINING_VERSION, sample_id: sampleId, profile_id: profileId, label, control_id: controlId,
      hand, source, topology: 'hand21', coordinates: 'camera_image_normalized', image_aspect: imageAspect,
      display_mirrored: displayMirrored, extractor: extractorCopy, session_ref: sessionId,
      captured_at: new Date(capturedAt).toISOString(), consent: true };
    this.frames = []; this.state = 'recording'; this.reason = null; this._packet = null;
    this.startedAt = now; this.firstCaptureAt = this.lastCaptureAt = this.lastObservedAt = null;
    return this.snapshot();
  }
  discard() {
    this.state = 'idle'; this.reason = null; this.frames = []; this.header = null; this._packet = null;
    this.startedAt = this.firstCaptureAt = this.lastCaptureAt = this.lastObservedAt = null;
    return this.snapshot();
  }
  interrupt(reason = 'interrupted') {
    if (this.state === 'recording') {
      this.state = 'invalid'; this.reason = typeof reason === 'string' ? reason : 'interrupted';
      this.frames = []; this._packet = null; this.firstCaptureAt = this.lastCaptureAt = null;
    }
    return this.snapshot();
  }
  observe(frame) {
    if (this.state !== 'recording') return this.snapshot();
    if (!plain(frame) || !finite(frame.timestamp)) return this.interrupt('invalid-frame');
    const time = frame.timestamp;
    // A detector job may have started before the explicit Record click. Ignore
    // that first late arrival; it cannot supply capture time or extend the gap.
    if (time >= 0 && time < this.startedAt && this.lastObservedAt === null && this.firstCaptureAt === null) return this.snapshot();
    if (time < this.startedAt || this.lastObservedAt !== null && time < this.lastObservedAt) return this.interrupt('clock-regressed');
    if (frame.sessionId !== this.header.session_ref || frame.source !== this.header.source) return this.interrupt('capture-session-changed');
    if (frame.profileId !== undefined && frame.profileId !== this.header.profile_id) return this.interrupt('profile-changed');
    if (frame.participantCount > 1 || frame.participant_count > 1 || frame.ownership === 'ambiguous') return this.interrupt('participant-ambiguous');
    if (frame.imageAspect !== this.header.image_aspect || frame.displayMirrored !== this.header.display_mirrored) return this.interrupt('camera-geometry-changed');
    try { if (canonical(extractorValue(frame.extractor)) !== canonical(this.header.extractor)) return this.interrupt('extractor-changed'); }
    catch { return this.interrupt('invalid-extractor'); }
    this.lastObservedAt = time;
    if (time - (this.lastCaptureAt ?? this.startedAt) > HAND_TRAINING_LIMITS.maxGapMs) return this.interrupt('tracking-gap');
    if (this.lastCaptureAt !== null && time === this.lastCaptureAt) return this.snapshot();
    if (time - this.startedAt > HAND_TRAINING_LIMITS.maxDurationMs) return this._autoFinish(time);
    const hands = { left: null, right: null };
    for (const side of selectedSides(this.header.hand)) {
      hands[side] = trackedHand(frame.hands?.[side]);
      if (!hands[side]) return this.tick(time);
    }
    if (this.firstCaptureAt === null) {
      this.firstCaptureAt = time;
      this.header.captured_at = new Date(Date.parse(this.header.captured_at) + time - this.startedAt).toISOString();
    }
    this.frames.push({ t_ms: time - this.firstCaptureAt, hands });
    this.lastCaptureAt = time;
    if (time - this.startedAt >= HAND_TRAINING_LIMITS.maxDurationMs || this.frames.length >= HAND_TRAINING_LIMITS.maxFrames) this._autoFinish(time);
    return this.snapshot();
  }
  tick(time = this.clock()) {
    if (this.state !== 'recording') return this.snapshot();
    if (!finite(time) || time < this.startedAt || this.lastObservedAt !== null && time < this.lastObservedAt) return this.interrupt('clock-regressed');
    if (time - (this.lastCaptureAt ?? this.startedAt) > HAND_TRAINING_LIMITS.maxGapMs) return this.interrupt('tracking-gap');
    if (time - this.startedAt >= HAND_TRAINING_LIMITS.maxDurationMs) this._autoFinish(time);
    return this.snapshot();
  }
  _autoFinish(time) { try { this.finish(time); } catch { /* finish leaves an explicit invalid state. */ } return this.snapshot(); }
  finish(time = this.clock()) {
    if (this.state === 'review') return this.packet();
    if (this.state !== 'recording') reject('There is no valid recording to stop.', 'not-recording');
    if (!finite(time) || time < this.startedAt || this.lastObservedAt !== null && time < this.lastObservedAt) {
      this.interrupt('clock-regressed'); reject('The capture clock changed.', 'clock-regressed');
    }
    if (time - (this.lastCaptureAt ?? this.startedAt) > HAND_TRAINING_LIMITS.maxGapMs) {
      this.interrupt('tracking-gap'); reject('Tracking was interrupted. Record a new example.', 'tracking-gap');
    }
    try { this._packet = validateHandSample({ ...this.header, frames: this.frames }); }
    catch (error) { this.interrupt(error.code || 'invalid-recording'); throw error; }
    this.state = 'review'; this.reason = null; return this.packet();
  }
  packet() {
    if (this.state !== 'review' || !this._packet) reject('Stop a complete recording before reviewing it.', 'not-reviewable');
    return clone(this._packet);
  }
}

// Two independent 32-bit hashes plus input length are deterministic integrity
// markers, not signatures, identity evidence or a cryptographic trust boundary.
function fingerprint(text) {
  let first = 2166136261, second = 2246822519;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = Math.imul(second ^ code, 3266489917);
  }
  return `hand-v1-${(first >>> 0).toString(16).padStart(8, '0')}${(second >>> 0).toString(16).padStart(8, '0')}-${text.length}`;
}
function evidence(value, timing = true) {
  return { hand: value.hand, aspect: value.image_aspect,
    frames: value.frames.map(frame => ({ ...(timing ? { t_ms: frame.t_ms } : {}),
      hands: Object.fromEntries(SIDES.map(side => [side, frame.hands[side]?.landmarks || null])) })) };
}
export function handSampleFingerprint(sample) { return fingerprint(canonical(evidence(validateHandSample(sample)))); }
function geometryFingerprint(sample) { return fingerprint(canonical(evidence(sample, false))); }
export function handTeachingEvidence(input) { return geometryFingerprint(validateHandSample(input)); }
const pointDistance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const shortestAngle = value => Math.atan2(Math.sin(value), Math.cos(value));

/** Derived features are resampled; original observed frames are never altered. */
function sampleFeatures(sample) {
  const sides = selectedSides(sample.hand), origin = {}, history = {};
  const rows = sample.frames.map(frame => {
    const vector = [];
    for (const side of sides) {
      const points = frame.hands[side].landmarks.map(point => ({ x: point.x * sample.image_aspect, y: point.y }));
      const wrist = points[0], palmLength = pointDistance(wrist, points[9]), palmWidth = pointDistance(points[5], points[17]);
      const scale = (palmLength + palmWidth) / 2;
      if (scale < .012 || palmLength < .008 || palmWidth < .008 || palmWidth / palmLength < .2 || palmWidth / palmLength > 4) {
        reject('The hand is too small, collapsed or edge-on to prepare a reliable template.', 'insufficient-geometry');
      }
      const center = [0, 5, 9, 13, 17].reduce((sum, index) => ({ x: sum.x + points[index].x / 5, y: sum.y + points[index].y / 5 }), { x: 0, y: 0 });
      const angle = Math.atan2(points[9].y - wrist.y, points[9].x - wrist.x);
      if (!origin[side]) { origin[side] = { center, scale, angle }; history[side] = { angle, unwrapped: 0 }; }
      else {
        history[side].unwrapped += shortestAngle(angle - history[side].angle);
        history[side].angle = angle;
      }
      const cos = Math.cos(-angle), sin = Math.sin(-angle);
      for (const point of points) {
        const dx = (point.x - wrist.x) / scale, dy = (point.y - wrist.y) / scale;
        vector.push(dx * cos - dy * sin, dx * sin + dy * cos);
      }
      for (const index of [8, 12, 16, 20]) vector.push(pointDistance(points[4], points[index]) / scale);
      vector.push((center.x - origin[side].center.x) / origin[side].scale,
        (center.y - origin[side].center.y) / origin[side].scale,
        history[side].unwrapped, Math.log(scale / origin[side].scale));
    }
    return { t: frame.t_ms, vector };
  });
  const duration = rows.at(-1).t, frames = [];
  let cursor = 0;
  for (let index = 0; index < HAND_TRAINING_DEFAULTS.featureFrames; index += 1) {
    const target = duration * index / (HAND_TRAINING_DEFAULTS.featureFrames - 1);
    while (cursor + 1 < rows.length - 1 && rows[cursor + 1].t < target) cursor += 1;
    const before = rows[cursor], after = rows[Math.min(cursor + 1, rows.length - 1)];
    const weight = after.t === before.t ? 0 : Math.max(0, Math.min(1, (target - before.t) / (after.t - before.t)));
    frames.push(before.vector.map((value, dimension) => value + (after.vector[dimension] - value) * weight));
  }
  return { sides: [...sides], duration_ms: duration, frames };
}
function vectorDistance(a, b) {
  let cost = 0;
  for (let offset = 0; offset < a.length; offset += 50) {
    let shape = 0, gaps = 0;
    for (let index = 0; index < 42; index += 1) shape += (a[offset + index] - b[offset + index]) ** 2;
    for (let index = 42; index < 46; index += 1) gaps += (a[offset + index] - b[offset + index]) ** 2;
    const travel = Math.hypot(a[offset + 46] - b[offset + 46], a[offset + 47] - b[offset + 47]);
    cost += .65 * Math.sqrt(shape / 42) + .35 * Math.sqrt(gaps / 4) + .45 * travel
      + .55 * Math.abs(a[offset + 48] - b[offset + 48]) + .15 * Math.abs(a[offset + 49] - b[offset + 49]);
  }
  return cost / (a.length / 50);
}
function sequenceDistance(first, second) {
  const a = first.frames, b = second.frames, band = 8;
  const costs = Array.from({ length: a.length + 1 }, () => new Float64Array(b.length + 1).fill(Infinity));
  const lengths = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  costs[0][0] = 0;
  for (let i = 1; i <= a.length; i += 1) for (let j = Math.max(1, i - band); j <= Math.min(b.length, i + band); j += 1) {
    let previous = [i - 1, j - 1];
    if (costs[i - 1][j] < costs[previous[0]][previous[1]]) previous = [i - 1, j];
    if (costs[i][j - 1] < costs[previous[0]][previous[1]]) previous = [i, j - 1];
    costs[i][j] = costs[previous[0]][previous[1]] + vectorDistance(a[i - 1], b[j - 1]);
    lengths[i][j] = lengths[previous[0]][previous[1]] + 1;
  }
  const aligned = costs[a.length][b.length] / lengths[a.length][b.length];
  // Endpoint evidence prevents a partial turn/travel from matching its complete
  // template simply by stretching a convenient middle section in time.
  const endpoints = (vectorDistance(a[0], b[0]) + vectorDistance(a.at(-1), b.at(-1))) / 2;
  return aligned * .75 + endpoints * .25;
}

/** Read-only practice measurements use the recognizer's existing feature space. */
export function handPracticeFeatures(sample) { return sampleFeatures(validateHandSample(sample)); }
export function handPracticeDistance(first, second) {
  const hand = first?.sides?.length === 2 ? 'both' : first?.sides?.[0];
  validateFeatures(first, hand); validateFeatures(second, hand);
  return sequenceDistance(first, second);
}
function validateFeatures(value, hand) {
  keys(value, ['sides', 'duration_ms', 'frames'], 'Template features');
  if (canonical(value.sides) !== canonical(selectedSides(hand)) || !finite(value.duration_ms)
    || value.duration_ms < HAND_TRAINING_LIMITS.minDurationMs || value.duration_ms > HAND_TRAINING_LIMITS.maxDurationMs) reject('Invalid template channels or duration.', 'invalid-model');
  if (!Array.isArray(value.frames) || value.frames.length !== HAND_TRAINING_DEFAULTS.featureFrames || Object.keys(value.frames).length !== value.frames.length
    || Array.from(value.frames).some(row => !Array.isArray(row) || row.length !== 50 * selectedSides(hand).length
      || Object.keys(row).length !== row.length || Array.from(row).some(number => !finite(number) || Math.abs(number) > 512))) reject('Invalid bounded template features.', 'invalid-model');
}

export function validateHandRecognizer(value) {
  if (!plain(value) || value.contract !== HAND_RECOGNIZER_VERSION) reject('Unsupported personal recognizer version.', 'unsupported-version');
  keys(value, ['contract', 'model_id', 'profile_id', 'source', 'created_at', 'extractor', 'threshold', 'margin', 'labels', 'training', 'feature_version'], 'Personal recognizer');
  if (!validId(value.model_id) || !validId(value.profile_id) || !['camera', 'simulated'].includes(value.source)
    || typeof value.created_at !== 'string' || !Number.isFinite(Date.parse(value.created_at))
    || value.feature_version !== 'hand-local-shape-path-roll-dtw-v1') reject('Invalid model identity, source or feature version.', 'invalid-model');
  extractorValue(value.extractor);
  if (!finite(value.threshold) || value.threshold < .5 || value.threshold > .99 || !finite(value.margin) || value.margin < 0 || value.margin > .3) reject('Unsupported recognition threshold or margin.', 'invalid-model');
  if (!Array.isArray(value.training) || value.training.length < 1 || value.training.length > HAND_TRAINING_LIMITS.maxExamples
    || Object.keys(value.training).length !== value.training.length) reject('A bounded reviewed training set is required.', 'invalid-model');
  const ids = new Set();
  for (const row of value.training) {
    keys(row, ['sample_id', 'label', 'control_id', 'hand', 'fingerprint', 'geometry_fingerprint', 'features'], 'Training template');
    if (!validId(row.sample_id) || ids.has(row.sample_id) || !validText(row.label) || !validId(row.control_id) || !['left', 'right', 'both'].includes(row.hand)
      || !/^hand-v1-[a-f0-9]{16}-\d+$/.test(row.fingerprint) || !/^hand-v1-[a-f0-9]{16}-\d+$/.test(row.geometry_fingerprint)) reject('Invalid or repeated training template.', 'invalid-model');
    ids.add(row.sample_id); validateFeatures(row.features, row.hand);
  }
  const labels = [...new Set(value.training.map(row => row.label))].sort();
  if (labels.length > 32 || canonical(labels) !== canonical(value.labels)) reject('Model labels do not match the frozen templates.', 'invalid-model');
  return clone(value);
}

/** Snapshot only: preparing never mutates examples, settings or the canvas. */
export function prepareHandRecognizer(samples, { profileId, threshold = HAND_TRAINING_DEFAULTS.threshold, margin = HAND_TRAINING_DEFAULTS.margin } = {}) {
  if (!validId(profileId)) reject('Choose the profile whose examples should be prepared.', 'invalid-profile');
  if (!Array.isArray(samples) || samples.length < 1 || samples.length > HAND_TRAINING_LIMITS.maxExamples) reject('Save at least one reviewed example; three to five per motion are recommended.', 'examples-required');
  const validated = samples.map(validateHandSample), first = validated[0];
  if (validated.some(sample => sample.profile_id !== profileId)) reject('Training examples must belong to the selected profile.', 'profile-mismatch');
  if (validated.some(sample => sample.source !== first.source)) reject('Camera and simulated examples require separate recognizers.', 'source-mismatch');
  if (validated.some(sample => canonical(sample.extractor) !== canonical(first.extractor))) reject('Prepare examples from the same extractor version and adapter.', 'extractor-mismatch');
  const fingerprints = validated.map(handSampleFingerprint);
  if (new Set(fingerprints).size !== fingerprints.length) reject('Repeated copies of one capture are not distinct training examples.', 'duplicate-evidence');
  const model = { contract: HAND_RECOGNIZER_VERSION, model_id: handTrainingId('hand-model'), profile_id: profileId,
    source: first.source, created_at: new Date().toISOString(), extractor: clone(first.extractor), threshold, margin,
    labels: [...new Set(validated.map(sample => sample.label))].sort(), feature_version: 'hand-local-shape-path-roll-dtw-v1',
    training: validated.map(sample => ({ sample_id: sample.sample_id, label: sample.label, control_id: sample.control_id, hand: sample.hand,
      fingerprint: handSampleFingerprint(sample), geometry_fingerprint: geometryFingerprint(sample), features: sampleFeatures(sample) })) };
  return freeze(validateHandRecognizer(model));
}

/** An uncalibrated personal-template similarity result, never an action event. */
export function classifyHandAttempt(modelInput, attemptInput) {
  const model = validateHandRecognizer(modelInput), attempt = validateHandSample(attemptInput);
  if (attempt.profile_id !== model.profile_id) reject('This attempt belongs to a different profile.', 'profile-mismatch');
  if (attempt.source !== model.source) reject('Live camera and simulated evaluations stay separate.', 'source-mismatch');
  if (canonical(attempt.extractor) !== canonical(model.extractor)) reject('The attempt uses a different extractor. Prepare a matching model.', 'extractor-mismatch');
  const exact = handSampleFingerprint(attempt), geometry = geometryFingerprint(attempt);
  if (model.training.some(row => row.sample_id === attempt.sample_id || row.fingerprint === exact || row.geometry_fingerprint === geometry)) {
    reject('This is training evidence. Record a separate fresh evaluation attempt.', 'training-evidence');
  }
  const base = { accepted: false, label: null, similarity: 0, runnerUp: null, reason: 'unknown', source: attempt.source,
    modelId: model.model_id, profileId: attempt.profile_id, hand: attempt.hand, sampleId: attempt.sample_id,
    scoreKind: 'similarity', calibrated: false, threshold: model.threshold, margin: model.margin };
  const candidates = model.training.filter(row => row.hand === attempt.hand);
  if (!candidates.length) return { ...base, reason: 'hand-not-trained' };
  let features;
  try { features = sampleFeatures(attempt); }
  catch (error) { if (error.code === 'insufficient-geometry') return { ...base, reason: error.code }; throw error; }
  const labels = new Map();
  for (const template of candidates) {
    const similarity = Math.exp(-3.2 * sequenceDistance(template.features, features));
    if (!labels.has(template.label) || similarity > labels.get(template.label).similarity) labels.set(template.label, { label: template.label, similarity });
  }
  const ranked = [...labels.values()].sort((a, b) => b.similarity - a.similarity || a.label.localeCompare(b.label));
  const best = ranked[0], runnerUp = ranked[1] || null;
  const enough = best.similarity >= model.threshold;
  const distinct = !runnerUp || best.similarity - runnerUp.similarity >= model.margin;
  return { ...base, accepted: enough && distinct, label: enough && distinct ? best.label : null,
    predictedLabel: best.label, similarity: best.similarity, runnerUp,
    reason: !enough ? 'below-threshold' : !distinct ? 'ambiguous' : 'matched' };
}

// Deterministic practice geometry. It never opens a sensor or dispatches events.
const DEMO_OPEN = [
  [0, .42], [-.15, .30], [-.30, .22], [-.40, .12], [-.46, .02],
  [-.18, .02], [-.18, -.16], [-.18, -.30], [-.18, -.42],
  [-.05, 0], [-.05, -.19], [-.05, -.32], [-.05, -.44],
  [.09, .025], [.11, -.15], [.12, -.27], [.13, -.38],
  [.22, .08], [.25, -.07], [.27, -.17], [.29, -.25],
];
const DEMO_CURL = { 6: [-.18, -.12], 7: [-.14, .02], 8: [-.16, .15], 10: [-.05, -.14], 11: [-.01, .01], 12: [-.03, .16],
  14: [.11, -.11], 15: [.14, .04], 16: [.11, .18], 18: [.25, -.04], 19: [.28, .10], 20: [.24, .22] };
export function makeHandTrainingDemo({ profileId = 'profile-demo', label = 'Pinch', controlId = 'pinch', hand = 'right', kind = 'pinch', variant = 0 } = {}) {
  const supported = ['pinch', 'open', 'fist', 'grip', 'swipe-left', 'swipe-right', 'rotate-cw', 'rotate-ccw', 'wave'];
  if (!supported.includes(kind)) reject('Unsupported simulated hand motion.', 'invalid-demo');
  if (!finite(variant) || variant < 0 || variant > 1000) reject('Invalid demo variation.', 'invalid-demo');
  if (!['left', 'right', 'both'].includes(hand)) reject('Choose a valid demo hand channel.', 'invalid-hand');
  const aspect = 4 / 3, duration = 1600 + variant % 5 * 40, scale = .29 * (1 + .006 * Math.sin(variant));
  const frames = Array.from({ length: 41 }, (_, index) => {
    const progress = index / 40, eased = progress * progress * (3 - 2 * progress);
    const hands = { left: null, right: null };
    for (const side of selectedSides(hand)) {
      const palmMirror = side === 'right' ? -1 : 1;
      const travelAmount = hand === 'both' ? .20 : .28;
      const travel = kind === 'swipe-left' ? -travelAmount * eased : kind === 'swipe-right' ? travelAmount * eased : 0;
      const angle = (kind === 'rotate-cw' ? 50 : kind === 'rotate-ccw' ? -50 : 0) * eased * Math.PI / 180;
      const cos = Math.cos(angle), sin = Math.sin(angle);
      const anchorX = (hand === 'both' ? side === 'left' ? .38 : .62 : .5) + travel + .002 * Math.sin(variant);
      const anchorY = .65 + .002 * Math.cos(variant);
      const curl = kind === 'fist' ? 1 : kind === 'wave' ? (1 - Math.cos(progress * Math.PI * 4)) / 2 : 0;
      const pose = DEMO_OPEN.map((point, joint) => {
        const folded = DEMO_CURL[joint];
        return folded ? [point[0] + (folded[0] - point[0]) * curl, point[1] + (folded[1] - point[1]) * curl] : [...point];
      });
      if (['pinch', 'grip', 'swipe-left', 'swipe-right', 'rotate-cw', 'rotate-ccw'].includes(kind)) {
        const amount = ['pinch', 'grip'].includes(kind) ? Math.sin(progress * Math.PI) ** 2 : 1;
        const target = [-.24, -.13];
        for (const joint of kind === 'grip' ? [4, 8, 12] : [4, 8]) {
          pose[joint] = pose[joint].map((coordinate, axis) => coordinate + (target[axis] - coordinate) * amount);
        }
      }
      const landmarks = pose.map((point, joint) => {
        const noise = variant === 0 ? 0 : Math.sin(index * .53 + joint * .71 + variant) * .00035;
        const dx = (point[0] - DEMO_OPEN[0][0]) * scale * palmMirror;
        const dy = (point[1] - DEMO_OPEN[0][1]) * scale;
        // Generate in display space, then store the same canonical unmirror used
        // for camera samples. Thus the kind's CW/CCW names match a mirrored view.
        return { x: 1 - (anchorX + (dx * cos - dy * sin) / aspect + noise),
          y: anchorY + dx * sin + dy * cos + noise, z: null };
      });
      hands[side] = { landmarks, handedness_score: 1 };
    }
    return { t_ms: duration * progress, hands };
  });
  return validateHandSample({ contract: HAND_TRAINING_VERSION, sample_id: handTrainingId('demo-hand'), profile_id: profileId,
    label, control_id: controlId, hand, source: 'simulated', topology: 'hand21', coordinates: 'camera_image_normalized',
    image_aspect: aspect, display_mirrored: true,
    extractor: { name: 'pinch-hand-practice', version: '1.0.0', model: 'synthetic-hand21', adapter: 'pinch-hand-demo-v1' },
    session_ref: handTrainingId('demo-session'), captured_at: new Date().toISOString(), frames, consent: true });
}
