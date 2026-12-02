const emptyPose = () => ({ landmarks: [], worldLandmarks: [] });
const cancelled = () => new DOMException('Body tracking start was cancelled.', 'AbortError');
let nextSession = 0;
const diagnosticHistory = () => ({ times: [], resultCount: 0, frameId: null,
  timestamp: null, receivedAt: null, inferenceMs: null, rejected: false });
function observedRate(times, now) {
  const recent = times.filter(time => now >= time && now - time <= 2000);
  if (!times.length || times.length === 1 && recent.length) return null;
  if (recent.length < 2) return 0;
  const elapsed = now - recent[0];
  return elapsed > 0 ? Math.round((recent.length - 1) * 10000 / elapsed) / 10 : null;
}

function releaseRenderer(renderer) {
  if (!renderer || renderer.released) return;
  renderer.released = true;
  try { renderer.context?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Already released. */ }
  renderer.canvas.width = renderer.canvas.height = 0;
}

function mainRenderer() {
  if (typeof document === 'undefined') throw new Error('Body tracking needs a page graphics context.');
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 480;
  const context = canvas.getContext('webgl2');
  if (!context) {
    canvas.width = canvas.height = 0;
    throw new Error('Graphics support for body tracking is unavailable. Your hand controls remain available.');
  }
  return { canvas, context, released: false };
}

/**
 * Body inference borrows a playing video owned by HandTracker (or a later host).
 * It never acquires, plays, pauses, replaces, or stops the host's camera stream.
 * Call requestFrame after hand work: no frame queue or automatic camera loop.
 */
export class BodyTracker {
  constructor({ video, onFrame = () => {}, onStatus = () => {}, intervalMs = 120, profile = 'canvas' } = {}) {
    if (!video) throw new Error('BodyTracker requires a borrowed video element.');
    this.video = video;
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.worker = null;
    this.detector = null;
    this._renderer = null;
    this._fallback = false;
    this._fallbackReason = null;
    this._mainFrameTask = null;
    this.running = false;
    this.delegate = null;
    this.sessionId = null;
    this._generation = 0;
    this._epoch = 0;
    this._paused = false;
    this._starting = null;
    this._initAbort = null;
    this._initWatchdog = null;
    this._resumeInitWatchdog = null;
    this._frameWatchdog = null;
    this._pending = null;
    this._lastSubmitted = -Infinity;
    this._lastVideoTime = -1;
    this._frameId = 0;
    this._errors = 0;
    this._source = null;
    this._diagnosticHistory = diagnosticHistory();
    this.intervalMs = 120;
    // The optional training page requests a faster cadence. The canvas keeps
    // its original hand-first budget unless a host explicitly opts in.
    this.profile = profile === 'training' ? 'training' : 'canvas';
    this.configure({ intervalMs });
  }

  get isRunning() { return this.running; }
  get isProcessingPaused() { return this._paused; }
  get busy() { return !!this._pending; }
  get processingMode() { return this._fallback ? 'main' : 'worker'; }
  get processingIntervalMs() {
    return Math.max(this.profile === 'training' ? 30 : this._fallback ? 200 : 125, this.intervalMs);
  }

  /** A read-only metadata snapshot; polling never samples or advances inference. */
  diagnostics(now = performance.now()) {
    const history = this._diagnosticHistory;
    const observationAgeMs = Number.isFinite(history.timestamp) && Number.isFinite(now)
      ? Math.max(0, now - history.timestamp) : null;
    return {
      running: this.running, paused: this._paused, sessionId: this.sessionId, epoch: this._epoch,
      mode: this.worker ? 'worker' : this.detector ? 'main' : null,
      delegate: this.delegate,
      rate: observedRate(history.times, now), resultCount: history.resultCount,
      timestamp: history.timestamp, receivedAt: history.receivedAt, observationAgeMs,
      inferenceMs: history.inferenceMs,
      stale: history.rejected || observationAgeMs !== null && observationAgeMs > 700,
      modelAsset: this.delegate ? 'vendor/pose_landmarker_lite.task' : null,
      modelVersion: this.delegate ? '1' : null,
      runtimeVersion: this.delegate ? '0.10.22-rc.20250304' : null,
    };
  }

