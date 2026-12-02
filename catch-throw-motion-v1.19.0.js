import { smoothPointer } from './pointer-smoothing-v1.19.0.js';
import { CatchContactPair, CatchPalmTurn, catchContactMeasurement, catchPalmCenter } from './catch-throw-geometry-v1.19.0.js';

const finite = Number.isFinite;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const length = v => Math.hypot(v.x, v.y);
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a, b) => a.x * b.x + a.y * b.y;
const copy = value => structuredClone(value);
const ramp = (lo, hi, value) => { const t = hi > lo ? clamp((value - lo) / (hi - lo), 0, 1) : value >= hi ? 1 : 0; return t * t * (3 - 2 * t); };
const emptyMetrics = { throwPhase: 'hold', loadPower: 0, turnPower: 0, rawLoad: 0, rawTurnSpeed: null,
  turnAvailable: false, laneLocked: false, profileId: null, loadStartedAt: null, releaseWindowUntil: null };
const GRIP_RECOVERY_MS = 400;

export function catchThrowProfile(value) {
  const backpullReference = finite(value?.backpullReference) ? clamp(value.backpullReference, .04, .35) : .16;
  const anchors = value?.turnSpeedAnchors;
  const measured = anchors && [anchors.gentle, anchors.normal, anchors.fast].every(v => finite(v) && v >= 30 && v <= 900)
    && anchors.gentle < anchors.normal && anchors.normal < anchors.fast;
  return { id: typeof value?.id === 'string' ? value.id.slice(0, 120) : null, backpullReference,
    turnSpeedAnchors: measured ? { gentle: anchors.gentle, normal: anchors.normal, fast: anchors.fast }
      : { gentle: 60, normal: 180, fast: 420 } };
}

function turnGain(speed, anchors) {
  if (!finite(speed) || speed <= 0) return 0;
  if (speed <= anchors.gentle) return .2 * ramp(30, anchors.gentle, speed);
  if (speed <= anchors.normal) return .2 + .3 * ramp(anchors.gentle, anchors.normal, speed);
  return .5 + .5 * ramp(anchors.normal, anchors.fast, speed);
}

/** Opt-in staged throw. It never owns the camera or decides a physics collision. */
export class CatchThrowMotion {
  constructor(options, estimateStroke) {
    this.options = options; this.estimateStroke = estimateStroke; this.reset();
  }
  reset() {
    const pairOptions = { closeRatio: this.options.closeRatio, releaseRatio: this.options.releaseRatio, stabilityMs: 80 };
    this.index = new CatchContactPair(pairOptions); this.middle = new CatchContactPair(pairOptions);
    this.turn = new CatchPalmTurn(); this.current = null; this.owned = false;
    this.middleOpened = false; this.primaryOffset = { x: 0, y: 0 };
    this.profile = catchThrowProfile(null); this.profileKey = JSON.stringify(this.profile);
    this.clearStage();
  }
  clearStage() {
    this.phase = 'hold'; this.filter = null; this.anchorOffset = null; this.point = null; this.laneX = null;
    this.origin = null; this.axis = null; this.history = []; this.peakLoad = 0; this.peakPoint = null;
    this.loadPower = 0; this.forwardAt = null; this.window = null; this.pending = null;
    this.lastMetrics = null; this.armCandidate = null; this.recovery = null;
    this.lastGripAt = null; this.lastGripPoint = null; this.loadStartedAt = null; this.turn?.reset();
  }
  lose(at) {
    const hint = this.recovery || (this.owned && this.phase !== 'hold' && finite(this.lastGripAt)
      ? { at: this.lastGripAt, point: { ...this.lastGripPoint } } : null);
    if (!hint || !finite(at) || at - hint.at > GRIP_RECOVERY_MS) { this.reset(); return; }
    this.recovery = hint; this.current = null;
    this.index.unknown(); this.middle.unknown(); this.clearCharge();
  }

  clearCharge() {
    this.phase = 'uncertain'; this.loadPower = 0; this.peakLoad = 0; this.axis = null;
    this.window = null; this.pending = null; this.history = []; this.forwardAt = null;
    this.lastMetrics = null; this.turn.reset();
  }

