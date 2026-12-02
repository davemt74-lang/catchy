import { ASSISTED_TOSS_RULES } from './catch-assisted-toss-v1.19.0.js';

// Catch Lab's deterministic game model. Coordinates are world units, y is up,
// the player's hand plane is z = 0, and the partner's plane is z = 6.
// Camera confidence and gesture classification belong to the caller. Only
// observe() can provide fresh hand evidence; render ticks never refresh it.

export const CATCH_GAME_RULES = Object.freeze({
  gravity: 6,
  radius: .18,
  playerZ: 0,
  partnerZ: 6,
  handFreshMs: 720,
  handPresenceMs: 650,
  catchCloseMs: 350,
  catchHistoryMs: 1000,
  heldLossGraceMs: 1150,
  retrievalPickupMs: 360,
  maximumFrameGapMs: 750,
  stepMs: 1000 / 120,
});

const PRESETS = Object.freeze({
  gentle: Object.freeze({ pickup: .62, catch: .78, partnerSpeed: 3.6,
    partnerReach: .86, returnSeconds: 2.15, telegraphMs: 1000 }),
  balanced: Object.freeze({ pickup: .55, catch: .65, partnerSpeed: 4,
    partnerReach: .8, returnSeconds: 1.8, telegraphMs: 850 }),
  sport: Object.freeze({ pickup: .48, catch: .52, partnerSpeed: 4.4,
    partnerReach: .74, returnSeconds: 1.45, telegraphMs: 750 }),
});

const SIDES = ['left', 'right'];
const validDifficulty = value => typeof value === 'string' && Object.hasOwn(PRESETS, value);
const validActiveHand = value => value === 'both' || SIDES.includes(value);
const READY_POINT = Object.freeze({ x: 0, y: 1.1, z: 0 });
const PARTNER_HOME = Object.freeze({ x: 0, y: 1.7, z: 6 });
const PARTNER_CRADLE = Object.freeze({ x: 0, y: -.18, z: -.62 });
const COURT = Object.freeze({ left: -4.2, right: 4.2, ceiling: 5.5, back: 8 });
const DROP_POWER = .01;
const THROW_LOFT = .27;
const NATURAL_THROW_SPEED = 12;
const DEGREES = Math.PI / 180;
const finite = Number.isFinite;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const validTime = value => finite(value) && value >= 0;
const emptyHand = () => ({ known: false, closed: false, armed: false,
  armedAt: -Infinity, point: null, seenAt: -Infinity, receivedAt: -Infinity,
  closeAt: -Infinity, closePoint: null, consumed: true });
const emptyStats = () => ({ throws: 0, catches: 0, partnerCatches: 0, retrievals: 0,
  misses: 0, streak: 0, bestStreak: 0 });
const makeBall = point => ({ x: point.x, y: point.y, z: point.z, radius: CATCH_GAME_RULES.radius,
  velocity: { x: 0, y: 0, z: 0 } });

// Keep reports/snapshots detached from caller-owned input, including nested
// shoulder/arm metrics. A malformed or circular optional metric is omitted.
function copy(value, seen = new WeakSet(), depth = 0) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return finite(value) ? value : null;
  if (!value || typeof value !== 'object' || depth > 8 || seen.has(value)) return undefined;
  seen.add(value);
  const result = Array.isArray(value) ? [] : {};
  for (const key of Object.keys(value)) {
    if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
    const next = copy(value[key], seen, depth + 1);
    if (next !== undefined) result[key] = next;
  }
  seen.delete(value);
  return result;
}

function frontPoint(point) {
  if (!finite(point?.x) || !finite(point?.y)
    || (point.z !== undefined && !finite(point.z))) return null;
  // Hands are a front-plane control surface. A caller cannot manufacture depth
  // or reach the partner by supplying an estimated landmark z coordinate.
  return { x: clamp(point.x, -3.6, 3.6), y: clamp(point.y, .25, 4.6), z: 0 };
}

function handPoint(hand) {
  if (!hand || hand.known !== true || typeof hand.closed !== 'boolean') return null;
  return frontPoint(hand.point);
}

function throwReport(report) {
  if (!report || !finite(report.power)) return null;
  const contact = finite(report.handVelocity?.x) && finite(report.handVelocity?.y);
  const wrist = finite(report.wristVelocity?.x) && finite(report.wristVelocity?.y);
  const aim = finite(report.aim?.x) && finite(report.aim?.y);
  if (!contact && !wrist && !aim) return null;
  if (report.releasePoint !== undefined && !frontPoint(report.releasePoint)) return null;
  const power = report.throwMode === 'assisted'
    ? clamp(report.power, ASSISTED_TOSS_RULES.basePower, 1) : clamp(report.power, 0, 1);
  const motion = contact ? report.handVelocity : report.wristVelocity;
  const normalized = { ...copy(report), power,
    energy: report.throwMode === 'assisted' ? power * 100
      : finite(report.energy) ? clamp(report.energy, 0, 100) : power * 100,
    aim: { x: clamp(aim ? report.aim.x : motion.x / 6, -1, 1),
      y: clamp(aim ? report.aim.y : motion.y / 7, -1, 1) } };
  delete normalized.aimTarget;
  return normalized;
}

