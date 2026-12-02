import { BodyTracker } from './body-tracker.js?v=1.19.0';
import { BodyMirrorView } from './body-view.js?v=1.19.0';
import { normalizeBodyPose, createMirrorTransform, mapMirrorPoint, createDemoBodyPose,
  createBodyObservation, isBodyPoseFresh } from './body-pose.js?v=1.19.0';

export const BODY_VIEW_DEFAULTS = Object.freeze({ enabled: false, video: true, fit: 'cover', opacity: 35, visibility: 55 });
export const BODY_CONTROL_RECOVERY = Object.freeze({ samples: 3, durationMs: 300 });
const emptyHands = () => ({ left: null, right: null });
const inViewport = point => point && Number.isFinite(point.x) && Number.isFinite(point.y)
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const bounded = (value, fallback, min, max) => Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback;
let sequence = 0;

export function normalizeBodySettings(input = {}) {
  if (!input || typeof input !== 'object') input = {};
  return { enabled: typeof input.enabled === 'boolean' ? input.enabled : false,
    video: typeof input.video === 'boolean' ? input.video : true,
    fit: input.fit === 'contain' ? 'contain' : 'cover',
    opacity: bounded(input.opacity, 35, 20, 100), visibility: bounded(input.visibility, 55, 35, 90) };
}

/** Owns the optional mirror session, never the camera, training, or navigation. */
export class BodySession {
  constructor({ video, canvas, statusElement, onStatus = () => {}, onFrame = () => {},
    onMappingChange = () => {}, onBlockedChange = () => {}, onControlsChange = () => {}, navigationPoint = null,
    Tracker = BodyTracker, View = BodyMirrorView, clock = () => performance.now() } = {}) {
    this.video = video; this.clock = clock; this.onStatus = onStatus; this.onFrame = onFrame;
    this.onMappingChange = onMappingChange; this.onBlockedChange = onBlockedChange;
    this.onControlsChange = onControlsChange;
    this.navigationPoint = typeof navigationPoint === 'function' ? navigationPoint : null;
    this.view = new View({ canvas, video, statusElement });
    this.options = normalizeBodySettings(); this.mode = 'idle'; this.ready = false; this.paused = false;
    this.pausedError = null;
    this.width = 1; this.height = 1; this.pose = null; this.rawPose = null; this.rawMeta = null;
    this.hands = emptyHands(); this.handTimestamp = null; this.transform = null;
    this.status = { state: 'disabled' }; this.blocked = false; this.upperOnly = false;
    this._controlEvidenceValid = false; this._lastControlEvidence = null; this._lastControlsKey = null;
    this._handResumeAfter = -Infinity;
    this._resetRecovery();
    this.sessionId = `pinch-body-${++sequence}`; this.frameId = 0; this.lastEmission = -Infinity;
    this.lastDemoPose = -Infinity; this.lastPaint = -Infinity; this.disposed = false;
    this.tracker = new Tracker({ video,
      onStatus: status => {
        if (!this.active || this.mode !== 'camera') return;
        this.status = status.state === 'stopped' ? { state: 'waiting-camera' } : { ...status };
        if (['error', 'paused', 'loading', 'waiting-camera'].includes(this.status.state)) {
          this._controlEvidenceValid = false; this._resetRecovery();
        }
        this._publishControls();
        this.view.updateStatus({ ...this.status, pose: this.pose, controls: this.getControlState() }); this.onStatus(this.status);
      },
      onFrame: (result, meta) => {
        if (!this.active || this.mode !== 'camera' || this.paused) return;
        if (meta?.stale) {
          this._controlEvidenceValid = false; this._resetRecovery(); this._publishControls(); return;
        }
        this.rawPose = result; this.rawMeta = { ...meta, sessionId: this.sessionId };
        this.pose = normalizeBodyPose(result, { ...this.rawMeta, minVisibility: this.options.visibility / 100 });
        this._controlEvidenceValid = true;
        this.status = { state: 'ready' }; this._updateBlocked(this.clock(), meta);
      },
    });
  }

  get active() { return !this.disposed && this.options.enabled && ['camera', 'demo'].includes(this.mode); }