  prepare(rawHands, at, aspect, context) {
    const raw = rawHands?.right;
    if (!raw) { this.lose(at); return { hands: rawHands, clearStroke: false }; }
    const nextProfile = catchThrowProfile(context.profile), key = JSON.stringify(nextProfile);
    if (key !== this.profileKey) { this.clearStage(); this.middleOpened = false; this.profile = nextProfile; this.profileKey = key; }
    const index = this.index.update(catchContactMeasurement(raw, 8, aspect), at);
    const middle = this.middle.update(catchContactMeasurement(raw, 12, aspect), at);
    this.current = { raw, index, middle, at, aspect, context };
    // Correct only this local interpreter's ratio. Shared Canvas input and
    // recorded landmark observations remain untouched.
    const ratio = index.measurement ? index.ratio : (this.options.closeRatio + this.options.releaseRatio) / 2;
    return { hands: { ...rawHands, right: { ...raw, ratio } }, clearStroke: !index.measurement,
      clearAuthority: !index.measurement };
  }

  decorate(frame, context) {
    if (!this.current || !frame.right) return frame;
    const { index, middle, at } = this.current;
    const held = context.heldBy === 'right' && context.heldPhase === 'held';
    const owned = held || context.heldBy === 'right' && context.heldPhase === 'paused' && this.owned;
    if (!owned) {
      if (this.owned) { this.clearStage(); this.middleOpened = false; this.primaryOffset = { x: 0, y: 0 }; }
      this.owned = false;
      frame.right = this.ordinary(frame.right); return frame;
    }
    if (!this.owned) { this.middleOpened = false; this.clearStage(); }
    this.owned = true;
    if (middle.known && middle.closed === false) this.middleOpened = true;
    if (this.phase === 'hold') {
      if (held && this.middleOpened && middle.evidence === 'closed' && middle.measurement) {
        this.rememberArming(frame.right);
      } else this.armCandidate = null;
      if (this.middleOpened && middle.changed && middle.closed === true
        && held && index.known && index.closed === true && frame.right.closed === true) {
        this.arm(frame.right);
      } else {
        frame.right = this.ordinary(frame.right);
        if (!index.measurement || !index.known) frame.right = { ...frame.right, known: false, closed: null, release: null, pendingRelease: null,
          metrics: { ...frame.right.metrics, ...emptyMetrics, throwPhase: 'uncertain' } };
        return frame;
      }
    }
    if (this.recovery && (at - this.recovery.at > GRIP_RECOVERY_MS || middle.measurement
      && length({ x: (middle.measurement.midpoint.x - this.recovery.point.x) * this.current.aspect,
        y: middle.measurement.midpoint.y - this.recovery.point.y }) > .12)) {
      this.recovery.expired = true;
    }
    if (!middle.measurement || !middle.known) {
      // A missing active contact can pause ownership, never masquerade as a
      // release. Charge and turn evidence do not survive that uncertainty.
      if (!this.recovery && finite(this.lastGripAt)) this.recovery = { at: this.lastGripAt, point: { ...this.lastGripPoint } };
      this.clearCharge();
      frame.right = { ...frame.right, point: { ...(this.point || frame.right.point) }, known: false, closed: null,
        release: null, pendingRelease: null, metrics: this.metrics(frame.right.metrics, at) };
      return frame;
    }
    if (this.phase === 'uncertain') {
      if (!this.recovery?.expired && middle.known && middle.closed === true && middle.evidence === 'closed') {
        this.arm(frame.right, this.point);
        frame.right = this.held(frame.right, at);
      } else if (!this.recovery?.expired && index.known && index.closed === true && middle.closed === false) {
        this.cancel(frame.right); frame.right = this.ordinary(frame.right);
      }
      else frame.right = { ...frame.right, point: { ...(this.point || frame.right.point) }, known: false,
        closed: null, release: null, pendingRelease: null, metrics: this.metrics(frame.right.metrics, at) };
      return frame;
    }
    if (middle.closed === true && middle.evidence !== 'open') {
      this.lastGripAt = at; this.lastGripPoint = { ...middle.measurement.midpoint };
    }
    if (middle.evidence === 'open') {
      if (index.evidence === 'open') frame.right = this.opening(frame.right, at);
      else if (index.known && index.closed === true && index.evidence !== 'unknown') {
        this.pending = null;
        if (middle.closed === false) { this.cancel(frame.right); frame.right = this.ordinary(frame.right); }
        else frame.right = this.held(frame.right, at);
      } else {
        if (!this.recovery && finite(this.lastGripAt)) this.recovery = { at: this.lastGripAt, point: { ...this.lastGripPoint } };
        this.clearCharge(); frame.right = this.held(frame.right, at, true);
      }
      return frame;
    }
    if (middle.closed === false) {
      this.cancel(frame.right); frame.right = this.ordinary(frame.right); return frame;
    }
    if (this.pending) { this.window = null; this.history = []; this.pending = null; }
    this.observeMotion();
    const metrics = this.metrics(frame.right.metrics, at);
    this.lastMetrics = copy(metrics);
    frame.right = this.held(frame.right, at, false, metrics);
    return frame;
  }

