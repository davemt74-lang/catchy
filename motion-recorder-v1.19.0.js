import { MOTION_CONTRACT_VERSION, MOTION_LIMITS, MotionContractError, motionId, validMotionId,
  validateMotionLabel, validateExtractor, validateLandmarks, validateMotionSample } from './motion-contract-v1.19.0.js';

const clone = value => structuredClone(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const reference = value => typeof value === 'string' && /^[a-zA-Z0-9_.:+/-]{1,128}$/.test(value);
const defaultClock = () => globalThis.performance?.now?.() ?? Date.now();
const sameExtractor = (a,b) => ['name','version','model','adapter'].every(key => a?.[key] === b?.[key])
  && (!a?.hands && !b?.hands || !!a?.hands && !!b?.hands && ['name','version','model','adapter'].every(key => a.hands[key] === b.hands[key]));
export const REQUIRED_BODY_JOINTS = Object.freeze([11,12,13,14,15,16,23,24,25,26,27,28]);

/** An explicit recording transaction. This class never persists or owns a camera. */
export class MotionRecorder {
  constructor({ clock = defaultClock, allowSimulated = false, minVisibility = .55, requiredJoints = REQUIRED_BODY_JOINTS } = {}) {
    this.clock = clock; this.allowSimulated = allowSimulated; this.minVisibility = minVisibility;
    this.requiredJoints = [...requiredJoints]; this.state = 'idle'; this.reason = null;
    this.frames = []; this.header = null; this.sessionId = null;
    this.startedAt = null; this.firstCaptureAt = null; this.lastCaptureAt = null; this.lastObservedAt = null; this._packet = null;
  }
  get durationMs() { return this.frames.at(-1)?.t_ms || 0; }
  snapshot() { return { state: this.state, reason: this.reason, durationMs: this.durationMs,
    frameCount: this.frames.length, sampleId: this.header?.sample_id || null,
    source: this.header?.source || null, label: this.header?.label || null }; }
  begin({ label, consent, source = 'camera', sessionId, participantRef, imageAspect,
    displayMirrored = true, extractor, capturedAt = new Date().toISOString(), sampleId = motionId(), now = this.clock() } = {}) {
    if (this.state === 'recording' || this.state === 'review') throw new MotionContractError('Finish or discard the current sample before recording another.', 'capture-busy');
    if (consent !== true) throw new MotionContractError('Tick the recording consent control before Record.', 'consent-required');
    validateMotionLabel(label); validateExtractor(extractor);
    if (!validMotionId(sampleId) || !reference(sessionId) || !reference(participantRef)) throw new MotionContractError('A sample, capture session and temporary participant reference are required.');
    if (source !== 'camera' && !(this.allowSimulated && source === 'simulated')) throw new MotionContractError('Simulated input is restricted to an explicitly enabled practice recorder.', 'invalid-source');
    if (!finite(imageAspect) || imageAspect < .25 || imageAspect > 4 || typeof displayMirrored !== 'boolean' || !finite(now) || now < 0) throw new MotionContractError('Invalid camera geometry or start time.');
    if (typeof capturedAt !== 'string' || !Number.isFinite(Date.parse(capturedAt))) throw new MotionContractError('A capture wall-clock timestamp is required.');
    this.header = { contract: MOTION_CONTRACT_VERSION, sample_id: sampleId, label, source, topology: 'pose33',
      coordinates: 'camera_image_normalized', image_aspect: imageAspect, display_mirrored: displayMirrored,
      extractor: clone(extractor), participant_ref: participantRef, captured_at: capturedAt, consent: true };
    this.frames = []; this._packet = null; this.reason = null; this.sessionId = sessionId;
    this.state = 'recording'; this.startedAt = now; this.firstCaptureAt = this.lastCaptureAt = this.lastObservedAt = null;
    return this.snapshot();
  }
  interrupt(reason = 'interrupted') {
    if (this.state !== 'recording') return this.snapshot();
    this.state = 'invalid'; this.reason = reason; this.frames = []; this._packet = null;
    this.firstCaptureAt = this.lastCaptureAt = null;
    return this.snapshot();
  }
  discard() {
    this.state = 'idle'; this.reason = null; this.frames = []; this.header = null; this._packet = null;
    this.firstCaptureAt = this.lastCaptureAt = this.lastObservedAt = this.startedAt = null; this.sessionId = null;
    return this.snapshot();
  }
  _quality(body) {
    if (!body || !finite(body.timestamp_ms) || !Array.isArray(body.landmarks) || body.landmarks.length !== 33) return false;
    return this.requiredJoints.every(index => {
      const point = body.landmarks[index];
      return point && finite(point.x) && finite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
        && point.visibility >= this.minVisibility && point.presence >= this.minVisibility;
    });
  }
  observe(frame) {
    if (this.state !== 'recording') return this.snapshot();
    if (!frame || frame.schema !== 'pinch.motion.capture-frame.v1' || !finite(frame.timestamp_ms)) return this.interrupt('invalid-frame');
    const now = frame.timestamp_ms;
    if (frame.source !== this.header.source || frame.session_id !== this.sessionId) return this.interrupt('capture-session-changed');
    if (frame.participant_count > 1 || frame.ownership === 'ambiguous') return this.interrupt('participant-ambiguous');
    if (frame.participant_ref !== this.header.participant_ref) return this.interrupt('participant-changed');
    if (frame.image_aspect !== this.header.image_aspect || frame.display_mirrored !== this.header.display_mirrored) return this.interrupt('camera-geometry-changed');
    if (!sameExtractor(frame.extractor,this.header.extractor)) return this.interrupt('extractor-changed');
    if (now < this.startedAt || this.lastObservedAt !== null && now < this.lastObservedAt) return this.interrupt('clock-regressed');
    this.lastObservedAt = now;
    if (now - (this.lastCaptureAt ?? this.startedAt) > MOTION_LIMITS.maxGapMs) return this.interrupt('tracking-gap');
    const body = frame.body;
    if (frame.participant_count !== 1 || !this._quality(body)) return this.tick(now);
    if (body.timestamp_ms < this.startedAt || body.timestamp_ms > now || now - body.timestamp_ms > MOTION_LIMITS.maxGapMs) return this.snapshot();
    // Re-emitting one detector result must not conceal a real capture gap.
    if (this.lastCaptureAt !== null && body.timestamp_ms < this.lastCaptureAt) return this.interrupt('clock-regressed');
    if (this.lastCaptureAt !== null && body.timestamp_ms === this.lastCaptureAt) return this.snapshot();
    if (this.lastCaptureAt !== null && body.timestamp_ms - this.lastCaptureAt > MOTION_LIMITS.maxGapMs) return this.interrupt('tracking-gap');
    const origin = this.firstCaptureAt ?? body.timestamp_ms;
    const time = body.timestamp_ms - origin;
    if (time > MOTION_LIMITS.maxDurationMs) { this._autoFinish(now); return this.snapshot(); }
    try {
      validateLandmarks(body.landmarks,33);
      const hands = { left: null, right: null };
      for (const side of ['left','right']) {
        const hand = frame.hands?.[side];
        if (!hand || !finite(hand.timestamp_ms) || hand.timestamp_ms > now
          || Math.abs(body.timestamp_ms - hand.timestamp_ms) > MOTION_LIMITS.maxGapMs) continue;
        validateLandmarks(hand.landmarks,21,{hand:true});
        if (!finite(hand.confidence) || hand.confidence < 0 || hand.confidence > 1) continue;
        hands[side] = { t_ms: hand.timestamp_ms - origin, landmarks: clone(hand.landmarks), confidence: hand.confidence };
      }
      if (this.firstCaptureAt === null) this.header.captured_at = new Date(Date.parse(this.header.captured_at) + origin - this.startedAt).toISOString();
      this.frames.push({ t_ms: time, body: { t_ms: time, landmarks: clone(body.landmarks) }, hands });
      this.firstCaptureAt = origin; this.lastCaptureAt = body.timestamp_ms;
      if (time >= MOTION_LIMITS.maxDurationMs || now - this.startedAt >= MOTION_LIMITS.maxDurationMs || this.frames.length >= MOTION_LIMITS.maxFrames) this._autoFinish(now);
    } catch { return this.interrupt('invalid-landmarks'); }
    return this.snapshot();
  }
  tick(now = this.clock()) {
    if (this.state !== 'recording') return this.snapshot();
    if (!finite(now) || now < this.startedAt) return this.interrupt('clock-regressed');
    if (now - (this.lastCaptureAt ?? this.startedAt) > MOTION_LIMITS.maxGapMs) return this.interrupt('tracking-gap');
    if (now - this.startedAt >= MOTION_LIMITS.maxDurationMs) this._autoFinish(now);
    return this.snapshot();
  }
  _autoFinish(now) { try { this.finish(now); } catch { /* finish marks an invalid transaction. */ } }
  finish(now = this.clock()) {
    if (this.state === 'review') return this.packet();
    if (this.state !== 'recording') throw new MotionContractError('There is no complete recording to review.', 'not-recording');
    if (!finite(now) || now < this.startedAt || this.lastCaptureAt !== null && now < this.lastCaptureAt) {
      this.interrupt('clock-regressed'); throw new MotionContractError('The capture clock changed.', 'invalid-timing');
    }
    if (now - (this.lastCaptureAt ?? this.startedAt) > MOTION_LIMITS.maxGapMs) {
      this.interrupt('tracking-gap'); throw new MotionContractError('Tracking was interrupted; record a fresh example.', 'tracking-gap');
    }
    try {
      this._packet = validateMotionSample({ ...this.header, frames: this.frames });
      this.state = 'review'; this.reason = null; return this.packet();
    } catch (error) { this.interrupt(error.code || 'invalid-recording'); throw error; }
  }
  packet() {
    if (this.state !== 'review' || !this._packet) throw new MotionContractError('Record and stop a valid example before review.', 'not-reviewable');
    return clone(this._packet);
  }
}

/** Replay owns a separate clock and always carries replay provenance. */
export class MotionReplay {
  constructor({ onFrame = () => {}, onEnd = () => {} } = {}) { this.onFrame = onFrame; this.onEnd = onEnd; this.active = false; this.sample = null; this.index = 0; this.startTime = null; }
  start(sample, now = defaultClock()) { this.sample = validateMotionSample(sample); this.index = 0; this.startTime = now; this.active = true; return this.tick(now); }
  tick(now = defaultClock()) {
    if (!this.active || !finite(now) || now < this.startTime) return null;
    const elapsed = now - this.startTime; let current = null;
    while (this.index < this.sample.frames.length && this.sample.frames[this.index].t_ms <= elapsed) {
      current = { source: 'replay', sample_id: this.sample.sample_id, participant_ref: `replay-${this.sample.sample_id}`, frame: clone(this.sample.frames[this.index++]), image_aspect: this.sample.image_aspect };
      this.onFrame(current);
    }
    if (this.index >= this.sample.frames.length) { this.active = false; this.onEnd(); }
    return current;
  }
  stop() { this.active = false; this.sample = null; this.index = 0; this.startTime = null; }
}
