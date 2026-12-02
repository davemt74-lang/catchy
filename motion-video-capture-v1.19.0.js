import { validMotionId } from './motion-contract-v1.19.0.js';

export const MOTION_VIDEO_CAPTURE_LIMITS = Object.freeze({
  maxDurationMs: 15000, maxBytes: 32 * 1024 * 1024,
  startTimeoutMs: 3000, stopTimeoutMs: 2000,
});
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clockNow = () => globalThis.performance?.now?.() ?? Date.now();
const MIME_CANDIDATES = Object.freeze(['video/webm;codecs=vp8', 'video/mp4', 'video/webm']);
const videoMime = value => typeof value === 'string' && value.length <= 200
  && /^video\/(webm|mp4)(?:;[^\r\n\x00]*)?$/i.test(value.trim());

export class MotionVideoCaptureError extends Error {
  constructor(message, code = 'video-capture-error') {
    super(message); this.name = 'MotionVideoCaptureError'; this.code = code;
  }
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  // Cancellation and automatic limits can settle before a host awaits stop().
  // A consumer still receives the original rejection when it awaits promise.
  promise.catch(() => {});
  return { promise, resolve, reject };
}

/**
 * Optional, explicit video capture. This class borrows one existing live video
 * track. It never requests a camera, captures audio, stops an owner track,
 * creates an object URL, persists media, or sends data anywhere.
 *
 * start() resolves after MediaRecorder's start event. stop() resolves only after
 * final dataavailable and stop have arrived; completion also exposes auto-stop.
 * captureStartMs is the host clock at the recorder start event. It is an
 * approximate media origin, not a measured sensor-exposure timestamp. Hosts
 * retain this sync method and validate the decoded clip before long-term use.
 */
export class MotionVideoCapture {
  constructor({ MediaRecorderClass = globalThis.MediaRecorder, MediaStreamClass = globalThis.MediaStream,
    BlobClass = globalThis.Blob, clock = clockNow,
    setTimeoutFn = globalThis.setTimeout?.bind(globalThis), clearTimeoutFn = globalThis.clearTimeout?.bind(globalThis),
    onState = () => {}, maxDurationMs = MOTION_VIDEO_CAPTURE_LIMITS.maxDurationMs,
    maxBytes = MOTION_VIDEO_CAPTURE_LIMITS.maxBytes,
    startTimeoutMs = MOTION_VIDEO_CAPTURE_LIMITS.startTimeoutMs,
    stopTimeoutMs = MOTION_VIDEO_CAPTURE_LIMITS.stopTimeoutMs } = {}) {
    if (!finite(maxDurationMs) || maxDurationMs <= 0 || maxDurationMs > MOTION_VIDEO_CAPTURE_LIMITS.maxDurationMs
      || !Number.isSafeInteger(maxBytes) || maxBytes <= 0 || maxBytes > MOTION_VIDEO_CAPTURE_LIMITS.maxBytes
      || !finite(startTimeoutMs) || startTimeoutMs <= 0 || startTimeoutMs > 10000
      || !finite(stopTimeoutMs) || stopTimeoutMs <= 0 || stopTimeoutMs > 10000) {
      throw new MotionVideoCaptureError('Invalid video recording bounds.', 'invalid-limits');
    }
    this.MediaRecorderClass = MediaRecorderClass; this.MediaStreamClass = MediaStreamClass;
    this.BlobClass = BlobClass; this.clock = clock; this.setTimeout = setTimeoutFn;
    this.clearTimeout = clearTimeoutFn; this.onState = onState;
    this.maxDurationMs = maxDurationMs; this.maxBytes = maxBytes;
    this.startTimeoutMs = startTimeoutMs; this.stopTimeoutMs = stopTimeoutMs;
    this.state = 'idle'; this.reason = null; this.session = null;
    this.blockedRecorder = null; this.generation = 0;
  }