  ordinary(hand) {
    const shifted = point => ({ x: clamp(point.x + this.primaryOffset.x, 0, 1), y: clamp(point.y + this.primaryOffset.y, 0, 1) });
    const metrics = { ...hand.metrics, ...emptyMetrics, profileId: this.profile.id,
      power: 0, energy: 0, handVelocity: { x: 0, y: 0 }, aim: { x: 0, y: 0 },
      energyBreakdown: { ...hand.metrics.energyBreakdown, hand: 0, total: 0 } };
    const release = hand.release ? { ...hand.release, ...emptyMetrics, power: 0, energy: 0,
      sourceTimestamp: hand.release.releasedAt, handVelocity: { x: 0, y: 0 }, aim: { x: 0, y: 0 },
      onsetPoint: shifted(hand.release.onsetPoint), energyBreakdown: { ...metrics.energyBreakdown } } : null;
    return { ...hand, point: shifted(hand.point), metrics, release,
      anchorSource: 'thumb-index', laneLocked: false,
      pendingRelease: hand.pendingRelease ? { ...hand.pendingRelease, onsetPoint: shifted(hand.pendingRelease.onsetPoint) } : null };
  }

  rememberArming(hand) {
    const { raw, middle, at, aspect } = this.current;
    const previous = this.armCandidate;
    const filter = smoothPointer(middle.measurement.midpoint, at, previous?.filter,
      { smoothingMs: this.options.smoothingMs, aspect });
    if (!filter) return;
    const sample = { x: filter.x, y: filter.y, at, palm: catchPalmCenter(raw, aspect) };
    this.armCandidate = { filter, history: [...(previous?.history || []), sample]
      .filter(value => at - value.at <= this.options.maxGapMs) };
  }

  arm(hand, recoveredPoint = null) {
    const { middle, raw, at, aspect } = this.current;
    const candidate = recoveredPoint ? null : this.armCandidate;
    const primary = recoveredPoint ? { ...recoveredPoint } : this.ordinary(hand).point;
    const point = candidate?.filter || middle.measurement.midpoint;
    this.clearStage(); this.phase = 'loading'; this.middleOpened = false;
    this.filter = candidate?.filter || smoothPointer(point, at, null, { smoothingMs: this.options.smoothingMs, aspect });
    this.anchorOffset = subtract(primary, point); this.point = { ...primary }; this.laneX = primary.x;
    this.history = candidate?.history.map(sample => ({ x: (sample.x + this.anchorOffset.x) * aspect,
      y: -(sample.y + this.anchorOffset.y), at: sample.at, palm: sample.palm }))
      || [{ x: primary.x * aspect, y: -primary.y, at, palm: catchPalmCenter(raw, aspect) }];
    this.origin = { x: this.history[0].x, y: this.history[0].y };
    this.loadStartedAt = this.history[0].at;
    this.lastGripAt = at; this.lastGripPoint = { ...middle.measurement.midpoint };
    this.turn.update(raw, at);
  }

  cancel(hand) {
    const point = this.point || hand.point;
    this.primaryOffset = subtract(point, hand.point);
    this.clearStage(); this.middleOpened = false;
  }

