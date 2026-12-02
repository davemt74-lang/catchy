import { BODY_CONNECTIONS } from './body-pose-v1.19.0.js';

export const CATCH_REVIEW_LIMITS = Object.freeze({ frames: 180, durationMs: 6000, captureAgeMs: 500 });
const SIDES = ['left', 'right'];
const HAND_CONNECTIONS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const finite = Number.isFinite;
const copy = value => value == null ? value : structuredClone(value);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const inside = point => point && finite(point.x) && finite(point.y)
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;

function landmark(point, body = false) {
  if (!point || !finite(point.x) || !finite(point.y) || Math.abs(point.x) > 10 || Math.abs(point.y) > 10) return null;
  const value = { x: point.x, y: point.y, z: finite(point.z) && Math.abs(point.z) <= 10 ? point.z : 0 };
  if (body) value.visible = point.visible === true;
  return value;
}

function cleanHands(hands) {
  return Object.fromEntries(SIDES.map(side => {
    const hand = hands?.[side];
    return [side, Array.isArray(hand?.landmarks) ? {
      landmarks: hand.landmarks.slice(0, 21).map(point => landmark(point)),
    } : null];
  }));
}

function cleanPose(pose, receivedAt) {
  if (!Array.isArray(pose?.landmarks) || !finite(pose.timestamp) || pose.timestamp < 0
    || pose.timestamp > receivedAt || receivedAt - pose.timestamp > 700) return null;
  return { timestamp: pose.timestamp, landmarks: pose.landmarks.slice(0, 33).map(point => landmark(point, true)) };
}

const clipMetadata = clip => clip ? {
  id: clip.id, source: 'camera', startAt: clip.startAt, endAt: clip.endAt,
  durationMs: clip.endAt - clip.startAt,
  releaseAt: clip.releaseAt, releaseOffsetMs: clip.releaseAt - clip.startAt,
  confirmedAt: clip.confirmedAt, loadStartedAt: clip.loadStartedAt,
  frameCount: clip.frames.length, outcome: clip.outcome,
} : null;

/**
 * An optional in-memory review of accepted camera observations. Only numeric
 * skeleton coordinates are copied: no video, DOM, media stream or game input.
 * Capture/receipt provenance is retained; scrubbing never interpolates poses.
 */
export class CatchSkeletonReview {
  constructor({ enabled = false, maxFrames = CATCH_REVIEW_LIMITS.frames, maxDurationMs = CATCH_REVIEW_LIMITS.durationMs } = {}) {
    this.maxFrames = finite(maxFrames) ? clamp(Math.floor(maxFrames), 2, CATCH_REVIEW_LIMITS.frames) : CATCH_REVIEW_LIMITS.frames;
    this.maxDurationMs = finite(maxDurationMs) ? clamp(maxDurationMs, 200, CATCH_REVIEW_LIMITS.durationMs) : CATCH_REVIEW_LIMITS.durationMs;
    this.enabled = !!enabled;
    this.frames = []; this.clip = null; this.lastCapture = -Infinity; this.lastReceipt = -Infinity;
  }

  setEnabled(enabled) {
    this.enabled = !!enabled;
    if (!this.enabled) this.clear();
    return this.snapshot();
  }

  observe({ hands = {}, pose = null, capturedAt, receivedAt, source = 'camera', aspect = 4 / 3 } = {}) {
    if (!this.enabled || source !== 'camera' || !finite(capturedAt) || !finite(receivedAt)
      || capturedAt < 0 || capturedAt <= this.lastCapture || receivedAt < capturedAt
      || receivedAt < this.lastReceipt || receivedAt - capturedAt > CATCH_REVIEW_LIMITS.captureAgeMs
      || !finite(aspect) || aspect <= 0 || aspect > 5) return false;
    this.lastCapture = capturedAt; this.lastReceipt = receivedAt;
    this.frames.push({ source: 'camera', capturedAt, receivedAt, aspect,
      hands: cleanHands(hands), pose: cleanPose(pose, receivedAt) });
    const from = capturedAt - this.maxDurationMs;
    this.frames = this.frames.filter(frame => frame.capturedAt >= from).slice(-this.maxFrames);
    return true;
  }

