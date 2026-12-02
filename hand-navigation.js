/** Canvas navigation helpers. They never modify tracker landmarks or recordings. */
export const HAND_NAVIGATION_DEFAULTS = Object.freeze({ marginPercent: 12, paddingPx: 18, cursorHoldMs: 180 });

const SIDES = ['left', 'right'];
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));
const validPoint = point => point && point.tracked !== false && finite(point.x) && finite(point.y)
  && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;

/**
 * Map an already-mirrored camera point to the whole navigation area. Keeping the
 * active camera region inset lets a complete hand remain visible near controls.
 * Body/video fit is deliberately not an input: contain letterboxes and cover
 * cropping belong to presentation, not to the area in which buttons are reachable.
 */
export function mapNavigationPoint(point, {
  width, height, marginPercent = HAND_NAVIGATION_DEFAULTS.marginPercent,
  paddingPx = HAND_NAVIGATION_DEFAULTS.paddingPx,
} = {}) {
  if (!validPoint(point) || !finite(width) || !finite(height) || width <= 0 || height <= 0) return null;
  const margin = clamp(finite(marginPercent) ? marginPercent : HAND_NAVIGATION_DEFAULTS.marginPercent, 0, 30) / 100;
  const requestedPadding = Math.max(0, finite(paddingPx) ? paddingPx : HAND_NAVIGATION_DEFAULTS.paddingPx);
  const axis = (value, pixels) => {
    // Even a tiny viewport keeps a non-inverted interval; normal screens use 18px.
    const padding = Math.min(requestedPadding, pixels / 4) / pixels;
    const position = clamp((value - margin) / (1 - 2 * margin), 0, 1);
    return padding + position * (1 - 2 * padding);
  };
  return { x: axis(point.x, width), y: axis(point.y, height) };
}

/**
 * Display-only continuity for brief missing observations. Returned paused points
 * contain no gesture/target fields and must never be passed into recognizers.
 * Feed a fresh pointer only for a current tracking observation, and null for loss.
 */
export class HandCursorFeedback {
  constructor({ holdMs = HAND_NAVIGATION_DEFAULTS.cursorHoldMs } = {}) {
    this.holdMs = clamp(finite(holdMs) ? holdMs : HAND_NAVIGATION_DEFAULTS.cursorHoldMs, 0, 180);
    this.reset();
  }

  reset() {
    this._hands = { left: null, right: null };
    this._lastTime = null;
    return { left: null, right: null };
  }

  update(hands = {}, now) {
    if (!this._acceptTime(now)) return this.reset();
    for (const side of SIDES) {
      const hand = hands?.[side];
      if (validPoint(hand)) {
        this._hands[side] = { x: hand.x, y: hand.y, lastSeen: now, hand: { ...hand } };
      } else if (this._hands[side]) {
        this._hands[side].hand = null;
      }
    }
    return this._snapshot(now);
  }

  /** Read presentation only: an animation tick must never renew an observation. */
  getSnapshot(now) {
    if (!this._acceptTime(now)) return this.reset();
    return this._snapshot(now);
  }

  _acceptTime(now) {
    // A bad or reversed clock cannot extend an old visual into a new session.
    if (!finite(now) || now < 0 || this._lastTime !== null && now < this._lastTime) return false;
    this._lastTime = now;
    return true;
  }

  _snapshot(now) {
    const result = {};
    for (const side of SIDES) {
      const previous = this._hands[side];
      if (previous?.hand) {
        result[side] = { ...previous.hand, state: 'tracked', interactive: true, ageMs: 0 };
        continue;
      }
      const ageMs = previous ? now - previous.lastSeen : Infinity;
      if (previous && this.holdMs > 0 && ageMs <= this.holdMs) {
        // Only position survives. A held pinch, hover target or live status does not.
        result[side] = { x: previous.x, y: previous.y, state: 'paused', interactive: false, ageMs };
      } else {
        this._hands[side] = null;
        result[side] = null;
      }
    }
    return result;
  }
}