  observeMotion() {
    const { raw, middle, index, at, aspect } = this.current;
    const filtered = smoothPointer(middle.measurement.midpoint, at, this.filter,
      { smoothingMs: this.options.smoothingMs, aspect });
    if (filtered) {
      this.filter = filtered;
      const unlocked = { x: clamp(filtered.x + this.anchorOffset.x, 0, 1), y: clamp(filtered.y + this.anchorOffset.y, 0, 1) };
      this.point = { x: this.laneX, y: unlocked.y };
      this.history.push({ x: unlocked.x * aspect, y: -unlocked.y, at, palm: catchPalmCenter(raw, aspect) });
      this.history = this.history.filter(value => at - value.at <= 1500);
    }
    const sample = this.history.at(-1);
    if (!sample) return;
    const displacement = subtract(sample, this.origin), excursion = length(displacement);
    if (!this.axis && excursion > .015 && this.translationQuality(this.history) > .5) {
      this.axis = { x: displacement.x / excursion, y: displacement.y / excursion };
    }
    const turn = this.turn.update(raw, at);
    if (this.phase === 'loading' && this.axis) {
      const pull = Math.max(0, dot(displacement, this.axis));
      const samples = this.history;
      const path = samples.slice(1).reduce((sum, value, i) => sum + length(subtract(value, samples[i])), 0);
      const coherent = path > 0 && excursion / path >= .65;
      if (coherent && pull > this.peakLoad && this.translationQuality(samples) > .5) {
        this.peakLoad = pull; this.peakPoint = { ...sample };
        this.loadPower = ramp(.015, this.profile.backpullReference, pull);
      }
      const reversal = this.peakPoint && dot(subtract(this.peakPoint, sample), this.axis) >= .015;
      const indexHandoff = index.changed && index.closed === false;
      const roll = turn.event && at - turn.event.at <= 500;
      if (this.loadPower > 0 && (reversal || indexHandoff || roll)) {
        this.phase = 'forward'; this.forwardAt = reversal ? this.peakPoint.at
          : indexHandoff ? index.onsetAt : turn.event.startedAt;
        this.forwardAt = Math.max(this.history[0].at, this.forwardAt);
        this.window = null;
      }
    }
  }

  translationQuality(samples) {
    if (samples.length < 2) return 0;
    const first = samples[0], last = samples.at(-1);
    if (!first.palm || !last.palm) return 0;
    const contact = subtract(last, first), palm = subtract(last.palm, first.palm);
    const travel = length(contact);
    if (travel < .003) return 0;
    const projected = dot(palm, contact) / (travel * travel);
    return ramp(.1, .6, projected);
  }

  releaseTiming() {
    const recent = this.history.slice(-4), intervals = recent.slice(1)
      .map((sample, index) => sample.at - recent[index].at).filter(value => value > 0 && value <= 500)
      .sort((a, b) => a - b);
    const cadence = intervals.length ? intervals[Math.floor(intervals.length / 2)] : 0;
    // One ordinary capture interval is allowed to reveal an explicit opening.
    // This envelope is bounded by the same 500 ms source continuity as input;
    // a surprising late opening cannot redefine the preceding camera cadence.
    const graceMs = Math.max(80, cadence);
    return { graceMs, endMs: Math.min(500, Math.max(350, graceMs + 150)) };
  }

