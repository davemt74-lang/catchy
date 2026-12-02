/* Camera frames never leave this worker. Dependencies are vendored alongside the app. */
let detector = null;
let initializing = false;
let renderCanvas = null;
let renderContext = null;
let wasmDetector = null;
let pixelCanvas = null;
let pixelContext = null;
let backend = 'mediapipe';
let processing = false;
let normalizeTfjsHands;
let frameQuality = null;
let lowLightAssist = false;

function releaseRenderer() {
  try { detector?.close(); } catch { /* Continue releasing the graphics context. */ }
  detector = null;
  try { renderContext?.getExtension('WEBGL_lose_context')?.loseContext(); } catch { /* Context may already be lost. */ }
  if (renderCanvas) { renderCanvas.width = 0; renderCanvas.height = 0; }
  renderCanvas = null;
  renderContext = null;
}

function createRenderer() {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('Background hand tracking needs OffscreenCanvas.');
  renderCanvas = new OffscreenCanvas(640, 480);
  renderContext = renderCanvas.getContext('webgl2');
  if (!renderContext) throw new Error('WebGL2 is unavailable in the background worker.');
  return renderCanvas;
}

function warmup() {
  const blank = new OffscreenCanvas(64, 64);
  try {
    const context = blank.getContext('2d');
    context.fillStyle = 'white'; context.fillRect(0, 0, 64, 64);
    // Initialization alone can succeed even when image preprocessing is broken.
    detector.detectForVideo(blank, 0);
  } finally {
    blank.width = 0; blank.height = 0;
  }
}

async function initializeMediaPipe() {
    // CPU inference also requires WebGL for MediaPipe's image preprocessing.
    // Probe before downloading the model, and let the app try its main-thread path.
    createRenderer();
    // This is a classic worker intentionally: MediaPipe's WASM loader uses importScripts.
    const { FilesetResolver, HandLandmarker } = await import('./vendor/vision_bundle.mjs');
    const base = new URL('./vendor/', self.location.href);
    const vision = await FilesetResolver.forVisionTasks(new URL('wasm', base).href);
    const options = {
      baseOptions: { modelAssetPath: new URL('hand_landmarker.task', base).href, delegate: 'GPU' },
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.6,
      minHandPresenceConfidence: 0.6,
      minTrackingConfidence: 0.6,
    };
    let delegate = 'GPU';
    let gpuFallbackReason = null;
    try {
      detector = await HandLandmarker.createFromOptions(vision, { ...options, canvas: renderCanvas });
      warmup();
    } catch (error) {
      delegate = 'CPU';
      gpuFallbackReason = error?.message || String(error);
      releaseRenderer();
      createRenderer();
      detector = await HandLandmarker.createFromOptions(vision, {
        ...options,
        // CPU inference still needs a canvas for image preprocessing / texture upload.
        canvas: renderCanvas,
        baseOptions: { ...options.baseOptions, delegate: 'CPU' },
      });
      warmup();
    }
    return { delegate, gpuFallbackReason, warmup: true, webgl2: true, backend: 'mediapipe' };
}

function releaseWasm() {
  try { wasmDetector?.dispose(); } catch { /* Worker termination also releases its memory. */ }
  wasmDetector = null;
  if (pixelCanvas) { pixelCanvas.width = 0; pixelCanvas.height = 0; }
  pixelCanvas = null;
  pixelContext = null;
}