  get active() { return ['starting', 'recording', 'stopping'].includes(this.state); }
  get completion() { return this.session?.done.promise || null; }
  get result() { return this.state === 'ready' ? this.session?.result || null : null; }
  snapshot() {
    const s = this.session;
    return { state: this.state, reason: this.reason, sampleId: s?.sampleId || null,
      source: s?.source || null, bytes: s?.bytes || 0,
      captureStartMs: s?.captureStartMs ?? null, captureEndMs: s?.captureEndMs ?? null,
      durationMs: s?.captureStartMs === null || !s ? 0
        : Math.max(0, (s.captureEndMs ?? this.clock()) - s.captureStartMs),
      hasResult: !!this.result };
  }
  _notify() { try { this.onState(this.snapshot()); } catch { /* UI observers have no capture authority. */ } }
  _current(s) { return this.session === s && !s.invalid && s.generation === this.generation; }
  _clearTimer(s, key) { if (s[key] !== null) { this.clearTimeout?.(s[key]); s[key] = null; } }
  _detach(s) {
    for (const key of ['startTimer', 'durationTimer', 'stopTimer']) this._clearTimer(s, key);
    s.track?.removeEventListener?.('ended', s.endedListener);
    if (s.recorder) {
      s.recorder.onstart = s.recorder.ondataavailable = s.recorder.onstop = s.recorder.onerror = null;
    }
  }
  _haltRecorder(s) {
    if (s.recorder && s.recorder.state !== 'inactive') {
      try { s.recorder.stop(); } catch {
        // Do not compound a browser recorder failure with another encoder.
        // The host still owns the camera and can stop it explicitly.
        if (s.recorder.state !== 'inactive') this.blockedRecorder = s.recorder;
      }
    }
  }
  _fail(s, error, state = 'error') {
    if (!this._current(s)) return;
    s.invalid = true; s.result = null; s.chunks.length = 0; s.bytes = 0;
    this._detach(s); this._haltRecorder(s);
    this.state = state; this.reason = error.code || 'video-capture-error';
    s.started.reject(error); s.done.reject(error); this._notify();
  }