// Projected hand movement supplies an angle; forward depth is a game mapping,
// not a camera measurement. Natural throws use the direction of the movement
// independently of its strength, so repeating a heading faster does not also
// increase loft. Assisted toss explicitly maps strength to a gentle Orbit-bound
// arc with bounded palm steering. A partner catch still uses actual collisions.
// Prediction ends at the first court boundary, without promising a catch.
export function estimateCatchThrow(point, report) {
  const normalized = throwReport(report);
  const start = frontPoint(point);
  if (!normalized || !start) return null;
  const power = normalized.power;
  const motion = normalized.handVelocity ?? normalized.wristVelocity;
  let speed, velocity;
  if (normalized.throwMode === 'assisted') {
    const rules = ASSISTED_TOSS_RULES;
    const strength = (power-rules.basePower)/(1-rules.basePower);
    const duration = rules.slowFlightSeconds+(rules.fastFlightSeconds-rules.slowFlightSeconds)*strength;
    const target = { x:normalized.aim.x*rules.steeringX,
      y:PARTNER_HOME.y+normalized.aim.y*rules.steeringY,z:CATCH_GAME_RULES.partnerZ };
    velocity = {x:(target.x-start.x)/duration,
      y:(target.y-start.y+3*duration*duration)/duration,z:target.z/duration};
    speed = Math.hypot(velocity.x,velocity.y,velocity.z);
  } else if (normalized.throwMode === 'natural') {
    const measured = motion ?? normalized.aim;
    // Scale before normalizing to keep any finite report numerically bounded.
    const maximum = Math.max(Math.abs(measured.x), Math.abs(measured.y));
    const scaled = maximum > 0 ? { x: measured.x / maximum, y: measured.y / maximum } : { x: 0, y: 0 };
    const length = Math.hypot(scaled.x, scaled.y);
    const heading = length > 0 ? { x: scaled.x / length, y: scaled.y / length } : scaled;
    const yaw = heading.x * 28 * DEGREES;
    const elevation = (15 + heading.y * 15) * DEGREES;
    // Relative game power determines speed continuously down to a still-hand
    // drop. The camera does not measure an actual forward/world-depth velocity.
    speed = NATURAL_THROW_SPEED * Math.sqrt(power);
    velocity = speed > 0 ? { x: Math.sin(yaw) * Math.cos(elevation) * speed,
      y: Math.sin(elevation) * speed, z: Math.cos(yaw) * Math.cos(elevation) * speed }
      : { x: 0, y: 0, z: 0 };
  } else {
    const direction = { x: normalized.laneLocked === true ? 0
      : finite(motion?.x) ? clamp(motion.x / 6, -.85, .85) : normalized.aim.x,
      y: finite(motion?.y) ? clamp(motion.y / 7, -.8, .8) : normalized.aim.y, z: 1 };
    direction.y += THROW_LOFT;
    // Retain the older optional interpreter's mapping for stored/test reports.
    speed = power <= DROP_POWER ? 0 : (4 + power * 10) * Math.min(1, power / .08);
    const length = Math.hypot(direction.x, direction.y, direction.z);
    velocity = { x: speed ? direction.x / length * speed : 0,
      y: speed ? direction.y / length * speed : 0, z: speed ? speed / length : 0 };
  }
  const travelTime = velocity.z > 0 ? CATCH_GAME_RULES.partnerZ / velocity.z : Infinity;
  let timeToTarget = Math.min(travelTime,
    (velocity.y + Math.sqrt(velocity.y * velocity.y + 12 * (start.y - CATCH_GAME_RULES.radius))) / 6);
  if (velocity.x !== 0) {
    const wall = ((velocity.x > 0 ? 4.2 : -4.2) - start.x) / velocity.x;
    if (wall >= 0) timeToTarget = Math.min(timeToTarget, wall);
  }
  const roofDiscriminant = velocity.y * velocity.y - 12 * (5.5 - start.y);
  if (velocity.y > 0 && roofDiscriminant >= 0) {
    const roof = (velocity.y - Math.sqrt(roofDiscriminant)) / 6;
    if (roof >= 0) timeToTarget = Math.min(timeToTarget, roof);
  }
  const at = time => ({ x: start.x + velocity.x * time,
    y: start.y + velocity.y * time - 3 * time * time, z: velocity.z * time });
  return { velocity, target: at(timeToTarget), timeToTarget, speed,
    headingSource: normalized.throwMode === 'assisted' ? 'assisted-orbit-with-palm-steering' : 'hand-motion',
    reachesPartner: timeToTarget >= travelTime - 1e-9,
    samples: Array.from({ length: 25 }, (_, index) => at((index / 24) * timeToTarget)) };
}

/**
 * Local adaptive game AI and ballistic simulation; no network, camera or DOM.
 * All public methods return a detached snapshot. Times are monotonic milliseconds.
 * reset() clears a session. resume() restarts only the current exchange, keeping
 * statistics and the last throw, and requires a new observed opening.
 */
export class CatchGame {
  constructor({ difficulty = 'balanced', activeHand = 'both', onEvent = () => {} } = {}) {
    this.onEvent = typeof onEvent === 'function' ? onEvent : () => {};
    this.difficulty = validDifficulty(difficulty) ? difficulty : 'balanced';
    this.activeHand = validActiveHand(activeHand) ? activeHand : 'both';
    this._initialized = false;
    this.reset();
    this._initialized = true;
  }

  configure({ difficulty } = {}) {
    if (validDifficulty(difficulty)) this.difficulty = difficulty;
    return this.getSnapshot();
  }

  reset(nowMs) {
    const now = validTime(nowMs) ? nowMs : null;
    this.stats = emptyStats();
    this.lastThrow = null;
    this._adaptation = 0;
    this._preferredHand = this.activeHand === 'left' ? 'left' : 'right';
    this._lastTickAt = now;
    this._simTime = now ?? 0;
    this._accumulator = 0;
    this._lastObservedAt = -Infinity;
    this._lastSourceAt = { left: -Infinity, right: -Infinity };
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._sourceHands = { left: emptyHand(), right: emptyHand() };
    this.partner = { ...PARTNER_HOME, state: 'watching' };
    this._returnDuration = this._preset.returnSeconds;
    this._toReady(this._simTime, 'Open your hand, then pinch the ball to pick it up.');
    if (this._initialized) this._emit('reset', this._simTime, { outcome: 'new-session' });
    return this.getSnapshot();
  }

