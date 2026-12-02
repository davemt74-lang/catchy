import { assistedPowerAt, ASSISTED_TOSS_RULES } from './catch-assisted-toss-v1.19.0.js';

/**
 * Read-only Catch presentation. A brief gap may retain the last observed held
 * ball/readout, but this object never supplies input to CatchGame or the motion
 * tracker. Only a distinct accepted capture starts a delivery window; animation
 * frames never refresh it or replace the original capture timestamp.
 */
export const CATCH_FEEDBACK_RULES = Object.freeze({
  captureAgeMs: 500,
  deliveryPresenceMs: 500,
  retainMs: 1000,
  energySmoothingMs: 150,
  aimSmoothingMs: 100,
  loadSmoothingMs: 100,
});

const SIDES = ['left', 'right'];
const finite = Number.isFinite;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const copyMetrics = metrics => metrics ? { ...metrics,
  aim: { x: metrics.aim?.x || 0, y: metrics.aim?.y || 0 },
  ...(metrics.handVelocity ? { handVelocity: { ...metrics.handVelocity } } : {}),
  ...(metrics.wristVelocity ? { wristVelocity: { ...metrics.wristVelocity } } : {}),
  energyBreakdown: metrics.energyBreakdown ? { ...metrics.energyBreakdown } : null,
} : null;
const copyHand = hand => ({ ...hand, point: { ...hand.point }, metrics: copyMetrics(hand.metrics), release: null,
  ...(hand.pendingRelease ? { pendingRelease: { ...hand.pendingRelease,
    onsetPoint: hand.pendingRelease.onsetPoint ? { ...hand.pendingRelease.onsetPoint } : null } } : {}) });
const empty = snapshot => ({ held: false, retained: false, energy: 0, metrics: null,
  hands: {}, snapshot });
const validDelivery = (at, receivedAt, now) => finite(at) && at >= 0 && finite(receivedAt)
  && receivedAt >= at && receivedAt <= now && receivedAt - at <= CATCH_FEEDBACK_RULES.captureAgeMs
  && now - receivedAt <= CATCH_FEEDBACK_RULES.deliveryPresenceMs;

// Continue the already captured natural-throw envelope on a display clock.
// Dividing by its value at capture avoids fading the same sample twice.
const naturalEnvelopeRatio = (metrics, capturedAt, displayAt) => {
  const end = metrics?.releaseWindowUntil;
  if (!finite(end)) return 0;
  const grace = finite(metrics.releaseGraceUntil) ? Math.min(end, metrics.releaseGraceUntil) : capturedAt;
  const at = time => {
    if (time <= grace) return 1;
    const progress = end > grace ? clamp((time - grace) / (end - grace), 0, 1) : 1;
    return 1 - progress * progress * (3 - 2 * progress);
  };
  const captured = at(capturedAt);
  return captured > 0 ? clamp(at(displayAt) / captured, 0, 1) : 0;
};

export class CatchFeedback {
  constructor() { this.reset(); }

  reset() {
    this.records = { left: null, right: null };
    this.deliveries = { left: null, right: null };
    this.owner = null; this.energy = 0; this.aim = { x: 0, y: 0 };
    this.staged = false; this.loadPower = 0; this.handEnergy = 0; this.turnEnergy = 0;
    this.lastNow = null;
  }