  /** No sensor is requested. stream must belong to the existing camera owner. */
  start({ stream, consent, sampleId, source = 'camera', width, height, now = this.clock() } = {}) {
    if (this.active) throw new MotionVideoCaptureError('Finish or cancel the current video recording first.', 'video-capture-busy');
    if (this.blockedRecorder?.state !== 'inactive' && this.blockedRecorder) {
      throw new MotionVideoCaptureError('The previous video recorder did not stop. Stop the camera before recording again.', 'recorder-stop-failed');
    }
    this.blockedRecorder = null;
    if (consent !== true) throw new MotionVideoCaptureError('Explicitly enable video recording before Record.', 'video-consent-required');
    if (!validMotionId(sampleId)) throw new MotionVideoCaptureError('A valid skeleton sample ID is required.', 'invalid-sample-id');
    if (!['camera', 'simulated'].includes(source)) throw new MotionVideoCaptureError('Video capture requires camera or explicitly simulated provenance.', 'invalid-source');
    if (!finite(now) || now < 0) throw new MotionVideoCaptureError('The capture clock is invalid.', 'invalid-timing');
    if (typeof this.MediaRecorderClass !== 'function' || typeof this.MediaStreamClass !== 'function'
      || typeof this.BlobClass !== 'function' || typeof this.setTimeout !== 'function') {
      throw new MotionVideoCaptureError('This browser does not support video recording. Skeleton recording is still available.', 'video-recording-unavailable');
    }
    const tracks = stream?.getVideoTracks?.();
    if (!Array.isArray(tracks) || tracks.length !== 1 || tracks[0]?.kind !== 'video'
      || tracks[0]?.readyState !== 'live' || tracks[0].enabled === false) {
      throw new MotionVideoCaptureError('One active camera video track is required.', 'invalid-video-stream');
    }
    const track = tracks[0], settings = track.getSettings?.() || {};
    width ??= settings.width; height ??= settings.height;
    if (![width, height].every(value => Number.isInteger(value) && value > 0 && value <= 8192)) {
      throw new MotionVideoCaptureError('The video dimensions are unavailable or invalid.', 'invalid-video-dimensions');
    }
    const borrowed = new this.MediaStreamClass([track]);
    if (borrowed.getVideoTracks?.().length !== 1 || borrowed.getVideoTracks()[0] !== track
      || borrowed.getTracks?.().some(value => value.kind !== 'video')) {
      throw new MotionVideoCaptureError('The recorder needs a video-only view of the existing camera stream.', 'invalid-video-stream');
    }
    const options = [];
    if (typeof this.MediaRecorderClass.isTypeSupported === 'function') {
      for (const mimeType of MIME_CANDIDATES) {
        try { if (this.MediaRecorderClass.isTypeSupported(mimeType)) options.push({ mimeType }); } catch { /* Try browser default below. */ }
      }
    }
    options.push({});
    let recorder, constructorError;
    for (const option of options) {
      try { recorder = new this.MediaRecorderClass(borrowed, option); break; } catch (error) { constructorError = error; }
    }
    if (!recorder) throw new MotionVideoCaptureError(constructorError?.message || 'No supported video recorder could start.', 'video-format-unavailable');
    const s = { generation: ++this.generation, sampleId, source, width, height, track, borrowed, recorder,
      startRequestMs: now, captureStartMs: null, captureEndMs: null, chunks: [], bytes: 0,
      started: deferred(), done: deferred(), result: null, invalid: false,
      startTimer: null, durationTimer: null, stopTimer: null, endedListener: null };
    this.session = s; this.state = 'starting'; this.reason = null;
    s.endedListener = () => this._fail(s, new MotionVideoCaptureError('The camera track ended during recording.', 'video-track-ended'));
    track.addEventListener?.('ended', s.endedListener);
    recorder.onstart = () => {
      if (!this._current(s) || this.state !== 'starting') return;
      const started = this.clock();
      if (!finite(started) || started < s.startRequestMs) {
        this._fail(s, new MotionVideoCaptureError('The capture clock moved backwards.', 'invalid-timing')); return;
      }
      this._clearTimer(s, 'startTimer'); s.captureStartMs = started; this.state = 'recording';
      // A small scheduling allowance requests stop before the hard host-clock
      // limit. A heavily delayed callback is rejected instead of misreported.
      const allowance = Math.min(50, this.maxDurationMs / 20);
      s.durationTimer = this.setTimeout(() => this._requestStop(s), this.maxDurationMs - allowance);
      s.started.resolve(this.snapshot()); this._notify();
    };
    recorder.ondataavailable = event => {
      if (!this._current(s) || !['starting', 'recording', 'stopping'].includes(this.state)) return;
      const data = event?.data;
      if (!(data instanceof this.BlobClass) || !Number.isSafeInteger(data.size) || data.size < 0) {
        this._fail(s, new MotionVideoCaptureError('The video recorder returned an invalid media chunk.', 'invalid-video-chunk')); return;
      }
      if (!data.size) return;
      if (s.bytes + data.size > this.maxBytes) {
        this._fail(s, new MotionVideoCaptureError('The video recording exceeded its size limit. Try a shorter example.', 'video-size-limit')); return;
      }
      s.chunks.push(data); s.bytes += data.size;
    };
    recorder.onerror = event => this._fail(s, new MotionVideoCaptureError(event?.error?.message || 'Video recording failed.', 'video-recorder-error'));
    recorder.onstop = () => this._finish(s);
    s.startTimer = this.setTimeout(() => this._fail(s, new MotionVideoCaptureError('The video recorder did not start in time.', 'video-start-timeout')), this.startTimeoutMs);
    try { recorder.start(250); } catch (error) {
      this._fail(s, new MotionVideoCaptureError(error?.message || 'Video recording could not start.', 'video-start-failed'));
    }
    if (track.readyState !== 'live') s.endedListener();
    this._notify(); return s.started.promise;
  }