  configure(options = {}) {
    const previous = this.options;
    this.options = normalizeBodySettings({ ...previous, ...options });
    if (previous.enabled !== this.options.enabled || previous.fit !== this.options.fit) {
      this.hands = emptyHands(); this.handTimestamp = null;
      this.onMappingChange('mirror-changed');
    }
    if (this.rawPose && previous.visibility !== this.options.visibility) {
      this.pose = normalizeBodyPose(this.rawPose, { ...this.rawMeta, minVisibility: this.options.visibility / 100 });
    }
    this._sync(); this._map(); this._updateBlocked(this.clock()); return { ...this.options };
  }

  setMode(mode, { ready = false } = {}) {
    if (this.mode !== mode) {
      this.tracker.stop(); this.mode = mode; this.paused = false; this.pausedError = null;
      this.pose = this.rawPose = this.rawMeta = null; this.hands = emptyHands(); this.handTimestamp = null;
      this._controlEvidenceValid = false; this._lastControlEvidence = null; this._resetRecovery();
      this.sessionId = `pinch-body-${++sequence}`; this.frameId = 0;
      this.lastEmission = this.lastDemoPose = -Infinity;
      this._setBlocked(false);
      this._handResumeAfter = -Infinity;
    }
    this.ready = ready; this._sync(); this._map();
  }

  setReady(ready = true) { this.ready = !!ready; this._sync(); this._map(); }

  resize(width, height) {
    if (!(width > 0 && height > 0)) return;
    this.width = width; this.height = height; this._map();
  }

  _map() {
    const width = this.mode === 'demo' ? this.width : this.video.videoWidth || this.width;
    const height = this.mode === 'demo' ? this.height : this.video.videoHeight || this.height;
    if (this.mode === 'camera' && this.pose && (this.pose.width !== width || this.pose.height !== height)) {
      this.pose = this.rawPose = this.rawMeta = null;
      this._controlEvidenceValid = false; this._resetRecovery();
    }
    const next = createMirrorTransform({ imageWidth: width, imageHeight: height,
      width: this.width, height: this.height, fit: this.options.fit });
    if (this.active && this.transform && next
      && ['x', 'y', 'width', 'height', 'viewportWidth', 'viewportHeight'].some(key => next[key] !== this.transform[key])) {
      this.hands = emptyHands(); this.handTimestamp = null; this.onMappingChange('mirror-resized');
    }
    this.transform = next;
  }

  _sync() {
    this.view.setVisible(this.active);
    if (!this.active) {
      this._controlEvidenceValid = false; this._resetRecovery();
      this.tracker.stop(); this.pose = this.rawPose = this.rawMeta = null; this._setBlocked(false);
      this.pausedError = null;
      this.status = { state: this.options.enabled ? 'waiting-camera' : 'disabled' };
      this._publishControls();
      this.view.updateStatus({ ...this.status, controls: this.getControlState() }); this.onStatus(this.status); return;
    }
    if (this.mode === 'demo') {
      this.tracker.stop(); this.status = { state: 'ready' }; this.onStatus(this.status); return;
    }
    if (!this.ready) { this.status = { state: 'loading', message: 'Waiting for the shared camera…' }; return; }
    // start() is idempotent; a body-model failure is isolated from hand input.
    if (this.status.state !== 'error') this.tracker.start().catch(() => {});
    if (this.paused) this.tracker.pauseProcessing();
  }

  retry() {
    this.tracker.stop(); this.pose = this.rawPose = this.rawMeta = null;
    this._controlEvidenceValid = false; this._resetRecovery();
    this.status = { state: 'loading' }; this._sync();
    this._publishControls();
  }

  pause() {
    if (this.paused) return;
    this.pausedError = this.status.state === 'error' ? { ...this.status } : null;
    this.paused = true; this.tracker.pauseProcessing();
    this.hands = emptyHands(); this.handTimestamp = null;
    this.pose = this.rawPose = this.rawMeta = null;
    this._controlEvidenceValid = false; this._resetRecovery();
    this.status = { state: 'paused' }; this._publishControls();
    this.view.updateStatus({ ...this.status, controls: this.getControlState(), source: this.mode === 'demo' ? 'simulated' : 'camera' });
  }

