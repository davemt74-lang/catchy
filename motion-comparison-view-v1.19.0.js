import { BODY_CONNECTIONS } from './body-pose-v1.19.0.js';
import { MOTION_HAND_CONNECTIONS, motionDisplayTransform, motionDisplayPoint } from './motion-view-v1.19.0.js';

const finite = value => typeof value === 'number' && Number.isFinite(value);
const xy = point => !!point && finite(point.x) && finite(point.y)
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const bodyVisible = (point, threshold) => xy(point) && finite(point.visibility) && point.visibility >= threshold
  && finite(point.presence) && point.presence >= threshold;
const handVisible = (point, threshold) => xy(point)
  && (point.visibility === null || finite(point.visibility) && point.visibility >= threshold)
  && (point.presence === null || finite(point.presence) && point.presence >= threshold);
const clamp = (value, minimum, maximum) => Math.max(minimum, Math.min(maximum, value));
const validAspect = value => finite(value) && value >= .25 && value <= 4;
const frameTime = frame => frame?.body?.t_ms ?? frame?.body?.timestamp_ms ?? frame?.t_ms ?? frame?.timestamp_ms;
const bodyPoints = frame => Array.isArray(frame?.body?.landmarks) && frame.body.landmarks.length === 33 ? frame.body.landmarks : null;
const thresholdValue = value => finite(value) ? clamp(value, 0, 1) : .55;
const PALETTE = Object.freeze({ reference: '#218467', attempt: '#7960c2' });

/** A comparison overlay is a view of observed 2D points, never a pose estimate.
 * Hip centering and torso scaling remove translation and apparent camera size.
 * Anatomical rotation, left/right slots and original coordinates stay intact. */
export function comparisonGhostTransform(frame, { imageAspect = 4 / 3, minVisibility = .55 } = {}) {
  const points = bodyPoints(frame), threshold = thresholdValue(minVisibility);
  if (!validAspect(imageAspect) || !points || ![11, 12, 23, 24].every(index => bodyVisible(points[index], threshold))) return null;
  const shoulders = { x: (points[11].x + points[12].x) * imageAspect / 2, y: (points[11].y + points[12].y) / 2 };
  const hips = { x: (points[23].x + points[24].x) * imageAspect / 2, y: (points[23].y + points[24].y) / 2 };
  const torsoLength = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  const shoulderWidth = Math.hypot((points[11].x - points[12].x) * imageAspect, points[11].y - points[12].y);
  if (!finite(torsoLength) || torsoLength < .02 || shoulderWidth < .015) return null;
  return { imageAspect, origin: hips, torsoLength };
}

/** Returns torso-length units, before display mirroring. Missing coordinates
 * remain missing; this function never fills or extrapolates a landmark. */
export function comparisonNormalizedPoint(point, transform) {
  if (!xy(point) || !transform || !validAspect(transform.imageAspect)
    || !finite(transform.origin?.x) || !finite(transform.origin?.y)
    || !finite(transform.torsoLength) || transform.torsoLength < .02) return null;
  return { x: (point.x * transform.imageAspect - transform.origin.x) / transform.torsoLength,
    y: (point.y - transform.origin.y) / transform.torsoLength };
}

function canvasSurface(canvas, name) {
  if (!canvas || typeof canvas.getContext !== 'function') throw new Error(`ComparisonView requires ${name}.`);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Comparison skeleton display is unavailable.');
  // Stable fallback dimensions matter when the optional ghost canvas is hidden.
  // Reading an already DPR-scaled backing width repeatedly would grow it forever.
  return { canvas, context, fallbackWidth: finite(canvas.width) && canvas.width > 0 ? canvas.width : 640,
    fallbackHeight: finite(canvas.height) && canvas.height > 0 ? canvas.height : 480 };
}

function prepareSurface(surface) {
  const { canvas, context } = surface;
  const width = finite(canvas.clientWidth) && canvas.clientWidth > 0 ? canvas.clientWidth : surface.fallbackWidth;
  const height = finite(canvas.clientHeight) && canvas.clientHeight > 0 ? canvas.clientHeight : surface.fallbackHeight;
  const dpr = finite(globalThis.devicePixelRatio) ? clamp(globalThis.devicePixelRatio, 1, 2) : 1;
  const backingWidth = Math.round(width * dpr), backingHeight = Math.round(height * dpr);
  if (canvas.width !== backingWidth) canvas.width = backingWidth;
  if (canvas.height !== backingHeight) canvas.height = backingHeight;
  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);
  return { ...surface, width, height };
}

function currentFrame(frame) {
  const time = frameTime(frame), observed = frame?.t_ms ?? frame?.timestamp_ms ?? time;
  return finite(time) && finite(observed) && time >= 0 && observed >= time && observed - time <= 600;
}