  observe(hands, nowMs) {
    if (!validTime(nowMs) || nowMs <= this._lastObservedAt
      || (this._lastTickAt !== null && nowMs < this._lastTickAt)) return this.getSnapshot();
    this._advance(nowMs);
    this._lastObservedAt = nowMs;
    const edges = {};
    for (const side of SIDES) {
      const input = hands?.[side];
      const observedAt = input?.observedAt === undefined ? nowMs : input.observedAt;
      edges[side] = { close: false, open: false, release: null };
      if (input && (!validTime(observedAt) || observedAt > nowMs
        || nowMs - observedAt > CATCH_GAME_RULES.handFreshMs || observedAt < this._inputAfter)) {
        this._hands[side] = emptyHand();
        this._sourceHands[side] = emptyHand();
        continue;
      }
      // A repeated inference result can be displayed, but cannot renew input
      // freshness, move a held ball, or replay a close/release edge.
      if (input && observedAt <= this._lastSourceAt[side]) continue;
      if (input) this._lastSourceAt[side] = observedAt;
      const point = handPoint(input);
      const previous = this._sourceHands[side];
      if (!point) {
        this._hands[side] = emptyHand();
        this._sourceHands[side] = emptyHand();
        continue;
      }
      // Captures form the gesture sequence. A delayed new frame may follow
      // its predecessor closely even after that predecessor's live authority
      // expired. Only this fresh packet can use the bounded source continuity.
      const continuous = previous.known && observedAt > previous.seenAt
        && observedAt - previous.seenAt <= CATCH_GAME_RULES.handFreshMs;
      const close = input.closed && continuous && !previous.closed && previous.armed;
      const open = !input.closed && continuous && previous.closed;
      const onset = input.pinchOnset;
      const onsetPoint = frontPoint(onset?.point);
      const confirmedOnset = close && onsetPoint && validTime(onset?.at)
        && onset.at >= previous.armedAt && onset.at >= this._inputAfter && onset.at <= observedAt
        && observedAt - onset.at <= CATCH_GAME_RULES.handFreshMs;
      this._hands[side] = { known: true, closed: input.closed, point, seenAt: observedAt, receivedAt: nowMs,
        laneLocked: input.laneLocked === true || input.metrics?.laneLocked === true,
        armed: !input.closed,
        armedAt: !input.closed ? (continuous && !previous.closed ? previous.armedAt : observedAt)
          : continuous ? previous.armedAt : -Infinity,
        closeAt: close ? (confirmedOnset ? onset.at : observedAt)
          : (input.closed && continuous ? previous.closeAt : -Infinity),
        closePoint: close ? (confirmedOnset ? onsetPoint : point)
          : (input.closed && continuous ? previous.closePoint : null),
        consumed: close ? false : (input.closed && continuous ? previous.consumed : true) };
      this._sourceHands[side] = this._hands[side];
      let release = open ? throwReport(input.release) : null;
      if (release?.onsetAt !== undefined && (!validTime(release.onsetAt)
        || release.onsetAt > observedAt || release.onsetAt < this._heldSourceAt
        || observedAt - release.onsetAt > CATCH_GAME_RULES.handFreshMs)) release = null;
      edges[side] = { close, open, release };
    }

    if (this.phase === 'paused') {
      if (this._pauseKind === 'tracking') {
        const side = this.heldBy;
        const hand = this._hands[side];
        const capturedRelease = hand?.known && !hand.closed && edges[side]?.open && edges[side]?.release;
        if (hand?.known && (hand.closed || capturedRelease)) {
          // Delivery-only expiry does not break an actually continuous source
          // sequence. A release still needs its real opening edge and report.
          // Explicit missing/invalid input cleared that sequence above, so an
          // opening after detector loss cannot manufacture a throw.
          this.phase = 'held';
          this.pauseReason = null;
          this._pauseKind = null;
          this._pauseDeadline = null;
          hand.consumed = true;
          if (hand.closed) this._followHand(hand);
          this.message = 'Ball held. Move your arm, then open your pinch to throw.';
          this._emit('resume', nowMs, { hand: side, outcome: 'tracking-restored' });
          if (capturedRelease) this._launch(capturedRelease, side, hand.point, nowMs);
        } else if (hand?.known && !hand.closed) {
          this._toReady(nowMs, 'Tracking restored. Open your hand, then pick up the ball again.');
        }
      }
      return this.getSnapshot();
    }

    if (this.phase === 'held') {
      const side = this.heldBy;
      const hand = this._hands[side];
      if (!hand.known) this._pauseHeld(nowMs);
      else if (hand.closed) this._followHand(hand);
      else if (edges[side].open && edges[side].release) this._launch(edges[side].release, side, hand.point, nowMs);
      else {
        // A pose labelled open is not itself a qualified release. Unknown
        // grip transitions or a malformed report must freeze ownership like
        // other lost evidence, rather than silently dropping the ball.
        this._sourceHands[side] = emptyHand();
        this._pauseHeld(nowMs);
      }
    } else if (this.phase === 'ready') {
      const candidates = this._activeSides.filter(side => edges[side].close
        && distance(this._hands[side].closePoint, this.ball) <= this._preset.pickup)
        .sort((a, b) => distance(this._hands[a].closePoint, this.ball) - distance(this._hands[b].closePoint, this.ball));
      if (candidates.length) this._takeBall(candidates[0], nowMs, false);
    } else if (this.phase === 'returning') {
      this._tryCatch(nowMs);
    } else if (this.phase === 'partner-hold') {
      this._holdPartner(nowMs);
    }
    return this.getSnapshot();
  }

  tick(nowMs) {
    if (validTime(nowMs)) this._advance(nowMs);
    return this.getSnapshot();
  }

  pause(reason = 'Paused', nowMs) {
    const now = validTime(nowMs) ? nowMs : (this._lastTickAt ?? 0);
    this._advance(now);
    if (now < this._lastTickAt) return this.getSnapshot();
    this._enterPause(String(reason || 'Paused'), now, 'manual');
    return this.getSnapshot();
  }

  resume(nowMs) {
    if (this.phase !== 'paused') return this.getSnapshot();
    const now = validTime(nowMs) ? nowMs : (this._lastTickAt ?? 0);
    if (this._lastTickAt !== null && now < this._lastTickAt) return this.getSnapshot();
    this._lastTickAt = now;
    this._simTime = now;
    this._accumulator = 0;
    this._toReady(now, 'Open your hand, then pinch the ball to start the next exchange.');
    this._emit('resume', now, { outcome: 'exchange-restarted' });
    return this.getSnapshot();
  }