async function initializeWasm() {
  if (typeof OffscreenCanvas === 'undefined') throw new Error('Background image processing is unavailable.');
  ({ normalizeTfjsHands } = await import('./landmark-normalization.js?v=1.19.0'));
  const base = new URL('./vendor/tfjs/', self.location.href);
  // This is a genuine CPU/WASM path: pixels enter through a 2D canvas, not WebGL.
  importScripts(
    new URL('tf.min.js', base).href,
    new URL('tf-backend-wasm.min.js', base).href,
    new URL('hand-pose-detection.min.js', base).href,
  );
  self.tf.wasm.setWasmPaths(base.href);
  self.tf.wasm.setThreadsCount(1);
  if (!await self.tf.setBackend('wasm')) throw new Error('The CPU hand tracking engine could not start.');
  await self.tf.ready();
  wasmDetector = await self.handPoseDetection.createDetector(self.handPoseDetection.SupportedModels.MediaPipeHands, {
    runtime: 'tfjs', modelType: 'lite', maxHands: 2,
    detectorModelUrl: new URL('detector/model.json', base).href,
    landmarkModelUrl: new URL('landmark/model.json', base).href,
  });
  pixelCanvas = new OffscreenCanvas(64, 64);
  pixelContext = pixelCanvas.getContext('2d', { willReadFrequently: true });
  if (!pixelContext) throw new Error('The camera image could not be prepared for tracking.');
  pixelContext.fillStyle = 'white'; pixelContext.fillRect(0, 0, 64, 64);
  await wasmDetector.estimateHands(pixelContext.getImageData(0, 0, 64, 64), { flipHorizontal: false, staticImageMode: true });
  backend = 'tfjs-wasm';
  return { delegate: 'WASM CPU', backend, warmup: true, webgl2: false };
}

async function inferWasm(bitmap) {
  const width = bitmap.width, height = bitmap.height;
  if (pixelCanvas.width !== width || pixelCanvas.height !== height) {
    pixelCanvas.width = width; pixelCanvas.height = height;
  }
  pixelContext.drawImage(bitmap, 0, 0);
  const image = pixelContext.getImageData(0, 0, width, height);
  const hands = await wasmDetector.estimateHands(image, { flipHorizontal: false, staticImageMode: false });
  return normalizeTfjsHands(hands, width, height);
}

async function initialize() {
  if (detector || wasmDetector || initializing) return;
  initializing = true;
  let graphicsError;
  try {
    const { HandFrameQuality } = await import('./hand-frame-quality.js?v=1.19.0');
    frameQuality = new HandFrameQuality({ lowLightAssist });
    try {
      const ready = await initializeMediaPipe();
      self.postMessage({ type: 'ready', ...ready });
      return;
    } catch (error) {
      graphicsError = error?.message || String(error);
      releaseRenderer();
    }
    const ready = await initializeWasm();
    self.postMessage({ type: 'ready', ...ready, gpuFallbackReason: graphicsError });
  } catch (error) {
    releaseRenderer();
    releaseWasm();
    frameQuality?.reset();
    frameQuality = null;
    self.postMessage({ type: 'error', stage: 'init', message: error?.message || 'Unable to load hand tracking.', graphicsError });
  } finally {
    initializing = false;
  }
}

self.onmessage = async (event) => {
  const message = event.data;
  if (message.type === 'init') {
    lowLightAssist = message.lowLightAssist === true;
    initialize();
    return;
  }
  if (message.type === 'frame') {
    const { bitmap, timestamp } = message;
    if (processing) {
      bitmap?.close();
      self.postMessage({ type: 'error', stage: 'frame', message: 'The previous camera frame is still being processed.' });
      return;
    }
    processing = true;
    try {
      if (!detector && !wasmDetector) throw new Error('Hand tracking is not initialized.');
      const started = performance.now();
      if (typeof message.lowLightAssist === 'boolean') lowLightAssist = message.lowLightAssist;
      frameQuality?.configure({ lowLightAssist });
      const prepared = frameQuality?.prepare(bitmap, timestamp) || { input: bitmap, quality: null };
      const result = backend === 'tfjs-wasm' ? await inferWasm(prepared.input) : detector.detectForVideo(prepared.input, timestamp);
      self.postMessage({
        type: 'result', timestamp, inferenceMs: performance.now() - started, quality: prepared.quality,
        result: { landmarks: result.landmarks, handedness: result.handedness ?? result.handednesses,
          // Tasks supplies hand-centered metric coordinates. The legacy TFJS
          // adapter has a different depth contract and cannot authorize a roll.
          ...(backend === 'mediapipe' && result.worldLandmarks ? { worldLandmarks: result.worldLandmarks } : {}),
        },
      });
    } catch (error) {
      self.postMessage({ type: 'error', stage: 'frame', message: error?.message || 'Unable to read the camera frame.' });
    } finally {
      processing = false;
      bitmap?.close();
    }
  }
  if (message.type === 'close') {
    releaseRenderer();
    releaseWasm();
    frameQuality?.reset();
    frameQuality = null;
    self.close();
  }
};
