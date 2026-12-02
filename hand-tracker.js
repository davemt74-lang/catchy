import { HandFrameQuality } from './hand-frame-quality.js?v=1.19.0';
import { smoothPointer } from './pointer-smoothing.js?v=1.19.0';

const EMPTY_HANDS = () => ({ left: null, right: null });
const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
const cancelled = () => new DOMException('Camera start was cancelled.', 'AbortError');
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const diagnosticHistory = () => ({
  cameraTimes: [], resultTimes: [], cameraFrameCount: 0, resultCount: 0,
  videoTime: null, cameraTimestamp: null, timestamp: null, receivedAt: null,
  inferenceMs: null, captureToResultMs: null,
});
function sampledRate(times, now) {
  const recent = times.filter(time => now - time <= 2000 && now >= time);
  if (!times.length || times.length === 1 && recent.length) return null;
  if (recent.length < 2) return 0;
  const elapsed = now - recent[0];
  return elapsed > 0 ? Math.round((recent.length - 1) * 10000 / elapsed) / 10 : null;
}
function recordTime(times, timestamp) {
  times.push(timestamp);
  while (times.length > 240 || times.length > 2 && timestamp - times[0] > 2000) times.shift();
}

function releaseCanvas(renderer) {
  if (!renderer) return;
  try { renderer.context?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Already lost. */ }
  renderer.canvas.width = 0; renderer.canvas.height = 0;
}

function mainRenderer() {
  const canvas = document.createElement('canvas');
  canvas.width = 640; canvas.height = 480;
  const context = canvas.getContext('webgl2');
  if (!context) {
    canvas.width = 0; canvas.height = 0;
    throw new Error('Graphics support for hand tracking is unavailable in this browser. Enable graphics acceleration in browser settings, or try an up-to-date Chrome or Edge browser.');
  }
  return { canvas, context };
}

function cameraMessage(error) {
  switch (error?.name) {
    case 'NotAllowedError': return 'Camera access was blocked. Allow the camera in your browser’s site settings, then try again.';
    case 'NotFoundError': return 'No camera was found. Connect a webcam, then try again.';
    case 'NotReadableError': return 'The camera is busy or unavailable. Close other camera apps, then try again.';
    case 'OverconstrainedError': return 'That camera is unavailable. Select another camera and try again.';
    case 'SecurityError': return 'Camera access is unavailable here. Open this page directly in a secure browser tab.';
    default: return error?.message || 'Hand tracking could not start. Please try again.';
  }
}

/**
 * Local-only two-hand landmark adapter. start() is called only after user intent.
 * onFrame receives screen-mirrored normalized coordinates and palm-normalized pinch ratios.
 */
export class HandTracker {
  constructor({ video, onFrame = () => {}, onStatus = () => {}, smoothingMs = 38, lowLightAssist = false } = {}) {
    if (!video) throw new Error('HandTracker requires a video element.');
    this.video = video;
    this.onFrame = onFrame;
    this.onStatus = onStatus;
    this.running = false;
    this.stream = null;
    this.worker = null;
    this.detector = null;
    this.delegate = null;
    this._backend = null;
    this._diagnosticHistory = diagnosticHistory();
    this._renderer = null;
    this._generation = 0;
    this._processingPaused = false;
    this._processingEpoch = 0;
    this._raf = null;
    this._busy = false;
    this._pendingFrame = null;
    this._previous = EMPTY_HANDS();
    this._positionPrevious = EMPTY_HANDS();
    this._identityChallenge = null;
    this._frameQuality = new HandFrameQuality();
    this.options = { smoothingMs: 38, lowLightAssist: false };
    this.configure({ smoothingMs, lowLightAssist });
    this._lastVideoTime = -1;
    this._lastSubmitted = 0;
    this._lastResult = 0;
    this._lastFreshVideoAt = 0;
    this._lastEmptyAt = 0;
    this._fps = 0;
    this._errors = 0;
    this._fallback = false;
    this._initAbort = null;
    this._initWatchdog = null;
    this._resumeInitWatchdog = null;
    this._frameWatchdog = null;
    this._trackEnded = null;
  }

  get isRunning() { return this.running; }
  get isProcessingPaused() { return this._processingPaused; }
  get processingPaused() { return this._processingPaused; }

