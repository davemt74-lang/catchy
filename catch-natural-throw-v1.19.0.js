import { CatchContactPair, catchContactMeasurement, catchPalmBasis } from './catch-throw-geometry-v1.19.0.js';

const copy = value => structuredClone(value);
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const ramp = (low, high, value) => {
  const t = high > low ? clamp((value - low) / (high - low), 0, 1) : value >= high ? 1 : 0;
  return t * t * (3 - 2 * t);
};

/**
 * A three-finger contact guard around the shared-pointer stroke. Only an
 * explicit, confirmed opening returns a release; physics remains in CatchGame.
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
    this.history = []; this.confidence = 0; this.rejection = null; this.basis = null;
    this.direction = 0;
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
    if (this.last && at <= this.last.at) return this.read(at);
    const basis = catchPalmBasis(raw), log = Math.log(sample.size);
    const restart = reason => {
      this.reset(); this.baseline = log; this.min = log; this.basis = basis;
      this.last = { ...sample, at, log, motion: log };
      this.history.push({ at, value: log }); this.rejection = reason;
      return this.read(at);
    };
    if (!this.last || at - this.last.at > 500) return restart('new-segment');
    const dt = (at - this.last.at) / 1000;
    const wide = Math.log(sample.width / this.last.width);
    const long = Math.log(sample.length / this.last.length);
    const anisotropy = Math.abs(wide - long), change = Math.abs(wide) + Math.abs(long);
    const orientation = basis && this.basis
      ? basis.normal.x * this.basis.normal.x + basis.normal.y * this.basis.normal.y
        + basis.normal.z * this.basis.normal.z : 1;
    // Area alone confuses gradual palm rotation with depth. Require coherent
    // change on BOTH palm axes, and reject observed world-normal rotation when
    // that optional evidence exists. No physical distance is reconstructed.
    if (anisotropy > Math.max(.008, change * .65) || orientation < .94
      || Math.abs((wide + long) / 2) > .18 + dt * 4)
      return restart(orientation < .94 ? 'palm-rotation' : 'incoherent-palm-scale');
    const delta = wide * long > 0 ? Math.sign(wide) * Math.min(Math.abs(wide), Math.abs(long)) : 0;
    const position = this.last.motion + delta;
    const direction = Math.abs(delta) > .0005 ? Math.sign(delta) : 0;
    if (direction && this.direction && direction !== this.direction)
      this.history = [{ at: this.last.at, value: this.last.motion }];
    if (direction) this.direction = direction;
    this.confidence = change > .001 ? clamp(1 - anisotropy / (change + .001), 0, 1) : 0;
    this.rejection = null;
    this.last = { ...sample, at, log, motion: position };
    this.history.push({ at, value: position });
    // Fit actual source samples, with a two-observation fallback for slow
    // serial inference. No imputed frames and no render-clock integration.
    while (this.history.length > 2 && at - this.history[1].at > 180) this.history.shift();
    if (this.history.length > 32) this.history.splice(0, this.history.length - 32);
    const first = this.history[0];
    let time = 0, value = 0;
    for (const p of this.history) { time += (p.at - first.at) / 1000; value += p.value; }
    time /= this.history.length; value /= this.history.length;
    let numerator = 0, denominator = 0;
    for (const p of this.history) {
      const t = (p.at - first.at) / 1000 - time;
      numerator += t * (p.value - value); denominator += t * t;
    }
    const speed = denominator > 0 ? numerator / denominator : 0;
    if (this.stage === 'holding' || this.stage === 'pulling-back') {
      this.min = Math.min(this.min, position);
      const pullDistance = Math.max(0, this.baseline - this.min);
      this.load = clamp((pullDistance - .018) / .20, 0, 1);
      if (pullDistance >= .045 && this.stage === 'holding') this.stage = 'pulling-back';
      if (this.stage === 'pulling-back' && speed > .11
        && position - this.min >= .042) {
        this.stage = 'throwing';
      }
    }
    if (this.stage === 'throwing') {
      if (speed > .09 && delta > .0005 && this.confidence >= .5) {
        const forwardSpeed = ramp(.10, .95, speed);
        const available = clamp(Math.max(.12, .16 + .55 * forwardSpeed + .29 * this.load), 0, 1);
        this.power = Math.max(this.power, available * this.confidence);
        this.lastForwardAt = at;
      }
      if (!Number.isFinite(this.lastForwardAt) || at - this.lastForwardAt > 620) {
        this.stage = 'holding'; this.power = 0; this.baseline = position;
        this.min = position; this.load = 0;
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
    const stage = this.stage === 'throwing' && !active ? 'holding' : this.stage;
    const energy = stage === 'pulling-back'
      ? Math.round(55 * this.load)
      : this.stage === 'throwing' ? Math.round(power * 100) : 0;
    return { stage, power, energy, load: this.load, confidence: this.confidence,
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
    this.contactMode = null;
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

  contactMeasurement(raw, tip, aspect) { return catchContactMeasurement(raw, tip, aspect); }

  prepare(rawHands, at, aspect, context) {
    const raw = rawHands?.right;
    if (!raw) { this.lose(); return { hands: rawHands }; }
    const owned = context.heldBy === 'right' && (context.heldPhase === 'held'
      || context.heldPhase === 'paused' && this.owned);
    const changedOwner = owned !== this.owned;
    if (changedOwner) {
      if (!owned) this.verifiedClosedAt = null;
      this.middleGrip = false;
      this.contactMode = null;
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
    const index = this.index.update(this.contactMeasurement(raw, 8, aspect), at);
    const middle = this.middle.update(this.contactMeasurement(raw, 12, aspect), at);
    if (owned && index.known && index.closed === true && middle.known && middle.closed === true)
      this.middleGrip = true;
    // Start the release candidate at actual separation, BEFORE pair debounce.
    // Waiting for a second debounced classifier used to move/charge the ball
    // from finger spread on the first opening frame, then debounce it again.
    const bothOpen = !this.middleGrip || middle.known && middle.evidence === 'open';
    const eligibleOpen = index.evidence === 'open' && bothOpen;
    const mode = eligibleOpen ? this.contactMode
      : this.middleGrip && index.evidence === 'open' ? 'middle' : 'index';
    const modeChanged = this.contactMode !== null && mode !== this.contactMode;
    this.contactMode = mode;
    const uncertain = !index.measurement || !index.known
      || this.middleGrip && index.evidence === 'open' && !middle.known;
    if (uncertain) this.depth.lose();
    const depth = this.depth.observe(raw, at, owned && !uncertain, aspect, eligibleOpen);
    if (owned && (index.known && index.closed === true && index.evidence === 'closed'
      || this.middleGrip && middle.known && middle.closed === true && middle.evidence === 'closed'))
      this.verifiedClosedAt = at;
    const recovering = owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const cancelledOpening = !!this.pending && !eligibleOpen;
    if (uncertain || cancelledOpening || modeChanged) this.clearMotion();
    this.current = { index, middle, at, eligibleOpen, depth };
    const ratio = this.middleGrip && !bothOpen && index.evidence === 'open'
      ? this.options.closeRatio - .02
      : index.measurement ? index.ratio
      : (this.options.closeRatio + this.options.releaseRatio) / 2;
    return { hands: { ...rawHands, right: { ...raw, ratio } },
      clearAuthority: uncertain && !recovering,
      clearStroke: uncertain || cancelledOpening || modeChanged || changedOwner && !owned,
      // Pickup has already reset the base stroke. Retain only its last actual
      // closed point so the first movement after acquisition is measurable.
      trimStroke: changedOwner && owned };
  }

  timing(at) {
    const times = this.closedTimes.slice(-8);
    const intervals = times.slice(1).map((value, index) => value - times[index])
      .filter(value => value > 0 && value <= this.options.maxGapMs).sort((a, b) => a - b);
    const cadence = intervals.length ? intervals[Math.floor(intervals.length / 2)] : 0;
    const grace = Math.min(this.options.maxGapMs, Math.max(160, ...intervals.map(value => value + 30)));
    const end = Math.min(500, Math.max(400, grace + 150));
    return { releaseGraceUntil: at + grace, releaseWindowUntil: at + end, cadence };
  }

  metrics(base, power = base.power, timing = null) {
    const energy = base.throwStage === 'pulling-back' && power === 0
      ? base.energy : Math.round(power * 100);
    const releaseLifecycle = base.releaseLifecycle ?? (base.throwStage === 'pulling-back' ? 'pullback'
      : base.throwStage === 'throwing' ? 'forward-throw' : 'holding');
    return { ...base, throwMode: 'natural', power, energy, releaseLifecycle, launchEnergy: power * 100,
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
    if (validStroke && Number.isFinite(base.motionAt)
      && (!this.lastStroke || base.power >= this.lastStroke.metrics.power * .65
      || at - this.lastStroke.at > 180)) {
      this.lastStroke = { at: base.motionAt, metrics: this.metrics(base) };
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
    const throwStage = inThrow || planarPower > 0 && depth.stage !== 'pulling-back'
      ? 'throwing' : depth.stage;
    const evidenceAt = inThrow && depth.power >= planarPower ? this.depth.lastForwardAt : this.lastStroke?.at;
    return { ...scored, energy, throwStage, depthAvailable: depth.available,
      motionValidUntil: Number.isFinite(evidenceAt) ? evidenceAt + this.options.maxGapMs : null,
      releaseLifecycle: throwStage === 'pulling-back' ? 'pullback'
        : throwStage === 'throwing' ? 'forward-throw' : 'holding',
      preparationEnergy: depth.stage === 'pulling-back' ? depth.energy : 0,
      launchEnergy: power * 100, depthConfidence: depth.confidence,
      apparentHandSize: depth.size,
      depthLoad: depth.load, depthPower: depth.power,
      energyBreakdown: { ...scored.energyBreakdown, hand: energy,
        depth: Math.round(depth.power * 100), total: energy } };
  }

  decorate(frame) {
    const hand = frame.right;
    if (!hand || !this.current) return frame;
    const { index, middle, at, eligibleOpen } = this.current;
    // Camera blur can lose the fingertips while the shared pointer remains
    // perfectly usable. This bridge is only available to the owner of a ball,
    // never to a hand trying to pick one up or catch an incoming ball.
    const recovering = this.owned && this.verifiedClosedAt !== null
      && at >= this.verifiedClosedAt && at - this.verifiedClosedAt <= 450;
    const holdOnly = (reason, frozenPoint = null, heldMetrics = null) => {
      frame.right = { ...hand, ...(frozenPoint ? { point: { ...frozenPoint } } : {}),
        known: true, closed: true, release: null,
        pendingRelease: this.pending ? { onsetAt: this.pending.at, onsetPoint: { ...this.pending.point } } : null,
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
    // stays CLOSED until consecutive measured open observations confirm it.
    // Both pair classifiers share this candidate's onset and source clock.
    if (this.owned && eligibleOpen && (this.lastClosed || this.pending)) {
      if (!this.pending) {
        const previous = this.lastClosed;
        const timing = previous.timing;
        const remaining = at <= timing.releaseGraceUntil ? 1
          : 1 - ramp(timing.releaseGraceUntil, timing.releaseWindowUntil, at);
        const valid = Number.isFinite(previous.metrics.motionValidUntil)
          && at <= previous.metrics.motionValidUntil;
        this.pending = { at, lastAt: at, samples: 1, point: { ...previous.point },
          metrics: this.metrics({ ...previous.metrics, throwStage: 'release',
            releaseLifecycle: 'release-candidate' }, valid ? previous.metrics.power * remaining : 0, timing) };
      } else if (at > this.pending.lastAt && at - this.pending.lastAt <= this.options.maxGapMs) {
        this.pending.samples += 1;
        this.pending.lastAt = at;
      } else {
        this.clearMotion();
        return recovering ? holdOnly('grip-recovering') : unknown('release-not-continuous');
      }
      const pending = this.pending;
      if (at - pending.at > this.options.maxGapMs) {
        this.clearMotion();
        return unknown('release-confirmation-expired');
      }
      const requiredSamples = this.middleGrip || this.lastClosed?.timing.cadence >= 200 ? 2 : 3;
      if (index.closed === false && (!this.middleGrip || middle.known && middle.closed === false)
        && pending.samples >= requiredSamples
        && at - pending.at >= 80
        && at - pending.at <= this.options.maxGapMs) {
        const release = { ...copy(pending.metrics), throwStage: 'release', releaseLifecycle: 'released',
          decision: pending.metrics.power > 0 ? 'confirmed-recent-motion' : 'no-recent-motion',
          hand: 'right', onsetAt: pending.at,
          onsetPoint: { ...pending.point }, releasedAt: at, sourceTimestamp: at,
          source: 'camera', units: 'relative' };
        this.clearMotion();
        this.verifiedClosedAt = null;
        frame.right = { ...hand, known: true, closed: false, release, pendingRelease: null,
          metrics: this.metrics(hand.metrics, 0), reason: 'confirmed-unpinch' };
        return frame;
      }
      return holdOnly('confirming-unpinch', pending.point,
        { ...pending.metrics, throwStage: 'release', releaseLifecycle: 'release-candidate' });
    }

    // If the first reliable observation after a dropout is already open, it
    // cannot retroactively authorize a throw. Require a new closed stroke.
    if (this.owned && this.middleGrip && index.evidence === 'open' && !eligibleOpen) {
      // The index has lifted, but thumb-middle still owns the three-finger
      // grip. Keep the held ball and real hand stroke active.
      const motion = this.throwStroke(hand.metrics, at);
      this.closedTimes.push(at);
      this.closedTimes = this.closedTimes.slice(-8);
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
      this.closedTimes = this.closedTimes.slice(-8);
      timing = this.timing(at);
      this.lastClosed = { at, point: { ...hand.point }, timing,
        metrics: this.metrics(stroke, power, timing) };
    } else if (hand.closed === false) this.clearMotion();
    frame.right = { ...hand, release: null, pendingRelease: null,
      metrics: this.metrics(stroke, power, timing) };
    return frame;
  }
}