  getSnapshot() {
    const now = this._lastTickAt ?? this._simTime;
    const ready = this._readyHand(now);
    const eta = this.phase === 'returning'
      ? Math.max(0, (this._returnArrivalAt - this._simTime) / 1000)
      : this._returnDuration + Math.max(0, ((this._telegraphUntil ?? this._simTime) - this._simTime) / 1000);
    return {
      phase: this.phase,
      ball: copy(this.ball),
      partner: { ...this.partner },
      target: this._target ? { ...this._target, eta } : null,
      heldBy: this.heldBy,
      stats: { ...this.stats },
      lastThrow: copy(this.lastThrow),
      message: this.message,
      difficulty: this.difficulty,
      activeHand: this.activeHand,
      trail: this._trail.map(point => ({ ...point })),
      pauseReason: this.pauseReason,
      pauseKind: this._pauseKind ?? null,
      readiness: { ready: Boolean(ready), hand: ready },
      returnDuration: this._returnDuration,
      adaptivePace: 1 / (1 + this._adaptation),
      retrieval: copy(this._retrieval),
      heldLaneX: this._heldLaneX,
    };
  }

  get _preset() { return PRESETS[this.difficulty]; }
  get _activeSides() { return this.activeHand === 'both' ? SIDES : [this.activeHand]; }

  _advance(now) {
    if (this._lastTickAt === null) {
      this._lastTickAt = now;
      this._simTime = now;
      this._phaseAt = now;
      return;
    }
    if (now <= this._lastTickAt) return;
    const elapsed = now - this._lastTickAt;
    this._lastTickAt = now;
    if (elapsed > CATCH_GAME_RULES.maximumFrameGapMs) {
      this._simTime = now;
      this._accumulator = 0;
      this._invalidateHands();
      if (this.phase === 'held') this._pauseHeld(now);
      else if (this.phase === 'outbound' || this.phase === 'returning' || this.phase === 'retrieving') {
        this._enterPause('The frame stream paused. Resume to start a fresh exchange.', now, 'timing');
      } else if (this.phase === 'partner-hold') {
        this._clearReturnTarget();
        this.partner.state = 'waiting';
        this.message = 'Open a hand where you want the return.';
      } else if (this.phase === 'missed'
        || (this.phase === 'paused' && this._pauseKind === 'tracking' && now >= this._pauseDeadline)) {
        this._toReady(now, 'Open your hand, then pinch the ball to try again.');
      }
      return;
    }
    this._accumulator += elapsed;
    while (this._accumulator + 1e-7 >= CATCH_GAME_RULES.stepMs) {
      this._accumulator -= CATCH_GAME_RULES.stepMs;
      this._simTime += CATCH_GAME_RULES.stepMs;
      this._step(CATCH_GAME_RULES.stepMs / 1000, this._simTime);
    }
  }

  _step(dt, now) {
    this._expireHands(now);
    if (this.phase === 'paused') {
      if (this._pauseKind === 'tracking' && now >= this._pauseDeadline) {
        this._toReady(now, 'Tracking was lost. Open your hand, then pick up the ball again.');
      }
      return;
    }
    if (this.phase === 'ready') {
      this._movePartner(PARTNER_HOME, dt);
      return;
    }
    if (this.phase === 'held') {
      if (!this._present(this._hands[this.heldBy], now)) this._pauseHeld(now);
      return;
    }
    if (this.phase === 'missed') {
      this._movePartner(PARTNER_HOME, dt);
      if (now - this._phaseAt >= 1100) this._toReady(now, 'Open your hand, then pinch the ball to try again.');
      return;
    }
    if (this.phase === 'retrieving') {
      this._retrieve(dt, now);
      return;
    }
    if (this.phase === 'partner-hold') {
      this._movePartner(PARTNER_HOME, dt);
      this.ball = makeBall(this._partnerBallPoint());
      this._holdPartner(now);
      return;
    }
    if (this.phase === 'returning' && this._pendingReturnMiss) {
      this._pruneReturnHistory(now);
      if (this._tryCatch(now)) return;
      if (now >= this._pendingReturnMiss.deadline) {
        const { outcome, message } = this._pendingReturnMiss;
        this._miss(outcome, now, true, message);
      }
      return;
    }
    if (this.phase === 'outbound') this._movePartner(this._predictedIntercept(), dt);
    if (this.phase === 'returning' && this._tryCatch(now)) return;
    this._flight(dt, now);
    if (this.phase === 'returning') this._tryCatch(now);
    if (this.phase === 'outbound' || this.phase === 'returning') this._addTrail(now);
  }

  _fresh(hand, now) {
    return Boolean(this._present(hand, now) && now >= hand.seenAt
      && now - hand.seenAt <= CATCH_GAME_RULES.handFreshMs);
  }

  _present(hand, now) {
    // Presence is a delivery-stream property. A serial detector may take
    // 270ms to return each frame; charging that delay again between callbacks
    // would repeatedly drop an otherwise continuous, newly observed hold.
    // Source time remains separate for action edges and historical collisions.
    return Boolean(hand?.known && now >= hand.receivedAt
      && now - hand.receivedAt <= CATCH_GAME_RULES.handPresenceMs);
  }

  _expireHands(now) {
    for (const side of SIDES) {
      const hand = this._hands[side];
      if (hand.known && now - hand.receivedAt > CATCH_GAME_RULES.handPresenceMs) this._hands[side] = emptyHand();
    }
  }

  _invalidateHands() {
    this._hands = { left: emptyHand(), right: emptyHand() };
    this._sourceHands = { left: emptyHand(), right: emptyHand() };
  }

  _readyHand(now) {
    return [this._preferredHand, ...this._activeSides.filter(side => side !== this._preferredHand)]
      .filter(side => this._activeSides.includes(side))
      .find(side => this._fresh(this._hands[side], now) && !this._hands[side].closed) ?? null;
  }

  _followHand(hand) {
    if (!hand.laneLocked) this._heldLaneX = null;
    else if (!finite(this._heldLaneX)) this._heldLaneX = hand.point.x;
    this.ball = makeBall({ ...hand.point, x: finite(this._heldLaneX) ? this._heldLaneX : hand.point.x });
  }

