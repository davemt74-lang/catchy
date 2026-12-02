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
    const module = await import(`./${name}-app-v1.20.1.js`);
    window.editor = module.handTrainingEditor || module.comparisonEditor || module.motionEditor;
    window.feedEnabled = false; window.handVariant = 4;
    const camera = window.editor.camera;
    const trackers = workspace === 'hand' ? [camera.tracker] : [camera.handTracker, camera.bodyTracker];
    for (const tracker of trackers) {
      tracker.delegate = 'CPU'; tracker.start = async () => tracker;
      for (const method of ['stop', 'pauseProcessing', 'resumeProcessing', 'requestFrame']) tracker[method] = () => {};
    }
    if (workspace === 'hand') {
      const { makeHandTrainingDemo } = await import('./personal-hand-training-v1.20.1.js');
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
      const { makeMotionFrames } = await import('./motion-fixtures-v1.20.1.js');
      const frames = makeMotionFrames({ seed: 6, cycles: 1 });
      window.feedInterval = setInterval(() => {
        if (!window.feedEnabled) return;
        const start = window.editor.recorder.state === 'recording' ? window.editor.recorder.startedAt : window.editor.state.testRun?.startedAt;
        const elapsed = start ? performance.now() - start : 0;
        const frame = frames[Math.min(frames.length - 1, Math.floor(elapsed / 50))];
        camera._acceptBody({ landmarks: [frame.body.landmarks] }, { timestamp: performance.now(), width: 640, height: 480 });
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
  await page.locator(button).click();
  await page.locator('#recording-countdown').waitFor({ state: 'visible' });
  assert.equal(await page.evaluate(() => window.editor.recorder.state === 'recording' || !!window.editor.state.testRun), false);
  if (waiting) {
    await page.waitForFunction(() => window.editor.state.countdown.phase === 'waiting');
    assert.equal(await page.evaluate(() => window.editor.recorder.frames.length), 0);
    await page.evaluate(() => { window.feedEnabled = true; });
  }
  await page.waitForFunction(() => window.editor.recorder.state === 'recording' || !!window.editor.state.testRun);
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
          await page.goto(`${base}/motion-v1.20.1.html`); await adapter(page, 'motion');
          assert.equal(await page.locator('#record-consent, #test-consent').count(), 0);
          await tab(page, 'capture');
          assert.equal(await page.locator('[data-vision-panel="capture"] [data-recording-delay-input]').inputValue(), '3');
          await setting(page, 'capture', 2); await page.locator('#start-camera').click();
          await page.waitForFunction(() => window.editor.camera.isRunning);
          assert.equal(await page.locator('#record-example').isDisabled(), false, 'camera starts -> recording can be requested before full-body lock');
          await page.locator('#record-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await page.screenshot({ path: imageName('motion-countdown') });
          await page.locator('#cancel-countdown').click(); await wait(2100);
          assert.equal((await snapshot(page)).recorder, 'idle'); checks.push('motion cancel captures nothing');
          await tab(page, 'capture'); await setting(page, 'capture', 1);
          await recordStart(page, '#record-example', { waiting: true });
          await wait(3200); await page.locator('#active-stop').click();
          await page.waitForFunction(() => !!window.editor.state.pendingReview); await tab(page, 'examples');
          assert.equal(await page.locator('#save-example').isDisabled(), true);
          await stage(page); await page.locator('#replay-example').click(); await page.waitForFunction(() => window.editor.state.reviewComplete);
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
            const { MotionVideoCapture } = await import('./motion-video-capture-v1.20.1.js');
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
            const { MotionVideoCapture } = await import('./motion-video-capture-v1.20.1.js');
            MotionVideoCapture.prototype.start = window.originalVideoStart;
          });
          await wait(100); assert.equal((await snapshot(page)).recorder, 'idle');
          await tab(page, 'capture'); await page.locator('#record-video').uncheck(); checks.push('optional video waits for countdown and late startup is fenced by Cancel');
          await viewFits(page, viewport);

          await page.goto(`${base}/hand-training-v1.20.1.html`); await adapter(page, 'hand');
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
          await page.locator('#record-example').click(); await page.locator('#recording-countdown').waitFor({ state: 'visible' });
          await tab(page, 'capture'); await page.locator('#stop-camera').focus(); await page.locator('#stop-camera').press('Enter'); await wait(1100);
          assert.equal((await snapshot(page)).recorder, 'idle'); assert.equal((await snapshot(page)).countdown.phase, 'idle');
          checks.push('hand Stop camera cancels a pending recording');
          await page.locator('#start-camera').click(); await page.waitForFunction(() => window.editor.camera.running);
          await recordStart(page, '#record-example', { waiting: true }); await wait(1750); await page.locator('#dock-stop').click();
          await page.waitForFunction(() => !!window.editor.state.review); await tab(page, 'examples');
          assert.equal(await page.locator('#save-sample').isDisabled(), true);
          await stage(page); await page.locator('#replay-sample').click(); await page.waitForFunction(() => window.editor.state.review?.reviewed);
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

          // Use the reviewed body example just captured in this same browser.
          await page.locator('[data-vision-workspace-select]').selectOption('compare');
          await page.waitForURL('**/compare-v1.20.1.html'); await adapter(page, 'compare');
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
          await tab(page, 'capture'); await recordStart(page, '#record-attempt', { waiting: true }); await wait(2600);
          await page.locator('#active-stop').click(); await page.waitForFunction(() => !!window.editor.state.attemptSample);
          checks.push('comparison attempt uses saved timer, Cancel and valid-track wait');
          await viewFits(page, viewport); await page.screenshot({ path: imageName('compare-review') });
          checks.push('approval sections removed in all editors','saved countdown shared across all editors','current workspace navigation and responsive layout');
          await tab(page, 'capture'); await page.locator('#discard-attempt').click();
          await page.goto(`${base}/index.html`);
          await page.waitForFunction(() => document.documentElement.dataset.appState === 'ready');
          assert.equal(await page.evaluate(() => document.documentElement.dataset.pinchVersion), '1.20.1');
          assert.equal(await page.evaluate(() => document.documentElement.dataset.pinchStartupVersion), '1.20.1');
          assert.equal(await page.locator('[data-workspace-link="hands"]').getAttribute('href'), './hand-training-v1.20.1.html');
          checks.push('default installation entry boots current Canvas and links current editors');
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
