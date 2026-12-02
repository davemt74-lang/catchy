/** Contact and turn evidence for Catch. No image-z estimate is treated as world geometry. */
const finite = Number.isFinite;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const xyz = point => point && [point.x, point.y, point.z].every(finite);
const xy = point => point && finite(point.x) && finite(point.y);
const subtract = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
const length = a => Math.hypot(a.x, a.y, a.z);
const scale = (a, factor) => ({ x: a.x * factor, y: a.y * factor, z: a.z * factor });
const unit = a => length(a) > 1e-8 ? scale(a, 1 / length(a)) : null;
const distance = (a, b) => length(subtract(a, b));
const imageDistance = (a, b, aspect) => Math.hypot((a.x - b.x) * aspect, a.y - b.y);

export function catchWorldHand(raw) {
  return raw?.worldLandmarksSource === 'mediapipe-world'
    && raw?.worldLandmarksCoordinates === 'mirrored-camera'
    && Array.isArray(raw.worldLandmarks) && raw.worldLandmarks.length === 21
    ? raw.worldLandmarks : null;
}

export function catchContactMeasurement(raw, tip, aspect = 4 / 3) {
  const points = raw?.landmarks;
  if (!Array.isArray(points) || ![4, tip].every(i => xy(points[i])
    && points[i].x >= 0 && points[i].x <= 1 && points[i].y >= 0 && points[i].y <= 1)) return null;
  const midpoint = { x: (points[4].x + points[tip].x) / 2, y: (points[4].y + points[tip].y) / 2 };
  const gap = imageDistance(points[4], points[tip], aspect);
  const palm = [0, 5, 9, 17].every(i => xy(points[i]))
    ? (imageDistance(points[0], points[9], aspect) + imageDistance(points[5], points[17], aspect)) / 2 : null;
  const world = catchWorldHand(raw);
  const worldPalm = world && [0, 4, 5, 9, 17, tip].every(i => xyz(world[i]))
    ? (distance(world[0], world[9]) + distance(world[5], world[17])) / 2 : null;
  const worldRatio = worldPalm > .001 && worldPalm < .5 ? distance(world[4], world[tip]) / worldPalm : null;
  const imageRatio = palm > .005 ? gap / palm : tip === 8 && finite(raw.ratio) ? raw.ratio : null;
  const ratio = finite(worldRatio) ? worldRatio : imageRatio;
  return finite(ratio) ? { ratio, imageRatio, worldRatio, gap, palm, midpoint,
    source: finite(worldRatio) ? 'world' : 'image' } : null;
}

/** Independent contact hysteresis. A missing pair is unknown, never open. */
export class CatchContactPair {
  constructor({ closeRatio = .28, releaseRatio = .43, stabilityMs = 80 } = {}) {
    this.options = { closeRatio, releaseRatio, stabilityMs }; this.reset();
  }
  reset() { this.closed = null; this.candidate = null; this.reference = null; this.lastAt = null; this.suspended = false; }
  unknown(reason = 'missing-contact') {
    this.candidate = null; this.suspended = true;
    return { known: false, closed: null, evidence: 'unknown', measurement: null, reason };
  }
  update(measurement, at) {
    if (!finite(at) || this.lastAt !== null && at <= this.lastAt) return { known: false, closed: null, evidence: 'unknown', measurement: null };
    this.lastAt = at;
    if (!measurement) return this.unknown();
    let imageRatio = measurement.imageRatio ?? measurement.ratio;
    if (this.closed === true && this.reference) {
      // A turning palm can shrink its projected denominator without separating
      // the fingertips. Require actual separation relative to the held grip.
      const referenceRatio = measurement.gap / this.reference.palm;
      const separated = measurement.gap - this.reference.gap >= Math.max(.003, this.reference.palm * .12);
      if (imageRatio >= this.options.releaseRatio && (!separated || referenceRatio < this.options.releaseRatio)) {
        imageRatio = Math.min(referenceRatio, this.options.releaseRatio - .001);
      }
    }
    const worldRatio = measurement.worldRatio;
    if (finite(worldRatio) && ((worldRatio >= this.options.releaseRatio && !(imageRatio >= this.options.releaseRatio))
      || (worldRatio <= this.options.closeRatio && imageRatio >= this.options.releaseRatio))) {
      // A finite 3D fingertip glitch must not override visibly maintained
      // contact, and visible separation must not override contradictory 3D.
      // Neither channel is promoted to release authority while they disagree.
      return this.unknown('contradictory-contact');
    }
    const ratio = finite(worldRatio) ? worldRatio : imageRatio;
    const evidence = ratio <= this.options.closeRatio ? 'closed' : ratio >= this.options.releaseRatio ? 'open' : 'between';
    const target = evidence === 'closed' ? true : evidence === 'open' ? false : this.suspended ? null : this.closed;
    const previous = this.closed;
    if (target === null || target === this.closed && !this.suspended) this.candidate = null;
    else if (this.candidate?.target !== target) this.candidate = { target, at, samples: 1, point: { ...measurement.midpoint } };
    else this.candidate.samples += 1;
    let changed = false, onsetAt = null;
    if (this.candidate && this.candidate.samples >= 2 && at - this.candidate.at >= this.options.stabilityMs) {
      onsetAt = this.candidate.at; this.closed = this.candidate.target; changed = this.closed !== previous;
      this.suspended = false;
      this.reference = this.closed && measurement.palm > .005 ? { palm: measurement.palm, gap: measurement.gap } : null;
      this.candidate = null;
    }
    return { known: this.closed !== null && !this.suspended, closed: this.suspended ? null : this.closed, evidence, ratio, measurement,
      changed, previous, onsetAt, candidateAt: this.candidate?.at ?? null };
  }
}

