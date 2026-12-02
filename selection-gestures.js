import { FRAME_SCALE_LIMITS, geometry, normalizeRotation, selectionContains } from './scene-model.js?v=1.19.0';

// This recognizer consumes GestureEngine's debounced observations. A missing or
// unknown hand is never a release, and previews never mutate the scene store.
const DEFAULTS = Object.freeze({ lossTimeoutMs: 900, rotationDeadzonePx: 24, resizeMinSpanPx: 32, resizeMinSizePx: 12 });
const finite = Number.isFinite;
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
const number = (n, fallback, min, max) => finite(n) ? clamp(n, min, max) : fallback;
const usable = hand => !!hand && hand.tracked === true && hand.known === true
  && typeof hand.pinched === 'boolean' && finite(hand.x) && finite(hand.y)
  && hand.x >= 0 && hand.x <= 1 && hand.y >= 0 && hand.y <= 1;
const sameTransform = (a, b) => a.start.x === b.start.x && a.start.y === b.start.y
  && a.end.x === b.end.x && a.end.y === b.end.y && normalizeRotation(a.rotation) === normalizeRotation(b.rotation)
  && (a.frameScale ?? 1) === (b.frameScale ?? 1);

function optionsFrom(input = {}, previous = DEFAULTS) {
  return {
    lossTimeoutMs: number(input.lossTimeoutMs, previous.lossTimeoutMs, 100, 5000),
    rotationDeadzonePx: number(input.rotationDeadzonePx, previous.rotationDeadzonePx, 8, 128),
    resizeMinSpanPx: number(input.resizeMinSpanPx, previous.resizeMinSpanPx, 8, 128),
    resizeMinSizePx: number(input.resizeMinSizePx, previous.resizeMinSizePx, 4, 64),
  };
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

function freezeDraft(item) {
  Object.freeze(item.start); Object.freeze(item.end);
  return Object.freeze(item);
}

function segmentDistance(a, b, center) {
  const dx = b.x - a.x, dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? clamp(((center.x - a.x) * dx + (center.y - a.y) * dy) / lengthSquared, 0, 1) : 0;
  return Math.hypot(a.x + t * dx - center.x, a.y + t * dy - center.y);
}

/** One grab owns proportional resizing and rotation until the right pinch opens. */
export class SelectionGestureEngine {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this._draft = null;
    this._mode = null;
    this._state = 'idle';
    this._message = 'Open both hands, then pinch each hand inside the selected box.';
    this._armed = false;
    this._lastTime = null;
    this._lossSince = null;
    this._width = this._height = null;
    this._revision = null;
    this._resizeAnchor = this._resizeBase = this._resizeVector = null;
    this._resizeWaiting = false;
    this._resizeLimited = false;
    this._rotationAngle = this._rotationPoint = null;
    this._rotationWaiting = false;
  }

  configure(options = {}) {
    const next = optionsFrom(options, this.options);
    if (Object.keys(next).some(key => next[key] !== this.options[key])) {
      this.cancel('settings-changed');
      this.options = next;
    }
    return this.getSnapshot();
  }

  cancel(reason = 'cancelled') {
    const draft = this._draft, mode = this._mode;
    this._reset();
    this._message = reason === 'tracking-lost'
      ? 'Tracking lost. The layer is unchanged. Open both hands to try again.'
      : 'Open both hands, then pinch each hand inside the selected box.';
    if (draft) this._emit('cancel', { draft, mode, reason });
    return this.getSnapshot();
  }

  update(hands = {}, timestampMs, { item = null, width, height, canStart = true, enabled = true } = {}) {
    const providedTime = finite(timestampMs) ? timestampMs : this._lastTime ?? 0;
    const now = Math.max(this._lastTime ?? providedTime, providedTime);
    this._lastTime = now;
    if (!enabled) return this.cancel('disabled');
    if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return this.cancel('invalid-viewport');

    const bothKnown = usable(hands.left) && usable(hands.right);
    const bothOpen = bothKnown && !hands.left.pinched && !hands.right.pinched;
    if (this._draft) {
      if (!item || item.id !== this._draft.id || item.visible === false) return this.cancel('selection-changed');
      if ((item.revision ?? 0) !== this._revision) return this.cancel('item-changed');
      if (width !== this._width || height !== this._height) return this.cancel('viewport-changed');
      // A return at the deadline must not rescue an already expired grab.
      if (this._lossSince !== null && now - this._lossSince >= this.options.lossTimeoutMs) return this.cancel('tracking-lost');
      if (!bothKnown) {
        this._lossSince ??= now;
        this._state = 'paused';
        this._message = 'Tracking paused. Keep the right pinch closed and bring both hands into view.';
        return this.getSnapshot();
      }

      const recovered = this._lossSince !== null;
      this._lossSince = null;
      // Releasing the right hand drops the last stable preview; release-frame
      // motion is not applied, so opening the fingers cannot nudge the layer.
      if (!hands.right.pinched) return this._commit();
      const mode = hands.left.pinched ? 'resize' : 'rotate';
      if (recovered || mode !== this._mode) {
        const changedMode = mode !== this._mode;
        this._mode = mode;
        this._rebase(hands);
        this._setActiveMessage();
        if (changedMode) this._emit('mode');
        return this.getSnapshot();
      }

      if (mode === 'resize') this._resize(hands);
      else this._rotate(hands.right);
      this._setActiveMessage();
      return this.getSnapshot();
    }

    if (!bothKnown) this._armed = false;
    else if (bothOpen) this._armed = true;
    const selected = item && item.visible !== false;
    this._state = this._armed && selected ? 'ready' : 'idle';
    this._message = !selected ? 'Select a layer to resize or rotate it.'
      : this._armed ? 'Pinch both hands inside the selected box to resize.'
        : 'Open both hands, then pinch each hand inside the selected box.';
    if (!selected || !canStart || !this._armed || !bothKnown || !hands.left.pinched || !hands.right.pinched) return this.getSnapshot();
    if (!selectionContains(item, hands.left, width, height) || !selectionContains(item, hands.right, width, height)) return this.getSnapshot();

    // Freeze one full copy at grab time. Subsequent frames share the immutable
    // conversation/image metadata instead of repeatedly cloning large chats.
    this._draft = deepFreeze(JSON.parse(JSON.stringify({ ...item, rotation: normalizeRotation(item.rotation) })));
    this._revision = item.revision ?? 0;
    this._width = width; this._height = height;
    this._armed = false;
    this._mode = 'resize';
    this._rebase(hands);
    this._setActiveMessage();
    this._emit('start');
    return this.getSnapshot();
  }

  getSnapshot() {
    return Object.freeze({ active: !!this._draft, state: this._state, mode: this._mode,
      message: this._message, draft: this._draft, itemId: this._draft?.id || null, armed: this._armed });
  }

  _reset() {
    this._draft = null; this._mode = null; this._state = 'idle'; this._armed = false;
    this._lossSince = null; this._width = this._height = null; this._revision = null;
    this._resizeAnchor = this._resizeBase = this._resizeVector = null;
    this._resizeWaiting = this._resizeLimited = false;
    this._rotationAngle = this._rotationPoint = null;
    this._rotationWaiting = false;
  }

  _commit() {
    const draft = this._draft, mode = this._mode;
    this._reset();
    this._message = 'Layer placed. Open both hands before grabbing it again.';
    this._emit('commit', { draft, mode });
    return this.getSnapshot();
  }

  _rebase(hands) {
    this._setResizeAnchor(hands);
    this._rotationAngle = null;
    this._rotationPoint = null;
    this._rotationWaiting = false;
    if (this._mode === 'rotate') this._setRotationAnchor(hands.right);
  }

  _handVector(hands) {
    return { x: (hands.right.x - hands.left.x) * this._width, y: (hands.right.y - hands.left.y) * this._height };
  }

  _setResizeAnchor(hands) {
    const vector = this._handVector(hands);
    const span = Math.hypot(vector.x, vector.y);
    this._resizeBase = this._draft;
    this._resizeAnchor = span >= this.options.resizeMinSpanPx ? span : null;
    this._resizeVector = vector;
    this._resizeWaiting = this._resizeAnchor === null;
    this._resizeLimited = false;
  }

  _resize(hands) {
    const vector = this._handVector(hands);
    const span = Math.hypot(vector.x, vector.y);
    const tooClose = span < this.options.resizeMinSpanPx;
    const crossed = this._resizeVector && segmentDistance(this._resizeVector, vector, { x: 0, y: 0 }) < this.options.resizeMinSpanPx;
    // Coincident pinches cannot define a scale. Crossing hands (including a
    // tracking identity swap) must not turn a tiny baseline into a huge layer.
    if (tooClose || crossed || this._resizeAnchor === null) {
      this._setResizeAnchor(hands);
      return;
    }
    this._resizeVector = vector;
    const base = this._resizeBase;
    const g = geometry(base, this._width, this._height);
    const center = { x: (base.start.x + base.end.x) / 2, y: (base.start.y + base.end.y) / 2 };
    const extent = Math.max(g.width, g.height);
    let minimum = Math.min(1, this.options.resizeMinSizePx / extent);
    let maximum = Infinity;
    for (const endpoint of [base.start, base.end]) {
      for (const axis of ['x', 'y']) {
        const offset = endpoint[axis] - center[axis];
        if (offset > 0) maximum = Math.min(maximum, (1 - center[axis]) / offset);
        else if (offset < 0) maximum = Math.min(maximum, center[axis] / -offset);
      }
    }
    const bounds = g.worldBounds;
    for (const [available, distance] of [
      [g.cx, g.cx - bounds.left], [this._width - g.cx, bounds.right - g.cx],
      [g.cy, g.cy - bounds.top], [this._height - g.cy, bounds.bottom - g.cy],
    ]) {
      if (distance > 0) maximum = Math.min(maximum, available / distance);
    }
    if (base.type === 'line') {
      const frameScale = base.frameScale ?? 1;
      minimum = Math.max(minimum, FRAME_SCALE_LIMITS.min / frameScale);
      maximum = Math.min(maximum, FRAME_SCALE_LIMITS.max / frameScale);
    }
    // An older layer can already extend beyond the viewport or be very small.
    // Grabbing it preserves that exact state; future motion cannot worsen it.
    minimum = Math.min(1, minimum);
    maximum = Math.max(1, maximum);
    const requested = span / this._resizeAnchor;
    const scale = clamp(requested, minimum, maximum);
    this._resizeLimited = Math.abs(scale - requested) > 1e-8;
    const scaled = endpoint => ({
      x: clamp(center.x + (endpoint.x - center.x) * scale, 0, 1),
      y: clamp(center.y + (endpoint.y - center.y) * scale, 0, 1),
    });
    this._updateDraft({ ...base, start: scaled(base.start), end: scaled(base.end),
      ...(base.type === 'line' ? { frameScale: clamp((base.frameScale ?? 1) * scale, FRAME_SCALE_LIMITS.min, FRAME_SCALE_LIMITS.max) } : {}) });
    this._resizeWaiting = false;
  }

  _setRotationAnchor(hand) {
    const g = geometry(this._draft, this._width, this._height);
    const p = { x: hand.x * this._width, y: hand.y * this._height };
    const usableRadius = Math.hypot(p.x - g.cx, p.y - g.cy) >= this.options.rotationDeadzonePx;
    this._rotationAngle = usableRadius ? Math.atan2(p.y - g.cy, p.x - g.cx) : null;
    this._rotationPoint = p;
    this._rotationWaiting = !usableRadius;
  }

  _rotate(hand) {
    const g = geometry(this._draft, this._width, this._height);
    const p = { x: hand.x * this._width, y: hand.y * this._height };
    const center = { x: g.cx, y: g.cy };
    const nearCenter = Math.hypot(p.x - g.cx, p.y - g.cy) < this.options.rotationDeadzonePx;
    const crossedCenter = this._rotationPoint && segmentDistance(this._rotationPoint, p, center) < this.options.rotationDeadzonePx;
    const angle = Math.atan2(p.y - g.cy, p.x - g.cx);
    if (!nearCenter && !crossedCenter && this._rotationAngle !== null) {
      const delta = normalizeRotation(angle - this._rotationAngle);
      this._updateDraft({ ...this._draft, rotation: normalizeRotation(this._draft.rotation + delta) });
    }
    this._rotationAngle = nearCenter ? null : angle;
    this._rotationPoint = p;
    this._rotationWaiting = nearCenter;
  }

  _updateDraft(next) {
    if (sameTransform(next, this._draft)) return;
    this._draft = freezeDraft(next);
    this._emit('update');
  }

  _setActiveMessage() {
    this._state = this._mode;
    this._message = this._mode === 'resize'
      ? this._resizeWaiting ? 'Separate your pinches slightly to begin resizing. Open left to rotate; open right to drop.'
        : this._resizeLimited ? 'Size limit reached. Bring your pinches back toward their starting gap. Open left to rotate; open right to drop.'
          : 'Resizing layer. Pull apart to enlarge; bring closer to shrink. Open left to rotate; open right to drop.'
      : this._rotationWaiting ? 'Move your right pinch away from the center to rotate. Pinch left to resize; open right to drop.'
        : 'Rotating layer. Move the right pinch around its center. Pinch left to resize; open right to drop.';
  }

  _emit(type, override = {}) {
    const draft = override.draft || this._draft;
    this.onEvent(Object.freeze({ type, itemId: draft?.id || null, draft, mode: override.mode || this._mode, ...override }));
  }
}
