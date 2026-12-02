import { SWIPE_ENERGY_RANGE, normalizeSwipeEnergy } from './hand-swipes-v1.19.0.js';

/** Calibration values are browser preferences, never camera permissions. */
export const CALIBRATION_DEFAULTS = Object.freeze({
  pinchSensitivity: 50,
  stickiness: 84,
  breakawayPx: 24,
  spreadRatio: 1.05,
  smoothingMs: 38,
  swipeActionEnergy: SWIPE_ENERGY_RANGE.default,
  swipeGraceMs: 250,
  reachMargin: 12,
});

export const CALIBRATION_CONTROLS = Object.freeze([
  { key: 'reachMargin', label: 'Comfortable reach', min: 0, max: 25, step: 1, unit: '%',
    description: 'Use the inner camera area to reach every screen edge while keeping your whole hand in view. Camera controls only; recordings stay unchanged.', lowLabel: 'Full camera', highLabel: 'Less hand travel' },
  { key: 'pinchSensitivity', label: 'Pinch sensitivity', min: 0, max: 100, step: 1, unit: '%',
    description: 'Higher sensitivity recognizes a pinch with your fingertips farther apart.', lowLabel: 'Closer pinch', highLabel: 'Easier pinch' },
  { key: 'stickiness', label: 'Button stickiness', min: 0, max: 100, step: 1, unit: '%',
    description: 'Steady the pointer on a button. Zero turns off the magnetic hold.', lowLabel: 'Off', highLabel: 'Strong' },
  { key: 'breakawayPx', label: 'Breakaway distance', min: 0, max: 80, step: 2, unit: 'px',
    description: 'Move this far past a button’s edge to free the pointer.', lowLabel: 'Easy to leave', highLabel: 'More resistance' },
  { key: 'spreadRatio', label: 'Spread to release', min: .9, max: 1.5, step: .05, unit: '×',
    description: 'Spread your thumb and index finger wider to cancel a press. The gap is relative to your hand size.', lowLabel: 'Smaller spread', highLabel: 'Wider spread' },
  { key: 'smoothingMs', label: 'Pointer smoothing', min: 0, max: 120, step: 2, unit: 'ms',
    description: 'Adaptive smoothing steadies small movements and responds faster as your hand speeds up. This sets strength at rest; zero turns it off.', lowLabel: 'Immediate', highLabel: 'Steadier at rest' },
  { key: 'swipeActionEnergy', label: 'Minimum swipe energy', min: SWIPE_ENERGY_RANGE.min, max: SWIPE_ENERGY_RANGE.max, step: SWIPE_ENERGY_RANGE.step, unit: '%',
    description: 'Minimum energy on the live meter. Default 10%. A clear directional movement opens Layers to the left or closes it to the right. Each swipe acts once.', lowLabel: 'Smaller swipe', highLabel: 'Larger swipe' },
  { key: 'swipeGraceMs', label: 'Swipe tracking grace', min: 100, max: 400, step: 25, unit: 'ms',
    description: 'Keep a swipe active through a brief unclear pinch or missing wrist. Unseen travel never adds energy.', lowLabel: 'Shorter pause', highLabel: 'More recovery time' },
].map(Object.freeze));

const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const legacyValues = Object.freeze({ precise: 25, balanced: 50, relaxed: 85 });

/** Reject coercible strings/nulls and return a fresh, bounded preference object. */
export function normalizeCalibration(input, legacySensitivity = 'balanced') {
  const source = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const normalized = {};
  for (const control of CALIBRATION_CONTROLS) {
    const fallback = control.key === 'pinchSensitivity'
      ? typeof legacySensitivity === 'string' && Object.hasOwn(legacyValues, legacySensitivity)
        ? legacyValues[legacySensitivity] : CALIBRATION_DEFAULTS.pinchSensitivity
      : CALIBRATION_DEFAULTS[control.key];
    const value = finite(source[control.key]) ? source[control.key] : fallback;
    const bounded = clamp(value, control.min, control.max);
    const stepped = control.min + Math.round((bounded - control.min) / control.step) * control.step;
    normalized[control.key] = Number(clamp(stepped, control.min, control.max).toFixed(4));
  }
  return normalized;
}

// Preserve every earlier named preset while allowing continuous calibration.
const sensitivityAnchors = [
  [0, .16, .31], [25, .22, .37], [50, .28, .43], [85, .36, .54], [100, .4, .58],
];

export function calibrationOptions(input) {
  const value = normalizeCalibration(input);
  const upper = sensitivityAnchors.findIndex(anchor => anchor[0] >= value.pinchSensitivity);
  const high = sensitivityAnchors[upper];
  const low = sensitivityAnchors[Math.max(0, upper - 1)];
  const fraction = high[0] === low[0] ? 0 : (value.pinchSensitivity - low[0]) / (high[0] - low[0]);
  const interpolate = index => Number((low[index] + fraction * (high[index] - low[index])).toFixed(6));
  return {
    gesture: { pinchThreshold: interpolate(1), releaseThreshold: interpolate(2) },
    sticky: {
      enabled: value.stickiness > 0,
      motionGain: Number((1 - value.stickiness / 100).toFixed(4)),
      breakMarginPx: value.breakawayPx,
      wideReleaseRatio: value.spreadRatio,
      wideResetRatio: Number(Math.min(.8, value.spreadRatio - .1).toFixed(4)),
    },
    tracker: { smoothingMs: value.smoothingMs },
    swipe: { continuityGraceMs: value.swipeGraceMs, minimumEnergy: normalizeSwipeEnergy(value.swipeActionEnergy) },
  };
}