  _takeBall(side, now, caught) {
    this.phase = 'held';
    this._phaseAt = now;
    this.heldBy = side;
    this._heldSourceAt = this._hands[side].seenAt;
    this._heldLaneX = null;
    this._retrieval = null;
    this._carried = false;
    this._dropping = false;
    this._preferredHand = side;
    this._hands[side].consumed = true;
    this._followHand(this._hands[side]);
    this._clearReturnTarget();
    this._returnHistory = [];
    this._pendingReturnMiss = null;
    this._trail = [];
    this.partner.state = 'watching';
    if (caught) {
      this.stats.catches += 1;
      this.stats.streak += 1;
      this.stats.bestStreak = Math.max(this.stats.bestStreak, this.stats.streak);
      this._adaptation = clamp(this._adaptation - .02, -.12, .24);
      if (this.lastThrow) this.lastThrow.returnOutcome = 'caught';
      this.message = 'Caught! Move your arm and open your pinch to throw it back.';
    } else this.message = 'Ball held. Move your arm, then open your pinch to throw.';
    this._emit(caught ? 'catch' : 'pickup', now, { hand: side, outcome: caught ? 'caught' : 'held' });
  }

  _launch(report, side, point, now) {
    // The classifier confirms unpinch after a short debounce. Its captured
    // onset supplies the origin, rather than the later confirmation position.
    const captured = validTime(report.onsetAt) ? (frontPoint(report.releasePoint) ?? point) : point;
    const origin = { ...captured, x: report.throwMode !== 'natural' && report.laneLocked === true
      && finite(this._heldLaneX) ? this._heldLaneX : captured.x };
    const launch = estimateCatchThrow(origin, report);
    this._dropping = launch.speed === 0;
    this.phase = 'outbound';
    this._phaseAt = now;
    this._preferredHand = side;
    this.heldBy = null;
    this._heldLaneX = null;
    this._outboundMiss = null;
    this._retrieval = null;
    this._carried = false;
    this.ball = makeBall(origin);
    this.ball.velocity = launch.velocity;
    const releaseAngle = launch.speed > 0
      ? Math.atan2(launch.velocity.y, Math.hypot(launch.velocity.x, launch.velocity.z)) * 180 / Math.PI : null;
    this.lastThrow = { ...report, releasePoint: { ...origin }, hand: side,
      releaseAngle, releaseAngleDeg: releaseAngle,
      directionSource: launch.headingSource, outcome: this._dropping ? 'dropped' : 'in-flight' };
    if (!this._dropping) this.stats.throws += 1;
    this._trail = [{ x: this.ball.x, y: this.ball.y, z: this.ball.z }];
    this._lastTrailAt = now;
    this.partner.state = this._dropping ? 'watching' : 'tracking';
    this.message = this._dropping ? 'Ball released. Move your arm before opening your pinch to throw.'
      : 'Partner is tracking your throw.';
    this._emit(this._dropping ? 'drop' : 'throw', now,
      { hand: side, outcome: this._dropping ? 'dropped' : 'launched', report: this.lastThrow });
  }

  _predictedIntercept() {
    if (this.ball.velocity.z <= 0) return PARTNER_HOME;
    const time = Math.max(0, (CATCH_GAME_RULES.partnerZ - this.ball.z) / this.ball.velocity.z);
    return { x: clamp(this.ball.x + this.ball.velocity.x * time, -2.6, 2.6),
      y: clamp(this.ball.y + this.ball.velocity.y * time - 3 * time * time, .65, 3.5), z: 6 };
  }

  _movePartner(target, dt) {
    const dx = target.x - this.partner.x;
    const dy = target.y - this.partner.y;
    const dz = target.z - this.partner.z;
    const length = Math.hypot(dx, dy, dz);
    const fraction = length ? Math.min(1, this._preset.partnerSpeed * dt / length) : 0;
    this.partner.x += dx * fraction;
    this.partner.y += dy * fraction;
    this.partner.z += dz * fraction;
    return fraction === 1 || length === 0;
  }