function drawSkeleton(surface, frame, map, { color, minVisibility, alpha = 1, dashed = false, labels = true } = {}) {
  const points = bodyPoints(frame), { context } = surface;
  const output = { painted: false, visibleLandmarks: 0, timeMs: finite(frameTime(frame)) ? frameTime(frame) : null,
    handChannels: { left: false, right: false }, source: 'recorded-comparison' };
  if (!points || !currentFrame(frame) || typeof map !== 'function') return output;
  const mapped = points.map(point => bodyVisible(point, minVisibility) ? map(point) : null);
  output.visibleLandmarks = mapped.filter(Boolean).length;
  if (!output.visibleLandmarks) return output;
  context.save();
  context.globalAlpha = alpha;
  context.strokeStyle = color;
  context.fillStyle = color;
  context.lineCap = 'round';
  context.lineJoin = 'round';
  context.lineWidth = 3;
  context.setLineDash?.(dashed ? [6, 5] : []);
  for (const [a, b] of BODY_CONNECTIONS) {
    const from = mapped[a], to = mapped[b];
    if (!from || !to) continue;
    context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); context.stroke();
  }
  context.setLineDash?.([]);
  for (let index = 0; index < mapped.length; index++) {
    const point = mapped[index]; if (!point) continue;
    context.beginPath(); context.arc(point.x, point.y, index < 11 ? 2 : 3.5, 0, Math.PI * 2); context.fill();
  }
  for (const [side, wrist] of [['left', 15], ['right', 16]]) {
    const hand = frame.hands?.[side], handTime = hand?.t_ms ?? hand?.timestamp_ms;
    if (hand && Array.isArray(hand.landmarks) && hand.landmarks.length === 21
      && finite(hand.confidence) && hand.confidence >= minVisibility
      && finite(handTime) && Math.abs(handTime - frameTime(frame)) <= 600) {
      const fingers = hand.landmarks.map(point => handVisible(point, minVisibility) ? map(point) : null);
      context.lineWidth = 1.65;
      for (const [a, b] of MOTION_HAND_CONNECTIONS) {
        const from = fingers[a], to = fingers[b]; if (!from || !to) continue;
        context.beginPath(); context.moveTo(from.x, from.y); context.lineTo(to.x, to.y); context.stroke();
      }
      for (const point of fingers) if (point) {
        context.beginPath(); context.arc(point.x, point.y, 1.8, 0, Math.PI * 2); context.fill();
      }
      output.handChannels[side] = fingers.some(Boolean);
    }
    if (labels && mapped[wrist]) {
      context.font = '650 13px system-ui, sans-serif';
      context.fillText(side === 'left' ? 'L' : 'R', mapped[wrist].x + 8, mapped[wrist].y - 8);
    }
  }
  context.restore();
  output.painted = true;
  return output;
}

/** Pure canvas-only review. It owns no clock, recording, recognizer, storage,
 * sensor or network connection. The host supplies the observed original frames
 * selected by the comparison engine, and always labels this recorded evidence. */
export class ComparisonView {
  constructor({ referenceCanvas, attemptCanvas, ghostCanvas } = {}) {
    this.reference = canvasSurface(referenceCanvas, 'referenceCanvas');
    this.attempt = canvasSurface(attemptCanvas, 'attemptCanvas');
    this.ghost = canvasSurface(ghostCanvas, 'ghostCanvas');
  }

  clear() {
    for (const surface of [this.reference, this.attempt, this.ghost]) prepareSurface(surface);
  }

  render({ referenceFrame = null, attemptFrame = null, referenceAspect = 4 / 3, attemptAspect = 4 / 3 } = {},
    { mirrored = true, minVisibility = .55 } = {}) {
    const threshold = thresholdValue(minVisibility);
    const renderOriginal = (surface, frame, aspect, color) => {
      const prepared = prepareSurface(surface);
      const transform = validAspect(aspect) ? motionDisplayTransform({ width: prepared.width, height: prepared.height, imageAspect: aspect, mirrored }) : null;
      return drawSkeleton(prepared, frame, transform ? point => motionDisplayPoint(point, transform) : null,
        { color, minVisibility: threshold });
    };
    const reference = renderOriginal(this.reference, referenceFrame, referenceAspect, PALETTE.reference);
    const attempt = renderOriginal(this.attempt, attemptFrame, attemptAspect, PALETTE.attempt);
    const surface = prepareSurface(this.ghost);
    const ghostSides = {};
    for (const [side, frame, aspect] of [['reference', referenceFrame, referenceAspect], ['attempt', attemptFrame, attemptAspect]]) {
      const transform = comparisonGhostTransform(frame, { imageAspect: aspect, minVisibility: threshold });
      const scale = Math.min(surface.width / 4.8, surface.height / 4.2);
      const map = transform ? point => {
        const normalized = comparisonNormalizedPoint(point, transform);
        return normalized ? { x: surface.width / 2 + normalized.x * scale * (mirrored ? -1 : 1),
          y: surface.height * .58 + normalized.y * scale } : null;
      } : null;
      ghostSides[side] = drawSkeleton(surface, frame, map,
        { color: PALETTE[side], minVisibility: threshold, alpha: side === 'reference' ? .55 : .9,
          dashed: side === 'reference', labels: side === 'attempt' });
    }
    return { reference, attempt, ghost: { painted: ghostSides.reference.painted || ghostSides.attempt.painted,
      referenceAvailable: ghostSides.reference.painted, attemptAvailable: ghostSides.attempt.painted,
      normalized: true, method: 'hip-centered-torso-scaled-2d', source: 'recorded-comparison' } };
  }
}