export function catchPalmCenter(raw, aspect = 4 / 3) {
  const points = [0, 5, 9, 17].map(i => raw?.landmarks?.[i]);
  if (!points.every(xy)) return null;
  return { x: points.reduce((v, p) => v + p.x * aspect, 0) / 4,
    y: -points.reduce((v, p) => v + p.y, 0) / 4 };
}

/** Anatomical palm normal in mirrored camera axes; y increases downward. */
export function catchPalmBasis(raw) {
  const world = catchWorldHand(raw);
  if (!world || ![0, 5, 9, 17].every(i => xyz(world[i]))) return null;
  const along = subtract(world[9], world[0]), across = subtract(world[17], world[5]);
  const longSize = length(along), wideSize = length(across);
  if (longSize < .005 || wideSize < .005 || longSize > .25 || wideSize > .25) return null;
  const axis = unit(along), acrossUnit = unit(across);
  const orthogonality = length(cross(axis, acrossUnit));
  if (orthogonality < .5 || wideSize / longSize < .25 || wideSize / longSize > 3) return null;
  // x was mirrored by the tracker. Cross products reverse under reflection;
  // restore the anatomical normal before asking whether the palm faces up/down.
  const normal = scale(unit(cross(acrossUnit, axis)), -1);
  return { axis, normal, palmSize: (longSize + wideSize) / 2, shape: wideSize / longSize };
}

function transported(normal, from, to) {
  const rotation = cross(from, to), sine = length(rotation), cosine = clamp(dot(from, to), -1, 1);
  if (cosine < -.5) return null;
  if (sine < 1e-6) return normal;
  const axis = scale(rotation, 1 / sine), around = cross(axis, normal);
  return { x: normal.x * cosine + around.x * sine + axis.x * dot(axis, normal) * (1 - cosine),
    y: normal.y * cosine + around.y * sine + axis.y * dot(axis, normal) * (1 - cosine),
    z: normal.z * cosine + around.z * sine + axis.z * dot(axis, normal) * (1 - cosine) };
}

/** Signed twist around the hand axis after removing its observed 3D swing. */
export function catchPalmTwist(previous, current) {
  if (!previous || !current || Math.max(previous.palmSize / current.palmSize, current.palmSize / previous.palmSize) > 1.35
    || Math.max(previous.shape / current.shape, current.shape / previous.shape) > 1.5) return null;
  const normal = transported(previous.normal, previous.axis, current.axis);
  return normal ? Math.atan2(dot(current.axis, cross(normal, current.normal)), dot(normal, current.normal)) * 180 / Math.PI : null;
}

export class CatchPalmTurn {
  constructor() { this.reset(); }
  reset() { this.last = null; this.start = null; this.samples = []; this.available = false; this.event = null; }
  update(raw, at) {
    if (!finite(at) || at < 0 || this.last && at <= this.last.at) return this.snapshot();
    const basis = catchPalmBasis(raw); this.available = !!basis;
    if (!basis) { this.last = null; this.start = null; this.samples = []; this.event = null; return this.snapshot(); }
    const previous = this.last; this.last = { ...basis, at };
    if (!previous || at <= previous.at || at - previous.at > 500) {
      this.start = basis.normal.y <= -.25 ? { at, angle: 0 } : null; this.samples = []; this.event = null; return this.snapshot();
    }
    const step = catchPalmTwist(previous, basis), dt = (at - previous.at) / 1000;
    if (!finite(step) || Math.abs(step) > 150 || Math.abs(step) / dt > 1000) {
      this.start = null; this.samples = []; this.event = null; return this.snapshot();
    }
    if (!this.start && previous.normal.y <= -.25) this.start = { at: previous.at, angle: 0 };
    if (this.start) {
      if (Math.abs(this.start.angle) < 3) {
        // Accumulate small coherent camera steps: a gentle 30°/s turn is less
        // than 1° per 30 fps capture. Only near-idle motion or an early reversal
        // resets the warmup, so held-up time and alternating jitter cannot
        // dilute the later turn's measured speed.
        const idle = Math.abs(step) / dt < 8;
        if (idle || this.start.angle * step < 0) {
          this.start.at = idle ? at : previous.at;
          this.start.angle = 0; this.samples = [];
          if (idle) return this.snapshot();
        }
      }
      this.start.angle += step;
      this.samples.push({ at, step, duration: dt });
      this.samples = this.samples.filter(sample => at - sample.at <= 600);
      const duration = this.samples.reduce((sum, sample) => sum + sample.duration, 0);
      const net = this.samples.reduce((sum, sample) => sum + sample.step, 0);
      const path = this.samples.reduce((sum, sample) => sum + Math.abs(sample.step), 0);
      if (basis.normal.y >= .25 && Math.abs(this.start.angle) >= 45 && at - this.start.at >= 50
        && at - this.start.at <= 4000
        && path > 0 && Math.abs(net) / path >= .8 && duration > 0) {
        this.event = { at, speed: Math.abs(net) / duration, angle: Math.abs(this.start.angle), startedAt: this.start.at };
        this.start = null; this.samples = [];
      } else if (at - this.start.at > 4000) { this.start = null; this.samples = []; }
    }
    return this.snapshot();
  }
  snapshot() { return { available: this.available, event: this.event ? { ...this.event } : null }; }
}