  _flight(dt, now) {
    const ball = this.ball;
    const velocity = ball.velocity;
    const gravity = CATCH_GAME_RULES.gravity;
    let duration = dt;
    let boundary = null;
    const ground = (velocity.y + Math.sqrt(Math.max(0,
      velocity.y * velocity.y + 2 * gravity * (ball.y - ball.radius)))) / gravity;
    if (ground >= 0 && ground <= duration) { duration = ground; boundary = 'ground'; }
    if (this.phase === 'outbound') {
      const consider = (time, name) => {
        if (finite(time) && time >= 0 && time <= duration) { duration = time; boundary = name; }
      };
      if (!this._outboundMiss && velocity.z > 0) consider((6 - ball.z) / velocity.z, 'partner');
      if (velocity.x > 0) consider((COURT.right - ball.x) / velocity.x, 'right-wall');
      else if (velocity.x < 0) consider((COURT.left - ball.x) / velocity.x, 'left-wall');
      if (velocity.z > 0) consider((COURT.back - ball.z) / velocity.z, 'back-wall');
      if (velocity.y > 0) {
        const discriminant = velocity.y * velocity.y - 2 * gravity * (COURT.ceiling - ball.y);
        if (discriminant >= 0) consider((velocity.y - Math.sqrt(discriminant)) / gravity, 'ceiling');
      }
    } else {
      const plane = (-.5 - ball.z) / velocity.z;
      if (plane >= 0 && plane <= duration) { duration = plane; boundary = 'player-miss'; }
    }
    ball.x += velocity.x * duration;
    ball.y += velocity.y * duration - .5 * gravity * duration * duration;
    ball.z += velocity.z * duration;
    velocity.y -= gravity * duration;
    const eventAt = now - (dt - duration) * 1000;
    if (this.phase === 'returning') this._recordReturnPoint(eventAt);
    if (boundary === 'partner') {
      ball.z = 6;
      if (Math.hypot(ball.x - this.partner.x, ball.y - this.partner.y)
        <= this._preset.partnerReach + ball.radius && ball.y >= ball.radius && ball.y <= 5.5) {
        this._partnerCatch(eventAt);
      } else {
        // Missing the catching plane does not make the ball vanish or stop in
        // mid-air. Let it land inside the bounded court before collection.
        this._outboundMiss = 'wide';
        this.message = 'Orbit missed that throw and is watching where it lands.';
      }
    } else if (boundary === 'ground') {
      ball.y = ball.radius;
      if (this.phase === 'returning') {
        if (!this._tryCatch(eventAt)) this._deferReturnMiss(eventAt, 'Almost. Open your hand and try the next return.');
      } else this._beginRetrieval(this._dropping ? 'dropped' : this._outboundMiss || 'short', eventAt,
        !this._dropping);
    } else if (boundary === 'player-miss') {
      if (!this._tryCatch(eventAt)) this._deferReturnMiss(eventAt,
        'Return missed. Close your pinch as the ball reaches the target.');
    } else if (this.phase === 'outbound' && ['left-wall', 'right-wall', 'back-wall', 'ceiling'].includes(boundary)) {
      // A small damped collision keeps the ball in the visible court and lets
      // gravity settle it. The partner collects the actual resulting point.
      this._outboundMiss = 'wide';
      if (boundary === 'left-wall' || boundary === 'right-wall') {
        ball.x = boundary === 'left-wall' ? COURT.left : COURT.right;
        velocity.x *= -.2; velocity.z *= .55;
      } else if (boundary === 'back-wall') {
        ball.z = COURT.back; velocity.z *= -.2; velocity.x *= .55;
      } else {
        ball.y = COURT.ceiling; velocity.y = -Math.abs(velocity.y) * .25;
        velocity.x *= .65; velocity.z *= .65;
      }
      this.message = 'The ball is settling. Orbit will collect it.';
    } else if (this.phase === 'returning' && (Math.abs(ball.x) > 4.2 || ball.y > 5.5)) {
      this._deferReturnMiss(eventAt,
        'Return missed. Open your hand and try the next return.');
    }
  }

  _partnerBallPoint() {
    return this._carried ? { x: this.partner.x + PARTNER_CRADLE.x,
      y: this.partner.y + PARTNER_CRADLE.y, z: this.partner.z + PARTNER_CRADLE.z }
      : { x: this.partner.x, y: this.partner.y, z: this.partner.z };
  }

  _beginRetrieval(outcome, now, counted) {
    this.phase = 'retrieving';
    this._phaseAt = now;
    this.heldBy = null;
    this._heldSourceAt = null;
    this._heldLaneX = null;
    this._dropping = false;
    this._carried = false;
    this.ball.velocity = { x: 0, y: 0, z: 0 };
    this._clearReturnTarget();
    this._returnHistory = [];
    this._pendingReturnMiss = null;
    this._trail = [];
    const point = { x: this.ball.x, y: this.ball.y, z: this.ball.z };
    this._retrieval = { stage: 'approaching', point, startedAt: now, pickedAt: null, outcome,
      destination: { x: point.x, y: Math.max(.92, point.y + .68), z: point.z - PARTNER_CRADLE.z } };
    this.partner.state = 'retrieving';
    this.message = outcome === 'dropped' ? 'Orbit is coming to collect the dropped ball.'
      : outcome === 'short' ? 'That fell short. Orbit is coming to collect the ball.'
        : 'Orbit is coming to retrieve the missed throw.';
    if (counted) { this.stats.misses += 1; this.stats.streak = 0; }
    if (this.lastThrow) {
      this.lastThrow.outcome = outcome;
      this.lastThrow.retrieval = { status: 'approaching', point: { ...point }, startedAt: now };
    }
    this._emit('retrieve-start', now, { outcome, counted, retrieval: this._retrieval, report: this.lastThrow });
  }

  _retrieve(dt, now) {
    const retrieval = this._retrieval;
    if (!retrieval) return;
    if (retrieval.stage === 'approaching') {
      if (!this._movePartner(retrieval.destination, dt)) return;
      retrieval.stage = 'picking-up';
      retrieval.liftStartedAt = now;
      this.partner.state = 'picking-up';
      this.message = 'Orbit is picking up the ball.';
      if (this.lastThrow?.retrieval) this.lastThrow.retrieval.status = 'picking-up';
      return;
    }
    if (retrieval.stage === 'picking-up') {
      const progress = clamp((now - retrieval.liftStartedAt) / CATCH_GAME_RULES.retrievalPickupMs, 0, 1);
      const eased = progress * progress * (3 - 2 * progress);
      const cradle = { x: this.partner.x + PARTNER_CRADLE.x,
        y: this.partner.y + PARTNER_CRADLE.y, z: this.partner.z + PARTNER_CRADLE.z };
      this.ball = makeBall({ x: retrieval.point.x + (cradle.x - retrieval.point.x) * eased,
        y: retrieval.point.y + (cradle.y - retrieval.point.y) * eased,
        z: retrieval.point.z + (cradle.z - retrieval.point.z) * eased });
      if (progress < 1) return;
      retrieval.stage = 'carrying';
      retrieval.pickedAt = now;
      retrieval.destination = { ...PARTNER_HOME };
      this._carried = true;
      this.stats.retrievals += 1;
      this.partner.state = 'carrying';
      this.message = 'Orbit has the ball and is carrying it back.';
      if (this.lastThrow?.retrieval) Object.assign(this.lastThrow.retrieval, { status: 'carrying', pickedAt: now });
      this._emit('retrieve-pickup', now, { outcome: 'retrieved', retrieval, report: this.lastThrow });
      return;
    }
    const arrived = this._movePartner(PARTNER_HOME, dt);
    this.ball = makeBall(this._partnerBallPoint());
    if (!arrived) return;
    retrieval.stage = 'complete';
    retrieval.returnedAt = now;
    this.phase = 'partner-hold';
    this._phaseAt = now;
    this.partner.state = 'holding';
    this._clearReturnTarget();
    this.message = 'Orbit brought the ball back. Show an open hand for the return.';
    if (this.lastThrow?.retrieval) Object.assign(this.lastThrow.retrieval, { status: 'complete', returnedAt: now });
    this._emit('retrieve-complete', now, { outcome: 'ready-to-return', retrieval, report: this.lastThrow });
  }

