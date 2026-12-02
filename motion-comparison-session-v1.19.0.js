/** Host-controlled comparison review. No sensors, persistence, recognition events or actions. */
import { validateMotionSample, MotionContractError } from './motion-contract-v1.19.0.js';
import { motionFingerprint } from './motion-recognition-v1.19.0.js';
import { compareMovements, comparisonFrameAt } from './motion-comparison-v1.19.0.js';
import { createComparisonBundle, validateComparisonBundle } from './motion-comparison-storage-v1.19.0.js';

const clone = value => structuredClone(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const fail = (message, code) => { throw new MotionContractError(message, code); };
const deepFreeze = value => { if (value && typeof value === 'object') { Object.values(value).forEach(deepFreeze); Object.freeze(value); } return value; };
const defaultClock = () => globalThis.performance?.now?.() ?? 0;
const evidence = sample => motionFingerprint({ topology: sample.topology, coordinates: sample.coordinates, image_aspect: sample.image_aspect, frames: sample.frames });

export class ComparisonSession {
  constructor({ clock = defaultClock, maxReviewGapMs = 600, allowSimulated = false } = {}) {
    if (typeof clock !== 'function' || !finite(maxReviewGapMs) || maxReviewGapMs < 50 || maxReviewGapMs > 600 || typeof allowSimulated !== 'boolean') fail('Invalid comparison review settings.', 'invalid-review-settings');
    this.clock = clock; this.maxReviewGapMs = maxReviewGapMs; this.allowSimulated = allowSimulated;
    this.generation = 0; this._reference = null; this._attempt = null; this._report = null; this._restoredReport = null;
    this.state = 'empty'; this.reviewPositionMs = 0; this.reviewLastNow = null; this.reviewComplete = false;
    this.accepted = false; this.saved = false; this.reason = null;
    this.attemptOrigin = null; this.loadedFrom = null;
  }
  get reference() { return this._reference ? clone(this._reference) : null; }
  get attempt() { return this._attempt ? clone(this._attempt) : null; }
  get report() { return this._report ? clone(this._report) : null; }
  get durationMs() { return this._attempt?.frames.at(-1).t_ms || 0; }
  get hasUnsavedAttempt() { return !!this._attempt && !this.saved; }
  snapshot() {
    return { generation: this.generation, state: this.state, source: this._reference?.source || null,
      referenceId: this._reference?.sample_id || null, attemptId: this._attempt?.sample_id || null,
      comparisonId: this._report?.comparison_id || null, positionMs: this.reviewPositionMs, durationMs: this.durationMs,
      reviewing: this.state === 'reviewing', reviewComplete: this.reviewComplete, accepted: this.accepted,
      saved: this.saved, hasUnsavedAttempt: this.hasUnsavedAttempt, reason: this.reason,
      attemptOrigin: this.attemptOrigin, loadedFrom: this.loadedFrom };
  }
  _source(sample) {
    if (sample.source !== (this.allowSimulated ? 'simulated' : 'camera')) fail('Use a separate practice session for simulated evidence.', 'source-isolation');
  }
  setReference(sample, { reviewed = false } = {}) {
    if (reviewed !== true) fail('Review and accept the reference before comparing.', 'reference-review-required');
    if (this.hasUnsavedAttempt) fail('Save or explicitly discard the current attempt before changing reference.', 'comparison-busy');
    const validated = validateMotionSample(sample); this._source(validated);
    this.discardAttempt(); this._reference = deepFreeze(validated); this.state = 'reference'; this.generation++;
    return this.snapshot();
  }
  setAttempt(sample, { origin = sample?.source === 'simulated' ? 'simulated' : 'imported' } = {}) {
    if (!this._reference) fail('Choose a reviewed reference first.', 'reference-required');
    if (this._attempt) fail('Discard the current attempt before recording another.', 'comparison-busy');
    const validated = validateMotionSample(sample); this._source(validated);
    if (!(validated.source === 'simulated' ? origin === 'simulated' : ['live-capture','imported'].includes(origin))) fail('Attempt acquisition provenance must match its source.', 'source-isolation');
    if (validated.sample_id === this._reference.sample_id || evidence(validated) === evidence(this._reference)) fail('The attempt must contain a different recording from the reference.', 'reference-reused');
    this._attempt = deepFreeze(validated); this._report = null; this._restoredReport = null;
    this.reviewPositionMs = 0; this.reviewLastNow = null; this.reviewComplete = false; this.accepted = false; this.saved = false;
    this.state = 'attempt'; this.reason = null; this.generation++;
    this.attemptOrigin = origin; this.loadedFrom = origin;
    return this.snapshot();
  }
  beginReview(now = this.clock()) {
    if (!this._attempt) fail('Record or import an attempt before review.', 'attempt-required');
    if (!finite(now) || now < 0) fail('Invalid review clock.', 'invalid-timing');
    // Every approval pass starts at the beginning. Scrubbing and restarting can
    // never splice fragments into a successful uninterrupted full review.
    this.reviewPositionMs = 0; this.reviewLastNow = now; this.reviewComplete = false;
    this.state = 'reviewing'; this.reason = null;
    return this._reviewResult();
  }
  _reviewResult() {
    return { ...this.snapshot(), complete: this.reviewComplete,
      frame: this._attempt ? comparisonFrameAt(this._attempt, this.reviewPositionMs) : null };
  }
  advanceReview(now = this.clock(), { rate = 1 } = {}) {
    if (![.25,.5,1,2].includes(rate)) fail('Choose a supported review speed.', 'invalid-review-speed');
    if (this.state !== 'reviewing') return this._reviewResult();
    if (!finite(now) || now < this.reviewLastNow) { this.pauseReview('review-clock-regressed'); return this._reviewResult(); }
    const elapsed = now - this.reviewLastNow;
    if (elapsed > this.maxReviewGapMs) { this.pauseReview('review-interrupted'); return this._reviewResult(); }
    this.reviewLastNow = now;
    this.reviewPositionMs = Math.min(this.durationMs, this.reviewPositionMs + elapsed * rate);
    if (this.reviewPositionMs >= this.durationMs) { this.reviewComplete = true; this.state = this.accepted ? (this._report ? 'compared' : 'accepted') : 'reviewed'; this.reviewLastNow = null; }
    return this._reviewResult();
  }
  pauseReview(reason = 'review-paused') {
    if (this.state === 'reviewing') {
      this.reviewLastNow = null; this.reviewComplete = false;
      this.state = this.accepted ? (this._report ? 'compared' : 'accepted') : 'attempt'; this.reason = String(reason).slice(0,160);
    }
    return this.snapshot();
  }
  seekReview(positionMs) {
    if (!this._attempt || !finite(positionMs) || positionMs < 0 || positionMs > this.durationMs) fail('Invalid review position.', 'invalid-timing');
    this.pauseReview('review-scrubbed'); this.reviewPositionMs = positionMs;
    if (!this.accepted) { this.reviewComplete = false; this.state = 'attempt'; this.reason = 'review-scrubbed'; }
    return this._reviewResult();
  }
  acceptAttempt() {
    if (!this._attempt || !this.reviewComplete || this.state === 'reviewing') fail('Replay the full attempt without an interruption before accepting it.', 'review-required');
    this.accepted = true; this._report = this._restoredReport; this._restoredReport = null;
    this.state = this._report ? 'compared' : 'accepted'; this.reason = null;
    return this.snapshot();
  }
  compare(options = {}) {
    if (!this.accepted || !this._reference || !this._attempt || this.state === 'reviewing') fail('Review and accept the attempt before comparing movements.', 'review-required');
    const report = compareMovements(this._reference, this._attempt, options);
    this._report = deepFreeze(report); this._restoredReport = null; this.saved = false; this.state = 'compared'; this.generation++;
    return clone(report);
  }
  bundle() {
    if (!this.accepted || !this._report) fail('Compare the accepted attempt before exporting or saving.', 'comparison-required');
    return createComparisonBundle({ reference: this._reference, attempt: this._attempt, report: this._report, attemptOrigin: this.attemptOrigin });
  }
  markSaved(comparisonId) {
    if (!this._report || comparisonId !== this._report.comparison_id) fail('The saved comparison no longer matches the current review.', 'stale-comparison');
    this.saved = true; return this.snapshot();
  }
  loadBundle(bundle, { reviewed = false, saved = false } = {}) {
    if (this.hasUnsavedAttempt) fail('Save or explicitly discard the current attempt before opening another comparison.', 'comparison-busy');
    if (typeof reviewed !== 'boolean' || typeof saved !== 'boolean' || saved && !reviewed) fail('Restored review state must be explicit.', 'review-required');
    const validated = validateComparisonBundle(bundle); this._source(validated.reference); this._source(validated.attempt);
    this.clear({ discard: true }); this._reference = deepFreeze(validated.reference); this._attempt = deepFreeze(validated.attempt);
    this._restoredReport = reviewed ? null : deepFreeze(validated.report); this._report = reviewed ? deepFreeze(validated.report) : null;
    this.accepted = reviewed; this.reviewComplete = reviewed; this.saved = saved;
    this.attemptOrigin = validated.attempt_origin; this.loadedFrom = saved ? 'saved-comparison' : 'imported';
    this.state = reviewed ? 'compared' : 'attempt'; this.generation++;
    return this.snapshot();
  }
  discardAttempt() {
    this._attempt = null; this._report = null; this._restoredReport = null; this.reviewPositionMs = 0;
    this.reviewLastNow = null; this.reviewComplete = false; this.accepted = false; this.saved = false; this.reason = null;
    this.attemptOrigin = null; this.loadedFrom = null;
    this.state = this._reference ? 'reference' : 'empty'; this.generation++; return this.snapshot();
  }
  clear({ discard = false } = {}) {
    if (this.hasUnsavedAttempt && discard !== true) fail('Explicitly discard the unsaved attempt before clearing the comparison.', 'comparison-busy');
    this.discardAttempt(); this._reference = null; this.state = 'empty'; this.generation++; return this.snapshot();
  }
}