  configure({ intervalMs } = {}) {
    if (typeof intervalMs === 'number' && Number.isFinite(intervalMs)) {
      this.intervalMs = Math.max(this.profile === 'training' ? 30 : 60, Math.min(1000, Math.round(intervalMs)));
    }
    return { intervalMs: this.intervalMs };
  }

  start() {
    if (this.running) return Promise.resolve(this);
    if (this._starting) return this._starting;
    this.stop({ silent: true });
    const generation = this._generation;
    this.sessionId = `body-${++nextSession}-${Math.round(performance.now())}`;
    this._source = this.video.srcObject;
    this.onStatus({ state: 'loading', message: 'Loading body tracking on your device…', sessionId: this.sessionId });
    const start = this._initializeWorker(generation).catch(async error => {
      if (generation !== this._generation || error?.name === 'AbortError') throw cancelled();
      this.worker?.terminate(); this.worker = null;
      this._fallbackReason = error?.message || 'Background initialization unavailable';
      this.onStatus({ state: 'loading', message: this.profile === 'training'
        ? 'Loading compatible body tracking. Measured performance depends on this device…'
        : 'Loading compatible body tracking at up to 5 frames per second…',
        sessionId: this.sessionId, mode: 'main', fallbackReason: this._fallbackReason });
      try { await this._initializeMainThread(generation); }
      catch (fallbackError) {
        if (generation !== this._generation || fallbackError?.name === 'AbortError') throw cancelled();
        throw new Error(`${fallbackError?.message || 'Compatible body tracking could not load.'} Background tracker: ${this._fallbackReason}`);
      }
    }).then(() => {
      if (generation !== this._generation) throw cancelled();
      this.running = true;
      this.onStatus({
        state: this._paused ? 'paused' : 'ready',
        message: this._paused ? 'Body tracking paused while this tab is away.' : 'Body tracking ready. Step into the camera view.',
        sessionId: this.sessionId, delegate: this.delegate, mode: this.processingMode,
        intervalMs: this.processingIntervalMs, fallbackReason: this._fallbackReason,
      });
      return this;
    }).catch(error => {
      if (generation !== this._generation || error?.name === 'AbortError') throw cancelled();
      this.stop({ silent: true });
      this.onStatus({ state: 'error', message: error?.message || 'Body tracking could not start.', error });
      throw error;
    }).finally(() => {
      if (this._starting === start) this._starting = null;
    });
    this._starting = start;
    return start;
  }

