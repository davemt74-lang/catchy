import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.env.CATCH_EXTRACTED_ROOT || '/tmp/catch-release-test');
const results = resolve(process.env.EDITOR_BROWSER_RESULTS || '/tmp/editor-browser-results');
const runtime = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
const playwright = runtime ? await import(pathToFileURL(join(runtime, 'playwright/index.mjs'))) : await import('playwright');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.md': 'text/plain' };
const server = createServer(async (req, res) => {
  const name = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!name.startsWith(root + sep)) { res.writeHead(403).end(); return; }
  if (name.endsWith('/favicon.ico')) { res.writeHead(204).end(); return; }
  try { res.writeHead(200, { 'Content-Type': types[extname(name)] || 'application/octet-stream' }).end(await readFile(name)); }
  catch { res.writeHead(404).end(); }
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
await mkdir(results, { recursive: true });
const report = [];
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// Detector fixtures replace only inference/camera hardware. Visible buttons,
// camera start/stop adapters, countdown, recorder, replay and IndexedDB are real.
async function adapter(page, workspace) {
  await page.evaluate(async workspace => {
    const name = workspace === 'hand' ? 'hand-training' : workspace === 'compare' ? 'compare' : 'motion';
    const module = await import(`./${name}-app-v1.28.0.js`);
    window.editor = module.handTrainingEditor || module.comparisonEditor || module.motionEditor;
    window.feedEnabled = false; window.handVariant = 4;
    window.stopTaps = []; document.addEventListener('click', event => { if (event.target.closest?.('#active-stop')) window.stopTaps.push({ state: window.editor.recorder.state, at: performance.now() }); }, true);
    const camera = window.editor.camera;
    const trackers = workspace === 'hand' ? [camera.tracker] : [camera.handTracker, camera.bodyTracker];
    for (const tracker of trackers) {
      tracker.delegate = 'CPU'; tracker.start = async () => tracker;
      for (const method of ['stop', 'pauseProcessing', 'resumeProcessing', 'requestFrame']) tracker[method] = () => {};
    }
    if (workspace === 'hand') {
      // Reproduce a queued paint callback delivered after a newer detector
      // observation. This must not be treated as a regressing capture clock.
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = callback => raf(timestamp => setTimeout(() => callback(timestamp), 35));
      const { makeHandTrainingDemo } = await import('./personal-hand-training-v1.28.0.js');
      window.feedInterval = setInterval(() => {
        if (!window.feedEnabled) return;
        const sample = makeHandTrainingDemo({ kind: 'pinch', variant: window.handVariant });
        const elapsed = window.editor.recorder.state === 'recording' ? performance.now() - window.editor.recorder.startedAt : 0;
        const frame = sample.frames[Math.min(sample.frames.length - 1, Math.floor(elapsed / 50))];
        const hands = Object.fromEntries(['left', 'right'].map(side => [side, frame.hands[side] ? {
          landmarks: frame.hands[side].landmarks.map(point => ({ x: 1 - point.x, y: point.y, z: 0 })), handedness_score: 1 } : null]));
        camera.accept(hands, { timestamp: performance.now(), width: 640, height: 480, fps: 20, inferenceMs: 4 });
      }, 50);
    } else {
      const { makeMotionFrames } = await import('./motion-fixtures-v1.28.0.js');
      const frames = makeMotionFrames({ seed: 6, cycles: 1 });
      window.feedInterval = setInterval(() => {
        if (!window.feedEnabled) return;
        const start = window.editor.recorder.state === 'recording' ? window.editor.recorder.startedAt : window.editor.state.testRun?.startedAt;
        const elapsed = start ? performance.now() - start : 0;
        const frame = frames[Math.min(frames.length - 1, Math.floor(elapsed / 50))];
        const points=structuredClone(frame.body.landmarks);if(workspace==='compare')points[13].x+=.03;
        camera._acceptBody({ landmarks: [points] }, { timestamp: performance.now(), width: 640, height: 480 });
      }, 50);
    }
  }, workspace);
}
async function tab(page, name) {
  await page.locator(`[data-vision-tab="${name}"]`).click();
  await page.locator(`[data-vision-panel="${name}"]`).waitFor({ state: 'visible' });
}
async function stage(page) {
  if (await page.evaluate(() => matchMedia('(max-width: 900px)').matches && document.querySelector('.vision-shell').dataset.sidebarOpen === 'true'))
    await page.locator('[data-vision-header] [data-vision-sidebar-toggle]').click();
}
async function setting(page, panel, seconds) {
  const input = page.locator(`[data-vision-panel="${panel}"] [data-recording-delay-input]`);
  await input.fill(String(seconds)); await input.dispatchEvent('change');
}
async function recordStart(page, button, { waiting = false } = {}) {
  const panel = await page.locator(button).evaluate(node => node.closest('[data-vision-panel]')?.dataset.visionPanel);
  if (panel) await tab(page, panel);
  await page.locator(button).evaluate(node=>{
    window.startLabelMutations=0;window.startLabelObserver=new MutationObserver(records=>{window.startLabelMutations+=records.length;});
    window.startLabelObserver.observe(node,{childList:true,subtree:true});
    window.startClickEvidence={button:node.id,clicks:0};node.addEventListener('click',()=>window.startClickEvidence.clicks++,{once:true});
  });
  // A human press spans a UI refresh. Replacing the target's text node during
  // pointer down/up can swallow a click in mobile WebKit.
  await page.locator(button).click({delay:220});
  assert.equal(await page.evaluate(()=>{window.startLabelObserver.disconnect();return window.startLabelMutations;}),0,'Start label must remain stable across a held click');
  assert.equal(await page.evaluate(()=>window.startClickEvidence.clicks),1,'The held click must reach the Start button once');
  await page.locator('#recording-countdown').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.editor.recorder.state === 'recording' || !!window.editor.state.testRun), false);
  if (waiting) {
    await page.waitForFunction(() => window.editor.state.countdown.phase === 'waiting');
    assert.equal(await page.evaluate(() => window.editor.recorder.frames.length), 0);
    assert.equal(await page.locator('[data-training-feedback="live"]').first().getAttribute('data-state'), 'waiting');
    await page.evaluate(() => { window.feedEnabled = true; });
  }
  await page.waitForFunction(() => window.editor.recorder.state === 'recording' || !!window.editor.state.testRun);
  await page.waitForFunction(() => document.querySelector('[data-training-feedback="live"]').dataset.state === 'recording');
  await page.locator('#recording-countdown').waitFor({ state: 'hidden' });
}
async function viewFits(page, viewport) {
  const size = await page.evaluate(() => ({ width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight }));
  assert.ok(size.width <= viewport.width + 1, `horizontal overflow: ${JSON.stringify(size)}`);
  assert.ok(size.height <= viewport.height + 1, `page overflow: ${JSON.stringify(size)}`);
}
async function snapshot(page) {
  return page.evaluate(() => { const state = window.editor.state; return {
    status: document.getElementById('app-status').textContent, recorder: window.editor.recorder.state,
    countdown: state.countdown, model: state.model?.model_id, labels: state.model?.labels,
    samples: state.samples?.length, evaluations: state.evaluations?.length, profile: state.profileId,
    review: !!state.review || !!state.pendingReview, attempt: !!state.attemptSample,
    recorderDetail: window.editor.recorder.snapshot(), stopTaps: window.stopTaps,
    startClick:window.startClickEvidence,camera:window.editor.camera.snapshot?.(),focused:document.hasFocus(),
  }; });
}

