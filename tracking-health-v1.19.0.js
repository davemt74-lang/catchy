/** Read-only tracking diagnostics. This module never supplies gesture input. */
const finite = value => typeof value === 'number' && Number.isFinite(value);
const numeric = value => finite(value) && value >= 0 ? value : null;
const rounded = value => numeric(value) === null ? null : Math.round(value * 10) / 10;
const age = (now, timestamp) => finite(now) && finite(timestamp) && timestamp <= now ? now - timestamp : null;
const text = value => typeof value === 'string' ? value.slice(0, 400) : '';
const SIDES = ['left', 'right'];
const SETTINGS = ['pinchSensitivity', 'stickiness', 'breakawayPx', 'spreadRatio', 'smoothingMs', 'swipeActionEnergy', 'swipeGraceMs', 'reachMargin'];

/** Counts distinct observations, not render callbacks. History is bounded. */
export class FreshObservationRate {
  constructor({ windowMs = 2000, staleMs = 1000 } = {}) {
    this.windowMs = windowMs; this.staleMs = staleMs; this.reset();
  }
  reset() { this.times = []; this.lastTimestamp = null; this.lastKey = null; this.count = 0; }
  observe(timestamp, key = timestamp) {
    if (!finite(timestamp) || timestamp < 0 || this.lastTimestamp !== null && timestamp <= this.lastTimestamp || key === this.lastKey) return false;
    this.lastTimestamp = timestamp; this.lastKey = key; this.count += 1;
    this.times.push(timestamp);
    while (this.times.length > 256 || this.times[0] < timestamp - this.windowMs) this.times.shift();
    return true;
  }
  snapshot(now) {
    const latestAgeMs = age(now, this.lastTimestamp);
    if (latestAgeMs === null) return { rate: null, ageMs: null, count: this.count };
    if (latestAgeMs >= this.staleMs) return { rate: 0, ageMs: rounded(latestAgeMs), count: this.count };
    const current = this.times.filter(at => at >= now - this.windowMs);
    const duration = current.length > 1 ? Math.max(now, current.at(-1)) - current[0] : 0;
    return { rate: duration > 0 ? rounded((current.length - 1) * 1000 / duration) : null, ageMs: rounded(latestAgeMs), count: this.count };
  }
}

function pathLabel(mode, delegate, running) {
  if (!running) return 'Inactive';
  return `${mode === 'worker' ? 'Worker' : mode === 'main' ? 'Page' : 'Starting'}${delegate ? ` · ${text(delegate)}` : ''}`;
}

/** All framing feedback is an estimate from currently observed landmarks. */
function handCondition(hand, { live, paused, loading, stale, simulated, blocked, swipe }) {
  if (paused) return 'Paused';
  if (loading) return 'Starting camera';
  if (!live) return 'Camera off';
  if (simulated) return hand ? 'Simulated hand' : 'No simulated hand';
  if (blocked) return 'Controls paused';
  if (stale) return 'Tracking interrupted';
  if (!hand) return swipe?.active && swipe?.paused ? 'Recovering swipe' : 'Not in view';
  const points = Array.isArray(hand.landmarks) ? hand.landmarks.filter(p => finite(p?.x) && finite(p?.y)) : [];
  if (points.length >= 21) {
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const left = Math.min(...xs), right = Math.max(...xs), top = Math.min(...ys), bottom = Math.max(...ys);
    if (left < .025 || top < .025 || right > .975 || bottom > .975) return 'Near camera edge';
    if (Math.max(right - left, bottom - top) < .12) return 'Small in camera';
  }
  return 'Tracked';
}

