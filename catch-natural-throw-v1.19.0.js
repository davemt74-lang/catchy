import { CatchContactPair, catchContactMeasurement } from './catch-throw-geometry-v1.19.0.js';

const copy = value => structuredClone(value);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const ramp = (low, high, value) => {
  const t = high > low ? clamp((value - low) / (high - low), 0, 1) : value >= high ? 1 : 0;
  return t * t * (3 - 2 * t);
};

/**
 * A thumb-index contact guard around the existing shared-pointer stroke.
 * It does not filter the pointer, inspect other fingers, add energy, or own
 * physics. Only an explicit, confirmed opening can return a release report.
 */
export class CatchNaturalThrow {
  constructor(options, contactReference = .28) {
    this.options = options; this.contactReference = contactReference; this.reset();
  }

  reset() {
    this.index = new CatchContactPair({ closeRatio: this.options.closeRatio,
      releaseRatio: this.options.releaseRatio, stabilityMs: 80 });
    this.current = null; this.owned = false; this.verifiedClosedAt = null; this.clearMotion();
  }

  clearMotion() { this.lastClosed = null; this.closedTimes = []; this.pending = null; }

  lose() {
    // Keep only the contact geometry hint. The base classifier separately
    // bounds nearby closed recovery; no motion or release survives a loss.
    this.index.unknown(); this.current = null; this.clearMotion();
  }

  prepare(rawHands, at, aspect, context) {
    const raw = rawHands?.right;
    if (!raw) { this.lose(); return { hands: rawHands }; }
    const owned = context.heldBy === 'right' && (context.heldPhase === 'held'
      || context.heldPhase === 'paused' && this.owned);
    const changedOwner = owned !== this.owned;
    if (changedOwner) {
      if (!owned) this.verifiedClosedAt = null;
      const pickup = owned && this.lastClosed && at - this.lastClosed.at <= this.options.maxGapMs
        ? this.lastClosed : null;
      this.clearMotion();
      if (pickup) {
        this.closedTimes = [pickup.at];
        this.lastClosed = { ...pickup, metrics: this.metrics(pickup.metrics, 0) };
      }
    }
    this.owned = owned;
    const index = this.index.update(catchContactMeasurement(raw, 8, aspect), at);
    if (owned && index.known && index.closed === true && index.evidence === 'closed') this.verifiedClosedAt = at;
    const uncertain = !index.measurement || !index.known;
    const recovering = owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const cancelledOpening = !!this.pending && index.evidence !== 'open';
    if (uncertain || cancelledOpening) this.clearMotion();
    this.current = { index, at };
    const ratio = index.measurement ? index.ratio
      : (this.options.closeRatio + this.options.releaseRatio) / 2;
    return { hands: { ...rawHands, right: { ...raw, ratio } },
      clearAuthority: uncertain && !recovering,
      clearStroke: uncertain || cancelledOpening || changedOwner && !owned,
      // Pickup has already reset the base stroke. Retain only its last actual
      // closed point so the first movement after acquisition is measurable.
      trimStroke: changedOwner && owned };
  }

  timing(at) {
    const times = this.closedTimes.slice(-4);
    const intervals = times.slice(1).map((value, index) => value - times[index])
      .filter(value => value > 0 && value <= this.options.maxGapMs).sort((a, b) => a - b);
    const cadence = intervals.length ? intervals[Math.floor(intervals.length / 2)] : 0;
    const grace = Math.max(160, cadence);
    const end = Math.min(500, Math.max(400, grace + 150));
    return { releaseGraceUntil: at + grace, releaseWindowUntil: at + end };
  }

  metrics(base, power = base.power, timing = null) {
    const energy = Math.round(power * 100);
    return { ...base, throwMode: 'natural', power, energy,
      handVelocity: power > 0 ? { ...base.handVelocity } : { x: 0, y: 0 },
      aim: power > 0 ? { ...base.aim } : { x: 0, y: 0 },
      cameraHeightSpeed: base.contactSpeed * this.contactReference,
      releaseGraceUntil: power > 0 ? timing?.releaseGraceUntil ?? base.releaseGraceUntil ?? null : null,
      releaseWindowUntil: power > 0 ? timing?.releaseWindowUntil ?? base.releaseWindowUntil ?? null : null,
      energyBreakdown: { ...base.energyBreakdown, hand: energy, total: energy } };
  }

