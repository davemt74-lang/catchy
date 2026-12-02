// Lighting is an image measurement, not a hand-detection confidence score.
// No camera pixels leave this adapter or become saved recordings.
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const SAMPLE_WIDTH = 40, SAMPLE_HEIGHT = 30, SAMPLE_INTERVAL_MS = 500;

/** Mean encoded-pixel luminance in [0, 1]; this is not a lux measurement. */
export function measureFrameLuminance(pixels) {
  if (!pixels || !Number.isInteger(pixels.length) || !pixels.length || pixels.length % 4) return null;
  let total = 0, count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2], a = pixels[i + 3];
    if (![r, g, b, a].every(value => Number.isFinite(value) && value >= 0 && value <= 255)) return null;
    if (!a) continue;
    total += (.2126 * r + .7152 * g + .0722 * b) / 255;
    count += 1;
  }
  return count ? total / count : null;
}

function makeCanvas(width, height) {
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(width, height)
    : globalThis.document?.createElement?.('canvas');
  if (!canvas) return null;
  canvas.width = width; canvas.height = height;
  return canvas;
}

function dimensions(source) {
  const width = source?.videoWidth || source?.naturalWidth || source?.width;
  const height = source?.videoHeight || source?.naturalHeight || source?.height;
  return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0
    ? { width, height } : null;
}

/**
 * Sample a tiny thumbnail at most twice/sec. Optional gain is capped at 1.6x
 * and affects hand-detector input only. Original video/coordinates stay intact.
 * Unsupported 2D filters or sampling failures always return the original input.
 */
export class HandFrameQuality {
  constructor({ lowLightAssist = false, createCanvas = makeCanvas } = {}) {
    this.createCanvas = createCanvas;
    this.lowLightAssist = lowLightAssist === true;
    this.sampleCanvas = null; this.sampleContext = null;
    this.assistCanvas = null; this.assistContext = null;
    this.lastSampleAt = null;
    this.luminance = null;
    this.level = 'unknown';
    this.assistSupported = null;
    this.gain = 1;
    this.assistApplied = false;
  }

  configure(options = {}) {
    if (typeof options?.lowLightAssist === 'boolean') this.lowLightAssist = options.lowLightAssist;
    if (!this.lowLightAssist) { this.gain = 1; this.assistApplied = false; }
    return this.snapshot();
  }

  snapshot() {
    return {
      available: this.luminance !== null, level: this.level, luminance: this.luminance,
      assistEnabled: this.lowLightAssist, assistApplied: this.assistApplied,
      assistSupported: this.assistSupported, gain: this.gain,
    };
  }

  _sample(source, now) {
    if (this.lastSampleAt !== null && now - this.lastSampleAt < SAMPLE_INTERVAL_MS) return;
    this.lastSampleAt = now;
    try {
      if (!this.sampleCanvas) {
        this.sampleCanvas = this.createCanvas(SAMPLE_WIDTH, SAMPLE_HEIGHT);
        this.sampleContext = this.sampleCanvas?.getContext('2d', { willReadFrequently: true });
      }
      if (!this.sampleContext) throw new Error('Lighting measurement is unavailable.');
      this.sampleContext.clearRect(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      this.sampleContext.drawImage(source, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
      this.luminance = measureFrameLuminance(this.sampleContext.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT).data);
      if (this.luminance === null) throw new Error('No camera pixels were available.');
      // A small deadband avoids flashing the status around its boundaries.
      const darkLimit = this.level === 'dark' ? .15 : .12;
      const goodLimit = this.level === 'good' ? .26 : .30;
      this.level = this.luminance < darkLimit ? 'dark' : this.luminance >= goodLimit ? 'good' : 'dim';
    } catch {
      this.luminance = null;
      this.level = 'unknown';
    }
  }

  prepare(source, timestamp) {
    this.gain = 1;
    this.assistApplied = false;
    const size = dimensions(source);
    if (!size || !Number.isFinite(timestamp)) {
      this.luminance = null; this.level = 'unknown';
      return { input: source, quality: this.snapshot() };
    }
    this._sample(source, timestamp);
    if (!this.lowLightAssist || this.luminance === null || this.level === 'good') return { input: source, quality: this.snapshot() };
    const requestedGain = Math.round(clamp(.32 / Math.max(.20, this.luminance), 1, 1.6) * 100) / 100;
    if (requestedGain <= 1) return { input: source, quality: this.snapshot() };
    try {
      if (!this.assistCanvas) {
        this.assistCanvas = this.createCanvas(size.width, size.height);
        this.assistContext = this.assistCanvas?.getContext('2d');
      }
      if (!this.assistContext || !('filter' in this.assistContext)) {
        this.assistSupported = false;
        return { input: source, quality: this.snapshot() };
      }
      if (this.assistCanvas.width !== size.width || this.assistCanvas.height !== size.height) {
        this.assistCanvas.width = size.width; this.assistCanvas.height = size.height;
      }
      this.assistContext.clearRect(0, 0, size.width, size.height);
      this.assistContext.filter = `brightness(${requestedGain})`;
      // Some engines expose a property but reject the filter value.
      if (this.assistContext.filter === 'none') {
        this.assistSupported = false;
        return { input: source, quality: this.snapshot() };
      }
      this.assistContext.drawImage(source, 0, 0, size.width, size.height);
      this.assistSupported = true;
      this.assistApplied = true;
      this.gain = requestedGain;
      return { input: this.assistCanvas, quality: this.snapshot() };
    } catch {
      this.assistSupported = false;
      return { input: source, quality: this.snapshot() };
    } finally {
      if (this.assistContext && 'filter' in this.assistContext) this.assistContext.filter = 'none';
    }
  }

  reset() {
    for (const canvas of [this.sampleCanvas, this.assistCanvas]) if (canvas) { canvas.width = 0; canvas.height = 0; }
    this.sampleCanvas = this.sampleContext = this.assistCanvas = this.assistContext = null;
    this.lastSampleAt = null; this.luminance = null; this.level = 'unknown';
    this.assistSupported = null; this.gain = 1; this.assistApplied = false;
  }
}
