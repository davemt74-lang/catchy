// Bounded, tab-local metadata only. Never retain video, images, landmarks,
// device IDs, browser identity, or skeleton recordings in a diagnostic report.
const scalar = value => typeof value === 'number' && Number.isFinite(value) ? value : null;
const fields = (value, keys) => Object.fromEntries(keys.map(key => [key,
  typeof value?.[key] === 'boolean' ? value[key] : scalar(value?.[key])]));
class Ring {
  constructor(limit) { this.limit = limit; this.items = new Array(limit); this.count = 0; this.next = 0; }
  push(value) { this.items[this.next] = value; this.next = (this.next + 1) % this.limit; this.count = Math.min(this.count + 1, this.limit); }
  values() { return Array.from({ length: this.count }, (_, i) => this.items[(this.next - this.count + i + this.limit) % this.limit]); }
}

export class CatchDiagnostics {
  constructor({ frames = 240, events = 100 } = {}) {
    this.frames = new Ring(Math.max(1, Math.min(600, frames)));
    this.events = new Ring(Math.max(1, Math.min(200, events)));
    this.counts = Object.create(null); this.lastInterruption = null;
  }
  event(type, at, detail = {}) {
    this.counts[type] = (this.counts[type] || 0) + 1;
    this.events.push({ type, at: scalar(at), reason: detail.reason ?? detail.outcome ?? null,
      phase: detail.phase ?? null, owner: detail.hand ?? null, power: scalar(detail.report?.power),
      releaseOnset: scalar(detail.report?.onsetAt), confirmedAt: scalar(detail.report?.releasedAt) });
  }
  interruption(reason, at) {
    this.lastInterruption = { reason, at: scalar(at) };
    this.event('interruption', at, { reason });
  }
  observe(meta, at, result, input, game, motion) {
    const h = result?.right, metrics = h?.metrics;
    const d = motion?.diagnostics?.() ?? {};
    this.frames.push({ sourceTimestamp: scalar(meta?.timestamp), receivedAt: scalar(at),
      captureToResultMs: Number.isFinite(meta?.timestamp) ? scalar(at - meta.timestamp) : null,
      inferenceMs: scalar(meta?.inferenceMs), cameraFps: scalar(meta?.cameraRate),
      inferenceFps: scalar(meta?.handRate ?? meta?.fps),
      accepted: result?.fresh === true, reason: result?.reason ?? meta?.interruptionReason ?? 'untimestamped-interruption',
      handDetected: !!input?.right,
      fingertipsVisible: [4, 8, 12].map(i => Number.isFinite(input?.right?.landmarks?.[i]?.x)
        && Number.isFinite(input?.right?.landmarks?.[i]?.y)),
      grip: h?.reason ?? null, closed: h?.closed ?? null, stage: metrics?.throwStage ?? null,
      lifecycle: metrics?.releaseLifecycle ?? null, throwMode:metrics?.throwMode ?? null,
      ...fields(metrics,['assistBasePower','assistBoost','assistMotionAt']),
      ...fields(metrics, ['power', 'energy', 'motionConfidence', 'contactSpeed', 'depthLoad', 'depthPower', 'apparentHandSize']),
      palmShape: scalar(d.palmShape), depthConfidence: scalar(d.depthConfidence),
      indexEvidence: d.indexEvidence ?? null, middleEvidence: d.middleEvidence ?? null,
      releaseSamples: scalar(d.releaseSamples), onsetAt: scalar(h?.release?.onsetAt ?? d.onsetAt),
      releaseDecision: h?.release?.decision ?? h?.reason ?? null,
      phase: game?.phase ?? null, owner: game?.heldBy ?? null });
  }
  report({ now, camera = null, game = null } = {}) {
    return { schema: 'pinch.catch.diagnostics.v1', version: '1.20.0', at: scalar(now),
      privacy: 'Tab-local bounded metadata. No video, images, landmarks, device IDs or skeletons.',
      observations: ['capture/receipt timestamps', 'inference duration', 'sampled video and inference rates', 'grip evidence'],
      estimates: ['apparent palm size/shape', 'perspective movement', 'relative game power', 'depth confidence'],
      gamePolicy: 'Assisted mode: a confirmed opening receives a 25% gentle toss; palm movement adds an optional boost.',
      unavailable: 'null means unavailable; perspective movement is not measured physical depth',
      limits: { frames: this.frames.limit, events: this.events.limit }, counts: { ...this.counts },
      lastInterruption: this.lastInterruption, camera: camera ? fields(camera,
        ['running', 'paused', 'cameraRate', 'handRate', 'inferenceMs', 'captureToResultMs', 'pendingAgeMs', 'cameraAgeMs']) : null,
      game: game ? { phase: game.phase, owner: game.heldBy, stats: { ...game.stats } } : null,
      frames: this.frames.values(), events: this.events.values() };
  }
}
