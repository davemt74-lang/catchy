import { translateItem } from './scene-model.js?v=1.19.0';

// This engine consumes stable thumb/index/middle cluster observations. It does
// not classify fingers or hit-test layers; the caller supplies that evidence.
export const GRAB_DEFAULTS = Object.freeze({ lossTimeoutMs: 400, armGapMs: 250, armTransitionMs: 500 });
const SIDES = Object.freeze(['left', 'right']);
const finite = Number.isFinite;
const point = value => !!value && finite(value.x) && finite(value.y)
  && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1;
const observed = grip => !!grip && grip.known === true && grip.tracked !== false
  && typeof grip.closed === 'boolean';
const open = grip => observed(grip) && !grip.closed;
const closed = grip => observed(grip) && grip.closed
  && (grip.fingers === 2 || grip.fingers === 3) && point(grip);
const settlingClose = grip => !!grip && grip.settling === true && grip.known === false
  && grip.closed === null && grip.tracked !== false && point(grip)
  && (grip.candidateFingers === 2 || grip.candidateFingers === 3);
const transitioningClose = grip => !!grip && grip.transitioning === true && grip.known === false
  && grip.closed === null && grip.tracked !== false && point(grip)
  && (grip.candidateFingers === 2 || grip.candidateFingers === 3);
const validItem = item => !!item && typeof item.id === 'string' && item.id.length > 0
  && item.visible !== false && point(item.start) && point(item.end)
  && (item.revision === undefined || Number.isSafeInteger(item.revision) && item.revision >= 0);
const sameGeometry = (a, b) => a.type === b.type && a.start.x === b.start.x
  && a.start.y === b.start.y && a.end.x === b.end.x && a.end.y === b.end.y
  && (a.rotation ?? 0) === (b.rotation ?? 0) && (a.frameScale ?? 1) === (b.frameScale ?? 1);
const samePosition = (a, b) => a.start.x === b.start.x && a.start.y === b.start.y
  && a.end.x === b.end.x && a.end.y === b.end.y;

