/** Local, bounded recorded-video analysis. This module has no camera, store,
 * recognizer, live event or external-action capability. */
import { motionId, validateExtractor } from './motion-contract-v1.19.0.js';
import { VIDEO_ANALYSIS_VERSION, VIDEO_RECORD_VERSION, validateVideoRecord, validateVideoBlob,
  validateVideoAnalysis, VIDEO_LIMITS } from './motion-video-contract-v1.19.0.js';
import { VIDEO_EXTRACTOR, VideoLandmarkDetector, adaptVideoResults, summarizeVideoQuality } from './motion-video-adapter-v1.19.0.js';
import { prepareRecordedMedia, seekRecordedMedia } from './motion-video-media-v1.19.0.js';

const finite = value => typeof value === 'number' && Number.isFinite(value);
const abortError = reason => reason instanceof Error ? reason
  : new DOMException(typeof reason === 'string' ? reason : 'Recorded-video processing was cancelled.', 'AbortError');
const checkAbort = signal => { if (signal?.aborted) throw abortError(signal.reason); };
const closeBitmap = bitmap => { try { bitmap?.close?.(); } catch { /* Already transferred or closed. */ } };
const timeoutError = message => { const error = new Error(message); error.name = 'TimeoutError'; return error; };

function bounded(promise, { signal, timeoutMs, setTimer, clearTimer, message, late = () => {} }) {
  return new Promise((resolve, reject) => {
    let settled = false, timer = null;
    const finish = (error, value) => {
      if (settled) { if (!error) late(value); return; }
      settled = true; if (timer !== null) clearTimer(timer); signal?.removeEventListener('abort', aborted);
      if (error) reject(error); else resolve(value);
    };
    const aborted = () => finish(abortError(signal.reason));
    if (signal?.aborted) aborted(); else signal?.addEventListener('abort', aborted, { once: true });
    if (!settled && timeoutMs) timer = setTimer(() => finish(timeoutError(message)), timeoutMs);
    Promise.resolve(promise).then(value => finish(null, value), error => finish(error));
  });
}

/** Seek-sampled decoding, not an all-encoded-frames demuxer. A callback's
 * original mediaTime is used when available; seek-position fallback is explicit.
 * The video is paused while detectors work, so inference speed cannot change
 * the recorded motion's timing. */
