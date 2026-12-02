import { HandTracker } from './hand-tracker-v1.19.0.js';

const empty = () => ({ left: null, right: null });
let sequence = 0;
const sessionId = () => `hand-session-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${++sequence}`}`;
const cancelled = () => new DOMException('Camera start cancelled.', 'AbortError');

/** Hand-only adapter. Profiles are explicitly chosen by the user, never inferred. */
export class PersonalHandCamera {
  constructor({ video, onFrame = () => {}, onStatus = () => {}, onInterruption = () => {},
    Tracker = HandTracker, clock = () => performance.now(), document = globalThis.document,
    window = globalThis.window } = {}) {
    this.video = video; this.onFrame = onFrame; this.onStatus = onStatus;
    this.onInterruption = onInterruption; this.clock = clock; this.document = document; this.window = window;
    this.running = false; this.starting = null; this.generation = 0; this.sessionId = null;
    this.mirrored = true; this.keepCamera = true; this.latest = null; this.disposed = false;
    this.active = !document?.hidden && document?.hasFocus?.() !== false;
    this.status = { state: 'idle', message: 'Camera off. Start when you are ready.' };
    this.tracker = new Tracker({ video, smoothingMs: 0,
      onFrame: (hands, meta) => this.accept(hands, meta),
      onStatus: status => {
        if (status.state === 'error') { this.running = false; this.latest = null; this.onInterruption('camera-error'); }
        this.status = status; this.onStatus(this.snapshot());
      } });
    this.visibility = () => this.setActive(!document.hidden && document.hasFocus?.() !== false, document.hidden ? 'page-hidden' : 'focus-loss');
    this.blur = () => this.setActive(false, 'focus-loss');
    this.focus = () => this.setActive(!document?.hidden, 'focus-return');
    this.leave = () => this.stop('page-leave');
    document?.addEventListener?.('visibilitychange', this.visibility);
    window?.addEventListener?.('blur', this.blur); window?.addEventListener?.('focus', this.focus);
    window?.addEventListener?.('pagehide', this.leave);
  }
  extractor() {
    return this.tracker.delegate === 'WASM CPU'
      ? { name: 'tensorflow-hand-pose-detection', version: '2.0.1+tfjs4.22.0', model: 'hands-lite', adapter: 'pinch-personal-hand-v1' }
      : { name: 'mediapipe-hand-landmarker', version: '0.10.22-rc.20250304', model: 'hand_landmarker-float16-1', adapter: 'pinch-personal-hand-v1' };
  }
  snapshot() { return { ...this.status, running: this.running, starting: !!this.starting, active: this.active,
    sessionId: this.sessionId, mirrored: this.mirrored, keepCamera: this.keepCamera, extractor: this.extractor() }; }
  configure({ mirrored, keepCamera, lowLightAssist } = {}) {
    if (typeof mirrored === 'boolean' && mirrored !== this.mirrored) {
      this.onInterruption('display-mirror-changed'); this.mirrored = mirrored;
      this.latest = null; this.sessionId = sessionId();
    }
    if (typeof keepCamera === 'boolean') this.keepCamera = keepCamera;
    if (typeof lowLightAssist === 'boolean') this.tracker.configure({ lowLightAssist });
  }
  start(deviceId) {
    if (this.disposed) return Promise.reject(new Error('Camera view has closed.'));
    if (this.starting) return this.starting;
    if (this.running) return Promise.resolve(this);
    const generation = ++this.generation;
    this.sessionId = sessionId(); this.latest = null;
    this.active = !this.document?.hidden && this.document?.hasFocus?.() !== false;
    const pending = Promise.resolve().then(() => {
      if (generation !== this.generation) throw cancelled();
      return this.tracker.start(deviceId);
    }).then(() => {
      if (generation !== this.generation) throw cancelled();
      this.running = true;
      if (!this.active) {
        this.tracker.pauseProcessing();
        if (!this.keepCamera) this.stop('focus-loss');
      }
      this.onStatus(this.snapshot()); return this;
    }).catch(error => {
      if (generation !== this.generation || error?.name === 'AbortError') throw cancelled();
      this.running = false; this.latest = null; this.tracker.stop({ silent: true });
      this.status = { state: 'error', message: error.message || 'Camera could not start.' };
      this.onStatus(this.snapshot()); throw error;
    }).finally(() => { if (this.starting === pending) { this.starting = null; this.onStatus(this.snapshot()); } });
    this.starting = pending; this.onStatus(this.snapshot()); return pending;
  }
  accept(hands, meta = {}) {
    if (!this.running || !this.active || !this.sessionId) return;
    const now = this.clock(), timestamp = meta.timestamp;
    if (!Number.isFinite(timestamp) || timestamp > now || now - timestamp > 600 || meta.stale) {
      this.latest = null; this.onInterruption('stale-tracking'); return;
    }
    if (this.latest && timestamp <= this.latest.timestamp) return;
    const imageAspect = (meta.width || this.video.videoWidth) / (meta.height || this.video.videoHeight);
    if (!Number.isFinite(imageAspect) || imageAspect < .25 || imageAspect > 4) return;
    this.latest = { timestamp, sessionId: this.sessionId, source: 'camera', hands: hands || empty(),
      imageAspect, displayMirrored: this.mirrored, extractor: this.extractor() };
    this.onFrame(this.latest, { ...meta, receivedAt: now });
  }
  setActive(active, reason) {
    if (this.active === active) return;
    this.active = active; this.latest = null;
    if (!active) {
      this.onInterruption(reason); this.tracker.pauseProcessing();
      if (!this.keepCamera) this.stop(reason);
    } else {
      this.sessionId = sessionId();
      if (this.running || this.starting) this.tracker.resumeProcessing();
    }
    this.onStatus(this.snapshot());
  }
  stop(reason = 'camera-stop') {
    ++this.generation; this.running = false; this.latest = null;
    this.onInterruption(reason); this.tracker.stop({ silent: true });
    this.status = { state: 'idle', message: 'Camera off.' }; this.onStatus(this.snapshot());
    // Keep a pending permission promise as a barrier until it settles.
  }
  dispose() {
    this.stop('page-leave'); this.disposed = true;
    this.document?.removeEventListener?.('visibilitychange', this.visibility);
    this.window?.removeEventListener?.('blur', this.blur); this.window?.removeEventListener?.('focus', this.focus);
    this.window?.removeEventListener?.('pagehide', this.leave);
  }
}
