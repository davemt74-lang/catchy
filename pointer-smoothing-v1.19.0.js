/**
 * One Euro pointer filtering, derived from Casiez, Roussel & Vogel (CHI 2012).
 * https://gery.casiez.net/publications/CHI2012-casiez.pdf (Appendix A)
 *
 * This filters presentation coordinates only. Landmark observations, pinch
 * ratios, swipe energy and training data must never enter this state.
 * `smoothingMs` is the resting time constant, not an end-to-end latency claim.
 */
const DERIVATIVE_CUTOFF_HZ = 1;
const SPEED_SLOPE = 20; // Hz per camera-height/second; x is aspect corrected.
export const POINTER_HISTORY_LIMIT_MS = 180;

const alpha = (cutoff, seconds) => 1 / (1 + 1 / (2 * Math.PI * cutoff * seconds));

export function smoothPointer(point, timestamp, previous = null, { smoothingMs = 38, aspect = 1 } = {}) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y) || !Number.isFinite(timestamp)) return null;
  const widthRatio = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const idleMs = Number.isFinite(smoothingMs) ? Math.max(0, Math.min(120, smoothingMs)) : 38;
  const seeded = () => ({ x: point.x, y: point.y, timestamp, velocityX: 0, velocityY: 0, aspect: widthRatio });
  if (!previous) return seeded();
  const age = timestamp - previous.timestamp;
  // Repeated/out-of-order observations do not advance the pointer or its clock.
  if (age <= 0) return null;
  if (idleMs === 0 || age >= POINTER_HISTORY_LIMIT_MS || previous.aspect !== widthRatio) return seeded();

  const seconds = age / 1000;
  const derivativeAlpha = alpha(DERIVATIVE_CUTOFF_HZ, seconds);
  // Appendix A estimates speed against the previous filtered position.
  const velocityX = previous.velocityX + derivativeAlpha * ((point.x - previous.x) * widthRatio / seconds - previous.velocityX);
  const velocityY = previous.velocityY + derivativeAlpha * ((point.y - previous.y) / seconds - previous.velocityY);
  const minimumCutoff = 1000 / (2 * Math.PI * idleMs);
  // One common cutoff keeps diagonal motion from bending because of separate
  // axis gains; the speed metric uses camera-height units on both axes.
  const cutoff = minimumCutoff + SPEED_SLOPE * Math.hypot(velocityX, velocityY);
  const gain = alpha(cutoff, seconds);
  return {
    x: previous.x + gain * (point.x - previous.x),
    y: previous.y + gain * (point.y - previous.y),
    timestamp, velocityX, velocityY, aspect: widthRatio,
  };
}