  decorate(frame) {
    const hand = frame.right;
    if (!hand || !this.current) return frame;
    const { index, at } = this.current;
    // Camera blur can lose the fingertips while the shared pointer remains
    // perfectly usable. This bridge is only available to the owner of a ball,
    // never to a hand trying to pick one up or catch an incoming ball.
    const recovering = this.owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const holdOnly = (reason, frozenPoint = null) => {
      frame.right = { ...hand, ...(frozenPoint ? { point: { ...frozenPoint } } : {}),
        known: true, closed: true, release: null, pendingRelease: null,
        metrics: this.metrics(hand.metrics, 0), reason };
      return frame;
    };
    const unknown = reason => {
      frame.right = { ...hand, known: false, closed: null, release: null, pendingRelease: null,
        metrics: this.metrics(hand.metrics, 0), reason };
      return frame;
    };
    if (!index.known || !index.measurement) {
      return recovering ? holdOnly('grip-recovering') : unknown('contact-uncertain');
    }

    // Never promote a single bad fast-motion sample into an unpinch. The
    // underlying gesture interpreter may see an opening sooner; game authority
    // stays CLOSED until three consecutive measured open observations confirm
    // it. Capture power and origin BEFORE finger spreading moves the midpoint.
    if (this.owned && index.evidence === 'open' && (this.lastClosed || this.pending)) {
      if (!this.pending) {
        const previous = this.lastClosed;
        const timing = previous.timing;
        const remaining = 1 - ramp(timing.releaseGraceUntil, timing.releaseWindowUntil, at);
        this.pending = { at, lastAt: at, samples: 1, point: { ...previous.point },
          metrics: this.metrics(previous.metrics, previous.metrics.power * remaining, timing) };
      } else if (at > this.pending.lastAt && at - this.pending.lastAt <= this.options.maxGapMs) {
        this.pending.samples += 1;
        this.pending.lastAt = at;
      } else {
        this.clearMotion();
        return recovering ? holdOnly('grip-recovering') : unknown('release-not-continuous');
      }
      const pending = this.pending;
      if (index.closed === false && pending.samples >= 3 && at - pending.at >= 80
        && at - pending.at <= this.options.maxGapMs * 2) {
        const release = { ...copy(pending.metrics), hand: 'right', onsetAt: pending.at,
          onsetPoint: { ...pending.point }, releasedAt: at, sourceTimestamp: at,
          source: 'camera', units: 'relative' };
        this.clearMotion();
        this.verifiedClosedAt = null;
        frame.right = { ...hand, known: true, closed: false, release, pendingRelease: null,
          metrics: this.metrics(hand.metrics, 0), reason: 'confirmed-unpinch' };
        return frame;
      }
      return holdOnly('confirming-unpinch', pending.point);
    }

    // If the first reliable observation after a dropout is already open, it
    // cannot retroactively authorize a throw. Require a new closed stroke.
    if (this.owned && index.evidence === 'open') {
      return recovering ? holdOnly('grip-recovering') : unknown('unverified-unpinch');
    }
    if (this.owned && index.closed !== true) {
      return recovering ? holdOnly('grip-recovering') : unknown('contact-unsettled');
    }

    const power = this.owned && hand.known && hand.closed === true && index.closed === true
      ? hand.metrics.power : 0;
    let timing = null;
    if (hand.known && hand.closed === true && index.closed === true && index.evidence === 'closed') {
      this.closedTimes.push(at);
      this.closedTimes = this.closedTimes.slice(-4);
      timing = this.timing(at);
      this.lastClosed = { at, point: { ...hand.point }, timing,
        metrics: this.metrics(hand.metrics, power, timing) };
    } else if (hand.closed === false) this.clearMotion();
    frame.right = { ...hand, release: null, pendingRelease: null,
      metrics: this.metrics(hand.metrics, power, timing) };
    return frame;
  }
}
