// Gesture state is independent of camera inference and drawing. Coordinates are
// normalized to the drawing surface. A missing hand is never an open hand.
const DEFAULTS = Object.freeze({
  requireTogether: true,
  pinchThreshold: 0.28,
  releaseThreshold: 0.43,
  stabilityMs: 80,
  lossTimeoutMs: 900,
  togetherThreshold: 0.17,
});

const SIDES = ['left', 'right'];
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const number = (value, fallback, low, high) =>
  clamp(Number.isFinite(value) ? value : fallback, low, high);
const copyPoint = (point) => ({ x: point.x, y: point.y });
const copyLine = (line) => line
  ? { start: copyPoint(line.start), end: copyPoint(line.end) }
  : null;

function optionsFrom(input = {}, previous = DEFAULTS) {
  const pinchThreshold = number(input.pinchThreshold, previous.pinchThreshold, 0.05, 0.8);
  return {
    requireTogether: typeof input.requireTogether === 'boolean'
      ? input.requireTogether : previous.requireTogether,
    pinchThreshold,
    releaseThreshold: number(input.releaseThreshold, previous.releaseThreshold, pinchThreshold + 0.04, 1.5),
    stabilityMs: number(input.stabilityMs, previous.stabilityMs, 0, 500),
    lossTimeoutMs: number(input.lossTimeoutMs, previous.lossTimeoutMs, 100, 5000),
    togetherThreshold: number(input.togetherThreshold, previous.togetherThreshold, 0.03, 1.5),
  };
}

function emptyHand() {
  return { tracked: false, x: 0, y: 0, ratio: 0, pinched: null, candidate: null, candidateSince: 0 };
}

