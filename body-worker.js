/* Borrowed camera frames stay on this device; every model/runtime URL is local. */
let detector = null;
let renderer = null;
let context = null;
let initializing = false;
let processing = false;

function release() {
  try { detector?.close(); } catch { /* Continue freeing the graphics context. */ }
  detector = null;
  try { context?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Already released. */ }
  context = null;
  if (renderer) { renderer.width = 0; renderer.height = 0; }
  renderer = null;
}

function createRenderer() {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('Background body tracking is unavailable in this browser.');
  renderer = new OffscreenCanvas(640, 480);
  context = renderer.getContext('webgl2');
  if (!context) throw new Error('Body tracking needs background WebGL2 support. Your hand controls remain available.');
}

function warmup() {
  const blank = new OffscreenCanvas(64, 64);
  try {
    const ctx = blank.getContext('2d');
    if (!ctx) throw new Error('Body tracking could not prepare a camera image.');
    ctx.fillStyle = 'white'; ctx.fillRect(0, 0, 64, 64);
    detector.detectForVideo(blank, 0);
  } finally { blank.width = 0; blank.height = 0; }
}

async function initialize() {
  if (initializing || detector) return;
  initializing = true;
  try {
    // Classic worker: MediaPipe's vendored WASM loader calls importScripts.
    const { FilesetResolver, PoseLandmarker } = await import('./vendor/vision_bundle.mjs');
    const base = new URL('./vendor/', self.location.href);
    const vision = await FilesetResolver.forVisionTasks(new URL('wasm', base).href);
    const options = {
      runningMode: 'VIDEO', numPoses: 2, outputSegmentationMasks: false,
      minPoseDetectionConfidence: 0.6, minPosePresenceConfidence: 0.6, minTrackingConfidence: 0.6,
      baseOptions: { modelAssetPath: new URL('pose_landmarker_lite.task', base).href },
    };
    const load = async delegate => {
      createRenderer();
      detector = await PoseLandmarker.createFromOptions(vision, {
        ...options, canvas: renderer, baseOptions: { ...options.baseOptions, delegate },
      });
      warmup();
    };
    let delegate = 'GPU';
    let gpuFallbackReason = null;
    try { await load(delegate); }
    catch (error) {
      gpuFallbackReason = error?.message || String(error);
      release();
      delegate = 'CPU';
      await load(delegate);
    }
    self.postMessage({ type: 'ready', delegate, gpuFallbackReason, model: 'pose-landmarker-lite-float16-v1' });
  } catch (error) {
    release();
    self.postMessage({ type: 'error', stage: 'init', message: error?.message || 'The bundled body model could not load.' });
  } finally { initializing = false; }
}

self.onmessage = event => {
  const message = event.data || {};
  if (message.type === 'init') { initialize(); return; }
  if (message.type === 'close') { release(); self.close(); return; }
  if (message.type !== 'frame') return;
  const { bitmap, timestamp, frameId, epoch } = message;
  if (processing) {
    bitmap?.close();
    self.postMessage({ type: 'error', stage: 'frame', timestamp, frameId, epoch, message: 'A body frame is already being processed.' });
    return;
  }
  processing = true;
  try {
    if (!detector) throw new Error('Body tracking is not initialized.');
    if (!Number.isFinite(timestamp) || !bitmap) throw new Error('The body frame is invalid.');
    const began = performance.now();
    const result = detector.detectForVideo(bitmap, timestamp);
    self.postMessage({
      type: 'result', timestamp, frameId, epoch, inferenceMs: performance.now() - began,
      result: { landmarks: result.landmarks, worldLandmarks: result.worldLandmarks },
    });
  } catch (error) {
    self.postMessage({ type: 'error', stage: 'frame', timestamp, frameId, epoch, message: error?.message || 'The body frame could not be read.' });
  } finally { processing = false; bitmap?.close(); }
};
