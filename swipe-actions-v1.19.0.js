import { SWIPE_ENERGY_RANGE, normalizeSwipeEnergy } from './hand-swipes-v1.19.0.js';

const SIDES = ['left', 'right'];
export const SWIPE_ACTION_DEFAULTS = Object.freeze({ minimumEnergy: SWIPE_ENERGY_RANGE.default });

/** A recognized horizontal swipe may wait for its follow-through energy.
 * Rendering energy alone never opens anything. Call recognize() only for a
 * validated recognizer event, then update() with that same live pinch cycle.
 */
export class SwipeSidebarActions {
  constructor() { this.pending = { left: null, right: null }; this.seen = { left: -Infinity, right: -Infinity }; }
  reset() { this.pending.left = this.pending.right = null; }
  recognize(event) {
    if (event?.type !== 'swipe' || !SIDES.includes(event.hand)
      || !['left', 'right'].includes(event.direction) || !Number.isFinite(event.timestamp) || event.timestamp < 0
      || event.timestamp <= this.seen[event.hand]) return false;
    this.seen[event.hand] = event.timestamp;
    this.pending[event.hand] = { hand: event.hand, direction: event.direction, timestamp: event.timestamp };
    return true;
  }
  update(swipes = {}, { minimumEnergy = SWIPE_ENERGY_RANGE.default, enabled = true } = {}) {
    const threshold = normalizeSwipeEnergy(minimumEnergy);
    if (!enabled) { this.reset(); return null; }
    for (const side of SIDES) {
      const pending = this.pending[side], swipe = swipes?.[side];
      if (!pending) continue;
      // A lost wrist cannot carry an unfinished action threshold across a gap.
      if (swipe?.active && swipe.paused) { this.pending[side] = null; continue; }
      if (!swipe?.owned || swipe.state !== 'detected' || swipe.direction !== pending.direction) {
        this.pending[side] = null; continue;
      }
      const energy = Number.isFinite(swipe.peakEnergy) ? swipe.peakEnergy * 100 : 0;
      if (energy + 1e-8 < threshold) continue;
      this.reset();
      return Object.freeze({ ...pending, action: pending.direction === 'left' ? 'open-layers' : 'close-layers',
        energy: Math.min(200, Math.max(0, energy)), threshold });
    }
    return null;
  }
  waiting(hand) { return this.pending[hand] ? { ...this.pending[hand] } : null; }
}