export class GestureEngine {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._state = 'idle';
    this._message = 'Show both hands, then open both pinches to begin.';
    this._line = null;
    this._armed = false;
    this._togetherObserved = false;
    this._lossSince = null;
    this._lastTime = null;
  }

  configure(partialOptions = {}) {
    const next = optionsFrom(partialOptions, this.options);
    const changed = Object.keys(next).some((key) => next[key] !== this.options[key]);
    if (changed) {
      this.cancel('settings-changed');
      this.options = next;
    }
    return this.getSnapshot();
  }

  cancel(reason = 'cancelled') {
    const previousLine = copyLine(this._line);
    this._line = null;
    this._armed = false;
    this._togetherObserved = false;
    this._lossSince = null;
    this._state = 'idle';
    this._message = reason === 'tracking-lost'
      ? 'Tracking lost. Open both pinches to start again.'
      : 'Open both pinches to begin.';
    for (const side of SIDES) {
      this._hands[side].pinched = null;
      this._hands[side].candidate = null;
    }
    if (previousLine) this._emit('cancel', previousLine, reason);
    return this.getSnapshot();
  }

  update(hands = {}, timestampMs, { allowDrawing = true, canStart = true } = {}) {
    // A stale or invalid timestamp must not advance a debounce or loss timer.
    const providedTime = Number.isFinite(timestampMs) ? timestampMs : (this._lastTime ?? 0);
    const now = Math.max(this._lastTime ?? providedTime, providedTime);
    this._lastTime = now;
    for (const side of SIDES) this._observe(side, hands?.[side], now);

    // Navigation/UI gestures still need debounced hand observations. Disabling
    // drawing cancels only the drawing operation, never the sensor state.
    if (!allowDrawing) {
      const previousLine = copyLine(this._line);
      this._line = null;
      this._armed = false;
      this._togetherObserved = false;
      this._lossSince = null;
      this._state = 'idle';
      this._message = 'Hand controls active. Drawing is off.';
      if (previousLine) this._emit('cancel', previousLine, 'drawing-disabled');
      return this.getSnapshot();
    }

    const left = this._hands.left;
    const right = this._hands.right;
    const bothUsable = SIDES.every((side) => this._hands[side].tracked && this._hands[side].pinched !== null);
    const bothOpen = bothUsable && !left.pinched && !right.pinched;
    const bothPinched = bothUsable && left.pinched && right.pinched;

    if (this._line) {
      // Expire a paused grab even if tracking returns on this exact frame.
      if (this._lossSince !== null && now - this._lossSince >= this.options.lossTimeoutMs) {
        return this.cancel('tracking-lost');
      }
      if (!bothUsable) {
        if (this._lossSince === null) this._lossSince = now;
        this._state = 'paused';
        this._message = 'Tracking paused. Bring both hands back into view.';
        return this.getSnapshot();
      }
      this._lossSince = null;
      if (bothOpen) {
        const finished = copyLine(this._line);
        this._line = null;
        this._armed = true;
        this._state = 'ready';
        this._message = 'Line placed. Pinch both hands to draw again.';
        this._emit('commit', finished);
        return this.getSnapshot();
      }

      // A released endpoint is anchored until that hand pinches again.
      const next = copyLine(this._line);
      if (left.pinched) next.start = copyPoint(left);
      if (right.pinched) next.end = copyPoint(right);
      const changed = next.start.x !== this._line.start.x || next.start.y !== this._line.start.y
        || next.end.x !== this._line.end.x || next.end.y !== this._line.end.y;
      this._line = next;
      this._state = 'holding';
      this._message = bothPinched
        ? 'Line held. Open both pinches to place it.'
        : 'One end anchored. Open both pinches to place the line.';
      if (changed) this._emit('update', this._line);
      return this.getSnapshot();
    }

    if (!bothUsable) {
      this._armed = false;
      this._togetherObserved = false;
      this._state = 'idle';
      this._message = left.tracked && right.tracked
        ? 'Open both pinches to begin.'
        : 'Show both hands, then open both pinches to begin.';
      return this.getSnapshot();
    }

    if (bothOpen) this._armed = true;
    // Remember a real close-together sample during pinch confirmation. Hands
    // may already be pulling apart by the time both pinch debounces finish.
    // Opening, loss or blocked ownership discards that contact; it never arms
    // a hand that was first observed closed.
    if (!canStart || left.ratio >= this.options.releaseThreshold || right.ratio >= this.options.releaseThreshold) {
      this._togetherObserved = false;
    } else if (this._armed && left.ratio <= this.options.pinchThreshold && right.ratio <= this.options.pinchThreshold
      && Math.hypot(left.x - right.x, left.y - right.y) <= this.options.togetherThreshold) {
      this._togetherObserved = true;
    }
    if (!this._armed) {
      this._state = 'idle';
      this._message = 'Open both pinches to begin.';
      return this.getSnapshot();
    }

    this._state = 'ready';
    this._message = this.options.requireTogether
      ? 'Pinch both hands together, then pull apart.'
      : 'Pinch both hands to pick up a line.';
    // An uncommitted one-hand gesture can wait without erasing the observed
    // open-hands arm. Ownership (allowDrawing:false) still cancels it. This
    // lets the second hand join a stationary pinch to begin a two-hand draw.
    if (!bothPinched || !canStart) return this.getSnapshot();

    const distance = Math.hypot(left.x - right.x, left.y - right.y);
    if (this.options.requireTogether && !this._togetherObserved && distance > this.options.togetherThreshold) {
      this._message = 'Bring the two pinches together to pick up a line.';
      return this.getSnapshot();
    }

    this._line = { start: copyPoint(left), end: copyPoint(right) };
    this._armed = false;
    this._togetherObserved = false;
    this._state = 'holding';
    this._message = 'Line held. Open both pinches to place it.';
    this._emit('start', this._line);
    return this.getSnapshot();
  }

  getSnapshot() {
    const hands = {};
    for (const side of SIDES) {
      const hand = this._hands[side];
      hands[side] = hand.tracked ? {
        x: hand.x,
        y: hand.y,
        pinched: hand.pinched === true,
        tracked: true,
        known: hand.pinched !== null,
        ratio: hand.ratio,
      } : null;
    }
    return { state: this._state, message: this._message, hands, line: copyLine(this._line), armed: this._armed };
  }

  _observe(side, raw, now) {
    const hand = this._hands[side];
    const valid = raw && Number.isFinite(raw.x) && Number.isFinite(raw.y)
      && Number.isFinite(raw.ratio) && raw.ratio >= 0;
    if (!valid) {
      hand.tracked = false;
      hand.pinched = null;
      hand.candidate = null;
      return;
    }
    if (!hand.tracked) {
      hand.pinched = null;
      hand.candidate = null;
    }
    hand.tracked = true;
    hand.x = clamp(raw.x, 0, 1);
    hand.y = clamp(raw.y, 0, 1);
    hand.ratio = raw.ratio;

    let target;
    if (hand.pinched === true) target = raw.ratio < this.options.releaseThreshold;
    else if (hand.pinched === false) target = raw.ratio <= this.options.pinchThreshold;
    else if (raw.ratio <= this.options.pinchThreshold) target = true;
    else if (raw.ratio >= this.options.releaseThreshold) target = false;
    else target = null;

    if (target === null || target === hand.pinched) {
      hand.candidate = null;
      return;
    }
    if (hand.candidate !== target) {
      hand.candidate = target;
      hand.candidateSince = now;
    }
    if (now - hand.candidateSince >= this.options.stabilityMs) {
      hand.pinched = target;
      hand.candidate = null;
    }
  }

  _emit(type, line, reason) {
    const event = { type, line: copyLine(line) };
    if (reason) event.reason = reason;
    this.onEvent(event);
  }
}
