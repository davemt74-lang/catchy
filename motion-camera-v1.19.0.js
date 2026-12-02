import { HandTracker } from './hand-tracker-v1.19.0.js';
import { BodyTracker } from './body-tracker-v1.19.0.js';

export const MOTION_EXTRACTOR = Object.freeze({ name: 'mediapipe-pose-landmarker',
  version: '0.10.22-rc.20250304', model: 'pose_landmarker_lite-float16-1', adapter: 'pinch-motion-mediapipe-v1' });
export const MOTION_MAX_GAP_MS = 600;
const EMPTY_HANDS = () => ({ left: null, right: null });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const probability = (value, fallback = 0) => finite(value) ? Math.max(0, Math.min(1, value)) : fallback;
const clockNow = () => globalThis.performance?.now?.() || 0;
let fallbackId = 0;
const newId = prefix => `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${++fallbackId}`}`;
const abortError = () => new DOMException('Camera start was cancelled.', 'AbortError');
const copyPoint = point => point && finite(point.x) && finite(point.y)
  ? { x: point.x, y: point.y, z: finite(point.z) ? point.z : null,
    visibility: probability(point.visibility), presence: probability(point.presence, 1) } : null;
const visible = point => point && point.visibility >= .55 && point.presence >= .55
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const distance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

function ownershipGeometry(points, aspect) {
  if (![11, 12, 23, 24].every(index => visible(points[index]))) return null;
  const center = [11, 12, 23, 24].reduce((value, index) => ({ x: value.x + points[index].x / 4, y: value.y + points[index].y / 4 }), { x: 0, y: 0 });
  const scale = Math.max(distance(points[11], points[12], aspect), distance(points[11], points[23], aspect), distance(points[12], points[24], aspect));
  return scale >= .035 ? { center, scale } : null;
}

/**
 * Existing canvas hand slots preserve control continuity. They are not used as
 * anatomical labels here. Match observed hand wrists to the fixed left/right
 * Pose33 wrists, reject distant/tied matches, and never fabricate a hand.
 * Proximity is a single-person association heuristic, not identity evidence.
 */
export function anatomicalHandChannels(hands, bodyPoints, { timestamp, now = timestamp, aspect = 1, maxAgeMs = 600 } = {}) {
  const channels = EMPTY_HANDS();
  if (!finite(timestamp) || !finite(now) || now < timestamp || now - timestamp > maxAgeMs
    || !Array.isArray(bodyPoints) || bodyPoints.length !== 33) return { channels, unassigned: 0 };
  const geometry = ownershipGeometry(bodyPoints, aspect);
  if (!geometry) return { channels, unassigned: Object.values(hands || {}).filter(Boolean).length };
  const candidates = Object.values(hands || {}).filter(hand => hand && hand.confidence >= .55
    && Array.isArray(hand.landmarks) && hand.landmarks.length === 21
    && hand.landmarks.every(point => point && finite(point.x) && finite(point.y)))
    .map(hand => ({ confidence: probability(hand.confidence), landmarks: hand.landmarks.map(point => ({ x: 1 - point.x, y: point.y, z: null, visibility: null, presence: null })) }));
  const maximum = Math.max(.04, Math.min(.22, geometry.scale * .65));
  const ambiguity = Math.max(.008, geometry.scale * .07);
  const choices = [];
  for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index], distances = {};
    for (const [side, wrist] of [['left', 15], ['right', 16]]) {
      distances[side] = visible(bodyPoints[wrist]) ? distance(candidate.landmarks[0], bodyPoints[wrist], aspect) : Infinity;
    }
    if (Math.abs(distances.left - distances.right) <= ambiguity) continue;
    for (const side of ['left', 'right']) if (distances[side] <= maximum) choices.push({ index, side, distance: distances[side] });
  }
  choices.sort((a, b) => a.distance - b.distance);
  const assigned = new Set();
  for (const choice of choices) {
    if (assigned.has(choice.index) || channels[choice.side]) continue;
    const competitor = choices.find(other => other.side === choice.side && other.index !== choice.index && Math.abs(other.distance - choice.distance) <= ambiguity);
    if (competitor) continue;
    assigned.add(choice.index);
    channels[choice.side] = { timestamp_ms: timestamp, ...candidates[choice.index] };
  }
  return { channels, unassigned: candidates.length - assigned.size };
}

/**
 * Owns one HandTracker camera, borrows that video for body inference, and emits
 * canonical unmirrored captures. Construction does not request any sensor.
 * The host calls tick from its render loop; each body detector has one in-flight
 * frame and no queued images. No camera image/video is retained by this class.
 */
export class MotionCamera {
  constructor({ video, onFrame = () => {}, onInterruption = () => {}, onStatus = () => {},
    HandTrackerClass = HandTracker, BodyTrackerClass = BodyTracker, clock = clockNow,
    document = globalThis.document, window = globalThis.window } = {}) {
    if (!video) throw new Error('MotionCamera needs a video element.');
    this.video = video; this.clock = clock; this.onFrame = onFrame;
    this.onInterruption = onInterruption; this.onStatus = onStatus;
    this.document = document; this.window = window;
    this.keepCameraOnBlur = true; this.displayMirrored = true;
    this.running = false; this.active = true; this.disposed = false;
    this.generation = 0; this.starting = null; this.sessionId = null; this.participantRef = null;
    this.latest = null; this.rawHands = EMPTY_HANDS(); this.handTimestamp = null;
    this.lastPoseTimestamp = null; this.lastOwnedTimestamp = null; this.lastGeometry = null;
    this.pendingGeometry = null; this.pendingSince = null; this.lastAcceptedKey = null;
    this.gapReported = false; this.bodyStatus = { state: 'idle' }; this.handStatus = { state: 'idle' };
    this._status = { state: 'idle', message: 'Camera off. Start when ready.', ownership: 'lost', participantCount: 0 };
    this.handTracker = new HandTrackerClass({ video, smoothingMs: 0,
      onFrame: (hands, meta = {}) => this._acceptHands(hands, meta),
      onStatus: status => this._handStatus(status) });
    this.bodyTracker = new BodyTrackerClass({ video, intervalMs: 30, profile: 'training',
      onFrame: (result, meta = {}) => this._acceptBody(result, meta),
      onStatus: status => this._bodyStatus(status) });
    this._visibility = () => this.setActive(!this.document.hidden && this.document.hasFocus?.() !== false, this.document.hidden ? 'page-hidden' : 'focus-loss');
    this._blur = () => this.setActive(false, 'focus-loss');
    this._focus = () => this.setActive(!this.document?.hidden, 'focus-return');
    this._pagehide = () => this.stop('page-leave');
    document?.addEventListener?.('visibilitychange', this._visibility);
    window?.addEventListener?.('blur', this._blur);
    window?.addEventListener?.('focus', this._focus);
    window?.addEventListener?.('pagehide', this._pagehide);
  }

  get diagnostics() { return this.snapshot(); }
  get isRunning() { return this.running; }
  get isStarting() { return !!this.starting; }
  get frame() { return this.latest; }

  extractor() {
    const delegate = this.handTracker.delegate;
    const hands = delegate === 'WASM CPU'
      ? { name: 'tensorflow-hand-pose-detection', version: '2.0.1+tfjs4.22.0', model: 'hands-lite', adapter: 'pinch-hand-tfjs-normalization-v1' }
      : ['GPU', 'CPU'].includes(delegate)
        ? { name: 'mediapipe-hand-landmarker', version: MOTION_EXTRACTOR.version, model: 'hand_landmarker-float16-1', adapter: 'pinch-hand-landmarker-v1' } : null;
    return { ...MOTION_EXTRACTOR, ...(hands ? { hands } : {}) };
  }

  snapshot(now = this.clock()) {
    const frame = this.latest, body = frame?.body;
    const fresh = body && now >= body.timestamp_ms && now - body.timestamp_ms <= MOTION_MAX_GAP_MS;
    return { ...this._status, source: 'camera', participantRef: this.participantRef,
      sessionId: this.sessionId, bodyVisible: fresh ? body.landmarks.filter(visible).length : 0,
      handStates: Object.fromEntries(['left', 'right'].map(side => {
        const hand = frame?.hands?.[side];
        return [side, fresh && hand && now >= hand.timestamp_ms && now - hand.timestamp_ms <= MOTION_MAX_GAP_MS ? 'tracked' : 'not observed'];
      })),
      unknownHands: this.unknownHands || 0, handAssociation: 'pose-wrist-proximity',
      poseTimestamp: this.lastPoseTimestamp, poseAgeMs: this.lastPoseTimestamp === null ? null : Math.max(0, now - this.lastPoseTimestamp),
      mode: this.bodyTracker.processingMode, tracker: this.extractor(),
      handTracker: this.handStatus.mode || null, cameraActive: !!this.handTracker.stream,
      targetPoseHz: 30, displayMirrored: this.displayMirrored };
  }

  _publish(state, message, extra = {}) {
    this._status = { ...this._status, state, message, ...extra };
    this.onStatus(this.snapshot());
  }

  configure({ keepCameraOnBlur, displayMirrored } = {}) {
    if (typeof keepCameraOnBlur === 'boolean') this.keepCameraOnBlur = keepCameraOnBlur;
    if (typeof displayMirrored === 'boolean') this.displayMirrored = displayMirrored;
    return { keepCameraOnBlur: this.keepCameraOnBlur, displayMirrored: this.displayMirrored };
  }

  start(deviceId) {
    if (this.disposed) return Promise.reject(new Error('Motion camera has been disposed.'));
    if (this.starting) return this.starting;
    if (this.running) return Promise.resolve(this);
    const generation = ++this.generation;
    this.sessionId = newId('capture'); this._clearOwnership();
    this.active = !this.document?.hidden && this.document?.hasFocus?.() !== false;
    this._publish('loading', 'Starting the shared camera and local trackers…', { ownership: 'acquiring' });
    const start = Promise.resolve().then(() => {
      if (generation !== this.generation) throw abortError();
      return this.handTracker.start(deviceId);
    }).then(() => {
      if (generation !== this.generation) throw abortError();
      const pendingBody = this.bodyTracker.start();
      if (!this.active) { this.handTracker.pauseProcessing(); this.bodyTracker.pauseProcessing(); }
      return pendingBody;
    }).then(() => {
      if (generation !== this.generation) throw abortError();
      this.running = true;
      if (!this.active) {
        this.handTracker.pauseProcessing(); this.bodyTracker.pauseProcessing();
        this._publish('paused', 'Tracking paused while this page is away.');
      } else this._publish('ready', 'Show one person with shoulders, hands, hips and feet in view.', { ownership: 'acquiring' });
      return this;
    }).catch(error => {
      if (generation !== this.generation || error?.name === 'AbortError') throw abortError();
      this.stop('camera-error');
      this._publish('error', error?.message || 'Camera tracking could not start.');
      throw error;
    }).finally(() => { if (this.starting === start) this.starting = null; });
    this.starting = start;
    return start;
  }

  _clearOwnership() {
    this.participantRef = null; this.latest = null; this.rawHands = EMPTY_HANDS(); this.handTimestamp = null;
    this.lastPoseTimestamp = this.lastOwnedTimestamp = null; this.lastGeometry = null;
    this.pendingGeometry = this.pendingSince = null; this.lastAcceptedKey = null;
    this.gapReported = false; this.unknownHands = 0;
  }

  _interrupt(reason, { clearPose = true } = {}) {
    const previous = this.participantRef;
    this.participantRef = null; this.lastOwnedTimestamp = null; this.lastGeometry = null;
    this.pendingGeometry = this.pendingSince = null;
    this.rawHands = EMPTY_HANDS(); this.handTimestamp = null;
    if (clearPose) this.latest = null;
    this.onInterruption({ reason, timestamp_ms: this.clock(), participant_ref: previous, session_id: this.sessionId });
  }

  stop(reason = 'camera-stop') {
    ++this.generation; this.running = false;
    // Keep a cancelled permission/start promise as a barrier until it settles.
    // A quick restart must not issue a second getUserMedia request while the
    // browser may still grant the first one. Late grants are closed by HandTracker.
    this._interrupt(reason);
    // HandTracker owns all camera tracks and stops them synchronously, even
    // if body-model shutdown fails. Late permission grants are fenced there.
    try { this.bodyTracker.stop({ silent: true }); }
    finally { this.handTracker.stop({ silent: true }); }
    this._clearOwnership(); this.sessionId = null;
    this._publish('stopped', 'Camera off.', { ownership: 'lost', participantCount: 0 });
  }

  setActive(active, reason = active ? 'focus-return' : 'focus-loss') {
    active = !!active;
    if (this.active === active) return;
    this.active = active;
    if (!active) {
      this._interrupt(reason);
      if (!this.keepCameraOnBlur && (this.running || this.starting)) { this.stop(reason); return; }
      this.handTracker.pauseProcessing(); this.bodyTracker.pauseProcessing();
      if (this.running || this.starting) this._publish('paused', 'Capture interrupted. Return and start a new recording.', { ownership: 'lost' });
    } else if (this.running) {
      this.handTracker.resumeProcessing(); this.bodyTracker.resumeProcessing();
      this.lastPoseTimestamp = null; this.lastAcceptedKey = null; this.gapReported = false;
      this._publish('ready', 'Tracking resumed. A new complete motion is required.', { ownership: 'acquiring' });
    }
  }

  _handStatus(status) {
    this.handStatus = { ...status };
    if (status.state === 'error' && (this.running || this.starting)) {
      this.stop('camera-error'); this._publish('error', status.message || 'Hand tracking stopped.');
    }
  }

  _bodyStatus(status) {
    this.bodyStatus = { ...status };
    if (status.state === 'error' && (this.running || this.starting)) {
      this.stop('body-error'); this._publish('error', status.message || 'Body tracking stopped.');
    }
  }

  _acceptHands(hands, meta) {
    const now = this.clock();
    if (!this.active || !(this.running || this.starting) || meta.stale || !finite(meta.timestamp)
      || meta.timestamp > now || now - meta.timestamp > MOTION_MAX_GAP_MS) return;
    this.rawHands = { left: hands?.left || null, right: hands?.right || null }; this.handTimestamp = meta.timestamp;
  }

  _acceptBody(result, meta) {
    const now = this.clock(), timestamp = meta.timestamp;
    if (!this.running || !this.active || meta.stale || !finite(timestamp) || timestamp > now
      || now - timestamp > MOTION_MAX_GAP_MS) return;
    if (meta.sessionId && this.bodyTracker.sessionId && meta.sessionId !== this.bodyTracker.sessionId) return;
    const key = `${meta.sessionId || ''}:${meta.frameId ?? timestamp}`;
    if (key === this.lastAcceptedKey || this.lastPoseTimestamp !== null && timestamp <= this.lastPoseTimestamp) return;
    const width = meta.width || this.video.videoWidth, height = meta.height || this.video.videoHeight;
    if (!(width > 0 && height > 0)) return;
    const aspect = width / height;
    if (this.latest && Math.abs(aspect - this.latest.image_aspect) > 1e-6) this._interrupt('camera-dimensions-changed');
    const candidates = (Array.isArray(result?.landmarks) ? result.landmarks : [])
      .filter(points => Array.isArray(points) && points.length === 33 && points.filter(point => point && finite(point.x) && finite(point.y)).length >= 6)
      .map(points => points.map(copyPoint));
    const count = candidates.length;
    this.lastAcceptedKey = key; this.lastPoseTimestamp = timestamp;
    if (count > 1) {
      if (this._status.ownership !== 'ambiguous') this._interrupt('ambiguous-participants');
      this._publish('ready', 'More than one person is visible. Capture is interrupted.', { ownership: 'ambiguous', participantCount: count });
      this._emit(timestamp, aspect, null, EMPTY_HANDS(), count);
      return;
    }
    const points = candidates[0] || null, geometry = points ? ownershipGeometry(points, aspect) : null;
    if (!geometry) {
      this._publish('ready', count ? 'Torso visibility is too low. Keep shoulders and hips in view.' : 'No person is currently tracked.', { ownership: this.participantRef ? 'tracking' : 'lost', participantCount: count });
      this._emit(timestamp, aspect, points, EMPTY_HANDS(), count);
      this.tick(now); return;
    }
    if (this.lastOwnedTimestamp !== null && timestamp - this.lastOwnedTimestamp > MOTION_MAX_GAP_MS) this._interrupt('tracking-gap');
    if (this.lastGeometry) {
      const ratio = geometry.scale / this.lastGeometry.scale;
      if (distance(geometry.center, this.lastGeometry.center, aspect) > Math.max(.14, this.lastGeometry.scale * .8) || ratio > 1.75 || ratio < .57) {
        this._interrupt('participant-discontinuity');
        this._publish('ready', 'Participant position changed abruptly. Start a new recording.', { ownership: 'acquiring', participantCount: 1 });
      }
    }
    if (!this.participantRef) {
      if (!this.pendingGeometry || distance(geometry.center, this.pendingGeometry.center, aspect) > .08) {
        this.pendingGeometry = geometry; this.pendingSince = timestamp;
      }
      if (timestamp - this.pendingSince >= 120) this.participantRef = newId('track');
    }
    this.lastGeometry = geometry; this.lastOwnedTimestamp = timestamp; this.gapReported = false;
    const association = this.participantRef ? anatomicalHandChannels(this.rawHands, points,
      { timestamp: this.handTimestamp, now, aspect }) : { channels: EMPTY_HANDS(), unassigned: 0 };
    this.unknownHands = association.unassigned;
    this._publish('ready', this.participantRef ? 'One participant tracked. This reference is temporary, not a verified identity.' : 'Acquiring one stable participant…',
      { ownership: this.participantRef ? 'tracking' : 'acquiring', participantCount: 1 });
    this._emit(timestamp, aspect, points, association.channels, 1);
  }

  _emit(timestamp, aspect, points, hands, count) {
    const frame = { schema: 'pinch.motion.capture-frame.v1', timestamp_ms: this.clock(),
      source: 'camera', session_id: this.sessionId, participant_ref: this.participantRef,
      participant_count: count, image_aspect: aspect, display_mirrored: this.displayMirrored,
      extractor: this.extractor(), body: points ? { timestamp_ms: timestamp, landmarks: points } : null,
      hands };
    this.latest = frame; this.onFrame(frame, this.snapshot());
  }

  tick(now = this.clock()) {
    if (!this.running || !this.active) return;
    const last = this.lastOwnedTimestamp;
    if (last !== null && now - last > MOTION_MAX_GAP_MS && !this.gapReported) {
      this.gapReported = true; this._interrupt('tracking-gap');
      this._publish('ready', 'Tracking was lost for over 600 ms. Start a fresh recording.', { ownership: 'lost' });
    }
    this.bodyTracker.requestFrame();
  }

  dispose() {
    if (this.disposed) return;
    this.stop('disposed'); this.disposed = true;
    this.document?.removeEventListener?.('visibilitychange', this._visibility);
    this.window?.removeEventListener?.('blur', this._blur);
    this.window?.removeEventListener?.('focus', this._focus);
    this.window?.removeEventListener?.('pagehide', this._pagehide);
  }
}

const percentile95 = values => values.length ? [...values].sort((a, b) => a - b)[Math.max(0, Math.ceil(values.length * .95) - 1)] : null;

/** Measures unique live pose results painted by the caller, never simulated/replay frames. */
export class MotionPerformanceProbe {
  constructor({ clock = clockNow } = {}) { this.clock = clock; this.active = false; this.result = null; this.startedAt = null; }
  begin(metadata = {}) {
    this.metadata = { device: String(metadata.device || 'Not specified'), browser: String(metadata.browser || globalThis.navigator?.userAgent || 'Unknown'),
      tracker: { ...MOTION_EXTRACTOR }, method: 'Unique live pose timestamps; callback-to-canvas paint completion minus capture timestamp. 60 seconds, one-second bins.' };
    this.startedAt = this.clock(); this.updates = []; this.keys = new Set(); this.interruptions = [];
    this.active = true; this.result = null; return this.report();
  }
  record(paint) {
    if (!this.active || paint?.source !== 'camera' || !paint.uniquePose || !finite(paint.timestamp)
      || !finite(paint.overlayAt) || paint.overlayAt < this.startedAt || paint.timestamp < this.startedAt
      || paint.overlayAt > this.startedAt + 60000 || paint.overlayAt < paint.timestamp) return false;
    const key = `${paint.sessionId || ''}:${paint.timestamp}`;
    if (this.keys.has(key)) return false;
    this.keys.add(key); this.updates.push({ capture: paint.timestamp, paint: paint.overlayAt, latency: paint.overlayAt - paint.timestamp }); return true;
  }
  interrupt(reason) { if (this.active) this.interruptions.push(String(reason).slice(0, 160)); }
  report(now = this.clock()) {
    if (this.result) return { ...this.result };
    if (this.startedAt === null) return { status: 'pending', complete: false, elapsed_ms: 0, unique_pose_updates: 0, average_pose_hz: 0, p95_frame_to_overlay_ms: null, minimum_one_second_pose_updates: null, one_second_pose_updates: [], interruptions: [] };
    const elapsed = Math.max(0, Math.min(60000, now - this.startedAt));
    const bins = Array(60).fill(0);
    for (const update of this.updates || []) {
      const bin = Math.min(59, Math.floor((update.paint - this.startedAt) / 1000));
      if (bin >= 0) bins[bin] += 1;
    }
    const complete = elapsed >= 60000;
    const p95 = percentile95((this.updates || []).map(update => update.latency));
    const report = { ...this.metadata, elapsed_ms: elapsed, complete, unique_pose_updates: this.updates?.length || 0,
      average_pose_hz: elapsed > 0 ? (this.updates?.length || 0) / (elapsed / 1000) : 0,
      minimum_one_second_pose_updates: complete ? Math.min(...bins) : null,
      p95_frame_to_overlay_ms: p95, one_second_pose_updates: bins, interruptions: [...(this.interruptions || [])],
      status: complete ? bins.every(count => count >= 15) && p95 !== null && p95 <= 200 && !this.interruptions.length ? 'pass' : 'fail' : 'pending',
      limitation: 'Measures submission-to-canvas paint completion, not sensor exposure-to-display latency or verified limb accuracy.' };
    if (complete) { this.result = report; this.active = false; }
    return report;
  }
  finish(now = this.clock()) { return this.report(now); }
}