  resume() {
    this.paused = false; this.hands = emptyHands(); this.handTimestamp = null; this.pose = null;
    this._controlEvidenceValid = false; this._resetRecovery();
    this.lastDemoPose = -Infinity;
    if (this.active && this.mode === 'camera' && this.ready) this.tracker.resumeProcessing();
    if (this.pausedError) this.status = this.pausedError;
    else if (this.status.state !== 'error') {
      // A shared camera can be ready while the body model is still loading.
      // Conversely, model initialization may have finished while hidden.
      const running = (this.tracker.isRunning ?? this.tracker.running) === true;
      this.status = !this.active ? { state: this.options.enabled ? 'waiting-camera' : 'disabled' }
        : this.mode === 'demo' || this.ready && running ? { state: 'ready' }
        : { state: 'loading', message: this.ready
          ? 'Loading body tracking on your device…' : 'Waiting for the shared camera…' };
    }
    this.pausedError = null;
    this._publishControls();
    this.onStatus(this.status);
  }

  acceptHands(hands, meta = {}) {
    this._map();
    if (this.disposed || this.paused || !['camera', 'demo'].includes(this.mode)) return emptyHands();
    const now = this.clock();
    this.handTimestamp = Number.isFinite(meta.timestamp) ? meta.timestamp : now;
    this.hands = meta.stale || now < this.handTimestamp || now - this.handTimestamp > 500
      || this.handTimestamp <= this._handResumeAfter ? emptyHands()
      : { left: hands?.left || null, right: hands?.right || null };
    if (this.active && this.mode === 'camera' && this.ready) this.tracker.requestFrame();
    if (this.active) {
      this._updateBlocked(now);
      if (this.blocked) return emptyHands();
    }
    if (!this.active && !(this.mode === 'camera' && this.navigationPoint)) return this.hands;
    return Object.fromEntries(['left', 'right'].map(side => {
      const hand = this.hands[side], point = this.mapPoint(hand);
      // Only interaction x/y use the host's optional navigation map. Body view,
      // source hands and raw landmarks retain their original camera coordinates.
      return [side, hand && inViewport(point) ? { ...hand, x: point.x, y: point.y } : null];
    }));
  }

  mapPoint(point) {
    if (this.mode === 'camera' && this.navigationPoint) {
      if (!inViewport(point) || point.tracked === false) return null;
      try {
        const mapped = this.navigationPoint(point);
        return inViewport(mapped) ? { x: mapped.x, y: mapped.y } : null;
      } catch { return null; }
    }
    return this.active ? mapMirrorPoint(point, this.transform) : point;
  }

  setGestureHands(hands = {}, grips = {}) {
    for (const side of ['left', 'right']) if (this.hands[side]) {
      // Contact state is display metadata; raw camera points remain unchanged.
      const grip = grips[side];
      this.hands[side] = { ...this.hands[side], pinched: hands[side]?.known === true ? hands[side].pinched : undefined,
        grip: grip ? { known: grip.known === true, closed: grip.closed, fingers: grip.fingers,
          settling: grip.settling === true, transitioning: grip.transitioning === true, progress: grip.progress } : null };
    }
  }

  _setBlocked(blocked) {
    if (this.blocked === blocked) return;
    this.blocked = blocked;
    // Never revive the hands observed while ownership was unclear. An in-flight
    // pre-recovery hand frame is not a fresh post-recovery gesture observation.
    this.hands = emptyHands(); this.handTimestamp = null;
    if (!blocked) this._handResumeAfter = this.clock();
    this.onBlockedChange(blocked);
  }

  _resetRecovery() { this._recovery = { samples: 0, since: null, lastTimestamp: null }; }

  _controlPoseFresh(now) {
    return this._controlEvidenceValid && !this.paused && this.status.state !== 'error'
      && isBodyPoseFresh(this.pose, now, { sessionId: this.sessionId });
  }

  getControlState(now = this.clock()) {
    const fresh = this.active && this._controlPoseFresh(now);
    const bodyCount = fresh ? this.pose.bodyCount : 0;
    const visibleBodyCount = fresh ? this.pose.visibleBodyCount : 0;
    const recovering = this.blocked && visibleBodyCount === 1 && this._recovery.samples > 0;
    return { blocked: this.blocked, recovering,
      state: recovering ? 'recovering' : this.blocked ? 'blocked' : 'available',
      reason: !this.blocked ? null : visibleBodyCount > 1 ? 'multiple-visible-bodies'
        : recovering ? 'single-body-recovery' : 'body-evidence-unavailable',
      bodyCount, visibleBodyCount, recoverySamples: this._recovery.samples,
      requiredSamples: BODY_CONTROL_RECOVERY.samples,
      recoveryMs: this._recovery.samples > 0 ? Math.max(0, this._recovery.lastTimestamp - this._recovery.since) : 0,
      requiredMs: BODY_CONTROL_RECOVERY.durationMs };
  }