/** Pure snapshot projection plus deduplicated body-result history. */
export class TrackingHealth {
  constructor({ version = 'unknown' } = {}) {
    this.version = version; this.bodyRate = new FreshObservationRate();
    this.bodySession = null; this.bodyActive = false; this.lastError = null;
  }
  status(status = {}, now = 0) {
    if (status.state === 'error') this.lastError = { message: text(status.message), at: numeric(now), recovered: false };
    if (status.state === 'ready' && this.lastError) this.lastError.recovered = true;
  }
  snapshot(input = {}, now = 0) {
    const mode = ['camera', 'demo', 'mouse'].includes(input.mode) ? input.mode : 'idle';
    const paused = input.paused === true, loading = input.loading === true;
    const simulated = mode === 'demo';
    const live = ['camera', 'demo'].includes(mode);
    const d = input.tracking || {}, body = input.body || {};
    const cameraLive = mode === 'camera' && !paused && !loading && d.running === true;
    const bodyActive = cameraLive && body.enabled === true && body.running === true && body.paused !== true;
    const bodySession = `${body.sessionId || ''}:${body.epoch ?? ''}`;
    if (!bodyActive || !this.bodyActive || bodySession !== this.bodySession) this.bodyRate.reset();
    this.bodySession = bodySession; this.bodyActive = bodyActive;
    const meta = body.meta || {};
    const bodyAge = age(now, meta.timestamp);
    if (bodyActive && meta.stale !== true && bodyAge !== null && bodyAge <= 700) {
      this.bodyRate.observe(meta.timestamp, `${meta.sessionId || body.sessionId || ''}:${meta.frameId ?? meta.timestamp}`);
    }
    // The detector collects every result. UI polling must not set its cadence.
    const bodyRate = body.tracking ? {
      rate: numeric(body.tracking.rate), count: numeric(body.tracking.resultCount) ?? 0,
    } : this.bodyRate.snapshot(now);
    const handAge = numeric(d.resultAgeMs);
    const stale = cameraLive && (handAge === null || handAge > 500 || d.stale === true);
    const state = paused ? 'Paused' : loading ? 'Starting camera' : simulated ? 'Practice · simulated'
      : cameraLive ? stale ? 'Waiting for fresh hands' : 'Live camera' : 'Camera off';
    const handDetails = Object.fromEntries(SIDES.map(side => {
      const hand = input.hands?.[side], swipe = input.swipes?.[side] || {}, feedback = input.feedback?.[side] || {};
      const condition = handCondition(hand, { live: cameraLive || simulated, paused, loading, stale, simulated, blocked: body.blocked, swipe });
      const active = (cameraLive || simulated) && !paused && !loading && !stale;
      return [side, {
        condition,
        gesture: !active ? state : text(feedback.status) || (hand ? 'Ready' : 'Show this hand'),
        reason: !active ? paused ? 'Return to the canvas to resume.' : stale ? 'No fresh observation. Unseen movement adds no energy.' : ''
          : text(feedback.hint),
        reasonCode: active ? text(swipe.reason) || null : null,
        energyPercent: active ? rounded(numeric(feedback.percent)) : null,
        targetPercent: numeric(input.calibration?.swipeActionEnergy),
        classificationScore: cameraLive && !stale && hand ? rounded(numeric(hand.confidence)) : null,
      }];
    }));
    const settings = Object.fromEntries(SETTINGS.filter(k => finite(input.calibration?.[k])).map(k => [k, input.calibration[k]]));
    const perf = input.performance || {}, cache = perf.targets || {};
    return {
      schema: 'pinch.tracking-diagnostics.v1', version: this.version, state, mode,
      simulated, paused, sampledAtMs: rounded(now),
      camera: {
        rate: cameraLive ? rounded(d.cameraRate) : null,
        ageMs: cameraLive ? rounded(d.cameraAgeMs) : null,
        rateSource: text(d.cameraRateSource) || 'observed-video-time',
        frameCount: numeric(d.cameraFrameCount) ?? 0,
        width: numeric(input.width), height: numeric(input.height),
      },
      handUpdates: {
        rate: cameraLive ? rounded(d.handRate) : null,
        observationAgeMs: cameraLive ? rounded(d.resultAgeMs) : null,
        processingMs: cameraLive ? rounded(d.inferenceMs) : null,
        submissionToResultMs: cameraLive ? rounded(d.captureToResultMs) : null,
        count: numeric(d.resultCount) ?? 0,
        pendingAgeMs: cameraLive ? rounded(d.pendingAgeMs) : null,
        stale,
      },
      bodyUpdates: {
        enabled: body.enabled === true,
        state: !body.enabled ? 'Off' : paused ? 'Paused' : simulated ? 'Simulated' : text(body.status?.state) || 'Waiting for camera',
        rate: bodyActive ? bodyRate.rate : null,
        observationAgeMs: bodyActive ? rounded(body.tracking ? body.tracking.observationAgeMs : bodyAge) : null,
        processingMs: bodyActive ? rounded(body.tracking ? body.tracking.inferenceMs : meta.inferenceMs) : null,
        count: bodyRate.count,
        blocked: body.blocked === true,
        visibleBodies: bodyActive && bodyAge !== null && bodyAge <= 500 ? numeric(body.visibleBodyCount) : null,
      },
      processing: {
        hands: pathLabel(d.mode, d.delegate, d.running),
        body: pathLabel(body.mode, body.delegate, body.running),
        backend: text(d.backend) || null,
        runtimeVersion: text(d.runtimeVersion) || null,
        modelAsset: text(d.modelAsset) || null,
        modelVersion: text(d.modelVersion) || null,
        bodyModel: 'mediapipe-pose-lite-float16-v1',
        generation: numeric(d.generation), epoch: numeric(d.epoch),
        pointerFilter: d.smoothing?.mode === 'off' ? 'Off' : 'Adaptive (One Euro)',
        idleSmoothingMs: numeric(d.smoothing?.idleMs ?? input.calibration?.smoothingMs),
      },
      hands: handDetails,
      ui: {
        handUpdates: numeric(perf.handUpdates), artworkDraws: numeric(perf.artworkDraws),
        meanHandUpdateMs: rounded(perf.meanHandUpdateMs), maxHandUpdateMs: rounded(perf.maxHandUpdateMs),
        targetReads: numeric(cache.reads), targetRebuilds: numeric(cache.rebuilds),
        targetCacheHits: numeric(cache.cacheHits), targetInvalidation: text(cache.lastReason) || null,
      },
      settings: { calibration: settings, lowLightAssist: input.lowLightAssist === true },
      lastError: this.lastError ? { ...this.lastError } : null,
      notes: [
        'Camera rate counts new video times observed by the page; it may undercount frames when the page is busy.',
        'Observation age starts when a frame is submitted for tracking. Processing and submission-to-result times exclude camera exposure and display latency.',
        'Handedness classification scores are not finger-landmark accuracy. Framing messages are estimates.',
        'Practice data is simulated. Diagnostics do not change gesture rules or training samples.',
      ],
    };
  }
}