  _partnerCatch(now) {
    this.phase = 'partner-hold';
    this._phaseAt = now;
    this.ball = makeBall(this.partner);
    this._carried = false;
    this._retrieval = null;
    this.partner.state = 'holding';
    this.stats.partnerCatches += 1;
    this.lastThrow.outcome = 'partner-caught';
    this._clearReturnTarget();
    this._trail = [];
    this.message = 'Partner caught it. Show an open hand for the return.';
    this._emit('partner-catch', now, { outcome: 'partner-caught', report: this.lastThrow });
  }

  _holdPartner(now) {
    if (now - this._phaseAt < 450) return;
    if (this._target) {
      const side = this._telegraphHand;
      const source = this._sourceHands[side];
      const continuous = source?.known && !source.closed
        && source.seenAt >= this._telegraphSourceAt
        && source.seenAt - this._telegraphSourceAt <= CATCH_GAME_RULES.handFreshMs;
      // One valid source interval plus one valid packet age bounds a delayed
      // arrival. Keeping the existing target is presentation/preparation only;
      // a stale hand never supplies permission to launch the return.
      const awaitingDelivery = continuous && now >= source.seenAt
        && now - source.seenAt <= CATCH_GAME_RULES.handFreshMs * 2;
      if (!awaitingDelivery) {
        this._clearReturnTarget();
        this.partner.state = 'waiting';
        this.message = 'Open a hand where you want the return.';
        return;
      }
      this._telegraphSourceAt = source.seenAt;
      if (this._fresh(this._hands[side], now) && !this._hands[side].closed
        && now >= this._telegraphUntil) this._returnBall(now);
      return;
    }
    const ready = this._readyHand(now);
    if (!ready) {
      this.partner.state = 'waiting';
      this.message = 'Open a hand where you want the return.';
      return;
    }
    const hand = this._hands[ready];
    this._target = { x: clamp(hand.point.x, -1.6, 1.6), y: clamp(hand.point.y, .85, 2.65), z: 0 };
    this._returnDuration = this._durationForTarget(this._target);
    this._telegraphUntil = now + this._preset.telegraphMs;
    this._telegraphHand = ready;
    this._telegraphSourceAt = hand.seenAt;
    this.partner.state = 'aiming';
    this.message = 'Return lined up. Keep your hand open until the ball arrives.';
  }

  _clearReturnTarget() {
    this._target = null;
    this._telegraphUntil = null;
    this._telegraphHand = null;
    this._telegraphSourceAt = null;
  }

  _durationForTarget(target) {
    const desired = this._preset.returnSeconds * (1 + this._adaptation);
    // A deliberately slow return still has to fit below the room ceiling.
    // Bound flight time using the highest permitted ballistic apex.
    const launchY = this._partnerBallPoint().y;
    const maximumRiseVelocity = Math.sqrt(Math.max(0, 12 * (5.2 - launchY)));
    const discriminant = Math.max(0, maximumRiseVelocity * maximumRiseVelocity - 12 * (target.y - launchY));
    const maximumDuration = (maximumRiseVelocity + Math.sqrt(discriminant)) / 6;
    return Math.max(.9, Math.min(desired, maximumDuration, 2.4));
  }

  _returnBall(now) {
    // Recalculate from the partner's actual center after its home movement.
    this._returnDuration = this._durationForTarget(this._target);
    const duration = this._returnDuration;
    this.ball = makeBall(this._partnerBallPoint());
    this._carried = false;
    this.ball.velocity = { x: (this._target.x - this.ball.x) / duration,
      y: (this._target.y - this.ball.y + 3 * duration * duration) / duration,
      z: -this.ball.z / duration };
    this.phase = 'returning';
    this._phaseAt = now;
    this._returnArrivalAt = now + duration * 1000;
    this._pendingReturnMiss = null;
    this._returnHistory = [];
    this._recordReturnPoint(now);
    this.partner.state = 'throwing';
    this._trail = [{ x: this.ball.x, y: this.ball.y, z: this.ball.z }];
    this._lastTrailAt = now;
    this.message = 'Close your pinch around the ball as it reaches your hand.';
    this._emit('return', now, { outcome: 'returning', target: this._target,
      duration, adaptivePace: 1 / (1 + this._adaptation) });
  }

  _tryCatch(now) {
    if (this.phase !== 'returning') return false;
    const radius = this._preset.catch + Math.max(0, this._adaptation) * .35;
    const candidates = [];
    for (const side of this._activeSides) {
      const hand = this._hands[side];
      if (!this._fresh(hand, now) || !hand.closed || hand.consumed || hand.closeAt < this._phaseAt) continue;
      let separation = Infinity;
      // A slower serial camera confirms the pinch after its first closing
      // capture. Only a confirmed, continuously armed edge can use that real
      // onset point; an unconfirmed candidate never enters the game history.
      if (hand.closePoint && now - hand.closeAt <= CATCH_GAME_RULES.catchHistoryMs) {
        const onsetBall = this._returnPointAt(hand.closeAt);
        if (onsetBall && onsetBall.z <= .7 && onsetBall.z >= -.5) {
          separation = distance(hand.closePoint, onsetBall);
        }
      }
      // A real inference describes its capture time, not its delivery time.
      // Compare that hand sample with the ball's actual recent trajectory.
      // Camera history is never extrapolated or renewed by a render tick.
      if (hand.seenAt - hand.closeAt <= CATCH_GAME_RULES.catchCloseMs) {
        const capturedBall = this._returnPointAt(hand.seenAt);
        if (capturedBall && capturedBall.z <= .7 && capturedBall.z >= -.5) {
          separation = Math.min(separation, distance(hand.point, capturedBall));
        }
      }
      // A recent early close can remain ready as the ball arrives, provided
      // both the hand evidence and the original close are still fresh.
      // A stopped ball pending a miss cannot create a later live collision.
      if (!this._pendingReturnMiss && now - hand.closeAt <= CATCH_GAME_RULES.catchCloseMs
        && this.ball.z <= .7 && this.ball.z >= -.5) {
        separation = Math.min(separation, distance(hand.point, this.ball));
      }
      if (separation <= radius) candidates.push({ side, separation });
    }
    candidates.sort((a, b) => a.separation - b.separation);
    if (!candidates.length) return false;
    this._takeBall(candidates[0].side, now, true);
    return true;
  }

