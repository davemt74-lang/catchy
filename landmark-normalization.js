/** Convert the legacy TFJS Hands result to the app's unmirrored MediaPipe Tasks contract. */
export function normalizeTfjsHands(hands, width, height) {
  if (!Array.isArray(hands) || !(width > 0) || !(height > 0)) return { landmarks: [], handedness: [] };
  return {
    landmarks: hands.map(hand => hand.keypoints.map((point, i) => ({
      x: point.x / width, y: point.y / height,
      z: hand.keypoints3D?.[i]?.z ?? 0,
    }))),
    handedness: hands.map(hand => [{
      // TFJS Hands assumes mirrored/selfie input. Our raw camera frames are unmirrored.
      // Official contract: tensorflow/tfjs-models/hand-pose-detection/src/types.ts (Hand).
      // Swap anatomical labels here; cursor coordinates are mirrored later, exactly once.
      categoryName: hand.handedness === 'Left' ? 'Right' : hand.handedness === 'Right' ? 'Left' : '',
      score: hand.score ?? 1,
    }]),
  };
}
