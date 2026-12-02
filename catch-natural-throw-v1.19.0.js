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

/**
 * A perspective-size proxy for moving a held hand toward/away from the camera.
 * This is NOT measured physical depth. Only palm/wrist/base-knuckle landmarks
 * contribute: fingertips never charge a throw when the grip opens.
 */
export function catchApparentPalm(raw, aspect = 4 / 3) {
  const p = raw?.landmarks;
  const valid = index => Number.isFinite(p?.[index]?.x) && Number.isFinite(p?.[index]?.y)
    && p[index].x >= 0 && p[index].x <= 1 && p[index].y >= 0 && p[index].y <= 1;
  if (![0, 5, 9, 17].every(valid) || !Number.isFinite(aspect) || aspect <= 0) return null;
  const dist = (a, b) => Math.hypot((p[a].x - p[b].x) * aspect, p[a].y - p[b].y);
  const length = dist(0, 9), width = dist(5, 17);
  if (length < .025 || width < .018 || length > .9 || width > .9) return null;
  const shape = width / length;
  if (shape < .22 || shape > 3.3) return null;
  return { size: Math.sqrt(length * width), shape, length, width };
}

export class CatchDepthGesture {
  constructor() { this.reset(); }
  reset() {
    this.baseline = null; this.last = null; this.min = null;
    this.stage = 'holding'; this.load = 0; this.power = 0; this.lastForwardAt = null;
  }
  lose() {
    // Tracking loss may retain ball ownership elsewhere, but never restores
    // made-up depth motion or keeps a previously armed throw indefinitely.
    this.reset();
  }
  observe(raw, at, owned, aspect, opening = false) {
    if (!owned) { this.reset(); return this.read(at); }
    if (opening) return this.read(at); // Finger separation cannot add movement.
    const sample = catchApparentPalm(raw, aspect);
    if (!sample || !Number.isFinite(at)) return this.read(at);
    const log = Math.log(sample.size);
    if (!this.last || at - this.last.at > 600 || at <= this.last.at) {
      // A new segment cannot inherit velocity from an interrupted camera.
      this.baseline = log; this.last = { at, log, shape: sample.shape };
      this.min = log; this.stage = 'holding'; this.load = 0;
      this.power = 0; this.lastForwardAt = null;
      return this.read(at);
    }
    const dt = (at - this.last.at) / 1000;
    const rawDelta = log - this.last.log;
    const shapeChange = Math.abs(Math.log(sample.shape / this.last.shape));
    if (shapeChange > .3 || Math.abs(rawDelta) > .32 + dt * .4) {
      // A rotating/occluded palm can change its projected area abruptly.
      // Reject that frame rather than score a large false release impulse.
      this.last = { at, log, shape: sample.shape };
      this.power = 0;
      if (this.stage === 'throwing') this.stage = 'holding';
      return this.read(at);
    }
    const speed = rawDelta / dt;
    const previousLog = this.last.log;
    const filteredLog = previousLog + rawDelta * .68;
    this.last = { at, log: filteredLog, shape: sample.shape };
    if (this.stage === 'holding' || this.stage === 'pulling-back') {
      this.min = Math.min(this.min, filteredLog);
      const pullDistance = Math.max(0, this.baseline - this.min);
      this.load = clamp((pullDistance - .018) / .20, 0, 1);
      if (pullDistance >= .045 && this.stage === 'holding') this.stage = 'pulling-back';
      if (this.stage === 'pulling-back' && speed > .11
        && filteredLog - this.min >= .042) {
        this.stage = 'throwing';
      }
    }
    if (this.stage === 'throwing') {
      if (speed > .09) {
        const forwardSpeed = ramp(.10, .95, speed);
        const available = clamp(Math.max(.12, .16 + .55 * forwardSpeed + .29 * this.load), 0, 1);
        this.power = Math.max(this.power, available);
        this.lastForwardAt = at;
      }
      if (!Number.isFinite(this.lastForwardAt) || at - this.lastForwardAt > 620) {
        this.stage = 'holding'; this.power = 0; this.baseline = filteredLog;
        this.min = filteredLog; this.load = 0;
      }
    }
    return this.read(at);
  }
  read(at) {
    const recent = this.lastForwardAt !== null && Number.isFinite(at)
      && at >= this.lastForwardAt ? at - this.lastForwardAt : Infinity;
    const active = this.stage === 'throwing' && recent <= 620;
    const multiplier = recent <= 280 ? 1 : 1 - ramp(280, 620, recent);
    const power = active ? this.power * multiplier : 0;
    // Backswing can move the gauge while still preparing, but this is not
    // launch power: opening before the forward movement drops the ball.
    const energy = this.stage === 'pulling-back'
      ? Math.round(55 * this.load)
      : this.stage === 'throwing' ? Math.round(power * 100) : 0;
    return { stage: this.stage, power, energy, load: this.load,
      available: this.baseline !== null, size: this.last ? Math.exp(this.last.log) : null };
  }
}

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
    this.depth = new CatchDepthGesture();
    this.current = null; this.owned = false; this.verifiedClosedAt = null; this.clearMotion();
  }

  clearMotion() { this.lastClosed = null; this.closedTimes = []; this.pending = null; this.lastStroke = null; }

  lose() {
    // Keep only the contact geometry hint. The base classifier separately
    // bounds nearby closed recovery; no motion or release survives a loss.
    this.index.unknown(); this.middle.unknown(); this.current = null; this.clearMotion(); this.depth.lose();
  }

  interrupt() {
    // No observation occurred. Break consecutive opening evidence but retain
    // the last real closed stroke under its existing source deadlines.
    this.pending = null; this.index.candidate = null; this.middle.candidate = null;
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
      this.depth.reset();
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
    const depth = this.depth.observe(raw, at, owned, aspect, eligibleOpen);
    if (owned && index.known && index.closed === true && index.evidence === 'closed') this.verifiedClosedAt = at;
    const uncertain = !index.measurement || !index.known;
    const recovering = owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const cancelledOpening = !!this.pending && !eligibleOpen;
    if (uncertain || cancelledOpening) this.clearMotion();
    this.current = { index, middle, at, eligibleOpen, depth };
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
    const energy = base.throwStage === 'pulling-back' && power === 0
      ? base.energy : Math.round(power * 100);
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


  throwStroke(base, at) {
    const planar = this.recentStroke(base, at);
    const depth = this.depth.read(at);
    const inThrow = depth.stage === 'throwing' && depth.power > 0;
    const planarPower = planar.power;
    // Sideways/upward tosses still work when apparent hand scale is unavailable.
    // A recognized backpull alone never grants launch power.
    const power = depth.stage === 'pulling-back' ? 0
      : Math.max(planarPower, inThrow ? depth.power : 0);
    const scored = this.metrics(planar, power);
    const energy = depth.stage === 'pulling-back' ? depth.energy : Math.round(power * 100);
    const throwStage = inThrow || planarPower > .10 && depth.stage !== 'pulling-back'
      ? 'throwing' : depth.stage;
    return { ...scored, energy, throwStage, depthAvailable: depth.available,
      apparentHandSize: depth.size,
      depthLoad: depth.load, depthPower: depth.power,
      energyBreakdown: { ...scored.energyBreakdown, hand: energy,
        depth: Math.round(depth.power * 100), total: energy } };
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
        const release = { ...copy(pending.metrics), throwStage: 'release', hand: 'right', onsetAt: pending.at,
          onsetPoint: { ...pending.point }, releasedAt: at, sourceTimestamp: at,
          source: 'camera', units: 'relative' };
        this.clearMotion();
        this.verifiedClosedAt = null;
        frame.right = { ...hand, known: true, closed: false, release, pendingRelease: null,
          metrics: this.metrics(hand.metrics, 0), reason: 'confirmed-unpinch' };
        return frame;
      }
      return holdOnly('confirming-unpinch', pending.point, { ...pending.metrics, throwStage: 'release' });
    }

    // If the first reliable observation after a dropout is already open, it
    // cannot retroactively authorize a throw. Require a new closed stroke.
    if (this.owned && this.middleGrip && index.evidence === 'open' && !eligibleOpen) {
      // The index has lifted, but thumb-middle still owns the three-finger
      // grip. Keep the held ball and real hand stroke active.
      const motion = this.throwStroke(hand.metrics, at);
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
      ? this.throwStroke(hand.metrics, at) : this.metrics(hand.metrics, 0);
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
