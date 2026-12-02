const SIDES = ['left', 'right'];
const DEFAULTS = Object.freeze({ enabled: true, motionGain: .16, breakMarginPx: 24, wideReleaseRatio: 1.05, wideResetRatio: .8 });
const freshState = () => ({ targetId: null, acquiredX: 0, acquiredY: 0, wideBlocked: false, blockedId: null, blockedRect: null });
const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

function optionsFrom(input, previous = DEFAULTS) {
  const source = input && typeof input === 'object' ? input : {};
  const number = (key, min, max) => finite(source[key]) ? clamp(source[key], min, max) : previous[key];
  const result = {
    enabled: typeof source.enabled === 'boolean' ? source.enabled : previous.enabled,
    motionGain: number('motionGain', 0, 1),
    breakMarginPx: number('breakMarginPx', 0, 160),
    wideReleaseRatio: number('wideReleaseRatio', .05, 5),
    wideResetRatio: number('wideResetRatio', 0, 4.95),
  };
  if (result.wideReleaseRatio <= result.wideResetRatio) {
    result.wideReleaseRatio = previous.wideReleaseRatio;
    result.wideResetRatio = previous.wideResetRatio;
  }
  return result;
}

function validHand(hand) {
  return hand && finite(hand.x) && finite(hand.y) && hand.x >= 0 && hand.x <= 1 && hand.y >= 0 && hand.y <= 1 && finite(hand.ratio) && hand.ratio >= 0;
}

function contains(rect, x, y, margin = 0) {
  return x >= rect.left - margin && x <= rect.right + margin && y >= rect.top - margin && y <= rect.bottom + margin;
}

function usableTargets(targets) {
  const entries = new Map(); const duplicates = new Set();
  for (const target of Array.isArray(targets) ? targets : []) {
    if (!target || typeof target.id !== 'string' || !target.id || !finite(target.left) || !finite(target.top) ||
      !finite(target.width) || !finite(target.height) || target.width <= 0 || target.height <= 0) continue;
    const right = target.left + target.width, bottom = target.top + target.height;
    if (!finite(right) || !finite(bottom)) continue;
    if (entries.has(target.id)) duplicates.add(target.id);
    entries.set(target.id, { id: target.id, left: target.left, top: target.top, width: target.width, height: target.height, right, bottom });
  }
  // An ambiguous identifier must not select either of two different controls.
  for (const id of duplicates) entries.delete(id);
  return entries;
}

function rawPointer(hand, released = false) {
  return { x: hand.x, y: hand.y, rawX: hand.x, rawY: hand.y, targetId: null, sticky: false, released };
}

/**
 * Per-hand UI pointer resistance. Drawing must keep using the raw hand coordinates.
 * Targets and DOM hit IDs are supplied by the caller; this class never queries DOM.
 */