export class BrowserVideoFrameReader {
  constructor({ document = globalThis.document, URL = globalThis.URL,
    createImageBitmap = globalThis.createImageBitmap?.bind(globalThis),
    setTimer = globalThis.setTimeout?.bind(globalThis), clearTimer = globalThis.clearTimeout?.bind(globalThis),
    decodeTimeoutMs = 10000, frameCallbackTimeoutMs = 150 } = {}) {
    this.document = document; this.URL = URL; this.createImageBitmap = createImageBitmap;
    this.setTimer = setTimer; this.clearTimer = clearTimer; this.decodeTimeoutMs = decodeTimeoutMs;
    this.frameCallbackTimeoutMs = frameCallbackTimeoutMs; this.video = null; this.url = null;
    this.closed = false; this.opened = false; this.reading = false; this.clip = null;
    this.durationMs = null; this.bitmaps = new Set(); this.pending = new Set(); this.callbacks = new Set();
    this.controller = new AbortController(); this.latestMediaTime = null; this.seekPositionOnly = false;
  }
  _check(signal) { checkAbort(signal); checkAbort(this.controller.signal); if (this.closed) throw abortError(); }
  _event(types, predicate, signal, message) {
    return new Promise((resolve, reject) => {
      const video = this.video; let timer = null, settled = false;
      const finish = error => {
        if (settled) return; settled = true;
        if (timer !== null) this.clearTimer(timer);
        for (const type of types) video.removeEventListener(type, onEvent);
        video.removeEventListener('error', onError); signal?.removeEventListener('abort', onAbort);
        this.controller.signal.removeEventListener('abort', onClose); this.pending.delete(onClose);
        if (error) reject(error); else resolve();
      };
      const onEvent = () => { if (predicate()) finish(); };
      const onError = () => finish(new Error('The recorded video could not be decoded by this browser.'));
      const onAbort = () => finish(abortError(signal.reason));
      const onClose = () => finish(abortError(this.controller.signal.reason));
      for (const type of types) video.addEventListener(type, onEvent);
      video.addEventListener('error', onError); signal?.addEventListener('abort', onAbort, { once: true });
      this.controller.signal.addEventListener('abort', onClose, { once: true }); this.pending.add(onClose);
      timer = this.setTimer(() => finish(timeoutError(message)), this.decodeTimeoutMs);
      if (signal?.aborted) onAbort(); else if (this.closed) onClose(); else onEvent();
    });
  }
  _watchFrame() {
    const video = this.video;
    if (!video?.requestVideoFrameCallback) return null;
    let id = null, settled = false, resolve;
    const promise = new Promise(done => { resolve = done; });
    const cancel = () => {
      if (settled) return; settled = true;
      if (id !== null) { try { video.cancelVideoFrameCallback?.(id); } catch { /* Detached. */ } }
      this.callbacks.delete(cancel); resolve(null);
    };
    this.callbacks.add(cancel);
    try {
      id = video.requestVideoFrameCallback((_, metadata) => {
        if (settled) return; settled = true; this.callbacks.delete(cancel);
        const time = finite(metadata?.mediaTime) && metadata.mediaTime >= 0 ? metadata.mediaTime * 1000 : null;
        if (time !== null) this.latestMediaTime = time;
        resolve(time);
      });
    } catch { cancel(); }
    return { promise, cancel };
  }
  async open({ blob, clip, signal } = {}) {
    this._check(signal);
    if (this.video || this.opened) throw new Error('The recorded-video reader is already open.');
    if (!this.document?.createElement || !this.URL?.createObjectURL || typeof this.createImageBitmap !== 'function')
      throw new Error('This browser does not support local video frame processing.');
    this.clip = clip;
    const video = this.document.createElement('video'); this.video = video;
    video.muted = true; video.playsInline = true; video.preload = 'auto'; video.autoplay = false;
    video.setAttribute('aria-hidden', 'true'); video.tabIndex = -1;
    // Keep a tiny renderable surface: display:none suppresses frame callbacks in
    // some browsers. The original camera element is never touched.
    Object.assign(video.style, { position: 'fixed', width: '2px', height: '2px', bottom: '0', right: '0',
      opacity: '0.001', pointerEvents: 'none', zIndex: '-1' });
    this.document.body?.appendChild(video);
    const initialFrame = this._watchFrame();
    try {
      const loaded = this._event(['loadedmetadata', 'loadeddata', 'canplay'],
        () => video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0, signal, 'Loading the recorded video timed out.');
      loaded.catch(() => {});
      this.url = this.URL.createObjectURL(blob); video.src = this.url; video.load(); await loaded;
      this._check(signal); video.pause();
      if (video.videoWidth !== clip.width || video.videoHeight !== clip.height) throw new Error('Decoded video dimensions do not match the recorded clip.');
      const prepared = await bounded(prepareRecordedMedia(video, { durationMs: clip.duration_ms,
        signal: this.controller.signal, setTimer: this.setTimer, clearTimer: this.clearTimer }), {
        signal, setTimer: this.setTimer, clearTimer: this.clearTimer });
      this._check(signal); this.durationMs = prepared.durationMs;
      if (!finite(this.durationMs) || this.durationMs <= 0 || this.durationMs > VIDEO_LIMITS.maxDurationMs) throw new Error('The decoded video duration is invalid.');
      if (initialFrame) {
        await bounded(initialFrame.promise, { signal, timeoutMs: this.frameCallbackTimeoutMs,
          setTimer: this.setTimer, clearTimer: this.clearTimer, message: 'Initial media timestamp unavailable.' }).catch(error => {
          if (error.name !== 'TimeoutError') throw error;
        });
        initialFrame.cancel();
      }
      this._check(signal); this.opened = true;
      return { durationMs: this.durationMs, width: video.videoWidth, height: video.videoHeight, preparation: prepared.method };
    } catch (error) { initialFrame?.cancel(); this.close(); throw error; }
  }
  async readFrame(targetMs, { signal } = {}) {
    this._check(signal);
    if (!this.opened || !this.video) throw new Error('Open the recorded video before reading frames.');
    if (this.reading) throw new Error('Only one recorded-video frame may be decoded at a time.');
    if (!finite(targetMs) || targetMs < 0 || targetMs >= this.durationMs) throw new Error('The requested video timestamp is outside the clip.');
    this.reading = true; const video = this.video, onAbort = () => this.close();
    signal?.addEventListener('abort', onAbort, { once: true });
    let callback = null;
    try {
      let mediaTime = null;
      if (Math.abs(video.currentTime * 1000 - targetMs) < .001 && video.readyState >= 2 && !video.seeking) {
        mediaTime = this.latestMediaTime;
      } else {
        callback = this.seekPositionOnly ? null : this._watchFrame();
        await seekRecordedMedia(video, targetMs, { signal: this.controller.signal, timeoutMs: this.decodeTimeoutMs,
          setTimer: this.setTimer, clearTimer: this.clearTimer }); this._check(signal);
        if (callback) {
          try {
            mediaTime = await bounded(callback.promise, { signal, timeoutMs: this.frameCallbackTimeoutMs,
              setTimer: this.setTimer, clearTimer: this.clearTimer, message: 'Media frame timestamp unavailable.' });
          } catch (error) { if (error.name !== 'TimeoutError') throw error; }
        }
      }
      callback?.cancel(); callback = null; this._check(signal);
      // Once frame callbacks fail, keep one explicit approximate timing mode.
      // Mixing later PTS with earlier seek positions could move time backwards
      // in a low-frame-rate clip even though the seeks are sequential.
      if (mediaTime === null) this.seekPositionOnly = true;
      const timestampSource = this.seekPositionOnly ? 'seek-position' : 'media-time';
      const timestampMs = this.seekPositionOnly ? video.currentTime * 1000 : mediaTime;
      if (!finite(timestampMs) || timestampMs < 0 || timestampMs > this.clip.duration_ms)
        throw new Error('The decoded frame has an invalid media timestamp.');
      const bitmap = await bounded(this.createImageBitmap(video), { signal: this.controller.signal,
        timeoutMs: this.decodeTimeoutMs, setTimer: this.setTimer, clearTimer: this.clearTimer,
        message: 'Copying the recorded-video frame timed out.', late: closeBitmap });
      if (signal?.aborted || this.closed) { closeBitmap(bitmap); this._check(signal); }
      this.bitmaps.add(bitmap);
      return { bitmap, timestampMs, timestampSource };
    } catch (error) { this.close(); throw error; }
    finally { callback?.cancel(); signal?.removeEventListener('abort', onAbort); this.reading = false; }
  }
  release(frame) { if (frame?.bitmap) { this.bitmaps.delete(frame.bitmap); closeBitmap(frame.bitmap); } }
  close() {
    if (this.closed) return; this.closed = true; this.opened = false; this.controller.abort('Recorded-video reader closed.');
    for (const cancel of [...this.callbacks]) cancel();
    for (const cancel of [...this.pending]) cancel();
    for (const bitmap of this.bitmaps) closeBitmap(bitmap); this.bitmaps.clear();
    if (this.video) { try { this.video.pause(); this.video.removeAttribute('src'); this.video.load(); this.video.remove(); } catch { /* Detached decoder. */ } this.video = null; }
    if (this.url) { this.URL.revokeObjectURL(this.url); this.url = null; }
    this.latestMediaTime = null;
  }
}