  metrics(base, at) {
    const active = this.phase !== 'hold' && this.phase !== 'uncertain';
    const samples = this.forwardAt === null ? [] : this.history.filter(sample => sample.at >= this.forwardAt);
    const stroke = this.estimateStroke(samples, this.options.velocityWindowMs, this.options.maxGapMs);
    const last = samples.at(-1), previous = samples.at(-2);
    const translation = this.translationQuality(samples);
    const forward = this.axis && stroke.speed > 0 ? -dot(stroke, this.axis) / stroke.speed : 0;
    // A roll or index handoff can cue the next phase, but cannot relabel an
    // ongoing backpull as the forward throw. A new measured backswing also
    // cancels the short window from an earlier forward stroke.
    if (active && last?.at === at && stroke.power > 0 && translation > .5 && forward < -.2) this.window = null;
    const timing = this.window && last && this.window.at === last.at ? this.window.timing : this.releaseTiming();
    const evidenceAge = last ? Math.max(0, at - last.at) : Infinity;
    const actual = stroke.power * translation * ramp(.1, .6, forward)
      * (1 - ramp(timing.graceMs, timing.endMs, evidenceAge));
    if (active && actual > 0 && last?.at === at && previous && length(subtract(last, previous)) > .002) {
      this.window = { at: last.at, power: actual, velocity: { x: stroke.x, y: stroke.y },
        observedFrom: stroke.observedFrom, observedTo: stroke.observedTo, timing };
    }
    const windowAge = this.window ? Math.max(0, at - this.window.at) : Infinity;
    const availablePower = this.window ? this.window.power
      * (1 - ramp(this.window.timing.graceMs, this.window.timing.endMs, windowAge)) : 0;
    const forwardPower = active ? Math.max(actual, availablePower) : 0;
    const basePower = Math.min(this.loadPower, forwardPower);
    const turn = this.turn.snapshot(), event = turn.event;
    const turnAge = event ? Math.max(0, at - event.at) : Infinity;
    const rawTurnSpeed = turn.available ? event?.speed ?? 0 : null;
    const turnPower = basePower > 0 && event ? Math.min(.25, 1 - basePower,
      basePower * .35 * turnGain(event.speed, this.profile.turnSpeedAnchors)
        * (1 - ramp(timing.graceMs, timing.endMs, turnAge))) : 0;
    const power = clamp(basePower + turnPower, 0, 1), energy = Math.round(power * 100);
    const direction = actual >= availablePower ? { x: stroke.x, y: stroke.y } : this.window?.velocity || { x: 0, y: 0 };
    const handVelocity = power > 0 ? { x: 0, y: direction.y } : { x: 0, y: 0 };
    const throwPhase = this.phase === 'forward' && actual <= 0 && availablePower > 0 ? 'release-window' : this.phase;
    return { ...base, power, energy, handVelocity,
      aim: { x: 0, y: clamp(handVelocity.y / 7, -.8, .8) },
      throwPhase, loadPower: this.loadPower, turnPower, rawLoad: this.peakLoad, rawTurnSpeed,
      turnAvailable: turn.available, turnObservedAt: event?.at ?? null, laneLocked: active,
      releaseWindowUntil: this.window ? this.window.at + this.window.timing.endMs : null,
      profileId: this.profile.id, motionSource: 'thumb-middle',
      loadStartedAt: this.loadStartedAt,
      contactSpeed: stroke.speed, motionConfidence: stroke.confidence * translation * ramp(.1, .6, forward),
      sampleCount: stroke.sampleCount, durationMs: stroke.durationMs,
      observedFrom: this.window?.observedFrom ?? last?.at ?? at, observedTo: last?.at ?? at,
      energyBreakdown: { ...base.energyBreakdown, hand: energy - turnPower * 100,
        turn: turnPower * 100, total: energy, source: 'thumb-middle' },
      releaseAngleDeg: power > 0 ? Math.atan2(handVelocity.y / 7 + .27, 1) * 180 / Math.PI : null };
  }

  held(hand, at, uncertain = false, provided = null) {
    const metrics = provided || this.metrics(hand.metrics, at);
    return { ...hand, point: { ...(this.point || hand.point) }, known: !uncertain, closed: uncertain ? null : true,
      release: null, pendingRelease: null, anchorSource: 'thumb-middle', laneLocked: true,
      metrics: uncertain ? { ...metrics, throwPhase: 'uncertain', power: 0, energy: 0, turnPower: 0 } : copy(metrics) };
  }

  opening(hand, at) {
    if (!this.pending) this.pending = { at, samples: 1, point: { ...(this.point || hand.point) },
      metrics: copy(this.metrics(hand.metrics, at)) };
    else this.pending.samples += 1;
    const pending = this.pending;
    if (pending.samples < 2 || at - pending.at < 80) return { ...this.held(hand, at, false, pending.metrics),
      pendingRelease: { onsetAt: pending.at, onsetPoint: { ...pending.point } } };
    const release = { ...copy(pending.metrics), hand: 'right', onsetAt: pending.at, onsetPoint: { ...pending.point },
      releasedAt: at, sourceTimestamp: at, source: 'camera', units: 'relative', laneLocked: true };
    const point = { ...pending.point };
    this.clearStage(); this.middleOpened = false; this.primaryOffset = { x: 0, y: 0 };
    return { ...hand, point, known: true, closed: false, release, pendingRelease: null, laneLocked: false,
      metrics: { ...release, ...emptyMetrics, power: 0, energy: 0, handVelocity: { x: 0, y: 0 },
        aim: { x: 0, y: 0 }, energyBreakdown: { ...release.energyBreakdown, hand: 0, turn: 0, total: 0 } } };
  }
}
