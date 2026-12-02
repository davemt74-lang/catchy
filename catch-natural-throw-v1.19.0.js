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
    // Preserve a three-finger grip: if thumb-middle contact is confirmed while
    // holding, lifting the index alone cannot release the ball.
    this.middle = new CatchContactPair({ closeRatio: this.options.closeRatio,
      releaseRatio: this.options.releaseRatio, stabilityMs: 80 });
    this.middleGrip = false;
    this.current = null; this.owned = false; this.verifiedClosedAt = null; this.clearMotion();
  }

  clearMotion() { this.lastClosed = null; this.closedTimes = []; this.pending = null; this.lastStroke = null; }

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
      this.middleGrip = false;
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
    const middle = this.middle.update(catchContactMeasurement(raw, 12, aspect), at);
    if (owned && index.known && index.closed === true && middle.known && middle.closed === true)
      this.middleGrip = true;
    const bothOpen = !this.middleGrip || middle.known && middle.closed === false
      && middle.evidence === 'open';
    const eligibleOpen = index.evidence === 'open' && bothOpen;
    if (owned && index.known && index.closed === true && index.evidence === 'closed') this.verifiedClosedAt = at;
    const uncertain = !index.measurement || !index.known;
    const recovering = owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const cancelledOpening = !!this.pending && !eligibleOpen;
    if (uncertain || cancelledOpening) this.clearMotion();
    this.current = { index, middle, at, eligibleOpen };
    const ratio = this.middleGrip && !bothOpen && index.evidence === 'open'
      ? this.options.closeRatio - .02
      : index.measurement ? index.ratio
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


  /** A short, bounded energy envelope shows a real fast stroke on a slow camera.
   * This never creates movement evidence; it only retains measured stroke power
   * and direction for a brief release window. Stationary holds decay to zero. */
  recentStroke(base, at) {
    const validStroke = Number.isFinite(base?.power) && base.power > .01
      && Number.isFinite(base?.contactSpeed) && base.contactSpeed > 0
      && Number.isFinite(base?.motionConfidence) && base.motionConfidence >= .06;
    if (validStroke && (!this.lastStroke || base.power >= this.lastStroke.metrics.power * .65
      || at - this.lastStroke.at > 180)) {
      this.lastStroke = { at, metrics: this.metrics(base) };
    }
    const recent = this.lastStroke;
    if (!recent) return this.metrics(base, 0);
    const elapsed = at - recent.at;
    if (elapsed < 0 || elapsed > 440) {
      this.lastStroke = null;
      return this.metrics(base, 0);
    }
    const weight = elapsed < 120 ? 1 : 1 - ramp(120, 440, elapsed);
    const carried = recent.metrics.power * weight;
    // The strongest actual current stroke wins, without reusing a stale
    // directional reading as if it were a new camera observation.
    if (validStroke && base.power >= carried) return this.metrics(base);
    return this.metrics({ ...base, handVelocity: recent.metrics.handVelocity,
      aim: recent.metrics.aim, contactSpeed: recent.metrics.contactSpeed,
      motionConfidence: recent.metrics.motionConfidence }, carried);
  }

  decorate(frame) {
    const hand = frame.right;
    if (!hand || !this.current) return frame;
    const { index, at, eligibleOpen } = this.current;
    // Camera blur can lose the fingertips while the shared pointer remains
    // perfectly usable. This bridge is only available to the owner of a ball,
    // never to a hand trying to pick one up or catch an incoming ball.
    const recovering = this.owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const holdOnly = (reason, frozenPoint = null, heldMetrics = null) => {
      frame.right = { ...hand, ...(frozenPoint ? { point: { ...frozenPoint } } : {}),
        known: true, closed: true, release: null, pendingRelease: null,
        metrics: heldMetrics ? copy(heldMetrics) : this.metrics(hand.metrics, 0), reason };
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
    if (this.owned && eligibleOpen && (this.lastClosed || this.pending)) {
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
      if (index.closed === false && pending.samples >= (this.middleGrip ? 2 : 3)
        && at - pending.at >= 80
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
      return holdOnly('confirming-unpinch', pending.point, pending.metrics);
    }

    // If the first reliable observation after a dropout is already open, it
    // cannot retroactively authorize a throw. Require a new closed stroke.
    if (this.owned && this.middleGrip && index.evidence === 'open' && !eligibleOpen) {
      // The index has lifted, but thumb-middle still owns the three-finger
      // grip. Keep the held ball and real hand stroke active.
      const motion = this.recentStroke(hand.metrics, at);
      this.closedTimes.push(at);
      this.closedTimes = this.closedTimes.slice(-4);
      const timing = this.timing(at);
      const heldMetrics = this.metrics(motion, motion.power, timing);
      this.lastClosed = { at, point: { ...hand.point }, timing, metrics: heldMetrics };
      frame.right = { ...hand, known: true, closed: true, release: null, pendingRelease: null,
        metrics: heldMetrics, reason: 'three-finger-grip-held' };
      return frame;
    }
    if (this.owned && eligibleOpen) {
      return recovering ? holdOnly('grip-recovering') : unknown('unverified-unpinch');
    }
    if (this.owned && index.closed !== true) {
      return recovering ? holdOnly('grip-recovering') : unknown('contact-unsettled');
    }

    const stroke = this.owned && hand.known && hand.closed === true
      ? this.recentStroke(hand.metrics, at) : this.metrics(hand.metrics, 0);
    const power = stroke.power;
    let timing = null;
    if (hand.known && hand.closed === true && index.closed === true && index.evidence === 'closed') {
      this.closedTimes.push(at);
      this.closedTimes = this.closedTimes.slice(-4);
      timing = this.timing(at);
      this.lastClosed = { at, point: { ...hand.point }, timing,
        metrics: this.metrics(stroke, power, timing) };
    } else if (hand.closed === false) this.clearMotion();
    frame.right = { ...hand, release: null, pendingRelease: null,
      metrics: this.metrics(stroke, power, timing) };
    return frame;
  }
}