  update(snapshot, { hands = {}, side = 'right', now, active = true, inputInterrupted = false } = {}) {
    if (!active || !finite(now) || now < 0 || (this.lastNow !== null && now < this.lastNow)
      || (snapshot.phase === 'paused' && snapshot.pauseKind !== 'tracking')) {
      this.reset();
      return empty(snapshot);
    }
    const elapsed = this.lastNow === null ? 0 : Math.min(100, now - this.lastNow);
    this.lastNow = now;
    for (const key of SIDES) {
      const hand = hands[key], at = hand?.observedAt, receivedAt = hand?.receivedAt;
      if (hand && validDelivery(at, receivedAt, now)
        && (!this.deliveries[key] || at > this.deliveries[key].observedAt)) {
        // onCameraHands reaches this method when the accepted result arrives.
        // Later paints of that same capture cannot extend its display presence.
        this.deliveries[key] = { observedAt: at, receivedAt };
        if (hand.known) this.records[key] = { hand: copyHand(hand), receivedAt };
      }
      const record = this.records[key];
      if (record && (now - record.receivedAt > CATCH_FEEDBACK_RULES.deliveryPresenceMs
        || now - record.hand.observedAt > CATCH_FEEDBACK_RULES.retainMs)) this.records[key] = null;
    }
    const owner = snapshot.heldBy;
    const ownerRecord = this.records[owner];
    const record = ownerRecord?.hand;
    const holdingPhase = snapshot.phase === 'held' || (snapshot.phase === 'paused' && snapshot.pauseKind === 'tracking');
    const visualHands = Object.fromEntries(SIDES.map(key => {
      const hand = hands[key], delivery = this.deliveries[key];
      return [key, hand && delivery?.observedAt === hand.observedAt
        && validDelivery(delivery.observedAt, delivery.receivedAt, now)
        ? { ...copyHand(hand), receivedAt: delivery.receivedAt } : null];
    }));
    // An actually observed opening or different game owner always wins over
    // retained presentation; neither can be hidden by the smoothing window.
    const observedOpen = visualHands[owner]?.known && visualHands[owner].closed === false;
    const held = holdingPhase && !!record?.closed && !observedOpen;
    const currentOwner = visualHands[owner];
    const staged = !!(currentOwner?.metrics?.throwPhase || record?.metrics?.throwPhase);
    const natural = currentOwner?.metrics?.throwMode === 'natural' || record?.metrics?.throwMode === 'natural';
    const assisted = currentOwner?.metrics?.throwMode === 'assisted' || record?.metrics?.throwMode === 'assisted';
    const captured = held ? record : currentOwner;
    const deadline = captured?.metrics?.releaseWindowUntil;
    const openingAt = captured?.pendingRelease?.onsetAt;
    const pendingInWindow = finite(openingAt) && finite(deadline) && openingAt <= deadline;
    // Animate the last captured state from its actual arrival. This keeps a
    // slow serial camera from flashing a 500ms source envelope for only 30ms.
    // Original source timing still belongs exclusively to the interpreter/game.
    const displaySourceTime = captured?.observedAt + (now - (held ? ownerRecord.receivedAt : captured?.receivedAt));
    const expiredWindow = finite(deadline) && displaySourceTime > deadline && !pendingInWindow
      && (natural || ['forward', 'release-window'].includes(captured?.metrics?.throwPhase));
    const interrupted = held && (staged || natural || assisted) && (inputInterrupted || !currentOwner || !currentOwner.known
      || ((natural || assisted) && snapshot.phase === 'paused')
      || assisted && ['grip-recovering','contact-uncertain','contact-unsettled'].includes(currentOwner?.reason)
      || ['uncertain', 'cancel'].includes(currentOwner.metrics?.throwPhase));
    const current = held ? record : visualHands[side];
    let metrics = current ? copyMetrics(interrupted && currentOwner?.metrics ? currentOwner.metrics : current.metrics) : null;
    if (interrupted) metrics = { ...metrics, energy: 0, power: 0, trackingInterrupted: true,
      ...(staged ? { throwPhase: 'uncertain', laneLocked: false, loadPower: 0, turnPower: 0 } : {}) };
    else if (expiredWindow) metrics = { ...metrics, energy: 0, power: 0,
      ...(staged ? { throwPhase: 'forward', turnPower: 0 } : {}) };
    if (!held) {
      this.owner = null; this.energy = 0; this.aim = { x: 0, y: 0 };
      this.staged = false; this.loadPower = 0; this.handEnergy = 0; this.turnEnergy = 0;
      return { ...empty(snapshot), metrics, hands: visualHands };
    }
    if (owner !== this.owner) {
      this.owner = owner; this.energy = 0; this.aim = { x: 0, y: 0 };
      this.staged = false; this.loadPower = 0; this.handEnergy = 0; this.turnEnergy = 0;
    }
    let target = finite(metrics?.energy) ? clamp(metrics.energy, 0, 100) : 0;
    if (assisted && !interrupted) {
      const power = assistedPowerAt(metrics,displaySourceTime);
      target=power*100;
      const boosted=power>ASSISTED_TOSS_RULES.basePower;
      metrics={...metrics,power,energy:target,
        throwStage:metrics.assistFrozen ? 'release' : boosted ? 'swinging' : 'holding',
        energyBreakdown:{...metrics.energyBreakdown,base:25,hand:target-25,total:target}};
    }
    if (natural && metrics?.throwStage !== 'pulling-back' && finite(metrics?.power))
      target = clamp(metrics.power * 100, 0, 100);
    // A smaller palm during PULLING BACK shows preparation energy, not
    // ballistic launch power. It has no release window and must not be hidden
    // by the time-decay envelope used for an actual forward stroke.
    if (natural && !pendingInWindow && metrics?.throwStage !== 'pulling-back'
      && finite(deadline)) target *= naturalEnvelopeRatio(metrics, captured.observedAt, displaySourceTime);
    const energyGain = 1 - Math.exp(-elapsed / CATCH_FEEDBACK_RULES.energySmoothingMs);
    const aimGain = 1 - Math.exp(-elapsed / CATCH_FEEDBACK_RULES.aimSmoothingMs);
    if (staged) {
      if (!this.staged) { this.energy = 0; this.loadPower = 0; this.handEnergy = 0; this.turnEnergy = 0; }
      this.staged = true;
      const preparing = ['loading', 'forward', 'release-window'].includes(metrics?.throwPhase);
      if (interrupted || !preparing) {
        // A new cancellation/loss wins immediately over the held-ball display
        // window. Retaining a ball cannot retain a prepared throw's charge.
        this.energy = 0; this.loadPower = 0; this.handEnergy = 0; this.turnEnergy = 0;
      } else {
        const load = finite(metrics?.loadPower) ? clamp(metrics.loadPower, 0, 1) : 0;
        this.loadPower += (load - this.loadPower) * (1 - Math.exp(-elapsed / CATCH_FEEDBACK_RULES.loadSmoothingMs));
        const turn = metrics?.turnAvailable === true ? Math.min(target, clamp(
          finite(metrics.energyBreakdown?.turn) ? metrics.energyBreakdown.turn : finite(metrics.turnPower) ? metrics.turnPower * 100 : 0, 0, 25)) : 0;
        if (expiredWindow) { this.handEnergy = 0; this.turnEnergy = 0; }
        else {
          this.handEnergy += (target - turn - this.handEnergy) * energyGain;
          if (!metrics?.turnAvailable) this.turnEnergy = 0;
          else this.turnEnergy += (turn - this.turnEnergy) * energyGain;
        }
        this.energy = this.handEnergy + this.turnEnergy;
      }
    } else if (natural || assisted) {
      this.staged = false; this.loadPower = 0; this.handEnergy = 0; this.turnEnergy = 0;
      // A retained ball is not retained charge. Falling source power and loss
      // take effect immediately; only rising display values are eased.
      // The natural meter reports the source calculation directly. Display
      // refresh frequency cannot turn the same 20% game input into 5% or 18%.
      this.energy = interrupted || expiredWindow ? 0 : target;
    } else {
      this.staged = false;
      this.energy += (target - this.energy) * energyGain;
    }
    if (this.energy < .05) {
      this.energy = 0;
      if (staged) { this.handEnergy = 0; this.turnEnergy = 0; }
    }
    for (const axis of ['x', 'y']) {
      const value = finite(metrics?.aim?.[axis]) ? clamp(metrics.aim[axis], -1, 1) : 0;
      this.aim[axis] += (value - this.aim[axis]) * aimGain;
    }
    const displayed = { ...metrics, energy: this.energy,
      power: natural && metrics?.throwStage === 'pulling-back' ? 0 : this.energy / 100, aim: { ...this.aim },
      ...(staged ? { loadPower: this.loadPower, turnPower: this.turnEnergy / 100 } : {}) };
    if (staged) {
      displayed.energyBreakdown = { ...metrics?.energyBreakdown,
        hand: this.handEnergy, turn: this.turnEnergy, total: this.energy };
    } else if (!assisted && metrics?.energyBreakdown) {
      const breakdown = metrics.energyBreakdown;
      const sources = ['hand', 'turn', 'wrist', 'arm', 'shoulders'];
      const total = sources.reduce((sum, key) => sum + (finite(breakdown[key]) ? breakdown[key] : 0), 0);
      const primary = finite(breakdown.hand) ? 'hand' : 'wrist';
      displayed.energyBreakdown = { ...breakdown, total: this.energy };
      for (const key of sources) displayed.energyBreakdown[key] = !finite(breakdown[key]) ? null
        : total > 0 ? breakdown[key] / total * this.energy : key === primary ? this.energy : 0;
    }
    visualHands[owner] = { ...copyHand(record), metrics: displayed };
    return { held: true, retained: snapshot.phase !== 'held' || now - record.observedAt > CATCH_FEEDBACK_RULES.captureAgeMs, energy: this.energy,
      metrics: displayed, hands: visualHands,
      snapshot: snapshot.phase === 'held' ? snapshot : { ...snapshot, phase: 'held' },
    };
  }
}