  _initializeWorker(generation) {
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') {
      return Promise.reject(new Error('Background body tracking is unavailable in this browser. Your hand controls remain available.'));
    }
    return new Promise((resolve, reject) => {
      let worker;
      try { worker = new Worker(new URL('./body-worker.js?v=1.19.0', import.meta.url)); }
      catch (error) { reject(error); return; }
      this.worker = worker;
      let settled = false;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(this._initWatchdog);
        this._initWatchdog = null;
        this._initAbort = null;
        this._resumeInitWatchdog = null;
        if (error) reject(error); else resolve();
      };
      const armTimeout = () => {
        clearTimeout(this._initWatchdog);
        const epoch = this._epoch;
        this._initWatchdog = this._paused ? null : setTimeout(() => {
          if (generation === this._generation && epoch === this._epoch && !this._paused) {
            finish(new Error('Body tracking took too long to load. Toggle Mirror view to retry.'));
          }
        }, 30000);
      };
      this._initAbort = () => finish(cancelled());
      this._resumeInitWatchdog = armTimeout;
      armTimeout();
      worker.onmessage = event => {
        if (generation !== this._generation || this.worker !== worker) return;
        const message = event.data || {};
        if (message.type === 'ready') {
          this.delegate = message.delegate;
          finish();
          return;
        }
        if (message.type === 'result') {
          const frame = this._pending;
          if (!this._matches(frame, message)) return;
          this._acceptFrame(message.result, frame, message.inferenceMs);
          return;
        }
        if (message.type === 'error') {
          if (!settled) finish(new Error(message.message || 'Body tracking could not load.'));
          else if (this._matches(this._pending, message)) this._frameError(message.message, this._pending);
        }
      };
      worker.onerror = event => {
        event.preventDefault?.();
        if (generation !== this._generation || this.worker !== worker) return;
        if (!settled) finish(new Error(event.message || 'The body tracker could not load.'));
        else this._fail('Body tracking was interrupted. Toggle Mirror view to retry.');
      };
      try { worker.postMessage({ type: 'init' }); } catch (error) { finish(error); }
    });
  }

  _loadVision() { return import('./vendor/vision_bundle.mjs'); }

  _initializeMainThread(generation) {
    return new Promise((resolve, reject) => {
      let settled = false, renderer = null, detector = null;
      const current = () => !settled && generation === this._generation;
      const finish = error => {
        if (settled) return;
        settled = true;
        clearTimeout(this._initWatchdog); this._initWatchdog = null;
        this._initAbort = this._resumeInitWatchdog = null;
        if (error) reject(error); else resolve();
      };
      const armTimeout = () => {
        clearTimeout(this._initWatchdog);
        const epoch = this._epoch;
        this._initWatchdog = this._paused ? null : setTimeout(() => {
          if (current() && epoch === this._epoch && !this._paused) finish(new Error('Compatible body tracking took too long to load. Toggle Mirror view to retry.'));
        }, 30000);
      };
      this._initAbort = () => finish(cancelled());
      this._resumeInitWatchdog = armTimeout; armTimeout();
      const ensureCurrent = () => { if (!current()) throw cancelled(); };
      const initialize = async () => {
        try {
          renderer = mainRenderer(); this._renderer = renderer;
          const { FilesetResolver, PoseLandmarker } = await this._loadVision(); ensureCurrent();
          const base = new URL('./vendor/', import.meta.url);
          const vision = await FilesetResolver.forVisionTasks(new URL('wasm', base).href); ensureCurrent();
          const options = {
            runningMode: 'VIDEO', numPoses: 2, outputSegmentationMasks: false,
            minPoseDetectionConfidence: .6, minPosePresenceConfidence: .6, minTrackingConfidence: .6,
            baseOptions: { modelAssetPath: new URL('pose_landmarker_lite.task', base).href },
          };
          const load = async delegate => {
            ensureCurrent();
            detector = await PoseLandmarker.createFromOptions(vision, {
              ...options, canvas: renderer.canvas, baseOptions: { ...options.baseOptions, delegate },
            });
            ensureCurrent();
            const blank = document.createElement('canvas'); blank.width = blank.height = 64;
            try {
              const context = blank.getContext('2d');
              if (!context) throw new Error('Body tracking could not prepare a camera image.');
              context.fillStyle = 'white'; context.fillRect(0, 0, 64, 64);
              detector.detectForVideo(blank, 0);
            } finally { blank.width = blank.height = 0; }
            ensureCurrent(); this.delegate = delegate;
          };
          try { await load('GPU'); }
          catch (error) {
            try { detector?.close(); } catch { /* Release the renderer too. */ }
            detector = null; releaseRenderer(renderer);
            ensureCurrent();
            renderer = mainRenderer(); this._renderer = renderer;
            await load('CPU');
          }
          ensureCurrent(); this.detector = detector; this._fallback = true; finish();
        } catch (error) {
          try { detector?.close(); } catch { /* Clean up even after cancellation. */ }
          releaseRenderer(renderer);
          if (this._renderer === renderer) this._renderer = null;
          finish(error);
        }
      };
      initialize();
    });
  }

  _matches(frame, message) {
    return !!frame && frame.phase === 'worker' && message.frameId === frame.frameId
      && message.timestamp === frame.timestamp && message.epoch === frame.epoch;
  }

  _metadata(frame, receivedAt = performance.now()) {
    return {
      source: 'camera', extractor: 'mediapipe-pose-lite-float16-v1',
      sessionId: frame.sessionId, frameId: frame.frameId,
      timestamp: frame.timestamp, receivedAt, videoTime: frame.videoTime,
      width: frame.width, height: frame.height, epoch: frame.epoch,
      coordinates: 'image_xy', delegate: this.delegate, mode: this.processingMode,
    };
  }

  requestFrame() {
    if (!this.running || this._paused || (!this.worker && !this.detector) || this._pending) return false;
    const video = this.video;
    const now = performance.now();
    if (video.readyState < 2 || video.paused || !Number.isFinite(video.currentTime)
      || !Number.isFinite(video.videoWidth) || !Number.isFinite(video.videoHeight)
      || video.videoWidth <= 0 || video.videoHeight <= 0
      || video.currentTime === this._lastVideoTime || now - this._lastSubmitted < this.processingIntervalMs) return false;
    if (video.srcObject !== this._source) {
      this._fail('The camera source changed. Toggle Mirror view to restart body tracking.');
      return false;
    }
    const frame = {
      generation: this._generation, epoch: this._epoch, sessionId: this.sessionId,
      frameId: ++this._frameId, timestamp: now, videoTime: video.currentTime,
      width: video.videoWidth, height: video.videoHeight, source: video.srcObject, phase: this._fallback ? 'main-queued' : 'bitmap',
    };
    this._lastVideoTime = video.currentTime;
    this._lastSubmitted = now;
    this._pending = frame;
    this._armFrameWatchdog(frame);
    if (this._fallback) {
      // Yield so the current hand result can update controls before body work.
      this._mainFrameTask = setTimeout(() => this._runMainFrame(frame), 0);
      return true;
    }
    Promise.resolve().then(() => this._canProcess(frame) ? createImageBitmap(video) : null).then(bitmap => {
      if (!bitmap) { this._finishFrame(frame); return; }
      if (!this._canProcess(frame) || !this.worker || video.srcObject !== frame.source
        || bitmap.width !== frame.width || bitmap.height !== frame.height) {
        bitmap.close(); this._finishFrame(frame); return;
      }
      try {
        frame.phase = 'worker';
        this.worker.postMessage({ type: 'frame', bitmap, frameId: frame.frameId, timestamp: frame.timestamp, epoch: frame.epoch }, [bitmap]);
      } catch (error) {
        bitmap.close(); this._frameError(error?.message, frame);
      }
    }).catch(error => this._frameError(error?.message, frame));
    return true;
  }

  _runMainFrame(frame) {
    if (!this._canProcess(frame) || !this.detector) { this._finishFrame(frame); return; }
    this._mainFrameTask = null;
    const video = this.video;
    if (video.readyState < 2 || video.paused || video.srcObject !== frame.source
      || video.videoWidth !== frame.width || video.videoHeight !== frame.height || !Number.isFinite(video.currentTime)) {
      this._finishFrame(frame); return;
    }
    // The borrowed video is sampled now, after the yielded hand update.
    frame.phase = 'main'; frame.timestamp = performance.now(); frame.videoTime = video.currentTime;
    this._lastVideoTime = frame.videoTime; this._lastSubmitted = frame.timestamp;
    try {
      const result = this.detector.detectForVideo(video, frame.timestamp);
      this._acceptFrame({ landmarks: result.landmarks, worldLandmarks: result.worldLandmarks }, frame, performance.now() - frame.timestamp);
    } catch (error) { this._frameError(error?.message, frame); }
    finally { this._finishFrame(frame); }
  }

  _acceptFrame(result, frame, inferenceMs) {
    const accepted = this._canProcess(frame);
    this._finishFrame(frame);
    if (!accepted) return;
    this._errors = 0;
    const receivedAt = performance.now();
    // Give hand processing a full cooldown after a synchronous fallback call.
    if (this._fallback) this._lastSubmitted = receivedAt;
    const stale = receivedAt - frame.timestamp > 700;
    const changed = this.video.srcObject !== frame.source || this.video.videoWidth !== frame.width || this.video.videoHeight !== frame.height;
    const history = this._diagnosticHistory;
    history.rejected = stale || changed;
    if (!stale && !changed && Number.isFinite(frame.timestamp)
      && (history.frameId === null || frame.frameId > history.frameId)
      && (history.timestamp === null || frame.timestamp > history.timestamp)) {
      history.resultCount += 1;
      history.frameId = frame.frameId;
      history.timestamp = frame.timestamp;
      history.receivedAt = receivedAt;
      history.inferenceMs = Number.isFinite(inferenceMs) && inferenceMs >= 0 ? inferenceMs : null;
      history.times.push(receivedAt);
      while (history.times.length > 240 || history.times.length > 2 && receivedAt - history.times[0] > 2000) history.times.shift();
    }
    this.onFrame(stale || changed ? emptyPose() : result || emptyPose(), {
      ...this._metadata(frame, receivedAt), inferenceMs: Number.isFinite(inferenceMs) ? inferenceMs : 0,
      stale: stale || changed, reason: changed ? 'source-changed' : stale ? 'stale-frame' : null,
    });
  }

  _canProcess(frame) {
    return this.running && !this._paused && this._pending === frame
      && frame.generation === this._generation && frame.epoch === this._epoch;
  }

  _finishFrame(frame) {
    if (!frame || this._pending !== frame) return false;
    this._pending = null;
    clearTimeout(this._mainFrameTask); this._mainFrameTask = null;
    clearTimeout(this._frameWatchdog);
    this._frameWatchdog = null;
    return true;
  }

  _armFrameWatchdog(frame) {
    clearTimeout(this._frameWatchdog);
    const epoch = this._epoch;
    this._frameWatchdog = setTimeout(() => {
      if (frame.generation === this._generation && epoch === this._epoch && this._pending === frame && this.running && !this._paused) {
        this._fail('Body tracking stopped responding. Toggle Mirror view to retry.');
      }
    }, 4000);
  }

  _frameError(message, frame) {
    const accepted = frame && this._canProcess(frame);
    this._finishFrame(frame);
    if (!accepted) return;
    this._diagnosticHistory.rejected = true;
    if (this._fallback) this._lastSubmitted = performance.now();
    this.onFrame(emptyPose(), { ...this._metadata(frame), stale: true, reason: 'inference-error', inferenceMs: 0 });
    this._errors += 1;
    if (this._errors >= 3) this._fail('Body tracking was interrupted. Toggle Mirror view to retry.', message);
  }

  _fail(message, detail) {
    this.stop({ silent: true });
    this.onStatus({ state: 'error', message, detail });
  }

  pauseProcessing() {
    if (this._paused) return false;
    this._paused = true;
    this._epoch += 1;
    this._diagnosticHistory = diagnosticHistory();
    clearTimeout(this._initWatchdog);
    this._initWatchdog = null;
    clearTimeout(this._frameWatchdog);
    this._frameWatchdog = null;
    if (['bitmap', 'main-queued'].includes(this._pending?.phase)) this._finishFrame(this._pending);
    if (this.running) this.onStatus({ state: 'paused', message: 'Body tracking paused while this tab is away.', sessionId: this.sessionId });
    return true;
  }

  resumeProcessing() {
    if (!this._paused) return false;
    this._paused = false;
    this._epoch += 1;
    this._diagnosticHistory = diagnosticHistory();
    this._lastVideoTime = this.video.currentTime;
    this._lastSubmitted = -Infinity;
    this._resumeInitWatchdog?.();
    if (this._pending) this._armFrameWatchdog(this._pending);
    if (this.running) this.onStatus({ state: 'ready', message: 'Body tracking resumed. Waiting for a fresh camera frame.', sessionId: this.sessionId, delegate: this.delegate, mode: this.processingMode, intervalMs: this.processingIntervalMs });
    return true;
  }

  stop({ silent = false } = {}) {
    this._generation += 1;
    this._epoch += 1;
    this.running = false;
    this._paused = false;
    this._diagnosticHistory = diagnosticHistory();
    this._initAbort?.();
    this._initAbort = null;
    this._resumeInitWatchdog = null;
    clearTimeout(this._initWatchdog);
    clearTimeout(this._frameWatchdog);
    clearTimeout(this._mainFrameTask); this._mainFrameTask = null;
    this._initWatchdog = this._frameWatchdog = null;
    this._pending = null;
    const worker = this.worker;
    this.worker = null;
    if (worker) {
      try { worker.postMessage({ type: 'close' }); } catch { /* Termination still releases the body worker. */ }
      worker.terminate();
    }
    try { this.detector?.close(); } catch { /* Camera ownership remains with the host. */ }
    this.detector = null; releaseRenderer(this._renderer); this._renderer = null;
    this._fallback = false; this._fallbackReason = null;
    this._starting = null;
    this._lastSubmitted = -Infinity;
    this._lastVideoTime = -1;
    this._frameId = 0;
    this._errors = 0;
    this._source = null;
    this.delegate = null;
    this.sessionId = null;
    if (!silent) this.onStatus({ state: 'stopped', message: 'Body tracking off.' });
  }
}
