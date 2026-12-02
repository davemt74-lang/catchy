/**
 * Per-hand UI gestures, downstream of GestureEngine's debounced hand snapshots.
 * No camera or DOM dependencies. Feed normalized coordinates and monotonic
 * millisecond timestamps. Each side must be observed open before it can act.
 *
 * Pinch click: one complete close/open on the same non-null target, before the
 * hold deadline. Leaving the target or moving too far cancels that press even
 * if the pointer later returns. Holding or pinching over empty space never
 * produces a click. A held button can expose pressedTargetId/clickEligible.
 *
 * Double-pinch: two complete close/open taps, each <= tapMaxMs, with at most
 * doubleTapGapMs between the first release and second press. Both taps must
 * remain on one target and near the first press position. A pair is consumed,
 * so a third tap cannot overlap the preceding double-pinch.
 * This remains a recognition notification; normal UI activation should consume
 * pinchclick only. Two short target taps emit two clicks and one notification.
 *
 * Hold: a continuous, known pinch for holdMs; emits once until release. Moving
 * does not interrupt a hold. A hold event identifies its original UI target
 * only if that target remained unchanged throughout the hold.
 *
 * Missing/unknown observations reset that hand. Global suppression resets both
 * hands; suppressedHands can cancel just one hand without interrupting the
 * other. A suppressed hand needs a fresh open after suppression ends.
 * capturedTargetId retains the original button for the whole pinch, including
 * an ineligible or held press, so another recognizer cannot steal that pinch.
 */
export const HAND_ACTION_DEFAULTS = Object.freeze({
  tapMaxMs: 400,
  doubleTapGapMs: 450,
  holdMs: 3000,
  movementTolerance: 0.08,
});

const SIDES = ['left', 'right'];
const bound = (value, fallback, low, high) =>
  Math.max(low, Math.min(high, Number.isFinite(value) ? value : fallback));
const targetKey = (value) => typeof value === 'string'
  || (typeof value === 'number' && Number.isFinite(value)) ? value : null;
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

function emptyHand() {
  return { armed: false, tracked: false, pinched: false, holdProgress: 0, press: null, lastTap: null, suppressed: false };
}

function validHand(hand) {
  return hand && hand.tracked === true && hand.known === true
    && typeof hand.pinched === 'boolean'
    && Number.isFinite(hand.x) && hand.x >= 0 && hand.x <= 1
    && Number.isFinite(hand.y) && hand.y >= 0 && hand.y <= 1;
}

export class HandActionRecognizer {
  constructor(options = {}) {
    this.options = {
      tapMaxMs: bound(options.tapMaxMs, HAND_ACTION_DEFAULTS.tapMaxMs, 80, 1000),
      doubleTapGapMs: bound(options.doubleTapGapMs, HAND_ACTION_DEFAULTS.doubleTapGapMs, 80, 1200),
      holdMs: bound(options.holdMs, HAND_ACTION_DEFAULTS.holdMs, 1000, 10000),
      movementTolerance: bound(options.movementTolerance, HAND_ACTION_DEFAULTS.movementTolerance, 0.01, 0.3),
    };
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._suppressed = false;
    this._lastTime = null;
    this._generation = 0;
  }

  reset() {
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._generation += 1;
    return this.getSnapshot();
  }

  update(hands = {}, timestampMs, { suppressed = false, suppressedHands = {}, targets = {} } = {}) {
    // Suppression is effective immediately, including on an invalid clock frame.
    if (suppressed) {
      this.reset();
      this._suppressed = true;
      if (Number.isFinite(timestampMs) && timestampMs >= 0
          && (this._lastTime === null || timestampMs > this._lastTime)) {
        this._lastTime = timestampMs;
      }
      return this.getSnapshot();
    }

    // Per-hand cancellation is immediate too, even if this frame's clock is
    // unusable. Do not reset the other hand or invalidate its queued events.
    for (const side of SIDES) {
      if (suppressedHands?.[side]) this._hands[side] = { ...emptyHand(), suppressed: true };
    }

    // Ignore old observations, rather than clamping their time and accidentally
    // accepting multiple zero-duration tap transitions at a repeated timestamp.
    if (!Number.isFinite(timestampMs) || timestampMs < 0
        || (this._lastTime !== null && timestampMs <= this._lastTime)) {
      // Missing/unknown tracking remains a cancellation signal even when its
      // timestamp is unusable. It must never leave a hold armed accidentally.
      for (const side of SIDES) {
        if (!suppressedHands?.[side] && !validHand(hands?.[side])) this._hands[side] = emptyHand();
      }
      return this.getSnapshot();
    }
    this._lastTime = timestampMs;
    this._suppressed = false;

    // Finish updating both sides before callbacks: a callback may reset/suppress
    // the recognizer in response to opening a panel.
    const events = [];
    for (const side of SIDES) {
      if (suppressedHands?.[side]) continue;
      this._hands[side].suppressed = false;
      this._consume(side, hands?.[side], timestampMs, targetKey(targets?.[side]), events);
    }
    const generation = this._generation;
    const eventHands = { ...this._hands };
    for (const event of events) {
      if (generation !== this._generation) break;
      // A callback can suppress one side while events for both were queued.
      if (this._hands[event.hand] !== eventHands[event.hand]) continue;
      this.onEvent(event);
    }
    return this.getSnapshot();
  }

