/** Optional, camera-derived personal references. No profile is required to play. */
export const CATCH_PROFILE_KEY = 'pinch.catch.profile.v1';
export const CATCH_PROFILE_LIMITS = Object.freeze({
  backpullMin: .04, backpullMax: .35, turnSpeedMin: 30, turnSpeedMax: 900,
});

const LABELS = ['gentle', 'normal', 'fast'];
const finite = Number.isFinite;
const copy = value => value == null ? value : structuredClone(value);
const inRange = (value, min, max) => finite(value) && value >= min && value <= max;
const emptySamples = () => ({ gentle: null, normal: null, fast: null });
const captureKey = sample => `${sample.hand}:${sample.onsetAt}:${sample.releasedAt}`;

function cleanSample(report) {
  if (!report || report.source !== 'camera') return { reason: 'camera-only', message: 'Use a completed camera throw.' };
  const { onsetAt, releasedAt, sourceTimestamp } = report;
  if (![onsetAt, releasedAt, sourceTimestamp].every(finite) || onsetAt < 0
    || releasedAt <= onsetAt || sourceTimestamp < onsetAt || sourceTimestamp > releasedAt
    || !['left', 'right'].includes(report.hand)) {
    return { reason: 'incomplete-capture', message: 'This throw has no complete camera capture.' };
  }
  if (!inRange(report.power, Number.EPSILON, 1) || report.cancelled
    || ['dropped', 'cancelled', 'cancel'].includes(report.outcome)) {
    return { reason: 'not-a-throw', message: 'Make a throw before saving a sample.' };
  }
  if (!inRange(report.rawLoad, CATCH_PROFILE_LIMITS.backpullMin, CATCH_PROFILE_LIMITS.backpullMax)) {
    return { reason: 'backpull-out-of-range', message: 'Use a comfortable, visible backpull and try again.' };
  }
  const turnAvailable = report.turnAvailable === true && finite(report.rawTurnSpeed);
  const sample = {
    source: 'camera', hand: report.hand,
    sourceSampleId: typeof report.sourceSampleId === 'string' && report.sourceSampleId.length <= 160
      ? report.sourceSampleId : captureKey(report),
    sourceTimestamp, onsetAt, releasedAt, power: report.power,
    rawLoad: report.rawLoad,
    rawTurnSpeed: turnAvailable ? report.rawTurnSpeed : null,
    turnAvailable,
    turnQualified: turnAvailable && inRange(report.rawTurnSpeed, CATCH_PROFILE_LIMITS.turnSpeedMin, CATCH_PROFILE_LIMITS.turnSpeedMax),
  };
  return { sample };
}

function qualifiedTurn(sample) {
  return sample?.turnAvailable === true
    && inRange(sample.rawTurnSpeed, CATCH_PROFILE_LIMITS.turnSpeedMin, CATCH_PROFILE_LIMITS.turnSpeedMax);
}

function identity(samples) {
  // Stable identity for these exact observed references, not a user identifier.
  const text = LABELS.map(label => `${label}:${captureKey(samples[label])}:${samples[label].rawLoad}:${samples[label].rawTurnSpeed}`).join('|');
  let value = 2166136261;
  for (let i = 0; i < text.length; i += 1) value = Math.imul(value ^ text.charCodeAt(i), 16777619);
  return `catch-profile-${(value >>> 0).toString(16).padStart(8, '0')}`;
}