const display = (value, suffix = '') => numeric(value) === null ? '—' : `${rounded(value)}${suffix}`;
export function diagnosticReport(snapshot, createdAt = new Date().toISOString()) {
  const s = snapshot;
  const lines = [
    `Pinch tracking diagnostic report · v${s.version}`, `Created: ${createdAt}`, `State: ${s.state}`,
    '', 'Observed updates',
    `Camera: ${display(s.camera.rate, '/s')} · age ${display(s.camera.ageMs, ' ms')} · ${display(s.camera.width)} × ${display(s.camera.height)}`,
    `Hands: ${display(s.handUpdates.rate, '/s')} · observation age ${display(s.handUpdates.observationAgeMs, ' ms')}`,
    `Hand processing: ${display(s.handUpdates.processingMs, ' ms')} · submission to result ${display(s.handUpdates.submissionToResultMs, ' ms')}`,
    `Body: ${s.bodyUpdates.state} · ${display(s.bodyUpdates.rate, '/s')} · observation age ${display(s.bodyUpdates.observationAgeMs, ' ms')}`,
    '', 'Processing',
    `Hands: ${s.processing.hands} · ${s.processing.backend || '—'}`,
    `Runtime: ${s.processing.runtimeVersion || '—'} · model ${s.processing.modelAsset || '—'} (${s.processing.modelVersion || '—'})`,
    `Body: ${s.processing.body} · ${s.processing.bodyModel}`,
    `Pointer filter: ${s.processing.pointerFilter} · idle strength ${display(s.processing.idleSmoothingMs, ' ms')}`,
  ];
  for (const side of SIDES) {
    const h = s.hands[side];
    lines.push('', `${side === 'left' ? 'Left' : 'Right'} hand: ${h.condition}`, `Gesture: ${h.gesture}`,
      `Energy: ${display(h.energyPercent, '%')} / target ${display(h.targetPercent, '%')}`,
      `Reason: ${h.reasonCode || '—'} · ${h.reason || '—'}`);
  }
  lines.push('', 'UI work',
    `UI hand-processing calls: ${display(s.ui.handUpdates)} · artwork draws: ${display(s.ui.artworkDraws)}`,
    `Mean / max hand-update work: ${display(s.ui.meanHandUpdateMs, ' ms')} / ${display(s.ui.maxHandUpdateMs, ' ms')}`,
    `Target reads / rebuilds / cache hits: ${display(s.ui.targetReads)} / ${display(s.ui.targetRebuilds)} / ${display(s.ui.targetCacheHits)}`,
    '', 'Calibration', JSON.stringify(s.settings, null, 2));
  if (s.lastError) lines.push('', `Latest hand-tracker failure: ${s.lastError.message}`, `Recovered: ${s.lastError.recovered ? 'yes' : 'not yet observed'}`);
  lines.push('', 'Measurement limits', ...s.notes.map(note => `• ${note}`));
  return lines.join('\n');
}

