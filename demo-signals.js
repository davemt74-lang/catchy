// Synthetic 21-landmark geometry for clearly labeled gesture practice and QA.
// This supplies input to the real recognizers; it never emits detection events.
const OPEN = [
  [0, .42], [-.15, .30], [-.30, .22], [-.40, .12], [-.46, .02],
  [-.18, .02], [-.18, -.16], [-.18, -.30], [-.18, -.42],
  [-.05, 0], [-.05, -.19], [-.05, -.32], [-.05, -.44],
  [.09, .025], [.11, -.15], [.12, -.27], [.13, -.38],
  [.22, .08], [.25, -.07], [.27, -.17], [.29, -.25],
];
const CURL = {
  6: [-.18, -.12], 7: [-.14, .02], 8: [-.16, .15],
  10: [-.05, -.14], 11: [-.01, .01], 12: [-.03, .16],
  14: [.11, -.11], 15: [.14, .04], 16: [.11, .18],
  18: [.25, -.04], 19: [.28, .10], 20: [.24, .22],
};
const WRIST = OPEN[0];
const RADIUS = Math.max(...OPEN.map(([x, y]) => Math.hypot(x - WRIST[0], y - WRIST[1])));
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));

/**
 * x/y and returned raw.x/y are the normalized stationary wrist/pointer anchor.
 * A normal-sized frame has a palm of approximately .12 image-height units.
 * Rotation is aspect-corrected image-plane roll: positive degrees are visibly
 * clockwise for either hand. The thumb remains separated from the index tip.
 * A fixed circular safety margin keeps the wrist unchanged across pose/roll
 * changes while retaining every landmark in frame, even near an image edge.
 */
export function simulatedSignalHand({ pose = 'open-palm', side = 'left', x = .5, y = .5,
  aspect = 1, rotationDegrees = 0 } = {}) {
  const cameraAspect = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  const scale = Math.min(.29, .46 * Math.min(1, cameraAspect) / RADIUS);
  const radius = RADIUS * scale;
  const anchorX = clamp(Number.isFinite(x) ? x : .5, radius / cameraAspect + .02, 1 - radius / cameraAspect - .02);
  const anchorY = clamp(Number.isFinite(y) ? y : .5, radius + .02, 1 - radius - .02);
  const angle = (Number.isFinite(rotationDegrees) ? rotationDegrees % 360 : 0) * Math.PI / 180;
  const cos = Math.cos(angle), sin = Math.sin(angle), mirror = side === 'right' ? -1 : 1;
  const landmarks = OPEN.map((open, index) => {
    const point = pose === 'fist' && CURL[index] ? CURL[index] : open;
    const dx = (point[0] - WRIST[0]) * scale * mirror;
    const dy = (point[1] - WRIST[1]) * scale;
    return { x: anchorX + (dx * cos - dy * sin) / cameraAspect,
      y: anchorY + dx * sin + dy * cos, z: 0 };
  });
  return { x: anchorX, y: anchorY, ratio: .8, landmarks, confidence: 1 };
}
