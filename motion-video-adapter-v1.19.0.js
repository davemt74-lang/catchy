/** Detector conversion for recorded video. Coordinates are never display-mirrored. */
export const VIDEO_EXTRACTOR = Object.freeze({
  name: 'mediapipe-pose-landmarker', version: '0.10.22-rc.20250304',
  model: 'pose_landmarker_lite-float16-1', adapter: 'pinch-video-mediapipe-v1',
  hands: Object.freeze({ name: 'mediapipe-hand-landmarker', version: '0.10.22-rc.20250304',
    model: 'hand_landmarker-float16-1', adapter: 'pinch-video-anatomical-wrists-v1' }),
});

const finite = value => typeof value === 'number' && Number.isFinite(value);
const probability = (value, fallback = 0) => finite(value) && value >= 0 && value <= 1 ? value : fallback;
const emptyHands = () => ({ left: null, right: null });
const bodyPoint = point => point && finite(point.x) && finite(point.y) && Math.abs(point.x) <= 4 && Math.abs(point.y) <= 4
  ? { x: point.x, y: point.y, z: finite(point.z) && Math.abs(point.z) <= 100 ? point.z : null,
    visibility: probability(point.visibility),
    // MediaPipe JS omits presence in its NormalizedLandmark output. Use its
    // observed visibility as a conservative proxy, never an invented 1.
    presence: probability(point.presence, probability(point.visibility)) } : null;
const handPoint = point => point && finite(point.x) && finite(point.y) && Math.abs(point.x) <= 4 && Math.abs(point.y) <= 4
  ? { x: point.x, y: point.y, z: finite(point.z) && Math.abs(point.z) <= 100 ? point.z : null, visibility: null, presence: null } : null;
const visible = point => point && finite(point.x) && finite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
  && finite(point.visibility) && point.visibility >= .55 && finite(point.presence) && point.presence >= .55;
const distance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);
const REQUIRED = Object.freeze([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]);

function torso(points, aspect) {
  if (!points || ![11, 12, 23, 24].every(i => visible(points[i]))) return null;
  const center = [11, 12, 23, 24].reduce((c, i) => ({ x: c.x + points[i].x / 4, y: c.y + points[i].y / 4 }), { x: 0, y: 0 });
  const scale = Math.max(distance(points[11], points[12], aspect), distance(points[11], points[23], aspect), distance(points[12], points[24], aspect));
  return scale >= .035 ? { center, scale } : null;
}

/** Anatomical side is assigned by observed pose wrist proximity, not image side
 * or the canvas's control-continuity hand labels. Ambiguous matches stay null. */
export function videoHandChannels(result, points, { timestampMs, imageAspect = 4 / 3 } = {}) {
  const channels = emptyHands(), geometry = torso(points, imageAspect);
  if (!geometry || !finite(timestampMs)) return channels;
  const landmarks = result?.landmarks;
  if (!Array.isArray(landmarks)) return channels;
  const candidates = landmarks.slice(0, 2).map((hand, index) => {
    const category = (result.handedness || result.handednesses)?.[index]?.[0];
    const confidence = probability(category?.score);
    if (!Array.isArray(hand) || hand.length !== 21 || confidence < .55) return null;
    const mapped = hand.map(handPoint);
    return mapped[0] ? { confidence, landmarks: mapped, t_ms: timestampMs } : null;
  }).filter(Boolean);
  const limit = Math.max(.04, Math.min(.22, geometry.scale * .65));
  const ambiguity = Math.max(.008, geometry.scale * .07), choices = [];
  for (let index = 0; index < candidates.length; index++) {
    const wrist = candidates[index].landmarks[0];
    const left = visible(points[15]) ? distance(wrist, points[15], imageAspect) : Infinity;
    const right = visible(points[16]) ? distance(wrist, points[16], imageAspect) : Infinity;
    if (Math.abs(left - right) <= ambiguity) continue;
    // A second detection near the same wrist must not be reassigned to the
    // other hand merely because the best channel has already been claimed.
    const side = left < right ? 'left' : 'right', d = Math.min(left, right);
    if (d <= limit) choices.push({ index, side, distance: d });
  }
  choices.sort((a, b) => a.distance - b.distance);
  const assigned = new Set();
  for (const choice of choices) {
    if (assigned.has(choice.index) || channels[choice.side]) continue;
    if (choices.some(other => other.index !== choice.index && other.side === choice.side && Math.abs(other.distance - choice.distance) <= ambiguity)) continue;
    channels[choice.side] = candidates[choice.index]; assigned.add(choice.index);
  }
  return channels;
}