export class StickyTargetResolver {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this._hands = { left: freshState(), right: freshState() };
    this._viewport = null;
    this._skipNextUpdate = false;
    this._pendingRelease = { left: false, right: false };
  }

  /** A changed calibration releases captures before accepting another control. */
  configure(options = {}) {
    const next = optionsFrom(options, this.options);
    if (Object.keys(next).some(key => next[key] !== this.options[key])) {
      this.options = next;
      this.reset();
    }
    return { ...this.options };
  }

  /** Clear capture and prevent reacquiring a control on the next observation. */
  reset() {
    for (const side of SIDES) {
      const previous = this._hands[side];
      this._pendingRelease[side] ||= previous.targetId !== null;
      this._hands[side] = { ...freshState(), wideBlocked: previous.wideBlocked };
    }
    this._viewport = null;
    this._skipNextUpdate = true;
  }

  update(hands, { width, height, targets = [], hitTargets = {}, suppressed = false } = {}) {
    if (!finite(width) || !finite(height) || width <= 0 || height <= 0) {
      this.reset();
      return { left: null, right: null };
    }
    const resized = this._viewport !== null && (width !== this._viewport.width || height !== this._viewport.height);
    const resetFrame = resized || this._skipNextUpdate || Boolean(suppressed);
    this._viewport = { width, height };
    this._skipNextUpdate = false;
    const active = usableTargets(targets);
    const result = {};

    for (const side of SIDES) {
      const hand = hands?.[side];
      const pendingRelease = this._pendingRelease[side];
      this._pendingRelease[side] = false;
      if (!validHand(hand)) {
        this._hands[side] = freshState();
        result[side] = null;
        continue;
      }
      let state = this._hands[side];
      const wideBlocked = hand.ratio >= this.options.wideReleaseRatio ||
        (state.wideBlocked && hand.ratio > this.options.wideResetRatio);
      if (resetFrame) {
        result[side] = rawPointer(hand, pendingRelease || state.targetId !== null);
        this._hands[side] = { ...freshState(), wideBlocked };
        continue;
      }
      if (wideBlocked) {
        result[side] = rawPointer(hand, state.targetId !== null);
        this._hands[side] = { ...freshState(), wideBlocked: true };
        continue;
      }
      if (state.wideBlocked) {
        state = this._hands[side] = freshState();
      }
      const rawX = hand.x * width, rawY = hand.y * height;
      const hit = typeof hitTargets?.[side] === 'string' ? hitTargets[side] : null;

      // With magnetism off, actual button hits still support ordinary clicks.
      // A changed/lost target gets a release frame before another can be used.
      if (!this.options.enabled) {
        const target = active.get(hit);
        const targetId = target && contains(target, rawX, rawY) ? target.id : null;
        const released = state.targetId !== null && state.targetId !== targetId;
        this._hands[side] = { ...freshState(), targetId: released ? null : targetId };
        result[side] = { ...rawPointer(hand, released), targetId: released ? null : targetId };
        continue;
      }

      if (state.targetId !== null) {
        const target = active.get(state.targetId);
        if (!target) {
          this._hands[side] = freshState();
          result[side] = rawPointer(hand, true);
          continue;
        }
        if (!contains(target, rawX, rawY, this.options.breakMarginPx)) {
          this._hands[side] = { ...freshState(), blockedId: target.id, blockedRect: target };
          result[side] = rawPointer(hand, true);
          continue;
        }
        // A clearly open hand may deliberately point at a neighboring button
        // before leaving the old resistance margin. Reserve a release frame so
        // an in-progress click can never transfer directly to the new control.
        // Missing/unknown pinch state preserves the existing capture behavior.
        const nextTarget = active.get(hit);
        if (hand.pinched === false && hand.ratio >= this.options.wideResetRatio &&
          !contains(target, rawX, rawY) && nextTarget && nextTarget.id !== target.id &&
          contains(nextTarget, rawX, rawY)) {
          this._hands[side] = freshState();
          result[side] = rawPointer(hand, true);
          continue;
        }
        result[side] = this._stickyPointer(hand, state, target, width, height);
        continue;
      }

      // After breaking away, one more observation clearly outside the old margin
      // clears the latch. Returning straight into that button cannot snap back.
      if (state.blockedId !== null && (!active.has(state.blockedId) ||
        (!contains(state.blockedRect, rawX, rawY, this.options.breakMarginPx) && hit !== state.blockedId))) {
        state.blockedId = null;
        state.blockedRect = null;
      }
      const target = active.get(hit);
      if (target && target.id !== state.blockedId && contains(target, rawX, rawY)) {
        state.targetId = target.id;
        state.acquiredX = rawX;
        state.acquiredY = rawY;
        result[side] = this._stickyPointer(hand, state, target, width, height);
      } else {
        result[side] = rawPointer(hand);
      }
    }
    return result;
  }

  _stickyPointer(hand, state, target, width, height) {
    const x = clamp(target.left + target.width / 2 + (hand.x * width - state.acquiredX) * this.options.motionGain, target.left, target.right);
    const y = clamp(target.top + target.height / 2 + (hand.y * height - state.acquiredY) * this.options.motionGain, target.top, target.bottom);
    return {
      x: clamp(x / width, 0, 1), y: clamp(y / height, 0, 1),
      rawX: hand.x, rawY: hand.y, targetId: target.id, sticky: true, released: false,
    };
  }
}