  /** Metadata only: no pixels, landmarks, device identifiers or account data. */
  diagnostics(now = performance.now()) {
    const history = this._diagnosticHistory;
    const age = timestamp => Number.isFinite(timestamp) && Number.isFinite(now) ? Math.max(0, now - timestamp) : null;
    const backend = this._backend;
    const resultAgeMs = age(history.timestamp);
    return {
      running: this.running, paused: this._processingPaused,
      generation: this._generation, epoch: this._processingEpoch,
      mode: this.worker ? 'worker' : this.detector ? 'main' : null,
      backend, delegate: this.delegate,
      runtimeVersion: backend === 'tfjs-wasm' ? '4.22.0' : backend === 'mediapipe' ? '0.10.22-rc.20250304' : null,
      modelAsset: backend === 'tfjs-wasm' ? 'vendor/tfjs/landmark/model.json' : backend === 'mediapipe' ? 'vendor/hand_landmarker.task' : null,
      modelVersion: backend ? '1' : null,
      cameraRate: sampledRate(history.cameraTimes, now), cameraRateSource: 'observed-video-time',
      cameraFrameCount: history.cameraFrameCount, cameraTimestamp: history.cameraTimestamp,
      cameraAgeMs: age(history.cameraTimestamp),
      handRate: sampledRate(history.resultTimes, now), resultCount: history.resultCount,
      timestamp: history.timestamp, receivedAt: history.receivedAt, resultAgeMs,
      inferenceMs: history.inferenceMs, captureToResultMs: history.captureToResultMs,
      pending: this._busy, pendingAgeMs: this._pendingFrame ? age(this._pendingFrame.timestamp) : null,
      stale: resultAgeMs !== null && resultAgeMs > 700,
      smoothing: { mode: this.options.smoothingMs > 0 ? 'adaptive' : 'off', idleMs: this.options.smoothingMs },
    };
  }

  _observeCameraFrame(now) {
    const history = this._diagnosticHistory;
    if (this.video.readyState < 2 || !Number.isFinite(this.video.currentTime) || history.videoTime === this.video.currentTime) return;
    history.videoTime = this.video.currentTime;
    history.cameraTimestamp = now;
    history.cameraFrameCount += 1;
    recordTime(history.cameraTimes, now);
  }

  /** Tune position filtering without replacing the camera or hand identities. */
  configure(options = {}) {
    const requested = options?.smoothingMs;
    if (typeof requested === 'number' && Number.isFinite(requested)) {
      const smoothingMs = Math.round(clamp(requested, 0, 120) / 2) * 2;
      if (smoothingMs !== this.options.smoothingMs) {
        this.options.smoothingMs = smoothingMs;
        this._positionPrevious = EMPTY_HANDS();
      }
    }
    if (typeof options?.lowLightAssist === 'boolean') {
      this.options.lowLightAssist = options.lowLightAssist;
      this._frameQuality.configure({ lowLightAssist: options.lowLightAssist });
    }
    return { ...this.options };
  }

  /** Suspend gesture processing without stopping the connected camera or model. */
  pauseProcessing() {
    if (this._processingPaused) return false;
    this._processingPaused = true;
    this._processingEpoch += 1;
    if (this._raf !== null) cancelAnimationFrame(this._raf);
    this._raf = null;
    clearTimeout(this._frameWatchdog);
    this._frameWatchdog = null;
    clearTimeout(this._initWatchdog);
    this._initWatchdog = null;
    // An untransferred bitmap can be discarded independently. A worker job must
    // finish before another is submitted, but its result belongs to the old epoch.
    if (this._pendingFrame?.phase === 'bitmap') this._finishFrame(this._pendingFrame);
    this._previous = EMPTY_HANDS();
    this._positionPrevious = EMPTY_HANDS();
    this._identityChallenge = null;
    this._diagnosticHistory = diagnosticHistory();
    this._lastResult = 0;
    this._fps = 0;
    return true;
  }