try {
  for (const engine of (process.env.CATCH_BROWSER_ENGINES || 'chromium,webkit').split(',')) {
    const browser = await playwright[engine].launch({ headless: true });
    try {
      for (const viewport of [{ width: 1366, height: 768 }, { width: 390, height: 844 }]) {
        console.log(`Editors: ${engine} ${viewport.width}x${viewport.height}`);
        const context = await browser.newContext({ viewport }), page = await context.newPage();
        const errors = [], missing = [], checks = [];
        page.setDefaultTimeout(12000);
        page.on('pageerror', error => errors.push(error.message));
        page.on('response', response => { if (response.status() >= 400) missing.push(response.url()); });
        const imageName = name => join(results, `${engine}-${viewport.width}-${name}.png`);
        try {
          await page.goto(`${base}/motion-v1.28.0.html`); await adapter(page, 'motion');
          assert.equal(await page.locator('#record-consent, #test-consent').count(), 0);
          await tab(page, 'capture');
          assert.equal(await page.locator('[data-vision-panel="capture"] [data-recording-delay-input]').inputValue(), '3');
          await setting(page, 'capture', 2); await page.locator('#start-camera').click();
          await page.waitForFunction(() => window.editor.camera.isRunning);
          assert.equal(await page.locator('#record-example').isDisabled(), false, 'camera starts -> recording can be requested before full-body lock');
          assert.match(await page.locator('[data-vision-panel="capture"] [data-feedback-title]').textContent(), /Waiting for fresh tracking/);
          checks.push('guided readiness and captured-frame feedback');
          await page.locator('#record-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await page.screenshot({ path: imageName('motion-countdown') });
          await page.locator('#cancel-countdown').click(); await wait(2100);
          assert.equal((await snapshot(page)).recorder, 'idle'); checks.push('motion cancel captures nothing');
          await tab(page, 'capture'); await setting(page, 'capture', 1);
          await recordStart(page, '#record-example', { waiting: true });
          await wait(3200); await page.locator('#active-stop').click();
          await page.waitForFunction(() => !!window.editor.state.pendingReview); await tab(page, 'examples');
          assert.equal(await page.locator('[data-training-feedback="review"]').getAttribute('data-state'), 'clear');
          assert.match(await page.locator('[data-training-feedback="review"] [data-feedback-facts]').textContent(), /1 complete cycle/);
          checks.push('body review uses original timing and complete cycles');
          assert.equal(await page.locator('#save-example').isDisabled(), true);
          await page.locator('#coach-replay').click(); await page.waitForFunction(() => window.editor.state.reviewComplete);
          await tab(page, 'examples'); await page.locator('#save-example').click();
          await page.waitForFunction(() => document.getElementById('app-status').textContent.includes('saved'));
          checks.push('motion missing-track wait -> actual capture -> full replay -> save');
          await tab(page, 'recognizer');
          await page.locator('#prepare-recognizer').click(); await page.waitForFunction(() => !!window.editor.state.model);
          await tab(page, 'test'); await recordStart(page, '#start-test');
          await wait(500); await page.locator('#active-stop').click(); checks.push('motion test has its own countdown');
          await tab(page, 'capture'); await page.locator('#record-example').click();
          await page.evaluate(() => window.dispatchEvent(new Event('blur'))); await wait(1200);
          assert.equal((await snapshot(page)).recorder, 'idle'); assert.equal((await snapshot(page)).countdown.phase, 'idle');
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          checks.push('motion focus-loss fences delayed start');
          // A delayed optional-video startup must be canceled too, not just
          // the visible countdown. Resolve its late promise after Cancel.
          await page.evaluate(async () => {
            const { MotionVideoCapture } = await import('./motion-video-capture-v1.28.0.js');
            window.originalVideoStart = MotionVideoCapture.prototype.start;
            window.videoStarts = 0;
            MotionVideoCapture.prototype.start = function () {
              window.videoStarts++; return new Promise(resolve => { window.resolveVideoStart = resolve; });
            };
          });
          await tab(page, 'capture'); await page.locator('#record-video').check();
          await page.locator('#record-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          assert.equal(await page.evaluate(() => window.videoStarts), 0);
          await page.waitForFunction(() => window.videoStarts === 1); await page.locator('#active-stop').click();
          assert.equal(await page.locator('#active-controls').isVisible(), false);
          await page.evaluate(async () => {
            window.resolveVideoStart({ captureStartMs: performance.now() });
            const { MotionVideoCapture } = await import('./motion-video-capture-v1.28.0.js');
            MotionVideoCapture.prototype.start = window.originalVideoStart;
          });
          await wait(100); assert.equal((await snapshot(page)).recorder, 'idle');
          await tab(page, 'capture'); await page.locator('#record-video').uncheck(); checks.push('optional video waits for countdown and late startup is fenced by Cancel');
          const savedBodyModel = await page.evaluate(() => window.editor.state.model.model_id);
          await recordStart(page, '#record-example'); await wait(2600); await page.locator('#active-stop').click();
          await page.waitForFunction(() => !!window.editor.state.pendingReview); await tab(page, 'examples');
          const discardedBodyId = await page.evaluate(() => window.editor.state.pendingReview.sample_id);
          await page.locator('#retry-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          assert.equal(await page.evaluate(() => !!window.editor.state.pendingReview), false);
          assert.equal(await page.locator('#motion-label').inputValue(), 'Jumping jacks');
          await page.waitForFunction(() => window.editor.recorder.state === 'recording');
          assert.notEqual(await page.evaluate(() => window.editor.recorder.snapshot().sampleId), discardedBodyId);
          assert.equal(await page.evaluate(() => window.editor.state.model.model_id), savedBodyModel);
          checks.push('motion retry creates fresh evidence and preserves saved learning');
          await page.locator('#active-stop').click(); await page.waitForFunction(() => window.editor.recorder.state === 'invalid');
          await tab(page, 'capture');
          assert.match(await page.locator('[data-vision-panel="capture"] [data-feedback-title]').textContent(), /Recording interrupted/);
          await page.locator('#retry-capture').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await page.locator('#cancel-countdown').click(); checks.push('interrupted capture has a working fresh retry');
          const standing = await page.evaluate(async () => {
            const { makeMotionSample } = await import('./motion-fixtures-v1.28.0.js');
            return makeMotionSample({ source: 'camera', kind: 'standing', durationMs: 2200, seed: 9876, label: 'Stationary capture check' });
          });
          await tab(page, 'examples');
          await page.locator('#import-example').setInputFiles({ name: 'standing.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(standing)) });
          await page.waitForFunction(() => window.editor.state.pendingReview?.label === 'Stationary capture check');
          assert.equal(await page.locator('[data-training-feedback="review"]').getAttribute('data-state'), 'retry');
          assert.equal(await page.locator('#retry-example').isVisible(), false, 'imported evidence cannot be overwritten by Retry');
          await page.locator('#coach-replay').click(); await page.waitForFunction(() => window.editor.state.reviewComplete);
          await tab(page, 'examples'); assert.equal(await page.locator('#save-example').isDisabled(), false);
          await page.locator('#discard-recording').click(); checks.push('quality warnings are advisory and imported evidence remains original');
          await viewFits(page, viewport);

          await page.goto(`${base}/hand-training-v1.28.0.html`); await adapter(page, 'hand');
          await page.waitForFunction(() => document.getElementById('storage-note').textContent.startsWith('Reviewed examples'));
          assert.equal(await page.locator('#record-consent, #test-consent, #prepare-recognizer').count(), 0);
          assert.equal(await page.locator('#tab-capture').innerText(), 'Teach'); assert.equal(await page.locator('#tab-recognizer').innerText(), 'Try it');
          await tab(page, 'capture');
          assert.equal(await page.locator('[data-vision-panel="capture"] [data-recording-delay-input]').inputValue(), '1');
          await page.locator('#new-profile').click(); await page.locator('#profile-name').fill('Editor verification');
          await page.locator('#save-profile').click(); await page.waitForFunction(() => !!window.editor.state.profileId);
          await page.locator('#motion-name').fill('My pinch'); await page.locator('#start-camera').click();
          await page.waitForFunction(() => window.editor.camera.running);
          await tab(page, 'capture');
          assert.match(await page.locator('[data-vision-panel="capture"] [data-feedback-title]').textContent(), /Waiting for fresh tracking/);
          checks.push('hand coach checks fresh selected-hand tracking');
          await page.locator('#record-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await tab(page, 'capture'); await page.locator('#stop-camera').focus(); await page.locator('#stop-camera').press('Enter'); await wait(1100);
          assert.equal((await snapshot(page)).recorder, 'idle'); assert.equal((await snapshot(page)).countdown.phase, 'idle');
          checks.push('hand Stop camera cancels a pending recording');
          await page.locator('#start-camera').click(); await page.waitForFunction(() => window.editor.camera.running);
          await recordStart(page, '#record-example', { waiting: true }); await wait(1750); await page.locator('#dock-stop').click();
          await page.waitForFunction(() => !!window.editor.state.review); await tab(page, 'examples');
          assert.equal(await page.locator('[data-training-feedback="review"]').getAttribute('data-state'), 'clear');
          const discardedHand = await page.evaluate(() => ({ id: window.editor.state.review.sample.sample_id, label: window.editor.state.review.sample.label, hand: window.editor.state.review.sample.hand }));
          await page.locator('#retry-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          assert.equal(await page.locator('#motion-name').inputValue(), discardedHand.label);
          assert.equal(await page.locator('#training-hand').inputValue(), discardedHand.hand);
          await page.waitForFunction(() => window.editor.recorder.state === 'recording'); await wait(1750); await page.locator('#dock-stop').click();
          await page.waitForFunction(() => !!window.editor.state.review); await tab(page, 'examples');
          assert.notEqual(await page.evaluate(() => window.editor.state.review.sample.sample_id), discardedHand.id);
          assert.equal(await page.evaluate(() => window.editor.state.samples.length), 0);
          checks.push('hand retry preserves setup, resets review, and never saves the discarded example');
          assert.equal(await page.locator('#save-sample').isDisabled(), true);
          await page.locator('#review-replay').click(); await page.waitForFunction(() => window.editor.state.review?.reviewed);
          await tab(page, 'examples'); await page.locator('#save-sample').click();
          await page.waitForFunction(() => !!window.editor.state.model && window.editor.state.samples.length === 1);
          const taught = await snapshot(page); assert.deepEqual(taught.labels, ['My pinch']);
          await tab(page, 'recognizer'); await page.screenshot({ path: imageName('hand-ready-to-try') });
          assert.match(await page.locator('#model-status').innerText(), /Ready to try/);
          checks.push('hand Teach -> review -> Save automatically learns');
          await page.evaluate(() => { window.handVariant = 13; });
          await recordStart(page, '#record-attempt'); await wait(1550); await page.locator('#dock-stop').click();
          await page.waitForFunction(() => window.editor.state.evaluations.length === 1);
          assert.equal((await snapshot(page)).samples, 1); assert.equal((await snapshot(page)).model, taught.model);
          checks.push('hand fresh test countdown; results never become training examples');
          await tab(page,'recognizer');await page.locator('#practice-coach').waitFor({state:'visible'});
          await page.screenshot({path:imageName('practice-adjustment')});
          assert.match(await page.locator('#practice-progress').innerText(),/1 fresh attempts/);
          assert.match(await page.locator('#practice-adjustment').innerText(),/./);
          await page.locator('#practice-teach').click();await tab(page,'examples');
          assert.equal(await page.locator('#save-sample').isDisabled(),true);
          assert.equal((await snapshot(page)).samples,1);await page.locator('#discard-sample').click();
          checks.push('practice guidance and progress; promotion requires explicit full review');
          await tab(page, 'examples'); await page.locator('[data-sample-action="Rename"]').click();
          await page.locator('#relabel-name').fill('My gentle pinch'); await page.locator('#relabel-save').click();
          await page.waitForFunction(() => window.editor.state.model?.labels[0] === 'My gentle pinch');
          assert.notEqual((await snapshot(page)).model, taught.model); checks.push('hand rename rebuilds learning');
          const cameraProfile = (await snapshot(page)).profile;
          await tab(page, 'capture'); await page.locator('#training-source').selectOption('simulated');
          await page.waitForFunction(() => window.editor.state.source === 'simulated' && !window.editor.state.model);
          await page.locator('#record-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await page.waitForFunction(() => !!window.editor.state.review); await tab(page, 'examples');
          await stage(page); await page.locator('#replay-sample').click(); await page.waitForFunction(() => window.editor.state.review?.reviewed);
          await tab(page, 'examples'); await page.locator('#save-sample').click(); await page.waitForFunction(() => window.editor.state.model?.source === 'simulated');
          checks.push('simulated teaching has countdown and separate model');
          await tab(page, 'capture'); await page.locator('#training-source').selectOption('camera');
          await page.waitForFunction(() => window.editor.state.model?.source === 'camera');
          assert.equal((await snapshot(page)).samples, 1); checks.push('camera learning preserved across source changes');
          await page.reload(); await adapter(page, 'hand'); await page.waitForFunction(() => !!window.editor.state.model);
          assert.equal((await snapshot(page)).profile, cameraProfile); assert.deepEqual((await snapshot(page)).labels, ['My gentle pinch']);
          assert.equal(await page.evaluate(() => window.editor.camera.running), false);
          await tab(page, 'capture'); assert.equal(await page.locator('[data-vision-panel="capture"] [data-recording-delay-input]').inputValue(), '1');
          checks.push('profile, learned examples and timer restored without camera restart');
          const backup = await page.evaluate(() => window.editor.store.exportProfile(window.editor.state.profileId));
          await tab(page, 'examples'); await page.locator('#profile-file').setInputFiles({ name: 'hand-backup.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(backup)) });
          await page.waitForFunction(id => !!window.editor.state.model && window.editor.state.profileId !== id, cameraProfile);
          assert.deepEqual((await snapshot(page)).labels, ['My gentle pinch']); checks.push('import learns into separate profile automatically');
          await page.locator('[data-sample-action="Delete"]').click();
          await page.waitForFunction(() => window.editor.state.samples.length === 0 && !window.editor.state.model);
          await tab(page, 'recognizer'); assert.equal(await page.locator('#record-attempt').isDisabled(), true);
          checks.push('deleting last example clears learning and disables test'); await viewFits(page, viewport);

          await tab(page,'capture');await page.locator('#profile-select').selectOption(cameraProfile);
          await page.waitForFunction(()=>window.editor.state.model?.source==='camera');
          await page.locator('#start-camera').click();await page.waitForFunction(()=>window.editor.camera.running);
          await page.evaluate(()=>{window.handVariant=19;window.feedEnabled=false;});
          await recordStart(page,'#record-attempt',{waiting:true});await wait(1550);await page.locator('#dock-stop').click();
          await page.waitForFunction(()=>!!window.editor.state.practice);await tab(page,'recognizer');
          await page.locator('#practice-moment').click();await tab(page,'examples');
          assert.equal(await page.locator('#save-sample').isVisible(),false);
          await page.locator('#discard-sample').click();await tab(page,'recognizer');
          await page.locator('#practice-teach').click();await tab(page,'examples');
          assert.equal(await page.locator('#save-sample').isDisabled(),true);
          await page.locator('#review-replay').click();await page.waitForFunction(()=>window.editor.state.review?.reviewed);
          await tab(page,'examples');await page.locator('#save-sample').click();
          await page.waitForFunction(()=>window.editor.state.samples.length===2&&!!window.editor.state.model&&!window.editor.state.practice);
          assert.deepEqual((await snapshot(page)).labels,['My gentle pinch']);
          await tab(page,'recognizer');await page.screenshot({path:imageName('guided-hand-practice')});
          assert.match(await page.locator('#practice-progress').innerText(),/Record a fresh attempt/);
          checks.push('practice moment replay never saves or trains','explicit replay and Save can teach a practice take','learning changes reset scoped practice progress');
          checks.push('Start recording labels remain stable across held clicks and UI refreshes');

          // Use the reviewed body example just captured in this same browser.
          await page.locator('[data-vision-workspace-select]').selectOption('compare');
          await page.waitForURL('**/compare-v1.28.0.html'); await adapter(page, 'compare');
          assert.equal(await page.locator('#record-consent').count(), 0);
          await page.waitForFunction(() => document.querySelectorAll('#reference-select option[value]:not([value=""])').length > 0);
          await tab(page, 'reference');
          const referenceValue = await page.locator('#reference-select option').evaluateAll(options => options.find(option => option.value)?.value);
          await page.locator('#reference-select').selectOption(referenceValue); await page.locator('#load-reference').click();
          await page.waitForFunction(() => !!window.editor.state.referenceSample); await tab(page, 'capture');
          assert.equal(await page.locator('[data-vision-panel="capture"] [data-recording-delay-input]').inputValue(), '1');
          await page.locator('#start-camera').click(); await page.waitForFunction(() => window.editor.camera.isRunning);
          await page.locator('#record-attempt').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await page.locator('#active-stop').click(); await wait(1100); assert.equal((await snapshot(page)).recorder, 'idle');
          await tab(page, 'capture'); await recordStart(page, '#record-attempt', { waiting: true });
          await page.evaluate(() => { window.stopLabelMutations = 0; window.stopLabelObserver = new MutationObserver(records => { window.stopLabelMutations += records.length; }); window.stopLabelObserver.observe(document.getElementById('active-stop'), { childList: true, subtree: true }); });
          await wait(2600);
          assert.equal(await page.evaluate(() => { window.stopLabelObserver.disconnect(); return window.stopLabelMutations; }), 0, 'Stop label must remain stable while a user taps');
          await page.locator('#active-stop').click(); await page.waitForFunction(() => !!window.editor.state.attemptSample);
          await tab(page, 'capture');
          assert.equal(await page.locator('[data-training-feedback="review"]').getAttribute('data-state'), 'clear');
          assert.equal(await page.locator('#retry-example').isVisible(), true);
          checks.push('comparison review uses observed capture quality without requiring a teaching cycle');
          checks.push('comparison attempt uses saved timer, Cancel and valid-track wait','recording Stop label stays stable between user taps');
          const originalReference=await page.evaluate(()=>JSON.stringify(window.editor.state.referenceSample));
          await tab(page,'capture');await page.locator('#review-attempt').click();
          await page.waitForFunction(()=>!document.getElementById('accept-attempt').disabled);
          await tab(page,'capture');await page.locator('#accept-attempt').click();await stage(page);await page.locator('#compare-button').click();
          await tab(page,'analysis');await page.locator('#body-practice').waitFor({state:'visible'});
          assert.match(await page.locator('#body-practice-adjustment').innerText(),/./);
          assert.match(await page.locator('#body-practice-progress').innerText(),/1 fresh camera attempt/);
          assert.equal(await page.locator('#body-practice-moment').isVisible(),true);
          await page.locator('#body-practice-moment').click();
          assert.ok(Number(await page.locator('#comparison-position').inputValue())>0);
          await stage(page);await page.locator('#compare-button').click();await tab(page,'analysis');
          assert.match(await page.locator('#body-practice-progress').innerText(),/1 fresh camera attempt/);
          await page.locator('#body-practice-clear').click();assert.match(await page.locator('#body-practice-progress').innerText(),/0 fresh camera attempts/);
          await stage(page);await page.locator('#compare-button').click();await tab(page,'analysis');
          assert.match(await page.locator('#body-practice-progress').innerText(),/0 fresh camera attempts/);
          await tab(page,'saved');await page.locator('#save-comparison').click();
          await page.waitForFunction(()=>document.getElementById('comparison-count').textContent==='1');
          await tab(page,'analysis');assert.equal(await page.locator('#body-practice-retry').isDisabled(),true);
          assert.equal(await page.evaluate(()=>JSON.stringify(window.editor.state.referenceSample)),originalReference);
          checks.push('body practice explains an observed difference and inspects the relevant phase','repeat comparisons never inflate fresh session progress','clearing progress cannot recount an old take','practice preserves the training reference and saved comparisons');
          await viewFits(page, viewport); await page.screenshot({ path: imageName('compare-review') });
          checks.push('approval sections removed in all editors','saved countdown shared across all editors','current workspace navigation and responsive layout');
          await tab(page, 'capture'); await page.locator('#discard-attempt').click();
          await page.goto(`${base}/index.html`);
          await page.waitForFunction(() => document.documentElement.dataset.appState === 'ready');
          assert.equal(await page.evaluate(() => document.documentElement.dataset.pinchVersion), '1.28.0');
          assert.equal(await page.evaluate(() => document.documentElement.dataset.pinchStartupVersion), '1.28.0');
          assert.equal(await page.locator('[data-workspace-link="hands"]').getAttribute('href'), './hand-training-v1.28.0.html');
          checks.push('default installation entry boots current Canvas and links current editors');
          checks.push('coach cues preserve responsive editor layout');
          assert.deepEqual(errors, []); assert.deepEqual(missing, []);
          report.push({ engine, viewport, status: 'passed', checks, errors, missing });
        } catch (error) {
          await page.screenshot({ path: imageName('failure') });
          await writeFile(join(results, 'failure.json'), JSON.stringify({ engine, viewport, message: error.message, checks, errors, missing, state: await snapshot(page).catch(() => null) }, null, 2));
          throw error;
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
  await writeFile(join(results, 'editors.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.map(({ engine, viewport, status, checks }) => ({ engine, viewport, status, checks: checks.length }))));
} finally { await new Promise(r => server.close(r)); }