  getSnapshot() {
    const result = { suppressed: this._suppressed };
    for (const side of SIDES) {
      const hand = this._hands[side];
      const pressed = Boolean(hand.press && hand.pinched);
      const clickEligible = pressed && hand.press.targetId !== null
        && hand.press.targetStable && !hand.press.moved && !hand.press.holdFired
        && this._lastTime - hand.press.time < this.options.holdMs;
      result[side] = {
        suppressed: this._suppressed || hand.suppressed,
        holdProgress: hand.holdProgress,
        pinched: hand.pinched,
        armed: hand.armed,
        tracked: hand.tracked,
        pressed,
        clickEligible,
        pressedTargetId: clickEligible ? hand.press.targetId : null,
        capturedTargetId: pressed ? hand.press.targetId : null,
        holdFired: Boolean(pressed && hand.press.holdFired),
        tapCount: hand.lastTap || (hand.press?.priorTap && hand.press.targetStable
          && !hand.press.moved && !hand.press.pairMoved && !hand.press.holdFired
          && this._lastTime - hand.press.time <= this.options.tapMaxMs) ? 1 : 0,
        awaitingSecond: Boolean(hand.lastTap),
      };
    }
    return result;
  }

  _consume(side, observation, now, targetId, events) {
    if (!validHand(observation)) {
      this._hands[side] = emptyHand();
      return;
    }
    const hand = this._hands[side];
    hand.tracked = true;
    if (!hand.armed) {
      hand.pinched = observation.pinched;
      hand.holdProgress = 0;
      if (!observation.pinched) hand.armed = true;
      return;
    }

    if (hand.lastTap && now - hand.lastTap.releasedAt > this.options.doubleTapGapMs) {
      hand.lastTap = null;
    }

    if (observation.pinched && !hand.pinched) {
      const prior = hand.lastTap;
      const matches = prior && now - prior.releasedAt <= this.options.doubleTapGapMs
        && prior.targetId === targetId && distance(prior, observation) <= this.options.movementTolerance;
      hand.press = {
        time: now, x: observation.x, y: observation.y, targetId,
        targetStable: true, moved: false, pairMoved: false, holdFired: false,
        priorTap: matches ? prior : null,
      };
      hand.lastTap = null;
      hand.pinched = true;
      hand.holdProgress = 0;
      return;
    }

    if (hand.press) {
      const press = hand.press;
      if (targetId !== press.targetId) press.targetStable = false;
      if (distance(press, observation) > this.options.movementTolerance) {
        press.moved = true;
      }
      // The double-pinch pair's movement budget must not cancel an otherwise
      // valid independent single click on the second press.
      if (press.priorTap && distance(press.priorTap, observation) > this.options.movementTolerance) {
        press.pairMoved = true;
      }

      const elapsed = now - press.time;
      if (observation.pinched) {
        hand.holdProgress = Math.min(1, elapsed / this.options.holdMs);
        if (!press.holdFired && elapsed >= this.options.holdMs) {
          press.holdFired = true;
          press.priorTap = null;
          const event = { type: 'hold', hand: side, x: observation.x, y: observation.y };
          if (press.targetStable) event.targetId = press.targetId;
          events.push(event);
        }
      } else {
        const click = press.targetId !== null && !press.holdFired
          && elapsed < this.options.holdMs && press.targetStable && !press.moved;
        if (click) {
          events.push({ type: 'pinchclick', hand: side, x: observation.x, y: observation.y, targetId });
        }
        const tap = !press.holdFired && elapsed <= this.options.tapMaxMs && elapsed < this.options.holdMs
          && press.targetStable && !press.moved && !press.pairMoved;
        if (tap && press.priorTap) {
          events.push({ type: 'doublepinch', hand: side, x: observation.x, y: observation.y, targetId });
          hand.lastTap = null;
        } else if (tap) {
          hand.lastTap = { releasedAt: now, x: press.x, y: press.y, targetId };
        } else {
          hand.lastTap = null;
        }
        hand.press = null;
        hand.holdProgress = 0;
      }
    }
    hand.pinched = observation.pinched;
  }
}