/** Updates text only when it changes; diagnostics are deliberately rate-limited. */
export class TrackingHealthView {
  constructor({ root, read, clipboard = globalThis.navigator?.clipboard, download } = {}) {
    this.root = root; this.read = read; this.clipboard = clipboard; this.download = download;
    this.lastPaint = -Infinity; this.busy = false;
    this.nodes = new Map();
    if (!root) return;
    for (const node of root.querySelectorAll('[data-health]')) this.nodes.set(node.dataset.health, node);
    root.querySelector('[data-health-copy]')?.addEventListener('click', () => this.copy());
    root.querySelector('[data-health-download]')?.addEventListener('click', () => this.save());
  }
  set(key, value) { const node = this.nodes.get(key); if (node && node.textContent !== value) node.textContent = value; }
  render(snapshot, now = 0, { force = false } = {}) {
    if (!this.root || !force && now - this.lastPaint < 250) return false;
    this.lastPaint = now;
    const s = snapshot;
    this.set('state', s.state);
    this.set('camera-rate', display(s.camera.rate, '/s'));
    this.set('hand-rate', display(s.handUpdates.rate, '/s'));
    this.set('body-rate', s.bodyUpdates.enabled ? s.simulated ? 'Simulated' : display(s.bodyUpdates.rate, '/s') : 'Off');
    this.set('camera-age', display(s.camera.ageMs, ' ms'));
    this.set('hand-age', display(s.handUpdates.observationAgeMs, ' ms'));
    this.set('hand-processing', display(s.handUpdates.processingMs, ' ms'));
    this.set('body-age', display(s.bodyUpdates.observationAgeMs, ' ms'));
    this.set('mode', `${s.processing.hands} · ${s.processing.pointerFilter}`);
    this.set('ui-work', `${display(s.ui.artworkDraws)} artwork draws · ${display(s.ui.targetRebuilds)} target refreshes`);
    for (const side of SIDES) {
      const h = s.hands[side];
      this.set(`${side}-condition`, h.condition);
      this.set(`${side}-gesture`, h.gesture);
      this.set(`${side}-reason`, h.reason);
      this.set(`${side}-energy`, h.energyPercent === null ? '' : `Energy ${display(h.energyPercent, '%')} / ${display(h.targetPercent, '%')}`);
    }
    return true;
  }
  async copy() {
    if (this.busy || !this.read) return false;
    this.busy = true;
    this.set('copy-status', 'Copying…');
    try {
      if (!this.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await this.clipboard.writeText(diagnosticReport(this.read()));
      this.set('copy-status', 'Diagnostic report copied.');
      return true;
    } catch {
      this.set('copy-status', 'Clipboard unavailable. Use Download report.');
      return false;
    } finally { this.busy = false; }
  }
  save() {
    if (!this.read || typeof this.download !== 'function') return false;
    try {
      this.download(diagnosticReport(this.read()));
      this.set('copy-status', 'Diagnostic report download requested.');
      return true;
    } catch {
      this.set('copy-status', 'Report download could not start. Try Copy diagnostic report.');
      return false;
    }
  }
}
