import { HandTracker } from './hand-tracker-v1.19.0.js';
import { BodyTracker } from './body-tracker-v1.19.0.js';
import { normalizeBodyPose } from './body-pose-v1.19.0.js';
import { calibrationOptions, normalizeCalibration } from './calibration-v1.19.0.js';

/** Read the same browser camera/pinch preferences as Canvas, without changing them. */
export function loadCatchPreferences(host = globalThis) {
  let preferences = {};
  try {
    const value = JSON.parse(host.localStorage?.getItem('pinch-canvas-settings-v1') || '{}');
    if (value && typeof value === 'object' && !Array.isArray(value)) preferences = value;
  } catch { /* Blocked storage or malformed old preferences use shared defaults. */ }
  const options = calibrationOptions(normalizeCalibration(preferences.calibration, preferences.sensitivity));
  return {
    cameraId: typeof preferences.cameraId === 'string' && preferences.cameraId.length < 1024 ? preferences.cameraId : '',
    tracker: { ...options.tracker, lowLightAssist: preferences.lowLightAssist === true },
    motion: { closeRatio: options.gesture.pinchThreshold, releaseRatio: options.gesture.releaseThreshold },
  };
}

/** A camera owner for Catch Lab. Body inference borrows the hand camera stream. */
export class CatchCameraSession {
  constructor({ video, onHands = () => {}, onStatus = () => {}, now = () => performance.now(),
    HandTrackerClass = HandTracker, BodyTrackerClass = BodyTracker, normalizePose = normalizeBodyPose,
    trackerOptions = {} } = {}) {
    if (!video) throw new Error('Catch Lab needs a video element.');
    Object.assign(this, { video, onHands, onStatus, now, HandTrackerClass, BodyTrackerClass, normalizePose });
    this.trackerOptions = { smoothingMs: trackerOptions.smoothingMs, lowLightAssist: trackerOptions.lowLightAssist === true };
    this.generation = 0; this.state = 'stopped'; this.pose = null;
    this.hand = null; this.body = null; this.starting = null; this.disposed = false;
  }
  get running() { return this.state === 'ready' || this.state === 'paused'; }
  status(detail) { this.onStatus({ state: this.state, ...detail }); }
  start(deviceId) {
    if (this.disposed) return Promise.resolve(false);
    if (this.starting) return this.starting;
    this.stop({ silent: true });
    const generation = this.generation;
    const current = () => !this.disposed && generation === this.generation;
    this.state = 'loading'; this.status({ message: 'Starting your camera and loading hand tracking…' });
    const hand = this.hand = new this.HandTrackerClass({ ...this.trackerOptions, video: this.video,
      onStatus: detail => {
        if (!current() || this.state === 'stopped') return;
        if (detail.state === 'error') { this.state = 'error'; this.body?.stop({ silent: true }); this.pose = null; }
        this.status({ channel: 'hands', ...detail });
      },
      onFrame: (hands, meta = {}) => {
        if (!current() || this.state !== 'ready') return;
        const receivedAt = this.now(), diagnostic = hand.diagnostics?.(receivedAt);
        const interruptionReason = !Number.isFinite(meta.timestamp)
          ? diagnostic?.cameraAgeMs > 700 ? 'video-stall'
            : diagnostic?.pendingAgeMs > 700 ? 'inference-stall' : 'inference-interruption'
          : meta.stale ? 'stale-result' : null;
        this.onHands(hands, this.pose, { ...meta, receivedAt, sessionId: generation,
          cameraRate: diagnostic?.cameraRate, handRate: diagnostic?.handRate, interruptionReason });
        // Hand work always goes first. No second camera or independent body loop.
        if (Number.isFinite(meta.timestamp) && !meta.stale) this.body?.requestFrame();
      },
    });
    const body = this.body = new this.BodyTrackerClass({ video: this.video, intervalMs: 125,
      onFrame: (result, meta = {}) => {
        if (current() && this.state === 'ready') this.pose = this.normalizePose(result, { ...meta, source: 'camera' });
      },
      onStatus: detail => {
        if (!current() || !this.running) return;
        if (detail.state === 'error') this.pose = null;
        this.status({ ...detail, channel: 'body', state: this.state, bodyState: detail.state });
      },
    });
    const task = (async () => {
      try {
        await hand.start(deviceId);
        if (!current()) { hand.stop({ silent: true }); body.stop({ silent: true }); return false; }
        this.state = 'ready'; this.status({ message: 'Camera ready. Open your pinch, then aim at the ball.' });
        // Body support is optional; a failed model must not disable hand-only play.
        this.startBody(generation);
        return true;
      } catch (error) {
        if (!current()) return false;
        hand.stop({ silent: true }); body.stop({ silent: true }); this.pose = null; this.state = 'error';
        this.status({ message: error?.message || 'The camera could not start.', error: true });
        return false;
      } finally { if (current()) this.starting = null; }
    })();
    this.starting = task;
    return task;
  }
  async startBody(generation = this.generation) {
    if (!this.body || !this.running) return false;
    const body = this.body;
    try {
      await body.start();
      if (generation !== this.generation || this.disposed || !this.running) { body.stop({ silent: true }); return false; }
      if (this.state === 'paused') body.pauseProcessing();
      return true;
    } catch (error) {
      if (generation !== this.generation || this.disposed) return false;
      this.pose = null;
      this.status({ channel: 'body', bodyState: 'error', message: 'Arm and shoulder tracking is unavailable. Hand-only play is ready.', detail: error?.message });
      return false;
    }
  }

  diagnostics() { return this.hand?.diagnostics?.(this.now()) ?? null; }
  pause(reason = 'Paused') {
    if (this.state === 'loading') { this.stop(); return; }
    if (!this.running) return;
    this.state = 'paused'; this.pose = null;
    this.hand?.pauseProcessing(); this.body?.pauseProcessing();
    this.status({ message: reason });
  }
  resume() {
    if (this.state !== 'paused') return false;
    this.pose = null; this.state = 'ready'; this.hand?.resumeProcessing(); this.body?.resumeProcessing();
    this.status({ message: 'Camera ready. Open your pinch to resume.' }); return true;
  }
  stop({ silent = false } = {}) {
    this.generation += 1; this.state = 'stopped'; this.pose = null; this.starting = null;
    this.body?.stop({ silent: true }); this.hand?.stop({ silent: true });
    this.body = null; this.hand = null;
    if (!silent) this.status({ message: 'Camera stopped.' });
  }
  dispose() { this.stop({ silent: true }); this.disposed = true; }
}