  /** Continue the existing stream/session; never requests camera permission again. */
  resumeProcessing() {
    if (!this._processingPaused) return false;
    this._processingPaused = false;
    this._processingEpoch += 1;
    this._resumeInitWatchdog?.();
    if (!this.running) return true;
    const generation = this._generation;
    const epoch = this._processingEpoch;
    const now = performance.now();
    // Wait for a newly decoded video frame rather than reusing the hidden frame.
    this._lastVideoTime = this.video.currentTime;
    this._lastFreshVideoAt = now;
    this._lastSubmitted = now;
    this._lastEmptyAt = now;
    this._lastResult = 0;
    this._previous = EMPTY_HANDS();
    this._positionPrevious = EMPTY_HANDS();
    this._identityChallenge = null;
    this._diagnosticHistory = diagnosticHistory();
    this._diagnosticHistory.videoTime = this.video.currentTime;
    this._frameQuality.reset();
    this._fps = 0;
    this._errors = 0;
    if (this._pendingFrame) this._armFrameWatchdog(this._pendingFrame);
    // Some browsers suspend video-element playback while leaving its track live.
    Promise.resolve().then(() => {
      if (generation === this._generation && epoch === this._processingEpoch && this.running && !this._processingPaused && this.video.paused) return this.video.play();
    }).catch(error => {
      if (generation !== this._generation || epoch !== this._processingEpoch || !this.running || this._processingPaused) return;
      this.stop({ silent: true });
      this.onStatus({ state: 'error', message: 'Camera playback could not resume. Please start the camera again.', error });
    });
    this._loop(generation);
    return true;
  }