export class VideoMotionProcessor {
  constructor({ onProgress = () => {}, readerFactory = () => new BrowserVideoFrameReader(),
    detectorFactory = () => new VideoLandmarkDetector(), sampledHz = 20,
    extractor = VIDEO_EXTRACTOR,
    id = motionId, now = () => new Date().toISOString(), timeoutMs = 180000,
    setTimer = globalThis.setTimeout?.bind(globalThis), clearTimer = globalThis.clearTimeout?.bind(globalThis) } = {}) {
    if (!finite(sampledHz) || sampledHz < 1 || sampledHz > 30) throw new Error('Video processing sampling must be 1–30 Hz.');
    if (!finite(timeoutMs) || timeoutMs < 1 || timeoutMs > 600000) throw new Error('Video processing requires a bounded timeout.');
    this.onProgress = onProgress; this.readerFactory = readerFactory; this.detectorFactory = detectorFactory;
    this.sampledHz = sampledHz; this.id = id; this.now = now; this.timeoutMs = timeoutMs;
    this.extractor = validateExtractor(extractor);
    this.setTimer = setTimer; this.clearTimer = clearTimer; this.job = null; this.disposed = false;
  }
  get active() { return this.job !== null; }
  _progress(job, state, message, mediaTimeMs = null) {
    if (this.job !== job || job.terminal) return;
    if (['complete', 'cancelled', 'error'].includes(state)) job.terminal = true;
    try { this.onProgress({ state, processed: job.processed, total: job.total,
      progress: state === 'complete' ? 1 : job.total ? Math.min(1, job.decoded / job.total) : 0,
      mediaTimeMs, message }); } catch { /* Observers cannot affect analysis. */ }
  }
  _release(job) {
    try { job.reader?.close(); } catch { /* Continue cleanup. */ }
    try { job.detector?.close(); } catch { /* Continue cleanup. */ }
    closeBitmap(job.bitmap); job.bitmap = null;
  }
  cancel(reason = 'Recorded-video processing was cancelled.') { if (this.job) this.job.controller.abort(abortError(reason)); }
  dispose() { this.disposed = true; this.cancel('Recorded-video processor disposed.'); }
  async process({ blob, clip, sample, signal } = {}) {
    if (this.disposed) throw new Error('The recorded-video processor has been disposed.');
    if (this.job) throw new Error('A recorded-video analysis is already in progress.');
    const job = { controller: new AbortController(), reader: null, detector: null, bitmap: null,
      processed: 0, decoded: 0, total: 0, terminal: false };
    this.job = job; const ownSignal = job.controller.signal;
    const onAbort = () => job.controller.abort(abortError(signal.reason));
    const onCancelled = () => this._release(job);
    signal?.addEventListener('abort', onAbort, { once: true }); ownSignal.addEventListener('abort', onCancelled, { once: true });
    const timer = this.setTimer(() => job.controller.abort(timeoutError('Recorded-video processing timed out. Try a shorter recording.')), this.timeoutMs);
    try {
      this._progress(job, 'loading', 'Checking the local recording and loading body and hand models.');
      if (signal?.aborted) onAbort(); checkAbort(ownSignal);
      const validated = validateVideoRecord({ contract: VIDEO_RECORD_VERSION, record_id: sample?.sample_id, sample, clip, analysis: null });
      if (!validated.clip) throw new Error('A saved video clip is required for recorded-video processing.');
      const safeClip = validated.clip, safeSample = validated.sample;
      await bounded(validateVideoBlob(blob, safeClip), { signal: ownSignal, setTimer: this.setTimer, clearTimer: this.clearTimer });
      checkAbort(ownSignal);
      job.reader = this.readerFactory(); job.detector = this.detectorFactory();
      const info = await bounded(job.reader.open({ blob, clip: safeClip, signal: ownSignal }), {
        signal: ownSignal, setTimer: this.setTimer, clearTimer: this.clearTimer }); checkAbort(ownSignal);
      if (!finite(info?.durationMs) || info.durationMs <= 0 || info.durationMs > safeClip.duration_ms)
        throw new Error('The frame reader returned an invalid video duration.');
      await bounded(job.detector.ready({ signal: ownSignal }), {
        signal: ownSignal, setTimer: this.setTimer, clearTimer: this.clearTimer }); checkAbort(ownSignal);
      const interval = 1000 / this.sampledHz, frames = [];
      job.total = Math.ceil(info.durationMs / interval); let timestampSource = 'media-time';
      for (let index = 0; index < job.total; index++) {
        checkAbort(ownSignal); const target = index * interval;
        this._progress(job, 'decoding', 'Decoding a sampled frame from the original video timeline.', target);
        let frame;
        try {
          frame = await bounded(job.reader.readFrame(target, { signal: ownSignal }), {
            signal: ownSignal, setTimer: this.setTimer, clearTimer: this.clearTimer,
            late: value => { closeBitmap(value?.bitmap); try { job.reader.release?.(value); } catch { /* Cancelled decoder. */ } }
          }); job.bitmap = frame?.bitmap; checkAbort(ownSignal);
          if (!frame?.bitmap || !finite(frame.timestampMs) || frame.timestampMs < 0 || frame.timestampMs > safeClip.duration_ms
            || !['media-time', 'seek-position'].includes(frame.timestampSource)) throw new Error('The video decoder returned an invalid frame.');
          if (frame.timestampSource === 'seek-position') timestampSource = 'seek-position';
          const previous = frames.at(-1)?.t_ms;
          if (previous !== undefined && frame.timestampMs < previous) throw new Error('Decoded media timestamps moved backwards; analysis was stopped.');
          // Seeking more frequently than a clip's encoded frame rate can return
          // the same PTS twice. It is one observation, not a new motion sample.
          if (frame.timestampMs === previous) { job.decoded++; continue; }
          this._progress(job, 'processing', 'Mapping body and anatomical hand landmarks.', frame.timestampMs);
          const raw = await bounded(job.detector.infer(frame.bitmap, frame.timestampMs, { signal: ownSignal }), {
            signal: ownSignal, setTimer: this.setTimer, clearTimer: this.clearTimer }); checkAbort(ownSignal);
          frames.push(adaptVideoResults(raw, { timestampMs: frame.timestampMs, imageAspect: safeSample.image_aspect }));
          job.processed++; job.decoded++;
        } finally {
          if (frame) { try { job.reader.release?.(frame); } finally { closeBitmap(frame.bitmap); } }
          job.bitmap = null;
        }
        // The page fallback must return control between frames as well as before
        // inference. No callback, playback speed or wall clock changes t_ms.
        await bounded(new Promise(resolve => this.setTimer(resolve, 0)), { signal: ownSignal,
          setTimer: this.setTimer, clearTimer: this.clearTimer });
      }
      checkAbort(ownSignal);
      const analysis = validateVideoAnalysis({ contract: VIDEO_ANALYSIS_VERSION, analysis_id: this.id(),
        sample_id: safeSample.sample_id, clip_id: safeClip.clip_id, video_sha256: safeClip.sha256,
        source: 'recorded-video', origin_source: safeClip.source, topology: 'pose33', coordinates: 'camera_image_normalized',
        image_aspect: safeSample.image_aspect, display_mirrored: safeSample.display_mirrored,
        extractor: structuredClone(this.extractor), created_at: this.now(), media_duration_ms: safeClip.duration_ms,
        frames, diagnostics: summarizeVideoQuality(frames, { durationMs: safeClip.duration_ms,
          sampledHz: this.sampledHz, timestampSource, imageAspect: safeSample.image_aspect }) });
      validateVideoRecord({ contract: VIDEO_RECORD_VERSION, record_id: safeSample.sample_id, sample: safeSample, clip: safeClip, analysis });
      checkAbort(ownSignal); this._progress(job, 'complete', analysis.diagnostics.eligible
        ? 'Recorded-video analysis is ready for review.' : 'Analysis finished with tracking gaps to review.', frames.at(-1)?.t_ms ?? null);
      return analysis;
    } catch (error) {
      const cancelled = ownSignal.aborted && ownSignal.reason?.name !== 'TimeoutError';
      this._progress(job, cancelled ? 'cancelled' : 'error', error?.message || 'Recorded-video processing failed.');
      throw error;
    } finally {
      this.clearTimer(timer); signal?.removeEventListener('abort', onAbort); ownSignal.removeEventListener('abort', onCancelled);
      this._release(job); if (this.job === job) this.job = null;
    }
  }
}