export function adaptVideoResults(raw, { timestampMs, imageAspect = 4 / 3 } = {}) {
  if (!finite(timestampMs) || timestampMs < 0 || !finite(imageAspect) || imageAspect < .25 || imageAspect > 4) throw new Error('Invalid recorded-video frame geometry or timestamp.');
  const poseResult = raw?.pose || raw?.poseResult || {}, handResult = raw?.hands || raw?.handResult || {};
  const people = Array.isArray(poseResult.landmarks) ? poseResult.landmarks : [];
  const count = Math.min(2, people.length);
  if (count !== 1) return { t_ms: timestampMs, body: null, hands: emptyHands(), participant_count: count };
  const rawPoints = people[0];
  const points = Array.isArray(rawPoints) && rawPoints.length === 33 ? rawPoints.map(bodyPoint) : null;
  return { t_ms: timestampMs, body: points ? { t_ms: timestampMs, landmarks: points } : null,
    hands: points ? videoHandChannels(handResult, points, { timestampMs, imageAspect }) : emptyHands(), participant_count: 1 };
}

/** Inspect observed evidence only. Missing frames are not interpolated. */
export function summarizeVideoQuality(frames, { durationMs, sampledHz = 20, timestampSource = 'media-time', imageAspect = 4 / 3 } = {}) {
  const reasons = new Set(), intervals = [], intervalMs = 1000 / sampledHz;
  const issue = (reason, start, end, missing = []) => {
    reasons.add(reason);
    const last = intervals.at(-1), joints = [...new Set(missing)].sort((a, b) => a - b);
    if (last?.reason === reason && start <= last.end_ms + .001 && JSON.stringify(last.missing_joints) === JSON.stringify(joints)) last.end_ms = Math.max(last.end_ms, end);
    else intervals.push({ start_ms: Math.max(0, start), end_ms: Math.min(durationMs, Math.max(start, end)), reason, missing_joints: joints });
  };
  let previous = null, priorGeometry = null;
  for (let index = 0; index < frames.length; index++) {
    const frame = frames[index], end = Math.min(durationMs, frames[index + 1]?.t_ms ?? frame.t_ms + intervalMs);
    if (previous !== null && frame.t_ms - previous > 600) { issue('tracking-gap', previous, frame.t_ms); priorGeometry = null; }
    const points = frame.body?.landmarks;
    if (frame.participant_count > 1) { issue('ambiguous-participants', frame.t_ms, end); priorGeometry = null; }
    else if (frame.participant_count !== 1 || !points) { issue('body-not-observed', frame.t_ms, end); priorGeometry = null; }
    else {
      const missing = REQUIRED.filter(i => !visible(points[i]));
      if (missing.length) issue('required-joints-not-visible', frame.t_ms, end, missing);
      const headMissing = [0, 7, 8].filter(i => !visible(points[i]));
      if (headMissing.length > 1) issue('head-reference-not-visible', frame.t_ms, end, headMissing);
      const geometry = torso(points, imageAspect);
      if (geometry && priorGeometry) {
        const ratio = geometry.scale / priorGeometry.scale;
        if (distance(geometry.center, priorGeometry.center, imageAspect) > Math.max(.14, priorGeometry.scale * .8) || ratio > 1.75 || ratio < .57)
          issue('participant-discontinuity', frame.t_ms, end);
      }
      priorGeometry = geometry;
    }
    previous = frame.t_ms;
  }
  if (!frames.length) issue('no-decoded-frames', 0, durationMs);
  else {
    if (frames.length < 5) issue('insufficient-observed-frames', 0, durationMs);
    if (frames[0].t_ms > 600) issue('tracking-gap', 0, frames[0].t_ms);
    if (durationMs - frames.at(-1).t_ms > 600) issue('tracking-gap', frames.at(-1).t_ms, durationMs);
  }
  intervals.sort((a, b) => a.start_ms - b.start_ms || a.reason.localeCompare(b.reason));
  return { eligible: reasons.size === 0 && frames.length >= 5, interrupted: false, reasons: [...reasons],
    quality_intervals: intervals, frame_count: frames.length, sampled_hz: sampledHz,
    timestamp_source: timestampSource === 'seek-position' ? 'seek-position' : 'media-time', sampled_not_all_frames: true };
}

/** Select the last observed pose at a media time. Never bridge a >600 ms gap. */
export function videoAnalysisFrameAt(analysis, timeMs, { maxAgeMs = 600 } = {}) {
  if (!analysis || !Array.isArray(analysis.frames) || !finite(timeMs) || timeMs < 0 || timeMs > analysis.media_duration_ms) return null;
  const frames = analysis.frames; let low = 0, high = frames.length - 1, found = -1;
  while (low <= high) { const mid = (low + high) >> 1; if (frames[mid].t_ms <= timeMs) { found = mid; low = mid + 1; } else high = mid - 1; }
  if (found < 0 || timeMs - frames[found].t_ms > maxAgeMs) return null;
  return frames[found];
}