  async listCameras() {
    if (!navigator.mediaDevices?.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(device => device.kind === 'videoinput').map((device, index) => ({
      deviceId: device.deviceId,
      label: device.label || `Camera ${index + 1}`,
      groupId: device.groupId,
    }));
  }

  async start(deviceId) {
    this.stop({ silent: true });
    const generation = this._generation;
    try {
      if (!globalThis.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
        throw new DOMException('Use an HTTPS page or localhost to enable the camera.', 'SecurityError');
      }
      this.onStatus({ state: 'loading', message: 'Waiting for camera permission…' });
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 30, max: 30 },
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: 'user' }),
        },
      });
      if (generation !== this._generation) {
        stream.getTracks().forEach(track => track.stop());
        throw cancelled();
      }
      this.stream = stream;
      this._trackEnded = () => {
        if (generation !== this._generation) return;
        this.stop({ silent: true });
        this.onStatus({ state: 'error', message: 'The camera was disconnected. Reconnect it and start again.' });
      };
      stream.getVideoTracks().forEach(track => track.addEventListener('ended', this._trackEnded));
      this.video.srcObject = stream;
      this.video.muted = true;
      this.video.playsInline = true;
      await this.video.play();
      for (let i = 0; !this.video.videoWidth && i < 100;) {
        if (generation !== this._generation) throw cancelled();
        await sleep(50);
        if (!this._processingPaused) i += 1;
      }
      if (!this.video.videoWidth) throw new Error('The camera did not provide a video image. Please try another camera.');
      if (generation !== this._generation) throw cancelled();
      this.onStatus({ state: 'loading', message: 'Loading hand tracking on your device…' });
      try {
        await this._initializeWorker(generation);
      } catch (error) {
        if (generation !== this._generation || error?.name === 'AbortError') throw cancelled();
        this.worker?.terminate();
        this.worker = null;
        this.onStatus({ state: 'loading', message: 'Loading compatible hand tracking…' });
        await this._initializeMainThread(generation);
      }
      if (generation !== this._generation) throw cancelled();
      if (stream.getVideoTracks().some(track => track.readyState === 'ended')) throw new Error('The camera disconnected while starting. Please try again.');
      this.running = true;
      this._lastFreshVideoAt = performance.now();
      this.onStatus({ state: 'ready', message: 'Camera ready. Show both hands.', mode: this._fallback ? 'main' : 'worker' });
      this._loop(generation);
      return this;
    } catch (error) {
      if (generation !== this._generation || error?.name === 'AbortError') throw cancelled();
      this.stop({ silent: true });
      const message = cameraMessage(error);
      this.onStatus({ state: 'error', message, error });
      throw error;
    }
  }

  _initializeWorker(generation) {
    if (typeof Worker === 'undefined' || typeof createImageBitmap === 'undefined') {
      return Promise.reject(new Error('Background tracking is unavailable.'));
    }
    return new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./tracking-worker.js?v=1.19.0', import.meta.url));
      this.worker = worker;
      let settled = false;
      const armTimeout = () => {
        clearTimeout(this._initWatchdog);
        const epoch = this._processingEpoch;
        this._initWatchdog = this._processingPaused ? null : setTimeout(() => {
          if (generation === this._generation && epoch === this._processingEpoch && !this._processingPaused) finish(new Error('Background hand tracking timed out.'));
        }, 30000);
      };
      const finish = (error) => {
        if (settled) return;
        settled = true;
        clearTimeout(this._initWatchdog);
        this._initWatchdog = null;
        this._resumeInitWatchdog = null;
        this._initAbort = null;
        if (error) reject(error); else resolve();
      };
      this._initAbort = () => finish(cancelled());
      this._resumeInitWatchdog = armTimeout;
      armTimeout();
      worker.onmessage = (event) => {
        if (generation !== this._generation) return;
        const message = event.data;
        if (message.type === 'ready') {
          this.delegate = message.delegate;
          this._backend = message.backend || (message.delegate === 'WASM CPU' ? 'tfjs-wasm' : 'mediapipe');
          finish(); return;
        }
        if (message.type === 'result') {
          const frame = this._pendingFrame;
          if (!frame || frame.phase !== 'worker' || frame.timestamp !== message.timestamp) return;
          this._finishFrame(frame);
          if (this.running && !this._processingPaused && frame.epoch === this._processingEpoch) {
            this._errors = 0;
            this._accept(message.result, message.timestamp, message.inferenceMs, message.quality);
          }
        }
        if (message.type === 'error') {
          if (!settled) finish(new Error(message.message));
          else if (this._pendingFrame?.phase === 'worker') this._frameError(message.message, this._pendingFrame);
        }
      };
      worker.onerror = (event) => {
        event.preventDefault?.();
        if (generation !== this._generation) return;
        if (!settled) finish(new Error(event.message || 'Background hand tracking could not load.'));
        else this._frameError('Background tracking stopped. Please restart the camera.', this._pendingFrame);
      };
      try { worker.postMessage({ type: 'init', lowLightAssist: this.options.lowLightAssist }); } catch (error) { finish(error); }
    });
  }

  async _initializeMainThread(generation) {
    let renderer = mainRenderer();
    this._renderer = renderer;
    let detector = null;
    try {
      const { FilesetResolver, HandLandmarker } = await import('./vendor/vision_bundle.mjs');
      const base = new URL('./vendor/', import.meta.url);
      const vision = await FilesetResolver.forVisionTasks(new URL('wasm', base).href);
      if (generation !== this._generation) throw cancelled();
      const options = {
        baseOptions: { modelAssetPath: new URL('hand_landmarker.task', base).href },
        runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.6,
      };
      const initialize = async delegate => {
        detector = await HandLandmarker.createFromOptions(vision, {
          ...options, canvas: renderer.canvas, baseOptions: { ...options.baseOptions, delegate },
        });
        if (generation !== this._generation) throw cancelled();
        const blank = document.createElement('canvas'); blank.width = 64; blank.height = 64;
        try {
          const context = blank.getContext('2d'); context.fillStyle = 'white'; context.fillRect(0, 0, 64, 64);
          detector.detectForVideo(blank, 0);
        } finally { blank.width = 0; blank.height = 0; }
        this.delegate = delegate;
      };
      try { await initialize('GPU'); }
      catch (error) {
        try { detector?.close(); } catch { /* Clean up the renderer even when model cleanup fails. */ }
        detector = null;
        releaseCanvas(renderer);
        if (generation !== this._generation || error?.name === 'AbortError') throw cancelled();
        renderer = mainRenderer(); this._renderer = renderer;
        await initialize('CPU');
      }
      if (generation !== this._generation) throw cancelled();
      this.detector = detector;
      this._backend = 'mediapipe';
      this._fallback = true;
    } catch (error) {
      try { detector?.close(); } catch { /* Continue releasing resources. */ }
      releaseCanvas(renderer);
      if (this._renderer === renderer) this._renderer = null;
      throw error;
    }
  }

  _loop(generation, epoch = this._processingEpoch) {
    if (!this.running || this._processingPaused || generation !== this._generation || epoch !== this._processingEpoch) return;
    this._raf = requestAnimationFrame(() => this._loop(generation, epoch));
    const now = performance.now();
    // Observe camera cadence independently of inference/backpressure. This is
    // sampled video presentation, not a sensor exposure or decoded-frame count.
    this._observeCameraFrame(now);
    const videoStale = now - this._lastFreshVideoAt > 700;
    const inferenceStale = this._busy && now - this._lastSubmitted > 700;
    if ((videoStale || inferenceStale) && now - this._lastEmptyAt > 150) {
      this._lastEmptyAt = now;
      this._positionPrevious = EMPTY_HANDS();
      this.onFrame(EMPTY_HANDS(), { inferenceMs: 0, fps: 0 });
    }
    if (now - this._lastFreshVideoAt > 3500 && !this._busy) {
      this.stop({ silent: true });
      this.onStatus({ state: 'error', message: 'The camera stopped delivering images. Please restart the camera.' });
      return;
    }
    // At most one frame in flight; skip obsolete video frames rather than queueing them.
    const interval = this._fallback ? 50 : 1000 / 30;
    if (this._busy || this.video.readyState < 2 || this.video.currentTime === this._lastVideoTime || now - this._lastSubmitted < interval) return;
    this._lastVideoTime = this.video.currentTime;
    this._lastFreshVideoAt = now;
    this._lastSubmitted = now;
    this._busy = true;
    const frame = { generation, epoch: this._processingEpoch, timestamp: now, phase: this.worker ? 'bitmap' : 'main' };
    this._pendingFrame = frame;
    if (this.worker) {
      // Cover bitmap creation as well as inference. Either promise can otherwise stall.
      this._armFrameWatchdog(frame);
      Promise.resolve().then(() => this._canProcessFrame(frame) ? createImageBitmap(this.video) : null).then(bitmap => {
        if (!bitmap) return;
        if (!this._canProcessFrame(frame) || !this.worker) { bitmap.close(); this._finishFrame(frame); return; }
        try {
          frame.phase = 'worker';
          this.worker.postMessage({ type: 'frame', bitmap, timestamp: now, lowLightAssist: this.options.lowLightAssist }, [bitmap]);
        } catch (error) {
          bitmap.close();
          this._frameError(error?.message, frame);
        }
      }).catch(error => {
        this._frameError(error?.message, frame);
      });
    } else {
      try {
        const began = performance.now();
        const prepared = this._frameQuality.prepare(this.video, now);
        const result = this.detector.detectForVideo(prepared.input, now);
        this._errors = 0;
        this._accept(result, now, performance.now() - began, prepared.quality);
      } catch (error) {
        this._frameError(error?.message, frame);
      } finally {
        this._finishFrame(frame);
      }
    }
  }

  _canProcessFrame(frame) {
    return this.running && !this._processingPaused && this._pendingFrame === frame &&
      frame.generation === this._generation && frame.epoch === this._processingEpoch;
  }

  _finishFrame(frame) {
    if (!frame || this._pendingFrame !== frame) return false;
    this._pendingFrame = null;
    this._busy = false;
    clearTimeout(this._frameWatchdog);
    this._frameWatchdog = null;
    return true;
  }

  _armFrameWatchdog(frame) {
    clearTimeout(this._frameWatchdog);
    const epoch = this._processingEpoch;
    this._frameWatchdog = setTimeout(() => {
      if (frame.generation !== this._generation || epoch !== this._processingEpoch ||
        this._pendingFrame !== frame || !this.running || this._processingPaused) return;
      this.stop({ silent: true });
      this.onStatus({ state: 'error', message: 'Hand tracking stopped responding. Please restart the camera.' });
    }, 4000);
  }

  _frameError(message, frame = this._pendingFrame) {
    const acceptError = frame && this._canProcessFrame(frame);
    this._finishFrame(frame);
    if (!acceptError) return;
    this._identityChallenge = null;
    this._positionPrevious = EMPTY_HANDS();
    this.onFrame(EMPTY_HANDS(), { inferenceMs: 0, fps: 0 });
    this._errors += 1;
    if (this._errors >= 3) {
      this.stop({ silent: true });
      this.onStatus({ state: 'error', message: 'Hand tracking was interrupted. Please restart the camera.', error: message });
    }
  }

  _accept(result, timestamp, inferenceMs, quality) {
    if (this._processingPaused) return;
    // A delayed inference must not move a held tool using an obsolete camera image.
    if (performance.now() - timestamp > 700) {
      this._identityChallenge = null;
      this._positionPrevious = EMPTY_HANDS();
      this.onFrame(EMPTY_HANDS(), { inferenceMs, fps: 0, timestamp, receivedAt: performance.now(), stale: true });
      return;
    }
    const candidates = [];
    const aspect = this.video.videoWidth / this.video.videoHeight;
    const distance = (a, b) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
    for (let i = 0; i < (result.landmarks?.length || 0); i += 1) {
      const points = result.landmarks[i];
      if (points.length < 21 || !points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y))) continue;
      const palm = (distance(points[0], points[9]) + distance(points[5], points[17])) / 2;
      if (palm < 0.015) continue;
      const category = (result.handedness ?? result.handednesses)?.[i]?.[0];
      const label = category?.categoryName?.toLowerCase();
      const rawWorld = this._backend === 'mediapipe' ? result.worldLandmarks?.[i] : null;
      const world = Array.isArray(rawWorld) && rawWorld.length === 21
        && rawWorld.every(point => point && Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z))
        ? rawWorld.map(point => ({ x: -point.x, y: point.y, z: point.z })) : null;
      candidates.push({
        x: clamp(1 - (points[4].x + points[8].x) / 2),
        y: clamp((points[4].y + points[8].y) / 2),
        wristX: 1 - points[0].x, wristY: points[0].y,
        ratio: clamp(distance(points[4], points[8]) / palm, 0, 5),
        landmarks: points.map(point => ({ x: 1 - point.x, y: point.y, z: point.z })),
        ...(world ? { worldLandmarks: world, worldLandmarksSource: 'mediapipe-world', worldLandmarksCoordinates: 'mirrored-camera' } : {}),
        label: label === 'left' || label === 'right' ? label : null,
        confidence: Number.isFinite(category?.score) ? category.score : 0,
      });
    }
    const hands = this._assign(candidates.slice(0, 2), timestamp);
    if (this._lastResult && timestamp > this._lastResult) {
      const instantaneous = 1000 / (timestamp - this._lastResult);
      this._fps = this._fps ? this._fps * 0.8 + instantaneous * 0.2 : instantaneous;
    }
    this._lastResult = timestamp;
    const receivedAt = performance.now();
    const history = this._diagnosticHistory;
    if (Number.isFinite(timestamp) && (history.timestamp === null || timestamp > history.timestamp)) {
      history.resultCount += 1;
      history.timestamp = timestamp;
      history.receivedAt = receivedAt;
      history.inferenceMs = Number.isFinite(inferenceMs) && inferenceMs >= 0 ? inferenceMs : null;
      history.captureToResultMs = Math.max(0, receivedAt - timestamp);
      recordTime(history.resultTimes, receivedAt);
    }
    this.onFrame(hands, { inferenceMs, fps: Math.round(this._fps), mode: this._fallback ? 'main' : 'worker', timestamp, receivedAt, width: this.video.videoWidth, height: this.video.videoHeight, quality: quality || this._frameQuality.snapshot() });
  }

  _assign(candidates, timestamp) {
    const hands = EMPTY_HANDS();
    const liveSides = ['left', 'right'].filter(side => {
      const prior = this._previous[side];
      return prior && timestamp >= prior.timestamp && timestamp - prior.timestamp < 650;
    });
    // Keep both histories for paired reacquisition, but an absent hand's older
    // position must not compete as a current channel. Apply the same one-hand
    // continuity rules to whichever channel was observed most recently.
    const latestObservation = Math.max(...liveSides.map(side => this._previous[side].timestamp));
    const recentSides = liveSides.filter(side => this._previous[side].timestamp === latestObservation);
    const cost = (candidate, side) => {
      const prior = this._previous[side];
      const alive = prior && timestamp - prior.timestamp < 650;
      let value = candidate.label ? (candidate.label === side ? 0 : 0.38 * candidate.confidence) : 0.05;
      if (alive) value += 1.7 * Math.hypot(candidate.wristX - prior.wristX, candidate.wristY - prior.wristY);
      else if (!candidate.label) value += side === 'left' ? candidate.x * 0.1 : (1 - candidate.x) * 0.1;
      return value;
    };
    if (candidates.length === 2) {
      this._identityChallenge = null;
      const direct = cost(candidates[0], 'left') + cost(candidates[1], 'right');
      const crossed = cost(candidates[0], 'right') + cost(candidates[1], 'left');
      hands.left = candidates[direct <= crossed ? 0 : 1];
      hands.right = candidates[direct <= crossed ? 1 : 0];
    } else if (candidates.length === 1) {
      const candidate = candidates[0];
      let side = cost(candidate, 'left') <= cost(candidate, 'right') ? 'left' : 'right';
      if (recentSides.length === 1) {
        const priorSide = recentSides[0], prior = this._previous[priorSide];
        const gap = timestamp - prior.timestamp;
        if (!candidate.label || candidate.label === priorSide || candidate.confidence < .8) {
          // A moving existing hand must not be cheaper to assign to an empty
          // channel merely because that empty channel has no movement penalty.
          side = priorSide;
          this._identityChallenge = null;
        } else if (gap < 180) {
          const challenge = this._identityChallenge;
          if (!challenge || challenge.priorSide !== priorSide || challenge.label !== candidate.label
            || timestamp <= challenge.lastAt || timestamp - challenge.lastAt >= 180) {
            this._identityChallenge = { priorSide, label: candidate.label, since: timestamp, lastAt: timestamp, observations: 1 };
          } else { challenge.lastAt = timestamp; challenge.observations += 1; }
          const current = this._identityChallenge;
          if (timestamp - current.since >= 160 && current.observations >= 3) {
            side = candidate.label;
            this._previous[priorSide] = null;
            this._positionPrevious[priorSide] = null;
            this._positionPrevious[side] = null;
            this._identityChallenge = null;
          } else {
            const movement = Math.hypot(candidate.wristX - prior.wristX, candidate.wristY - prior.wristY);
            // Near-continuous geometry tolerates a brief classifier wobble.
            // A contradictory far-away hand is missing evidence while pending.
            side = movement <= .25 ? priorSide : null;
          }
        } else this._identityChallenge = null;
      } else this._identityChallenge = null;
      if (side) hands[side] = candidate;
    } else this._identityChallenge = null;
    for (const side of ['left', 'right']) {
      const current = hands[side];
      if (!current) { this._positionPrevious[side] = null; continue; }
      const prior = this._positionPrevious[side];
      const position = smoothPointer(current, timestamp, prior, {
        smoothingMs: this.options.smoothingMs,
        aspect: this.video.videoWidth / this.video.videoHeight,
      });
      if (!position) { hands[side] = null; continue; }
      this._positionPrevious[side] = position;
      this._previous[side] = { ...current, timestamp };
      hands[side] = { x: position.x, y: position.y, ratio: current.ratio, landmarks: current.landmarks, confidence: current.confidence,
        ...(current.worldLandmarks ? { worldLandmarks: current.worldLandmarks, worldLandmarksSource: current.worldLandmarksSource,
          worldLandmarksCoordinates: current.worldLandmarksCoordinates } : {}),
      };
    }
    return hands;
  }

  stop({ silent = false } = {}) {
    this._generation += 1;
    this._processingEpoch += 1;
    this._processingPaused = false;
    this.running = false;
    if (this._raf !== null) cancelAnimationFrame(this._raf);
    this._raf = null;
    clearTimeout(this._frameWatchdog);
    this._frameWatchdog = null;
    this._initAbort?.();
    this._initAbort = null;
    clearTimeout(this._initWatchdog);
    this._initWatchdog = null;
    this._resumeInitWatchdog = null;
    this.worker?.terminate();
    this.worker = null;
    try { this.detector?.close(); } catch { /* Camera cleanup must still complete. */ }
    this.detector = null;
    releaseCanvas(this._renderer);
    this._renderer = null;
    this.delegate = null;
    this._backend = null;
    this._diagnosticHistory = diagnosticHistory();
    if (this.stream) {
      this.stream.getTracks().forEach(track => {
        if (this._trackEnded) track.removeEventListener('ended', this._trackEnded);
        track.stop();
      });
    }
    this.stream = null;
    this._trackEnded = null;
    try { this.video.pause(); } catch { /* Video may have already detached. */ }
    this.video.srcObject = null;
    this._busy = false;
    this._pendingFrame = null;
    this._fallback = false;
    this._errors = 0;
    this._previous = EMPTY_HANDS();
    this._positionPrevious = EMPTY_HANDS();
    this._identityChallenge = null;
    this._frameQuality.reset();
    this._lastVideoTime = -1;
    this._lastSubmitted = 0;
    this._lastResult = 0;
    this._lastFreshVideoAt = 0;
    this._lastEmptyAt = 0;
    this._fps = 0;
    this.onFrame(EMPTY_HANDS(), { inferenceMs: 0, fps: 0 });
    if (!silent) this.onStatus({ state: 'stopped', message: 'Camera off.' });
  }
}