  _recordReturnPoint(now) {
    const point = { at: now, x: this.ball.x, y: this.ball.y, z: this.ball.z };
    const last = this._returnHistory.at(-1);
    if (last && now <= last.at) return;
    this._returnHistory.push(point);
    this._pruneReturnHistory(now);
  }

  _pruneReturnHistory(now) {
    const earliest = now - CATCH_GAME_RULES.catchHistoryMs;
    // Keep one preceding physics sample for interpolation at the boundary.
    while (this._returnHistory.length > 2 && this._returnHistory[1].at < earliest) this._returnHistory.shift();
    if (this._returnHistory.length > 128) this._returnHistory.splice(0, this._returnHistory.length - 128);
  }

  _returnPointAt(capturedAt) {
    const history = this._returnHistory;
    if (!history.length || capturedAt < history[0].at || capturedAt > history.at(-1).at) return null;
    for (let index = 0; index < history.length; index += 1) {
      const next = history[index];
      if (capturedAt > next.at) continue;
      if (next.at === capturedAt || index === 0) return next;
      const previous = history[index - 1];
      const fraction = (capturedAt - previous.at) / (next.at - previous.at);
      return { x: previous.x + (next.x - previous.x) * fraction,
        y: previous.y + (next.y - previous.y) * fraction,
        z: previous.z + (next.z - previous.z) * fraction };
    }
    return null;
  }

  _deferReturnMiss(now, message) {
    if (this._pendingReturnMiss) return;
    // A packet captured during actual contact may arrive after the ball has
    // passed the player. The bound covers a confirmed closing span plus one
    // accepted source-delivery age. No later or overdue onset can catch it.
    this._pendingReturnMiss = { at: now, deadline: now + CATCH_GAME_RULES.catchHistoryMs,
      outcome: 'return-missed', message };
    this.ball.velocity = { x: 0, y: 0, z: 0 };
  }

  _miss(outcome, now, counted, message) {
    const wasReturn = this.phase === 'returning';
    this.phase = 'missed';
    this._phaseAt = now;
    this.heldBy = null;
    this._heldSourceAt = null;
    this._heldLaneX = null;
    this._dropping = false;
    this._carried = false;
    this._retrieval = null;
    this.ball.velocity = { x: 0, y: 0, z: 0 };
    this._clearReturnTarget();
    this._returnHistory = [];
    this._pendingReturnMiss = null;
    this.partner.state = 'watching';
    this.message = message;
    if (counted) {
      this.stats.misses += 1;
      this.stats.streak = 0;
      if (wasReturn) this._adaptation = clamp(this._adaptation + .08, -.12, .24);
    }
    if (this.lastThrow && counted) {
      if (wasReturn) this.lastThrow.returnOutcome = 'missed';
      else this.lastThrow.outcome = outcome;
    }
    this._emit('miss', now, { outcome, counted, returnMiss: wasReturn, report: this.lastThrow });
  }

  _pauseHeld(now) {
    if (this.phase !== 'held') return;
    this._enterPause('Hand tracking interrupted briefly. Keep your pinch in view.', now, 'tracking');
    this._pauseDeadline = now + CATCH_GAME_RULES.heldLossGraceMs;
  }

  _enterPause(reason, now, kind) {
    if (kind !== 'tracking') this._cancelRetrieval(now);
    this.phase = 'paused';
    this.pauseReason = reason;
    this._pauseKind = kind;
    this._pauseDeadline = null;
    this._clearReturnTarget();
    this._returnHistory = [];
    this._pendingReturnMiss = null;
    this.message = reason;
    if (kind === 'tracking') {
      // A render-time freshness timeout is not a camera-session boundary.
      // Keep the lifecycle cutoff and the source sequence; only a new fresh
      // packet can use it. Live hand authority stays expired throughout.
      this._hands = { left: emptyHand(), right: emptyHand() };
    } else {
      this._inputAfter = now;
      this._invalidateHands();
    }
    this._emit('pause', now, { outcome: kind, reason });
  }

  _toReady(now, message) {
    this._cancelRetrieval(now);
    this.phase = 'ready';
    this._phaseAt = now;
    this._inputAfter = now;
    this.ball = makeBall(READY_POINT);
    this.heldBy = null;
    this._heldSourceAt = null;
    this._heldLaneX = null;
    this._dropping = false;
    this._outboundMiss = null;
    this._carried = false;
    this._clearReturnTarget();
    this._returnArrivalAt = null;
    this._returnHistory = [];
    this._pendingReturnMiss = null;
    this._trail = [];
    this._lastTrailAt = now;
    this.pauseReason = null;
    this._pauseKind = null;
    this._pauseDeadline = null;
    this.partner.state = 'watching';
    this.message = message;
    this._invalidateHands();
  }

  _cancelRetrieval(now) {
    if (this._retrieval && this._retrieval.stage !== 'complete' && this.lastThrow?.retrieval) {
      Object.assign(this.lastThrow.retrieval, { status: 'cancelled', cancelledAt: now });
    }
    this._retrieval = null;
  }

  _addTrail(now) {
    if (now - this._lastTrailAt < 1000 / 30 - 1e-7) return;
    this._lastTrailAt = now;
    this._trail.push({ x: this.ball.x, y: this.ball.y, z: this.ball.z });
    if (this._trail.length > 80) this._trail.shift();
  }

  _emit(type, at, detail = {}) {
    this.onEvent({ type, at, phase: this.phase, ...copy(detail), stats: { ...this.stats } });
  }
}
