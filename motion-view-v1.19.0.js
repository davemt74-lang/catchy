import { BODY_CONNECTIONS } from './body-pose-v1.19.0.js';

export const MOTION_HAND_CONNECTIONS = Object.freeze([
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15],
  [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
].map(pair => Object.freeze(pair)));
const finite = value => typeof value === 'number' && Number.isFinite(value);
const pointXY = point => point && finite(point.x) && finite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const bodyVisible = (point, threshold) => pointXY(point) && finite(point.visibility) && point.visibility >= threshold
  && finite(point.presence) && point.presence >= threshold;
const clockNow = () => globalThis.performance?.now?.() || 0;

/** Camera pixels and landmark pixels share this contain-fit, mirror-once map. */
export function motionDisplayTransform({ width, height, imageAspect = 4 / 3, mirrored = true } = {}) {
  if (![width, height, imageAspect].every(value => finite(value) && value > 0)) return null;
  const imageWidth = Math.min(width, height * imageAspect), imageHeight = imageWidth / imageAspect;
  return { x: (width - imageWidth) / 2, y: (height - imageHeight) / 2,
    width: imageWidth, height: imageHeight, viewportWidth: width, viewportHeight: height, mirrored: !!mirrored };
}

export function motionDisplayPoint(point, transform) {
  if (!pointXY(point) || !transform) return null;
  return { x: transform.x + (transform.mirrored ? 1 - point.x : point.x) * transform.width,
    y: transform.y + point.y * transform.height };
}

/** Canvas-only renderer. It has no recognition, recording, camera or action authority. */
export class MotionView {
  constructor({ canvas, video = null, clock = clockNow } = {}) {
    if (!canvas) throw new Error('MotionView requires a canvas.');
    this.canvas = canvas; this.video = video; this.clock = clock;
    this.context = canvas.getContext('2d');
    if (!this.context) throw new Error('Skeleton display is unavailable.');
    this.lastPaintKey = null;
  }

  clear() {
    this.context.setTransform(1, 0, 0, 1, 0, 0);
    this.context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.lastPaintKey = null;
  }

  render(frame, { mirrored = true, videoVisible = true, now = this.clock(), source = frame?.source || 'unknown', minVisibility = .55 } = {}) {
    const canvas = this.canvas, context = this.context;
    const width = canvas.clientWidth || canvas.width || 640, height = canvas.clientHeight || canvas.height || 480;
    const dpr = Math.max(1, Math.min(globalThis.devicePixelRatio || 1, 2));
    if (canvas.width !== Math.round(width * dpr)) canvas.width = Math.round(width * dpr);
    if (canvas.height !== Math.round(height * dpr)) canvas.height = Math.round(height * dpr);
    context.setTransform(dpr, 0, 0, dpr, 0, 0); context.clearRect(0, 0, width, height);
    const aspect = frame?.image_aspect || (this.video?.videoWidth > 0 && this.video?.videoHeight > 0 ? this.video.videoWidth / this.video.videoHeight : 4 / 3);
    const transform = motionDisplayTransform({ width, height, imageAspect: aspect, mirrored });
    if (!transform) return { painted: false, uniquePose: false, source };
    if (source === 'camera' && videoVisible && this.video?.readyState >= 2 && this.video.videoWidth > 0 && this.video.videoHeight > 0) {
      context.save();
      context.globalAlpha = .55;
      context.translate(transform.x + (mirrored ? transform.width : 0), transform.y);
      context.scale(mirrored ? -1 : 1, 1);
      try { context.drawImage(this.video, 0, 0, transform.width, transform.height); } catch { /* Camera may stop during paint. */ }
      context.restore();
    }
    const timestamp = frame?.body?.timestamp_ms ?? frame?.body?.t_ms ?? frame?.t_ms;
    const fresh = source === 'replay' || source === 'simulated'
      || source === 'camera' && finite(timestamp) && now >= timestamp && now - timestamp <= 600;
    const points = fresh && Array.isArray(frame?.body?.landmarks) && frame.body.landmarks.length === 33 ? frame.body.landmarks : null;
    if (!points) { this.lastPaintKey = null; return { painted: false, uniquePose: false, source, overlayAt: this.clock() }; }
    const threshold = finite(minVisibility) ? Math.max(0, Math.min(1, minVisibility)) : .55;
    context.lineCap = 'round'; context.lineJoin = 'round';
    const left = new Set([11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31]);
    const right = new Set([12, 14, 16, 18, 20, 22, 24, 26, 28, 30, 32]);
    const tint = index => left.has(index) ? '#28dbc1' : right.has(index) ? '#a99aff' : '#e6edf4';
    for (const [a, b] of BODY_CONNECTIONS) {
      if (!bodyVisible(points[a], threshold) || !bodyVisible(points[b], threshold)) continue;
      const from = motionDisplayPoint(points[a], transform), to = motionDisplayPoint(points[b], transform);
      context.strokeStyle = tint(b); context.lineWidth = 3;
      context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); context.stroke();
    }
    for (let i = 0; i < points.length; i += 1) {
      if (!bodyVisible(points[i], threshold)) continue;
      const point = motionDisplayPoint(points[i], transform);
      context.fillStyle = tint(i); context.beginPath(); context.arc(point.x, point.y, i < 11 ? 2.1 : 3.5, 0, Math.PI * 2); context.fill();
    }
    for (const [side, color] of [['left', '#28dbc1'], ['right', '#b8aaff']]) {
      const hand = frame.hands?.[side];
      const handTime = hand?.timestamp_ms ?? hand?.t_ms ?? frame?.t_ms;
      if (!hand || !Array.isArray(hand.landmarks) || hand.landmarks.length !== 21
        || source === 'camera' && (!finite(handTime) || now < handTime || now - handTime > 600)) continue;
      context.strokeStyle = color; context.fillStyle = color; context.lineWidth = 2;
      for (const [a, b] of MOTION_HAND_CONNECTIONS) {
        const from = motionDisplayPoint(hand.landmarks[a], transform), to = motionDisplayPoint(hand.landmarks[b], transform);
        if (!from || !to) continue;
        context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); context.stroke();
      }
      for (const raw of hand.landmarks) {
        const point = motionDisplayPoint(raw, transform); if (!point) continue;
        context.beginPath(); context.arc(point.x, point.y, 2.2, 0, Math.PI * 2); context.fill();
      }
      const wrist = motionDisplayPoint(hand.landmarks[0], transform);
      if (wrist) { context.font = '600 13px system-ui, sans-serif'; context.fillText(side === 'left' ? 'L' : 'R', wrist.x + 10, wrist.y - 10); }
    }
    const overlayAt = this.clock();
    const key = `${source}:${frame.session_id || ''}:${timestamp}`;
    const uniquePose = key !== this.lastPaintKey; this.lastPaintKey = key;
    return { painted: true, uniquePose, timestamp, overlayAt,
      latencyMs: finite(timestamp) && overlayAt >= timestamp ? overlayAt - timestamp : null,
      source, sessionId: frame.session_id || null, visibleLandmarks: points.filter(point => bodyVisible(point, threshold)).length };
  }
}