  _publishControls(now = this.clock()) {
    const controls = this.getControlState(now), key = JSON.stringify(controls);
    if (key === this._lastControlsKey) return;
    this._lastControlsKey = key; this.onControlsChange(controls);
  }

  _updateBlocked(now, observation = null) {
    if (!this.active) {
      this._resetRecovery(); this._setBlocked(false); this._publishControls(now); return;
    }
    if (!this._controlPoseFresh(now)) {
      if (observation) this._controlEvidenceValid = false;
      this._resetRecovery(); this._publishControls(now); return;
    }
    let distinct = false;
    if (observation) {
      const current = { timestamp: this.pose.timestamp, frameId: this.pose.frameId,
        sessionId: observation.sessionId || this.sessionId };
      const previous = this._lastControlEvidence;
      distinct = !previous || current.timestamp > previous.timestamp
        && (current.sessionId !== previous.sessionId || current.frameId === null || previous.frameId === null || current.frameId !== previous.frameId);
      if (previous && current.timestamp < previous.timestamp) {
        this._controlEvidenceValid = false; this._resetRecovery(); this._publishControls(now); return;
      }
      if (distinct) {
        if (previous && current.timestamp - previous.timestamp > 500) this._resetRecovery();
        this._lastControlEvidence = current;
      }
    }
    const supported = this.pose.visibleBodyCount;
    if (supported > 1) {
      this._resetRecovery(); this._setBlocked(true);
    } else if (this.blocked && supported === 1) {
      // Only distinct detector observations advance recovery. Animation ticks,
      // hand updates, elapsed time, and visibility re-normalization cannot.
      if (distinct) {
        if (this._recovery.since === null) this._recovery.since = this.pose.timestamp;
        this._recovery.samples += 1; this._recovery.lastTimestamp = this.pose.timestamp;
        if (this._recovery.samples >= BODY_CONTROL_RECOVERY.samples
          && this._recovery.lastTimestamp - this._recovery.since >= BODY_CONTROL_RECOVERY.durationMs) {
          this._resetRecovery(); this._setBlocked(false);
        }
      }
    } else this._resetRecovery();
    this._publishControls(now);
  }

  tick(now = this.clock()) {
    if (!this.active || this.paused) return;
    this._map();
    const currentHands = this.handTimestamp !== null && now >= this.handTimestamp && now - this.handTimestamp <= 500 ? this.hands : emptyHands();
    if (this.mode === 'demo' && now - this.lastDemoPose >= 80) {
      this.pose = createDemoBodyPose({ hands: currentHands, width: this.width, height: this.height,
        upperOnly: this.upperOnly, timestamp: now, sessionId: this.sessionId, frameId: ++this.frameId });
      this._controlEvidenceValid = true;
      this.lastDemoPose = now;
    }
    const pose = isBodyPoseFresh(this.pose, now, { sessionId: this.sessionId }) ? this.pose : null;
    this._updateBlocked(now);
    if (now - this.lastPaint >= 30) {
      this.view.render({ pose, hands: currentHands, transform: this.transform,
        videoVisible: this.options.video, opacity: this.options.opacity,
        source: this.mode === 'demo' ? 'simulated' : 'camera', now, status: this.status, controls: this.getControlState(now) });
      this.lastPaint = now;
    }
    if (now - this.lastEmission >= 120) {
      const frame = createBodyObservation({ pose, hands: currentHands, handTimestamp: this.handTimestamp,
        handSessionId: this.sessionId, timestamp: now, sessionId: this.sessionId, frameId: ++this.frameId,
        source: this.mode === 'demo' ? 'simulated' : 'camera', transform: this.transform });
      frame.extractors = { body: this.mode === 'demo' ? 'simulated-pose33' : this.rawMeta?.extractor || 'mediapipe-pose-lite',
        hands: this.mode === 'demo' ? 'simulated-hand-input' : 'pinch-hand-adapter-v1.11.0' };
      frame.controlsBlocked = this.blocked;
      this.onFrame(frame); this.lastEmission = now;
    }
  }

  dispose() { this.disposed = true; this.tracker.stop(); this.view.dispose(); this.hands = emptyHands(); this.pose = null; }
}