function optionsFrom(input = {}, previous = GRAB_DEFAULTS) {
  return Object.freeze({ lossTimeoutMs: finite(input.lossTimeoutMs)
    ? Math.max(100, Math.min(5000, input.lossTimeoutMs)) : previous.lossTimeoutMs,
  armGapMs: finite(input.armGapMs) ? Math.max(80, Math.min(500, input.armGapMs)) : previous.armGapMs,
  armTransitionMs: finite(input.armTransitionMs) ? Math.max(200, Math.min(1000, input.armTransitionMs)) : previous.armTransitionMs });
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

/** One thumb-plus-two-finger grab moves one layer until that cluster opens.
 *
 * grips[hand]: { known, tracked?, closed, fingers: 2|3, x, y }
 *   A known closed:false observation is a definite release, even without x/y.
 *   A missing/unknown observation or invalid point is never a release.
 *   Valid initial close debounce may preserve prior open arming via
 *   { known:false, closed:null, settling:true, candidateFingers:2|3, x, y }.
 *   The classifier must never mark actual loss or uncertain geometry settling.
 *   The same prior arm may survive a bounded, observed pre-contact closing
 *   band via transitioning:true. Both flags have a time limit, never establish
 *   arming by themselves, and cannot bridge a missing or delayed frame.
 * context.targets: caller-hit-tested topmost layer for each hand at grab start.
 * context.item: current stored item for the active itemId, never its draft.
 * context.selectedId: current selected layer; root selects in the start callback.
 * context.sceneToken: optional stable scene identity; changes cancel a grab.
 */
export class GrabGestureEngine {
  constructor(options = {}) {
    this.options = optionsFrom(options);
    this.onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
    this._hands = Object.fromEntries(SIDES.map(side => [side, { armed: false, owned: false, closingSince: null }]));
    this._grab = null;
    this._lastTime = null;
    this._state = 'idle';
    this._reason = null;
    this._message = 'Open your hand, then touch thumb, index, and middle over a layer.';
  }

  configure(options = {}) {
    const next = optionsFrom(options, this.options);
    if (Object.keys(next).some(key => next[key] !== this.options[key])) {
      this.cancel('settings-changed');
      this.options = next;
    }
    return this.getSnapshot();
  }

  // Ownership intentionally survives cancellation until a definite open is seen.
  cancel(reason = 'cancelled') {
    const previous = this._grab;
    this._grab = null;
    for (const side of SIDES) { this._hands[side].armed = false; this._hands[side].closingSince = null; }
    this._reason = reason;
    this._state = SIDES.some(side => this._hands[side].owned) ? 'cancelled' : 'idle';
    this._message = 'Grab cancelled. Open that hand before trying again.';
    if (previous) this._emit('cancel', previous, { reason });
    return this.getSnapshot();
  }

  reset(reason = 'reset') { return this.cancel(reason); }

  update(grips = {}, timestampMs, { targets = {}, item = null, selectedId = null,
    width, height, canStart = true, enabled = true, sceneToken = null } = {}) {
    if (!finite(timestampMs) || this._lastTime !== null && timestampMs < this._lastTime) {
      return this.cancel('invalid-time');
    }
    const previousTime = this._lastTime;
    this._lastTime = timestampMs;
    const attempts = {};
    for (const side of SIDES) {
      const grip = grips?.[side], hand = this._hands[side];
      if (previousTime !== null && timestampMs - previousTime > this.options.armGapMs
        || hand.closingSince !== null && timestampMs - hand.closingSince >= this.options.armTransitionMs) {
        hand.armed = false; hand.closingSince = null;
      }
      attempts[side] = hand.armed && !hand.owned && closed(grip) && grip.fingers === 2;
      if (open(grip)) {
        hand.owned = false;
        hand.armed = true; hand.closingSince = null;
      } else if (settlingClose(grip) || transitioningClose(grip)) {
        if (hand.armed && !hand.owned) hand.closingSince ??= timestampMs;
      } else {
        // Closing over empty space, a blocked control, or with three fingers
        // consumes the attempt. Moving/changing fingers mid-hold cannot grab.
        hand.armed = false; hand.closingSince = null;
      }
    }
    if (!enabled) return this.cancel('disabled');
    if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return this.cancel('invalid-viewport');

    if (this._grab) {
      const grab = this._grab, grip = grips?.[grab.hand];
      if (sceneToken !== grab.sceneToken) return this.cancel('scene-changed');
      if (!validItem(item) || item.id !== grab.itemId) return this.cancel('item-changed');
      if (selectedId !== grab.itemId) return this.cancel('selection-changed');
      if ((item.revision ?? 0) !== grab.revision || !sameGeometry(item, grab.initial)) return this.cancel('item-changed');
      if (width !== grab.width || height !== grab.height) return this.cancel('viewport-changed');
      // An expired absence cannot be rescued by a returned closed or open hand.
      if (grab.lossSince !== null && timestampMs - grab.lossSince >= this.options.lossTimeoutMs
        || previousTime !== null && timestampMs - previousTime >= this.options.lossTimeoutMs) {
        return this.cancel('tracking-lost');
      }
      if (open(grip)) return this._commit();
      if (!closed(grip)) {
        grab.lossSince ??= timestampMs;
        this._state = 'paused';
        this._reason = 'tracking-paused';
        this._message = 'Grab paused. Keep the cluster closed and bring that hand into view.';
        return this.getSnapshot();
      }
      if (grab.lossSince !== null) {
        grab.lossSince = null;
        this._rebase(grip);
        this._setMoving();
        return this.getSnapshot();
      }
      const next = translateItem(grab.base, { x: grip.x - grab.anchor.x, y: grip.y - grab.anchor.y });
      this._setMoving();
      if (!samePosition(next, grab.draft)) {
        grab.draft = freezeDraft(next);
        this._emit('update', grab);
      }
      return this.getSnapshot();
    }

    this._setIdle();
    // Array order gives simultaneous fresh attempts a documented left-first tie.
    for (const side of SIDES) {
      const allowed = typeof canStart === 'object' && canStart !== null ? canStart[side] === true : canStart !== false;
      const target = targets?.[side];
      if (!attempts[side] || !allowed || !validItem(target)) continue;
      let draft;
      try { draft = deepFreeze(JSON.parse(JSON.stringify(target))); }
      catch { continue; }
      const grip = grips[side];
      this._hands[side].owned = true;
      this._grab = { hand: side, itemId: draft.id, draft, initial: draft, base: draft,
        anchor: { x: grip.x, y: grip.y }, revision: draft.revision ?? 0,
        width, height, sceneToken, lossSince: null };
      this._setMoving();
      const started = this._grab;
      const accepted = this._emit('start', started);
      if (accepted === false && this._grab === started) this.cancel('start-rejected');
      break;
    }
    return this.getSnapshot();
  }

  getSnapshot() {
    const grab = this._grab;
    return Object.freeze({ active: !!grab, hand: grab?.hand || null, mode: grab ? 'move' : null,
      state: this._state, message: this._message, reason: this._reason,
      itemId: grab?.itemId || null, draft: grab?.draft || null,
      left: Object.freeze({ armed: this._hands.left.armed, owned: this._hands.left.owned }),
      right: Object.freeze({ armed: this._hands.right.armed, owned: this._hands.right.owned }) });
  }

  _rebase(grip) {
    this._grab.base = this._grab.draft;
    this._grab.anchor = { x: grip.x, y: grip.y };
  }

  _setMoving() {
    this._state = 'move';
    this._reason = null;
    this._message = `Moving with the ${this._grab.hand} hand. Open the cluster to drop.`;
  }

  _setIdle() {
    const owned = SIDES.some(side => this._hands[side].owned);
    this._state = owned ? 'cancelled' : SIDES.some(side => this._hands[side].armed) ? 'ready' : 'idle';
    if (!owned) this._reason = null;
    this._message = owned ? 'Open the cancelled hand before using it again.'
      : 'Touch thumb, index, and middle over a layer to grab it.';
  }

  _commit() {
    const previous = this._grab;
    this._grab = null;
    this._reason = null;
    this._state = 'idle';
    this._message = 'Layer placed. Close a new cluster over a layer to grab again.';
    this._emit('commit', previous);
    return this.getSnapshot();
  }

  _emit(type, grab, extra = {}) {
    return this.onEvent(Object.freeze({ type, itemId: grab.itemId, draft: grab.draft,
      mode: 'move', hand: grab.hand, ...extra }));
  }
}