const aborted = reason => new DOMException(typeof reason === 'string' ? reason : 'Recorded-video processing was cancelled.', 'AbortError');
const checkAbort = signal => { if (signal?.aborted) throw aborted(signal.reason); };

/** One worker per processing job. Page fallback owns no camera and yields
 * between synchronous detector calls; it cannot promise target-PC throughput. */
export class VideoLandmarkDetector {
  constructor({ WorkerClass = globalThis.Worker, document = globalThis.document,
    importVision = () => import('./vendor/vision_bundle.mjs'), initTimeoutMs = 25000, frameTimeoutMs = 15000,
    setTimer = globalThis.setTimeout?.bind(globalThis), clearTimer = globalThis.clearTimeout?.bind(globalThis) } = {}) {
    this.WorkerClass = WorkerClass; this.document = document; this.importVision = importVision;
    this.initTimeoutMs = initTimeoutMs; this.frameTimeoutMs = frameTimeoutMs; this.setTimer = setTimer; this.clearTimer = clearTimer;
    this.worker = null; this.pending = null; this.pose = null; this.hands = null; this.canvases = [];
    this.closed = false; this.readyState = false; this.nextId = 0; this.lastTimestamp = -1; this.mode = null;
    this.readyPromise = null; this.pageInitialization = null; this.inferring = false;
  }
  ready({ signal } = {}) {
    if (!this.readyPromise) this.readyPromise = this._initialize(signal);
    return this.readyPromise;
  }
  _check(signal) { checkAbort(signal); if (this.closed) throw aborted(); }
  async _initialize(signal) {
    checkAbort(signal); if (this.closed) throw aborted(); if (this.readyState) return this;
    let workerError = null;
    if (this.WorkerClass) {
      try {
        this.worker = new this.WorkerClass(new URL('./motion-video-worker-v1.19.0.js', import.meta.url));
        this.worker.onmessage = event => {
          const data = event.data || {}, pending = this.pending;
          if (!pending || data.id !== pending.id) return;
          if (data.type === 'error') pending.reject(new Error(data.message || 'Recorded-video detector failed.'));
          else if (data.type === pending.type) pending.resolve(data);
        };
        this.worker.onerror = () => this.pending?.reject(new Error('Recorded-video worker could not run.'));
        const result = await this._request('init', {}, 'ready', this.initTimeoutMs, signal);
        checkAbort(signal); this.mode = `worker-${result.delegate.toLowerCase()}`; this.readyState = true; return this;
      } catch (error) {
        if (signal?.aborted || this.closed || error.name === 'AbortError') { this.close(); throw aborted(signal?.reason); }
        workerError = error; this.worker?.terminate(); this.worker = null;
      }
    }
    try { await this._pageReadyBounded(signal); }
    catch (error) { this.close(); if (error.name === 'AbortError' || signal?.aborted) throw aborted(signal?.reason);
      throw new Error(`Recorded-video processing is unavailable: ${error.message}${workerError ? ` (background: ${workerError.message})` : ''}`); }
    this._check(signal);
    this.readyState = true; return this;
  }
  _pageReadyBounded(signal) {
    return new Promise((resolve, reject) => {
      let timer = null, settled = false;
      const finish = (error, value) => {
        if (settled) return; settled = true; this.clearTimer(timer); signal?.removeEventListener('abort', onAbort);
        this.pageInitialization = null; if (error) reject(error); else resolve(value);
      };
      const onAbort = () => finish(aborted(signal.reason));
      this.pageInitialization = { reject: error => finish(error) };
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = this.setTimer(() => finish(new Error('Page video detector initialization timed out.')), this.initTimeoutMs);
      if (signal?.aborted) onAbort();
      this._readyPage(signal).then(value => finish(null, value), error => finish(error));
    });
  }
  _request(type, payload, responseType, timeout, signal, transfer = []) {
    checkAbort(signal); if (this.closed) return Promise.reject(aborted());
    if (this.pending) return Promise.reject(new Error('A recorded-video frame is already in flight.'));
    const id = ++this.nextId;
    return new Promise((resolve, reject) => {
      let timer;
      const cleanup = () => { this.clearTimer(timer); signal?.removeEventListener('abort', onAbort); if (this.pending?.id === id) this.pending = null; };
      const done = value => { cleanup(); resolve(value); }, fail = error => { cleanup(); reject(error); };
      const onAbort = () => fail(aborted(signal.reason));
      this.pending = { id, type: responseType, resolve: done, reject: fail };
      signal?.addEventListener('abort', onAbort, { once: true });
      timer = this.setTimer(() => fail(new Error(`Recorded-video ${type === 'init' ? 'initialization' : 'frame processing'} timed out.`)), timeout);
      try { this.worker.postMessage({ type, id, ...payload }, transfer); } catch (error) { fail(error); }
    });
  }
  async _readyPage(signal) {
    if (!this.document?.createElement) throw new Error('No supported video processing context is available.');
    const visionModule = await this.importVision(); this._check(signal);
    const base = new URL('./vendor/', import.meta.url), vision = await visionModule.FilesetResolver.forVisionTasks(new URL('wasm', base).href);
    this._check(signal);
    const makeCanvas = () => {
      const canvas = this.document.createElement('canvas'); canvas.width = 640; canvas.height = 480;
      if (!canvas.getContext('webgl2')) throw new Error('Body processing requires WebGL2.');
      this.canvases.push(canvas); return canvas;
    };
    const load = async delegate => {
      const pose = await visionModule.PoseLandmarker.createFromOptions(vision, { canvas: makeCanvas(), runningMode: 'VIDEO', numPoses: 2,
        minPoseDetectionConfidence: .6, minPosePresenceConfidence: .6, minTrackingConfidence: .6, outputSegmentationMasks: false,
        baseOptions: { modelAssetPath: new URL('pose_landmarker_lite.task', base).href, delegate } });
      try { this._check(signal); } catch (error) { try { pose.close(); } catch { /* Late cancelled model. */ } throw error; }
      this.pose = pose;
      const hands = await visionModule.HandLandmarker.createFromOptions(vision, { canvas: makeCanvas(), runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .6,
        baseOptions: { modelAssetPath: new URL('hand_landmarker.task', base).href, delegate } });
      try { this._check(signal); } catch (error) { try { hands.close(); } catch { /* Late cancelled model. */ } throw error; }
      this.hands = hands;
      const blank = this.document.createElement('canvas'); blank.width = blank.height = 64;
      const ctx = blank.getContext('2d'); if (!ctx) throw new Error('Video preprocessing canvas is unavailable.');
      ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 64, 64);
      try { this.pose.detectForVideo(blank, 0); this.hands.detectForVideo(blank, 0); }
      finally { blank.width = blank.height = 0; }
      this.mode = `page-${delegate.toLowerCase()}`;
    };
    try { await load('GPU'); } catch (error) { this._releasePage(); checkAbort(signal); if (this.closed) throw aborted(); await load('CPU'); }
  }
  async infer(bitmap, timestampMs, { signal } = {}) {
    checkAbort(signal); if (this.closed || !this.readyState) throw new Error('Recorded-video detector is not ready.');
    if (this.inferring) throw new Error('A recorded-video frame is already in flight.');
    if (!finite(timestampMs) || timestampMs < 0 || timestampMs <= this.lastTimestamp) throw new Error('Video detector timestamps must increase.');
    this.lastTimestamp = timestampMs; this.inferring = true;
    try {
      if (this.worker) {
        const result = await this._request('frame', { bitmap, timestampMs }, 'result', this.frameTimeoutMs, signal, [bitmap]);
        return result.result;
      }
      // Warm-up uses detector time zero; adding a constant one millisecond
      // preserves original media PTS while satisfying detector monotonicity.
      await new Promise(resolve => this.setTimer(resolve, 0)); this._check(signal);
      const pose = this.pose.detectForVideo(bitmap, timestampMs + 1);
      await new Promise(resolve => this.setTimer(resolve, 0)); this._check(signal);
      const hands = this.hands.detectForVideo(bitmap, timestampMs + 1);
      return { pose, hands };
    } catch (error) { this.close(); throw error; }
    finally { this.inferring = false; }
  }
  _releasePage() {
    try { this.pose?.close(); } catch { /* Continue releasing. */ }
    try { this.hands?.close(); } catch { /* Continue releasing. */ }
    this.pose = this.hands = null;
    for (const canvas of this.canvases) { try { canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Already released. */ } canvas.width = canvas.height = 0; }
    this.canvases = [];
  }
  close() {
    if (this.closed) return; this.closed = true; this.readyState = false;
    this.pending?.reject(aborted());
    this.pageInitialization?.reject(aborted());
    if (this.worker) { try { this.worker.postMessage({ type: 'close' }); } catch { /* May already be gone. */ } this.worker.terminate(); this.worker = null; }
    this._releasePage();
  }
}