  finish(report) {
    if (!this.enabled || report?.source !== 'camera' || !finite(report.onsetAt)
      || !finite(report.releasedAt) || report.onsetAt < 0 || report.releasedAt <= report.onsetAt) return null;
    const id = `${report.hand || 'right'}:${report.onsetAt}:${report.releasedAt}`;
    if (this.clip?.id === id) return clipMetadata(this.clip);
    const loadStartedAt = finite(report.loadStartedAt) && report.loadStartedAt >= 0
      && report.loadStartedAt <= report.onsetAt ? report.loadStartedAt : null;
    const observedFrom = loadStartedAt !== null ? loadStartedAt - 200
      : finite(report.observedFrom) && report.observedFrom >= 0 && report.observedFrom <= report.onsetAt
        ? report.observedFrom - 200 : report.onsetAt - 2500;
    const earliest = Math.max(report.releasedAt - this.maxDurationMs, observedFrom);
    const frames = this.frames.filter(frame => frame.capturedAt >= earliest && frame.capturedAt <= report.releasedAt);
    if (frames.length < 2 || frames[0].capturedAt > report.onsetAt || frames.at(-1).capturedAt < report.onsetAt) return null;
    this.clip = { id, frames: copy(frames), startAt: frames[0].capturedAt,
      endAt: frames.at(-1).capturedAt, releaseAt: report.onsetAt, confirmedAt: report.releasedAt, loadStartedAt,
      outcome: typeof report.outcome === 'string' ? report.outcome.slice(0, 60) : 'released' };
    return clipMetadata(this.clip);
  }

  snapshot() { return { enabled: this.enabled, bufferedFrames: this.frames.length, clip: clipMetadata(this.clip) }; }

  sampleAt(offsetMs) {
    if (!this.enabled || !this.clip || !finite(offsetMs)) return null;
    const offset = clamp(offsetMs, 0, this.clip.endAt - this.clip.startAt);
    const at = this.clip.startAt + offset;
    let frame = this.clip.frames[0];
    for (const candidate of this.clip.frames) {
      if (candidate.capturedAt > at) break;
      frame = candidate;
    }
    const gap = at - frame.capturedAt > CATCH_REVIEW_LIMITS.captureAgeMs;
    return { ...copy(frame), ...(gap ? { hands: { left: null, right: null }, pose: null } : {}),
      offsetMs: offset, frameOffsetMs: frame.capturedAt - this.clip.startAt,
      releaseOffsetMs: this.clip.releaseAt - this.clip.startAt,
      isRelease: Math.abs(at - this.clip.releaseAt) <= 16, gap };
  }

  clear({ keepClip = false } = {}) {
    this.frames = []; this.lastCapture = -Infinity; this.lastReceipt = -Infinity;
    if (!keepClip) this.clip = null;
    return this.snapshot();
  }
}

/** Draw an exact recorded skeleton frame; this helper cannot record or play the game. */
export function drawCatchSkeletonReview(context, frame, { width, height, dpr = 1 } = {}) {
  if (!context || !finite(width) || !finite(height) || width <= 0 || height <= 0) return false;
  const ratio = finite(dpr) ? clamp(dpr, 1, 2) : 1;
  if (context.canvas) {
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
    if (context.canvas.width !== pixelWidth) context.canvas.width = pixelWidth;
    if (context.canvas.height !== pixelHeight) context.canvas.height = pixelHeight;
  }
  context.save(); context.setTransform(ratio, 0, 0, ratio, 0, 0);
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#f6f8fb'; context.fillRect(0, 0, width, height);
  const aspect = finite(frame?.aspect) && frame.aspect > 0 && frame.aspect <= 5 ? frame.aspect : 4 / 3;
  const plotWidth = Math.min(width, height * aspect), plotHeight = plotWidth / aspect;
  const x = (width - plotWidth) / 2, y = (height - plotHeight) / 2;
  const line = (a, b) => {
    context.beginPath(); context.moveTo(x + a.x * plotWidth, y + a.y * plotHeight);
    context.lineTo(x + b.x * plotWidth, y + b.y * plotHeight); context.stroke();
  };
  context.lineCap = 'round'; context.lineJoin = 'round';
  const body = frame?.pose?.landmarks || [];
  context.strokeStyle = '#557589'; context.lineWidth = 1.6;
  for (const [from, to] of BODY_CONNECTIONS) {
    const a = body[from], b = body[to];
    if (a?.visible && b?.visible && inside(a) && inside(b)) line(a, b);
  }
  for (const side of SIDES) {
    const points = frame?.hands?.[side]?.landmarks || [];
    context.strokeStyle = side === 'left' ? '#087f72' : '#bb5238'; context.fillStyle = context.strokeStyle;
    context.lineWidth = 1.5;
    for (const [from, to] of HAND_CONNECTIONS) if (inside(points[from]) && inside(points[to])) line(points[from], points[to]);
    for (const point of points) {
      if (!inside(point)) continue;
      context.beginPath(); context.arc(x + point.x * plotWidth, y + point.y * plotHeight, 1.7, 0, Math.PI * 2); context.fill();
    }
  }
  context.restore();
  return true;
}