function describe(samples) {
  const present = LABELS.map(label => samples[label]).filter(Boolean);
  const loadCount = present.length;
  const turnCount = present.filter(qualifiedTurn).length;
  const loadReady = loadCount === 3;
  const speeds = LABELS.map(label => samples[label]?.rawTurnSpeed);
  const turnReady = loadReady && turnCount === 3 && speeds[0] < speeds[1] && speeds[1] < speeds[2];
  let reason = 'collecting', message = `${loadCount} of 3 load samples saved. Defaults remain available.`;
  if (loadReady && turnReady) { reason = 'calibrated'; message = 'Personal load and turn references are ready.'; }
  else if (loadReady && turnCount === 3) { reason = 'turn-order'; message = 'Load is calibrated. Use more distinct Gentle, Normal and Fast turns.'; }
  else if (loadReady) { reason = 'load-calibrated'; message = 'Load is calibrated. Turn uses defaults until three visible turns are saved.'; }
  const sortedLoads = present.map(sample => sample.rawLoad).sort((a, b) => a - b);
  const profile = loadReady ? {
    schemaVersion: 1, id: identity(samples), backpullReference: sortedLoads[1],
    turnSpeedAnchors: turnReady ? Object.fromEntries(LABELS.map((label, index) => [label, speeds[index]])) : null,
    samples: copy(samples),
  } : null;
  return { samples: copy(samples), loadCount, turnCount, loadReady, turnReady, profile, reason, message };
}

/** Reject malformed persistence rather than promoting unverified numbers to a reference. */
export function validateCatchProfile(value) {
  if (!value || value.schemaVersion !== 1 || !value.samples || typeof value.id !== 'string') return null;
  const samples = emptySamples();
  for (const label of LABELS) {
    const parsed = cleanSample(value.samples[label]);
    if (!parsed.sample) return null;
    samples[label] = parsed.sample;
  }
  if (new Set(LABELS.map(label => captureKey(samples[label]))).size !== 3) return null;
  const expected = describe(samples).profile;
  if (value.id !== expected.id || value.backpullReference !== expected.backpullReference) return null;
  if (expected.turnSpeedAnchors === null) {
    if (value.turnSpeedAnchors !== null) return null;
  } else if (!value.turnSpeedAnchors || LABELS.some(label => value.turnSpeedAnchors[label] !== expected.turnSpeedAnchors[label])) return null;
  return expected;
}

export class CatchCalibration {
  constructor({ profile = null } = {}) {
    const valid = validateCatchProfile(profile);
    this.samples = valid ? copy(valid.samples) : emptySamples();
  }

  labelLastThrow(label, report) {
    if (!LABELS.includes(label)) return { ok: false, reason: 'unknown-label', message: 'Choose Gentle, Normal or Fast.', profile: this.snapshot().profile };
    const parsed = cleanSample(report);
    if (!parsed.sample) return { ok: false, ...parsed, profile: this.snapshot().profile };
    const duplicate = LABELS.find(key => this.samples[key] && captureKey(this.samples[key]) === captureKey(parsed.sample));
    if (duplicate) return { ok: false, reason: 'duplicate-capture', message: 'That throw is already saved. Make a new throw for another sample.', profile: this.snapshot().profile };
    this.samples[label] = parsed.sample;
    const snapshot = this.snapshot();
    const partialTurn = !qualifiedTurn(parsed.sample);
    return { ok: true, reason: partialTurn ? 'load-saved-turn-unavailable' : snapshot.reason,
      message: partialTurn ? 'Load sample saved. A visible turn is still needed for this label.' : snapshot.message,
      profile: snapshot.profile };
  }

  snapshot() { return describe(this.samples); }
  reset() { this.samples = emptySamples(); return this.snapshot(); }
}

export function loadCatchProfile(storage) {
  try {
    const value = storage?.getItem?.(CATCH_PROFILE_KEY);
    return typeof value === 'string' && value.length <= 16000 ? validateCatchProfile(JSON.parse(value)) : null;
  } catch { return null; }
}

export function saveCatchProfile(storage, profile) {
  const valid = validateCatchProfile(profile);
  if (!valid || typeof storage?.setItem !== 'function') return false;
  try { storage.setItem(CATCH_PROFILE_KEY, JSON.stringify(valid)); return true; }
  catch { return false; }
}

export function clearCatchProfile(storage) {
  try {
    if (typeof storage?.removeItem !== 'function') return false;
    storage.removeItem(CATCH_PROFILE_KEY); return true;
  } catch { return false; }
}
