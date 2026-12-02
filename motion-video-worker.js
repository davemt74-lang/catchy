/* Recorded frames only. No camera, storage, recognition events or remote URLs. */
let pose = null, hands = null, initializing = false, processing = false, lastTimestamp = -1;
const canvases = [];
function release() {
  try { pose?.close(); } catch { /* Continue releasing. */ }
  try { hands?.close(); } catch { /* Continue releasing. */ }
  pose = hands = null;
  for (const canvas of canvases) { try { canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Context may already be lost. */ } canvas.width = canvas.height = 0; }
  canvases.length = 0;
}
function renderer() {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('Background video processing requires OffscreenCanvas.');
  const canvas = new OffscreenCanvas(640, 480);
  if (!canvas.getContext('webgl2')) throw new Error('Background body processing requires WebGL2.');
  canvases.push(canvas); return canvas;
}
async function initialize(id) {
  if (initializing || pose) { self.postMessage({ type: 'error', id, message: 'Video detector initialization is already active.' }); return; }
  initializing = true;
  try {
    const { FilesetResolver, PoseLandmarker, HandLandmarker } = await import('./vendor/vision_bundle.mjs');
    const base = new URL('./vendor/', self.location.href), vision = await FilesetResolver.forVisionTasks(new URL('wasm', base).href);
    const load = async delegate => {
      pose = await PoseLandmarker.createFromOptions(vision, { canvas: renderer(), runningMode: 'VIDEO', numPoses: 2,
        minPoseDetectionConfidence: .6, minPosePresenceConfidence: .6, minTrackingConfidence: .6, outputSegmentationMasks: false,
        baseOptions: { modelAssetPath: new URL('pose_landmarker_lite.task', base).href, delegate } });
      hands = await HandLandmarker.createFromOptions(vision, { canvas: renderer(), runningMode: 'VIDEO', numHands: 2,
        minHandDetectionConfidence: .6, minHandPresenceConfidence: .6, minTrackingConfidence: .6,
        baseOptions: { modelAssetPath: new URL('hand_landmarker.task', base).href, delegate } });
      const blank = new OffscreenCanvas(64, 64), context = blank.getContext('2d');
      if (!context) throw new Error('Video preprocessing canvas is unavailable.');
      context.fillStyle = 'white'; context.fillRect(0, 0, 64, 64);
      try { pose.detectForVideo(blank, 0); hands.detectForVideo(blank, 0); }
      finally { blank.width = blank.height = 0; }
    };
    let delegate = 'GPU';
    try { await load(delegate); } catch { release(); delegate = 'CPU'; await load(delegate); }
    self.postMessage({ type: 'ready', id, delegate });
  } catch (error) { release(); self.postMessage({ type: 'error', id, message: error?.message || 'Recorded-video models could not initialize.' }); }
  finally { initializing = false; }
}
self.onmessage = event => {
  const message = event.data || {};
  if (message.type === 'init') { initialize(message.id); return; }
  if (message.type === 'close') { release(); self.close(); return; }
  if (message.type !== 'frame') return;
  const { bitmap, timestampMs, id } = message;
  if (processing) { bitmap?.close(); self.postMessage({ type: 'error', id, message: 'A video frame is already in flight.' }); return; }
  processing = true;
  try {
    if (!pose || !hands) throw new Error('Video detectors are not initialized.');
    if (!Number.isFinite(timestampMs) || timestampMs < 0 || timestampMs <= lastTimestamp || !bitmap) throw new Error('Invalid or repeated video frame timestamp.');
    lastTimestamp = timestampMs;
    const body = pose.detectForVideo(bitmap, timestampMs + 1), hand = hands.detectForVideo(bitmap, timestampMs + 1);
    self.postMessage({ type: 'result', id, timestampMs, result: { pose: { landmarks: body.landmarks }, hands: { landmarks: hand.landmarks, handedness: hand.handedness ?? hand.handednesses } } });
  } catch (error) { self.postMessage({ type: 'error', id, message: error?.message || 'Recorded-video frame could not be processed.' }); }
  finally { processing = false; bitmap?.close(); }
};