  _requestStop(s) {
    if (!this._current(s) || this.state === 'stopping' || this.state === 'ready') return;
    if (this.state !== 'recording') {
      this._fail(s, new MotionVideoCaptureError('Video recording stopped before it started.', 'stopped-before-start'), 'cancelled'); return;
    }
    const end = this.clock(), duration = end - s.captureStartMs;
    if (!finite(end) || duration < 0 || duration > this.maxDurationMs) {
      this._fail(s, new MotionVideoCaptureError(duration > this.maxDurationMs
        ? 'The recording clock exceeded the video limit. Record a fresh example.' : 'The capture clock moved backwards.',
      duration > this.maxDurationMs ? 'video-duration-limit' : 'invalid-timing')); return;
    }
    s.captureEndMs = end; this.state = 'stopping'; this._clearTimer(s, 'durationTimer');
    s.stopTimer = this.setTimeout(() => this._fail(s, new MotionVideoCaptureError('The video recorder did not finish in time. No clip was saved.', 'video-stop-timeout')), this.stopTimeoutMs);
    try { s.recorder.stop(); } catch (error) {
      this._fail(s, new MotionVideoCaptureError(error?.message || 'The video recorder could not stop.', 'video-stop-failed')); return;
    }
    this._notify();
  }

  _finish(s) {
    if (!this._current(s)) return;
    if (this.state !== 'stopping' || s.captureStartMs === null || s.captureEndMs === null) {
      this._fail(s, new MotionVideoCaptureError('Video recording ended unexpectedly. Record a fresh example.', 'video-ended-unexpectedly')); return;
    }
    if (s.bytes === 0 || s.captureEndMs <= s.captureStartMs) {
      this._fail(s, new MotionVideoCaptureError('The video recorder returned no playable recording.', 'empty-video')); return;
    }
    const mimeType = (s.recorder.mimeType || s.chunks.find(chunk => chunk.type)?.type || '').trim();
    if (!videoMime(mimeType)) {
      this._fail(s, new MotionVideoCaptureError('This browser produced an unsupported recording format.', 'unsupported-video-format')); return;
    }
    let blob;
    try { blob = new this.BlobClass(s.chunks, { type: mimeType }); } catch (error) {
      this._fail(s, new MotionVideoCaptureError(error?.message || 'The recorded video could not be assembled.', 'video-assembly-failed')); return;
    }
    if (!blob.size || blob.size !== s.bytes || blob.size > this.maxBytes) {
      this._fail(s, new MotionVideoCaptureError('The recorded media size is invalid.', 'invalid-video-size')); return;
    }
    this._detach(s); s.chunks.length = 0;
    s.result = Object.freeze({ blob, mimeType, captureStartMs: s.captureStartMs, captureEndMs: s.captureEndMs,
      durationMs: s.captureEndMs - s.captureStartMs, width: s.width, height: s.height,
      sampleId: s.sampleId, source: s.source, syncMethod: 'recorder-start-clock',
      startRequestMs: s.startRequestMs, startEventDelayMs: s.captureStartMs - s.startRequestMs, hasAudio: false });
    this.state = 'ready'; this.reason = null; s.done.resolve(s.result); this._notify();
  }

  stop() {
    const s = this.session;
    if (!s) return Promise.reject(new MotionVideoCaptureError('There is no video recording to stop.', 'not-recording'));
    if (!s.invalid && !['ready', 'stopping'].includes(this.state)) this._requestStop(s);
    return s.done.promise;
  }

  /** Discard unsaved media and invalidate late callbacks; owner tracks stay live. */
  cancel(reason = 'cancelled') {
    const s = this.session;
    if (s && !s.invalid && this.active) {
      this._fail(s, new MotionVideoCaptureError(`Video recording discarded: ${String(reason).replaceAll('-', ' ')}.`, String(reason)), 'cancelled');
    } else {
      if (s) { s.invalid = true; s.chunks.length = 0; s.result = null; s.bytes = 0; this._detach(s); }
      this.state = 'idle'; this.reason = null; this.session = null; this._notify();
    }
    return this.snapshot();
  }
}
