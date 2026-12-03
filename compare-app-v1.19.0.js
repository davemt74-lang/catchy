import {localAccountKey} from './account-context-v1.19.0.js';
import { guideBodyPractice, BodyPracticeSession } from './body-practice-v1.19.0.js';
import { trainingReadiness, trainingLiveFeedback, inspectTrainingRecording, TrainingFeedbackView } from './training-feedback-v1.19.0.js';
import { mountRecordingCountdown } from './recording-countdown-v1.19.0.js';
import { MotionCamera } from './motion-camera-v1.19.0.js';
import { MotionView } from './motion-view-v1.19.0.js';
import { MotionRecorder } from './motion-recorder-v1.19.0.js';
import { MotionStore } from './motion-storage-v1.19.0.js';
import { MotionVideoStore } from './motion-video-storage-v1.19.0.js';
import { importMotionSample, validateMotionSample, BODY_LANDMARK_NAMES } from './motion-contract-v1.19.0.js';
import { importVideoBundle, VIDEO_LIMITS } from './motion-video-contract-v1.19.0.js';
import { bodyFeatures, motionFingerprint } from './motion-recognition-v1.19.0.js';
import { makeMotionSample } from './motion-fixtures-v1.19.0.js';
import { analyzeComparisonSample, createComparisonTimeline, comparisonFrameAt } from './motion-comparison-v1.19.0.js';
import { ComparisonSession } from './motion-comparison-session-v1.19.0.js';
import { ComparisonStore, importComparisonBundle, exportComparisonBundle, COMPARISON_STORAGE_LIMITS } from './motion-comparison-storage-v1.19.0.js';
import { ComparisonView } from './motion-comparison-view-v1.19.0.js';
import { initVisionLabShell } from './vision-lab-shell-v1.19.0.js';

// This host owns controls and camera lifecycle. Comparison never calls the
// recognizer, live-event publisher, evaluation ledger, or training-store writes.
const $ = id => document.getElementById(id);
let labShell = initVisionLabShell({ workspace: 'compare', initial: 'reference' });
// Preserve the text node between status refreshes so WebKit can finish a tap.
const text = (id, value) => { const node = $(id), next = String(value); if (node.textContent !== next) node.textContent = next; };
const now = () => performance.now();
const clone = value => structuredClone(value);
const seconds = ms => `${(ms / 1000).toFixed(2)} s`;
const human = value => String(value || '').replaceAll('-', ' ');
const preferenceKey = localAccountKey('pinch-motion-preferences-v1');
let preferences = { mirror: true, keepCamera: true };
try { const saved = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
  for (const key of ['mirror', 'keepCamera']) if (typeof saved[key] === 'boolean') preferences[key] = saved[key];
} catch { /* A storage restriction does not prevent local review. */ }
function savePreferences() { try { const previous = JSON.parse(localStorage.getItem(preferenceKey) || '{}');
  localStorage.setItem(preferenceKey, JSON.stringify({ ...previous, ...preferences }));
} catch { status('These display settings apply for this visit; browser preference storage is unavailable.', 'warning'); } }
function status(message, tone = '') { text('app-status', message); $('app-status').dataset.tone = tone; }
function fail(error) { status(error?.message || String(error), 'error'); refreshButtons(); }
function guard(callback) { return (...args) => Promise.resolve().then(() => callback(...args)).catch(fail); }
function element(tag, content, className) { const node = document.createElement(tag); if (content !== undefined) node.textContent = String(content); if (className) node.className = className; return node; }
function download(name, content) { const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const a = element('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }

const trainingStores = { camera: new MotionStore({name:localAccountKey('pinch-motion-examples-v2')}), simulated: new MotionStore({ allowSimulated: true,name:localAccountKey('pinch-motion-practice-v2') }) };
const videoStores = { camera: new MotionVideoStore({name:localAccountKey('pinch-motion-video-v1')}), simulated: new MotionVideoStore({ allowSimulated: true,name:localAccountKey('pinch-motion-video-practice-v1') }) };
const comparisonStores = { camera: new ComparisonStore({name:localAccountKey('pinch-motion-comparisons-v1')}), simulated: new ComparisonStore({ allowSimulated: true,name:localAccountKey('pinch-motion-comparisons-practice-v1') }) };
let recordingDelay,reviewFeedback=null,captureIssue=null,canRetryAttempt=false;
const feedbackView=new TrainingFeedbackView();
const practiceSession=new BodyPracticeSession();
let sourceMode = 'camera', session = new ComparisonSession({ clock: now });
let referenceSample = null, attemptSample = null, report = null, referenceCandidate = null, pendingImportBundle = null;
let referenceReview = null, playback = null, currentFrame = null, referenceRows = [], comparisonRows = [];
let operation = null, generation = 0, referenceRefresh = 0, historyRefresh = 0, lastUI = 0, position = 0;
let referenceAnalysis = null, attemptAnalysis = null, attemptOrigin = '', suggestion = null, disposed = false, timeline = null, animationFrame = null;
let stageMode = 'comparison', timelineReview = false, lastPairTimes = { referenceMs: 0, attemptMs: null }, timelineKey = '';
const timelineNodes = { reference: null, attempt: null, capture: null };
const recorder = new MotionRecorder({ clock: now });
const liveView = new MotionView({ canvas: $('live-canvas'), video: $('camera-video') });
const comparisonView = new ComparisonView({ referenceCanvas: $('reference-canvas'), attemptCanvas: $('attempt-canvas'), ghostCanvas: $('ghost-canvas') });
const camera = new MotionCamera({ video: $('camera-video'), onFrame: receiveCameraFrame, onInterruption: interrupted,
  onStatus: value => { text('tracking-status', value.message || human(value.state)); if (value.state === 'error') status(value.message, 'error'); refreshButtons(); } });
camera.configure({ displayMirrored: preferences.mirror, keepCameraOnBlur: preferences.keepCamera });
$('display-mirror').checked = preferences.mirror; $('keep-camera').checked = preferences.keepCamera;

function focused() { return !document.hidden && document.hasFocus?.() !== false; }
function liveReady() { return sourceMode === 'camera' && camera.isRunning && camera.active && focused()
  && currentFrame?.source === 'camera' && currentFrame.participant_count === 1 && currentFrame.ownership !== 'ambiguous'
  && currentFrame.participant_ref && currentFrame.body && now() >= currentFrame.body.timestamp_ms
  && now() - currentFrame.body.timestamp_ms <= 600 && bodyFeatures(currentFrame).valid; }
function cameraReady() { return sourceMode==='camera'&&camera.isRunning&&camera.active&&focused(); }
recordingDelay=mountRecordingCountdown({
  isCurrent:context=>!disposed&&generation===context.generation&&cameraReady()&&camera.sessionId===context.sessionId&&referenceSample?.sample_id===context.referenceId,
  readiness:()=>({ready:!!liveReady(),message:'Show one person’s full body, including hands and feet. Recording starts when tracking is clear.'}),
  onStart:()=>beginRecording(),onChange:()=>refreshButtons(),
  onCancel:message=>{text('record-status',message);status(message);refreshButtons();},onError:fail,
});
function requestRecording() {
  captureIssue=null;
  if(blocked()||playback||!referenceSample||attemptSample||referenceCandidate||!cameraReady()||recordingDelay.timer.active)
    throw new Error('Choose a reviewed reference, start the camera, and finish the current item first.');
  recordingDelay.timer.request({seconds:recordingDelay.seconds,kind:'attempt',context:{generation,sessionId:camera.sessionId,referenceId:referenceSample.sample_id}});
  selectStage('live',{force:true});exposeStage();status('Countdown started. Get into position; nothing is recording yet.');
}
function captureBusy() { return recorder.state === 'recording'; }
function reviewBusy() { return !!referenceReview?.active || session.snapshot().reviewing; }
function blocked() { return !!operation || captureBusy() || reviewBusy() || !!recordingDelay?.timer.pending; }
function unsaved() { return session.hasUnsavedAttempt || !!referenceCandidate; }
function requireReplaceable() { if (blocked()) throw new Error('Finish the current operation first.');
  if (unsaved()) throw new Error('Save or discard the current attempt, or discard the imported reference, before replacing this comparison.'); }
function syncSession() {
  referenceSample = session.reference; attemptSample = session.attempt; report = session.report;
  referenceAnalysis = referenceSample ? analyzeComparisonSample(referenceSample) : null;
  attemptAnalysis = attemptSample ? analyzeComparisonSample(attemptSample) : null;
  reviewFeedback=attemptSample?inspectTrainingRecording(attemptSample):null;
  renderSelection(); renderReport(); refreshButtons();
}
function resetSession(mode) {
  if (mode !== sourceMode) camera.stop('source-change');
  captureIssue=null;reviewFeedback=null;canRetryAttempt=false;
  generation++; pausePlayback(); session.clear({ discard: true }); recorder.discard();
  // Remove the old source's actionable entries immediately. Asynchronous reads
  // may still be finishing, including from an earlier visit to this same mode.
  referenceRefresh++; historyRefresh++; referenceRows = []; comparisonRows = [];
  const pendingReference = element('option', 'Loading reviewed examples…'); pendingReference.value = '';
  $('reference-select').replaceChildren(pendingReference);
  $('saved-comparisons').replaceChildren(element('p', 'Loading comparisons for this source…', 'legal-note'));
  text('comparison-count', '0'); text('reference-status', 'Loading reviewed examples for this source…');
  text('storage-status', 'Opening private comparison storage for this source…');
  stageMode = 'comparison'; timelineReview = false; lastPairTimes = { referenceMs: 0, attemptMs: null };
  sourceMode = mode; session = new ComparisonSession({ clock: now, allowSimulated: mode === 'simulated' });
  referenceCandidate = referenceReview = pendingImportBundle = null;
  referenceSample = attemptSample = report = referenceAnalysis = attemptAnalysis = null;
  attemptOrigin = ''; suggestion = null; position = 0; currentFrame = null;
  $('recording-suggestion').hidden = true;
  $('simulation-banner').hidden = mode !== 'simulated'; $('leave-demo').hidden = mode !== 'simulated';
  comparisonView.clear(); liveView.clear(); renderSelection(); renderReport(); refreshButtons();
}

function refreshButtons() {
  const snapshot = session.snapshot(), busy = blocked(), review = reviewBusy(), hasAttempt = !!attemptSample;
  const replacing = busy || unsaved();
  $('start-camera').disabled = !!operation || captureBusy() || review || sourceMode !== 'camera' || camera.isRunning || camera.isStarting;
  $('stop-camera').disabled = !camera.isRunning && !camera.isStarting;
  $('record-attempt').disabled = busy || !!playback || !referenceSample || hasAttempt || !!referenceCandidate || !cameraReady();
  $('stop-recording').disabled = !captureBusy() && !recordingDelay?.timer.active;
  $('discard-attempt').disabled = !!operation || !hasAttempt && !referenceCandidate && !captureBusy() && recorder.state !== 'invalid';
  text('discard-attempt', snapshot.saved ? 'Close comparison' : 'Discard attempt');
  $('reference-select').disabled = replacing;
  $('load-reference').disabled = replacing || !$('reference-select').value;
  $('refresh-references').disabled = busy;
  $('import-reference').disabled = replacing;
  $('import-attempt').disabled = busy || !referenceSample || hasAttempt || !!referenceCandidate;
  $('replay-reference').disabled = !!operation || captureBusy() || snapshot.reviewing || !!referenceReview?.active || !referenceCandidate && !referenceSample;
  $('accept-reference').disabled = busy || !referenceCandidate || !referenceReview?.complete;
  $('review-attempt').disabled = busy || !hasAttempt || !!referenceCandidate;
  $('pause-attempt').disabled = !review;
  $('accept-attempt').disabled = busy || !snapshot.reviewComplete || snapshot.accepted || !!referenceCandidate;
  $('compare-button').disabled = busy || !snapshot.accepted || !!referenceCandidate;
  $('reference-cycle').disabled = busy || !snapshot.accepted || !referenceAnalysis?.cycles.length;
  $('attempt-cycle').disabled = busy || !snapshot.accepted || !attemptAnalysis?.cycles.length;
  $('alignment-mode').disabled = busy || !report;
  $('play-comparison').disabled = busy || !report || !!playback;
  $('pause-comparison').disabled = !playback;
  for (const id of ['comparison-position', 'previous-frame', 'next-frame']) $(id).disabled = busy || !report || timelineReview;
  $('save-comparison').disabled = busy || !report || snapshot.saved;
  $('export-comparison').disabled = busy || !report;
  $('import-comparison').disabled = replacing;
  $('load-demo').disabled = busy || unsaved();
  $('leave-demo').disabled = busy || unsaved();
  $('display-mirror').disabled = captureBusy() || !!recordingDelay?.timer.active;
  $('accept-suggestion').disabled = !!operation || captureBusy() || review;
  $('active-controls').hidden = !captureBusy() && !review && !playback;
  $('compare-transport').dataset.active = String(captureBusy() || review || !!playback);
  $('compare-transport').dataset.capturing = String(captureBusy());
  text('active-title', captureBusy() ? 'Recording comparison attempt' : review ? 'Reviewing original skeleton' : 'Comparing recorded movement');
  text('active-detail', captureBusy() ? `${seconds(recorder.durationMs)} / 15 s · not saved` : 'Local replay · no live actions');
  text('active-stop', captureBusy() ? 'Stop recording' : 'Pause');
  for (const button of $('saved-comparisons').querySelectorAll?.('button') || []) button.disabled = busy || unsaved();
  if(recordingDelay?.timer.active){const countdown=recordingDelay.timer.snapshot();$('active-controls').hidden=false;text('active-title',countdown.phase==='waiting'?'Waiting for tracking':`Recording in ${countdown.remaining}`);text('active-detail',countdown.message);text('active-stop','Cancel');text('record-status',countdown.message);}
  updateStageControls(); updateEvidenceTimeline();renderTrainingFeedback();
  $('body-practice-moment').disabled=busy||!report;
  $('body-practice-retry').disabled=busy||!attemptSample||!canRetryAttempt||snapshot.saved;
  $('body-practice-teach').disabled=busy||unsaved();
  $('body-practice-clear').disabled=busy||!report;
}


/** Stage selection changes presentation only. Required review stays visible. */
function updateStageControls() {
  const locked = captureBusy() || reviewBusy();
  $('live-view').hidden = stageMode !== 'live';
  $('comparison-view').hidden = stageMode !== 'comparison';
  $('ghost-panel').hidden = stageMode !== 'overlay';
  $('show-ghost').checked = stageMode === 'overlay';
  for (const [id, value] of [['view-live', 'live'], ['view-comparison', 'comparison']]) {
    $(id).setAttribute('aria-pressed', String(stageMode === value)); $(id).disabled = locked;
  }
  $('show-ghost').disabled = locked;
  const live = stageMode === 'live', simulated = sourceMode === 'simulated';
  text('source-badge', simulated ? 'SIMULATED PRACTICE' : camera.isRunning ? live ? 'LIVE CAMERA' : 'CAMERA CONNECTED' : camera.isStarting ? 'STARTING CAMERA' : 'CAMERA OFF');
  $('source-badge').dataset.source = simulated ? 'simulated' : camera.isRunning ? 'camera' : 'off';
  const label = live ? simulated ? 'CAMERA OFF · SIMULATION' : camera.isRunning ? 'LIVE CAMERA' : 'CAMERA OFF'
    : simulated ? 'SIMULATED REPLAY' : 'RECORDED SKELETONS';
  text('stage-source-label', `${label}${stageMode === 'overlay' ? ' · OVERLAY' : ''}`);
  $('stage-source-label').dataset.source = live ? camera.isRunning ? 'camera' : 'off' : simulated ? 'simulated' : 'replay';
  $('comparison-position').setAttribute('aria-disabled', String($('comparison-position').disabled));
}
function selectStage(mode, { force = false } = {}) {
  if (!['live', 'comparison', 'overlay'].includes(mode)) return false;
  if (!force && (captureBusy() || reviewBusy())) { updateStageControls(); return false; }
  if (!force && mode === 'live' && playback) pausePlayback();
  stageMode = mode; updateStageControls(); repaintStage(); return true;
}
function exposeStage() {
  if (window.matchMedia?.('(max-width: 900px)').matches) labShell.setSidebarOpen(false);
}
function repaintStage() {
  if (disposed) return;
  if (stageMode === 'live') liveView.render(currentFrame, { source: sourceMode === 'camera' ? 'camera' : 'off',
    mirrored: preferences.mirror, videoVisible: true, now: now() });
  else renderPair(lastPairTimes.referenceMs, lastPairTimes.attemptMs);
}
function timelineDomain() {
  const reference = referenceCandidate || referenceSample, attempt = attemptSample;
  const capture = captureBusy();
  const phased = !capture && !timelineReview && !!report && report.status === 'compared' && $('alignment-mode').value === 'phase';
  const duration = capture ? 15000 : Math.max(reference?.frames.at(-1)?.t_ms || 0, attempt?.frames.at(-1)?.t_ms || 0);
  return { reference, attempt, capture, phased, duration };
}
function appendTimelineSegment(track, { label, start, end, left, right, gap = false }) {
  if (![start, end, left, right].every(Number.isFinite) || end < start || right < left || right === left && !gap) return null;
  const node = element('span', gap ? '' : label, gap ? 'compare-evidence-gap' : 'compare-evidence-segment');
  node.style.left = `${Math.max(0, left) * 100}%`; node.style.width = gap && right === left ? '2px' : `${Math.max(0, Math.min(1, right) - Math.max(0, left)) * 100}%`;
  node.dataset.startMs = String(start); node.dataset.endMs = String(end);
  node.title = `${label}: original ${seconds(start)}–${seconds(end)}`;
  track.append(node); return node;
}
function buildEvidenceTracks(model) {
  const { reference, attempt, capture, phased, duration } = model;
  const key = JSON.stringify([reference?.sample_id, reference?.frames.length, attempt?.sample_id, attempt?.frames.length,
    report?.comparison_id, report?.selected?.reference_cycle, report?.selected?.attempt_cycle, sourceMode, capture, phased, duration]);
  if (key === timelineKey) return;
  timelineKey = key; timelineNodes.capture = null;
  $('timeline-ruler').replaceChildren();
  const marks = phased ? ['Start', 'Opening → open', 'Open → return', 'End']
    : duration > 0 ? [0, .25, .5, .75, 1].map(fraction => seconds(duration * fraction)) : ['—', '—', '—', '—', '—'];
  for (const mark of marks) $('timeline-ruler').append(element('span', mark));
  text('timeline-domain', capture ? 'Capture · original elapsed time' : phased ? 'Phase aligned · two original clocks' : 'Original elapsed time');
  for (const [side, sample] of [['reference', reference], ['attempt', attempt]]) {
    const track = $(`${side}-track`); track.replaceChildren();
    const length = sample?.frames.at(-1)?.t_ms || 0;
    if (side === 'attempt' && capture) {
      timelineNodes.capture = appendTimelineSegment(track, { label: 'Recording skeleton…', start: 0, end: 15000, left: 0, right: 1 });
      timelineNodes.capture.style.width = '0%';
    } else if (sample && phased) {
      const phases = report[side].cycles[report.selected[`${side}_cycle`]].phases;
      phases.forEach((phase, index) => appendTimelineSegment(track, { label: human(phase.id), start: phase.start_ms,
        end: phase.end_ms, left: index / 3, right: (index + 1) / 3 }));
    } else if (sample && duration > 0) {
      appendTimelineSegment(track, { label: `${sample.label} · ${seconds(length)}`, start: 0, end: length, left: 0, right: length / duration });
    } else track.append(element('span', side === 'reference' ? 'No reference loaded' : 'No attempt recorded', 'compare-track-empty'));
    const analysis = report?.[side] || (side === 'reference' ? referenceAnalysis : attemptAnalysis);
    for (const interval of sample ? analysis?.quality?.intervals || [] : []) {
      let start = interval.start_ms, end = interval.end_ms, left, right;
      if (phased) {
        const anchors = timeline.alignment, first = anchors[0][`${side}_ms`], last = anchors.at(-1)[`${side}_ms`];
        start = Math.max(first, start); end = Math.min(last, end); if (end < start) continue;
        left = timeline.progressAt(side, start); right = timeline.progressAt(side, end);
      } else { left = start / Math.max(1, duration); right = end / Math.max(1, duration); }
      appendTimelineSegment(track, { label: human(interval.reason), start, end, left, right, gap: true });
    }
    const cursor = element('span', '', 'compare-playhead'); cursor.setAttribute('aria-hidden', 'true');
    track.append(cursor); timelineNodes[side] = cursor;
  }
}
function updateEvidenceTimeline() {
  const model = timelineDomain(); buildEvidenceTracks(model);
  const { capture, phased, duration } = model;
  let largest = 0;
  for (const side of ['reference', 'attempt']) {
    const ms = capture && side === 'attempt' ? recorder.durationMs
      : side === 'reference' ? lastPairTimes.referenceMs : lastPairTimes.attemptMs;
    const value = phased ? position : Number.isFinite(ms) ? ms / Math.max(1, duration) : 0;
    if (timelineNodes[side]) {
      timelineNodes[side].hidden = !Number.isFinite(ms) && !(capture && side === 'attempt');
      timelineNodes[side].style.left = `${Math.max(0, Math.min(1, value)) * 100}%`;
    }
    largest = Math.max(largest, Number.isFinite(ms) ? ms : 0);
  }
  if (timelineNodes.capture && capture) {
    timelineNodes.capture.style.width = `${Math.min(100, recorder.durationMs / 150)}%`;
    timelineNodes.capture.dataset.endMs = String(recorder.durationMs);
    timelineNodes.capture.title = `Recorded skeleton: ${seconds(recorder.durationMs)} / 15 s`;
  }
  if (!report || capture || timelineReview) $('comparison-position').value = String(Math.round(Math.min(1, largest / Math.max(1, duration)) * 1000));
  const review = reviewBusy();
  text('timeline-review-note', capture ? 'Recording · skeleton only' : review ? 'Full review · seeking locked' : timelineReview ? 'Review finished or paused · Play to compare' : report ? 'Compare original recorded evidence' : 'Replay fully before accepting.');
  if (!report || capture || timelineReview) text('timeline-status', capture ? `${seconds(recorder.durationMs)} / 15 s · not saved`
    : review ? `${referenceReview?.active ? 'Reference' : 'Attempt'} review · ${seconds(largest)}`
    : timelineReview ? `Original review position · ${seconds(largest)} · ${report ? 'press Play for comparison' : 'accept after full replay'}`
    : model.reference || model.attempt ? 'Original timestamps · seeking unlocks after acceptance and comparison' : 'Load a reference or record an attempt to see its timeline.');
  $('comparison-position').setAttribute('aria-valuetext', report && !timelineReview
    ? `Reference ${$('reference-time').textContent}; attempt ${$('attempt-time').textContent}` : $('timeline-status').textContent);
}

function sampleSummary(sample) { return `${sample.frames.length} observed frames · ${seconds(sample.frames.at(-1).t_ms)} · ${sample.source === 'simulated' ? 'simulated' : 'camera origin'} · temporary track ${sample.participant_ref}`; }
function cycleChoices(id, analysis) {
  const select = $(id), previous = Number(select.value || 0); select.replaceChildren();
  for (const cycle of analysis?.cycles || []) { const option = element('option', `Cycle ${cycle.index + 1} · ${seconds(cycle.duration_ms)}`); option.value = String(cycle.index); select.append(option); }
  if (!analysis?.cycles.length) { const option = element('option', 'No complete cycle'); option.value = '0'; select.append(option); }
  select.value = String(Math.min(previous, Math.max(0, (analysis?.cycles.length || 1) - 1)));
}
function renderTrainingFeedback() {
  const readiness=trainingReadiness({mode:'body',source:sourceMode,running:camera.isRunning,active:camera.active&&focused(),frame:currentFrame,now:now()});
  feedbackView.render('live',trainingLiveFeedback({readiness,countdown:recordingDelay?.timer.snapshot(),recording:captureBusy(),snapshot:recorder.snapshot(),issue:captureIssue,reviewing:!!attemptSample}));
  feedbackView.render('review',attemptSample?reviewFeedback:null);
  $('retry-example').hidden=!attemptSample||!canRetryAttempt||session.snapshot().saved;
  $('retry-example').disabled=!!operation||captureBusy()||!!recordingDelay?.timer.active;
  $('retry-capture').hidden=!captureIssue||!!attemptSample;
  $('retry-capture').disabled=!!operation||captureBusy()||!!recordingDelay?.timer.active;
}
function retryRecording() {
  if(operation||captureBusy()||recordingDelay.timer.active)throw new Error('Finish the current operation before Retry.');
  if(attemptSample&&(!canRetryAttempt||session.snapshot().saved))throw new Error('Start a new comparison to keep saved evidence unchanged.');
  discardAttempt();captureIssue=null;labShell.select('capture');
  if(cameraReady())requestRecording();else status('Start the camera, then choose Start recording to try again.');
}

function renderSelection() {
  const ref = referenceCandidate || referenceSample;
  text('reference-name', ref?.label || 'Choose a reviewed reference');
  text('reference-meta', ref ? sampleSummary(ref) : 'Reviewed examples remain unchanged.');
  text('attempt-name', attemptSample?.label || 'Record a fresh attempt');
  text('attempt-meta', attemptSample ? `${sampleSummary(attemptSample)} · ${attemptOrigin || 'recorded evidence'}` : 'Attempts are separate from training.');
  text('compare-reference-name', ref?.label || 'Reference');
  text('compare-attempt-name', attemptSample?.label || 'Attempt');
  cycleChoices('reference-cycle', referenceAnalysis); cycleChoices('attempt-cycle', attemptAnalysis);
  if (report) { $('reference-cycle').value = String(report.selected.reference_cycle); $('attempt-cycle').value = String(report.selected.attempt_cycle); }
  $('reference-video-link').hidden = true;
}

async function refreshReferences() {
  const token = ++referenceRefresh, mode = sourceMode, before = $('reference-select').value;
  const results = await Promise.allSettled([trainingStores[mode].list(), videoStores[mode].list()]);
  if (token !== referenceRefresh || mode !== sourceMode || disposed) return;
  const errors = results.filter(result => result.status === 'rejected');
  referenceRows = results.flatMap((result, index) => result.status === 'fulfilled' ? result.value.map(row => ({ ...row, storage: index ? 'video' : 'skeleton' })) : []);
  const counts = new Map(); for (const row of referenceRows) counts.set(row.sample_id, (counts.get(row.sample_id) || 0) + 1);
  // An ID in two storage families must be resolved before it can be a reference.
  referenceRows = referenceRows.filter(row => counts.get(row.sample_id) === 1);
  const select = $('reference-select'); select.replaceChildren();
  const empty = element('option', referenceRows.length ? 'Choose a reviewed example' : 'No saved examples in this source'); empty.value = ''; select.append(empty);
  for (const row of referenceRows) { const option = element('option', `${row.label} · ${seconds(row.duration_ms)}${row.has_video ? ' · video available' : ''} · ${row.sample_id.slice(0,8)}`);
    option.value = `${row.storage}:${row.sample_id}`; select.append(option); }
  if (referenceRows.some(row => `${row.storage}:${row.sample_id}` === before)) select.value = before;
  text('reference-status', errors.length ? `${errors.map(result => result.reason?.message || 'Storage unavailable').join(' ')} Import a reference or use a demo.`
    : [...counts.values()].some(count => count > 1) ? 'A duplicate sample ID exists in two stores; those ambiguous entries are excluded.'
      : `${referenceRows.length} reviewed ${mode === 'simulated' ? 'practice' : 'camera'} examples available. You can also import a skeleton or video backup.`);
  refreshButtons();
}
async function loadReference() {
  requireReplaceable(); const row = referenceRows.find(value => `${value.storage}:${value.sample_id}` === $('reference-select').value);
  if (!row) throw new Error('Choose an available reviewed example.');
  pausePlayback(); const token = ++generation, mode = sourceMode; operation = 'loading-reference'; refreshButtons();
  try { const item = await (row.storage === 'video' ? videoStores[mode] : trainingStores[mode]).get(row.sample_id);
    if (token !== generation || mode !== sourceMode || disposed) return;
    const sample = row.storage === 'video' ? item?.sample : item;
    if (!sample) throw new Error('This reference was deleted. Refresh the list.');
    timelineReview = false; session.setReference(sample, { reviewed: true }); referenceCandidate = referenceReview = pendingImportBundle = null; attemptOrigin = ''; syncSession();
    text('reference-review-status', 'Previously reviewed and saved. The comparison uses an unchanged snapshot.');
    text('attempt-review-status', 'Record or import a separate attempt, then replay and accept it.');
    if (row.has_video) $('reference-video-link').hidden = false;
    selectStage('comparison', { force: true }); renderPair(0, null); status('Reference loaded. Start the camera and explicitly record a new attempt.');
  } finally { if (token === generation) operation = null; refreshButtons(); }
}
async function sampleFromFile(file) {
  if (!file || file.size > VIDEO_LIMITS.maxBundleBytes) throw new Error('Choose a bounded skeleton JSON or recorded-video backup (at most 70 MiB).');
  const contents = await file.text(); let parsed; try { parsed = JSON.parse(contents); } catch { throw new Error('The selected file is not valid JSON.'); }
  if (parsed.contract === 'pinch.motion.video-bundle.v1') { const value = await importVideoBundle(contents); return validateMotionSample(value.sample || value.record?.sample); }
  return validateMotionSample(importMotionSample(contents));
}
async function importSample(file, role) {
  if (role === 'reference') requireReplaceable();
  else if (blocked() || !referenceSample || attemptSample || referenceCandidate) throw new Error('Choose a reference and discard the current attempt before importing.');
  pausePlayback(); let token = ++generation; operation = `importing-${role}`; refreshButtons();
  try { const sample = await sampleFromFile(file); if (token !== generation || disposed) return;
    if (role === 'reference') {
      const sourceChanged = sample.source !== sourceMode;
      if (sourceChanged) { resetSession(sample.source); token = generation; }
      session.clear({ discard: true }); timelineReview = false; referenceCandidate = sample; referenceReview = null; pendingImportBundle = null;
      referenceSample = attemptSample = report = referenceAnalysis = attemptAnalysis = null;
      text('reference-review-status', 'Imported original skeleton. Replay it fully, then Accept reference.');
      renderSelection(); renderReport(); selectStage('comparison', { force: true }); renderPair(0, null); labShell.select('reference'); status('Imported reference needs review. Video backups supply their original skeleton only.');
      if (sourceChanged) await Promise.allSettled([refreshReferences(), refreshHistory()]);
    } else { session.setAttempt(sample, { origin: sample.source === 'simulated' ? 'simulated' : 'imported' });
      attemptOrigin = 'Imported attempt · freshness not verified'; syncSession(); selectStage('comparison', { force: true }); renderPair(0, 0); labShell.select('capture');
      text('attempt-review-status', 'Replay the complete imported attempt, then Accept attempt.'); status('Attempt imported for comparison only. It was not added to training.'); }
  } finally { if (token === generation) operation = null; refreshButtons(); }
}

function beginReferenceReview() {
  if (blocked() || !focused()) throw new Error('Keep this page focused and finish the current operation before review.');
  const sample = referenceCandidate || referenceSample; if (!sample) throw new Error('Choose a reference first.');
  pausePlayback(); timelineReview = true; referenceReview = { sample, active: true, complete: false, at: 0, last: now() };
  selectStage('comparison', { force: true }); exposeStage();
  text('reference-review-status', 'Replaying the full reference from the beginning.'); renderPair(0, null); refreshButtons();
}
function acceptReference() {
  if (blocked() || !referenceCandidate || !referenceReview?.complete) throw new Error('Replay the entire reference before accepting it.');
  if (pendingImportBundle) { session.loadBundle(pendingImportBundle, { reviewed: false, saved: false }); attemptOrigin = 'Imported comparison · recorded origin preserved'; }
  else session.setReference(referenceCandidate, { reviewed: true });
  referenceCandidate = referenceReview = pendingImportBundle = null; syncSession(); renderPair(0, attemptSample ? 0 : null);
  text('reference-review-status', 'Reference accepted. Its original data remains unchanged.');
  if (attemptSample) text('attempt-review-status', 'Replay and accept the imported attempt before restoring its report.');
  status('Reference accepted. Record a fresh attempt or review the imported attempt.'); labShell.select('capture');
}
function beginAttemptReview() {
  if (blocked() || !focused() || referenceCandidate) throw new Error('Finish the current operation and keep this page focused before review.');
  pausePlayback(); session.beginReview(now()); timelineReview = true; selectStage('comparison', { force: true }); exposeStage(); text('attempt-review-status', 'Replaying the complete attempt. Accept remains a separate action.');
  renderPair(0, 0); refreshButtons();
}
function pauseReviews(reason = 'review-paused') {
  if (referenceReview?.active) { referenceReview.active = false; referenceReview.complete = false; text('reference-review-status', 'Review paused. Replay from the beginning before accepting.'); }
  if (session.snapshot().reviewing) { session.pauseReview(reason); text('attempt-review-status', 'Review interrupted. Replay from the beginning before accepting.'); }
  refreshButtons();
}
function acceptAttempt() {
  if (blocked() || referenceCandidate) throw new Error('Finish review before accepting the attempt.');
  session.acceptAttempt(); syncSession(); text('attempt-review-status', 'Attempt accepted for this comparison. It is not a training example.');
  status(report ? 'Imported comparison restored after review. Save remains a separate action.' : 'Attempt accepted. Compare the movements when ready.');
}
function beginRecording() {
  if (blocked() || playback || !referenceSample || attemptSample || referenceCandidate || !liveReady())
    throw new Error('Choose a reviewed reference and show one clear full-body track before recording starts.');
  recorder.discard(); const frame = currentFrame;
  recorder.begin({ label: referenceSample.label, consent: true, source: 'camera', sessionId: frame.session_id,
    participantRef: frame.participant_ref, imageAspect: frame.image_aspect, displayMirrored: preferences.mirror,
    extractor: frame.extractor, now: now() });
  selectStage('live', { force: true }); exposeStage();
  text('record-status', 'Recording only this comparison attempt. Begin closed, open fully, and return closed.');
  text('attempt-review-status', 'Not saved. Stop after the complete movement, then review.'); status('Recording a new comparison attempt.'); refreshButtons();
}
function receiveCameraFrame(frame) {
  if (sourceMode !== 'camera' || disposed) return;
  currentFrame = frame;
  if (captureBusy()) { recorder.observe(frame); syncRecording(); }
}
function syncRecording() {
  const snapshot = recorder.snapshot(); text('record-clock', `${(snapshot.durationMs / 1000).toFixed(1)} / 15 s`);
  $('record-progress').style.width = `${Math.min(100, snapshot.durationMs / 150)}%`;
  if (snapshot.state === 'review' && !attemptSample) {
    canRetryAttempt=true;captureIssue=null;session.setAttempt(recorder.packet(), { origin: 'live-capture' }); attemptOrigin = 'Recorded here · comparison only';
    syncSession(); selectStage('comparison', { force: true }); renderPair(0, 0);
    text('record-status', 'Capture stopped. The original skeleton is ready for review.');
    text('attempt-review-status', 'Replay the full attempt, then Accept attempt.'); status('Attempt recorded. Review and acceptance are separate from saving.');
  } else if (snapshot.state === 'invalid') {
    captureIssue=snapshot.reason;
    text('record-status', `Discarded: ${human(snapshot.reason)}. No example or comparison was saved.`);
    status(`Capture interrupted: ${human(snapshot.reason)}. Start a fresh attempt when tracking is clear.`, 'warning');
  }
  refreshButtons();
}
function stopRecording() { if(recordingDelay.timer.cancel())return;if (!captureBusy()) return; try { recorder.finish(now()); } finally { syncRecording(); } }
function interrupted(event) {
  const reason = event?.reason || 'tracking-interrupted';
  if(!['tracking-gap','ambiguous-participants','participant-discontinuity'].includes(reason))recordingDelay?.timer.cancel(`Recording canceled: ${human(reason)}. Nothing was recorded.`);
  if (captureBusy()) { recorder.interrupt(reason); syncRecording(); }
  currentFrame = null; liveView.clear(); refreshButtons();
}
function discardAttempt() {
  captureIssue=null;canRetryAttempt=false;reviewFeedback=null;
  if (operation) throw new Error('Wait for the current save or load to finish.');
  generation++; pausePlayback(); pauseReviews('discarded'); recorder.discard(); timelineReview = false;
  session.discardAttempt(); referenceCandidate = referenceReview = pendingImportBundle = null;
  attemptOrigin = ''; suggestion = null; position = 0; $('recording-suggestion').hidden = true;
  syncSession(); renderPair(0, null); text('record-clock', '0.0 / 15 s'); $('record-progress').style.width = '0%';
  text('attempt-review-status', 'No pending attempt. Record a fresh one when ready.');
  status('Pending evidence discarded. Existing saved comparisons and training examples are unchanged.');
}

function compare() {
  if (blocked()) throw new Error('Finish the current operation before comparing.');
  pausePlayback(); report = session.compare({ referenceCycle: Number($('reference-cycle').value || 0), attemptCycle: Number($('attempt-cycle').value || 0) });
  practiceSession.record(report,session.snapshot());
  position = 0; renderReport(); selectStage('comparison', { force: true }); renderComparison(); refreshButtons();
  labShell.select('analysis');
  status(report.status === 'compared' ? 'Comparison ready. Timing and joint differences describe the selected observed cycles.' : 'The evidence does not support a complete cycle comparison. Review the quality notes.', report.status === 'compared' ? 'success' : 'warning');
}
function cycleProgressFor(side, target) {
  if (!report || $('alignment-mode').value === 'elapsed' || report.status !== 'compared') return target / Math.max(report?.reference.duration_ms || 1, report?.attempt.duration_ms || 1);
  return timeline.progressAt(side, target);
}
function pairTimes() {
  if (!report) return { reference_ms: 0, attempt_ms: 0, phase: '' };
  if ($('alignment-mode').value === 'phase' && report.status === 'compared') return timeline.timeAt(position);
  const elapsed = position * Math.max(report.reference.duration_ms, report.attempt.duration_ms);
  return { reference_ms: elapsed, attempt_ms: elapsed, phase: 'original elapsed time' };
}
function renderPair(referenceMs, attemptMs) {
  lastPairTimes = { referenceMs, attemptMs };
  const ref = referenceCandidate || referenceSample, attempt = attemptSample;
  const refFrame = ref && referenceMs !== null && referenceMs <= ref.frames.at(-1).t_ms ? comparisonFrameAt(ref, referenceMs) : null;
  const attemptFrame = attempt && attemptMs !== null && attemptMs <= attempt.frames.at(-1).t_ms ? comparisonFrameAt(attempt, attemptMs) : null;
  comparisonView.render({ referenceFrame: refFrame, attemptFrame, referenceAspect: ref?.image_aspect || 4/3, attemptAspect: attempt?.image_aspect || 4/3 }, { mirrored: preferences.mirror });
  text('reference-time', refFrame ? `Original ${seconds(refFrame.t_ms)}` : ref ? 'No fresh frame at this time' : 'No reference');
  text('attempt-time', attemptFrame ? `Original ${seconds(attemptFrame.t_ms)}` : attempt ? 'No fresh frame at this time' : 'No attempt');
  $('comparison-empty').hidden = !!ref || !!attempt;
  updateEvidenceTimeline();
}
function renderComparison() {
  if (!report) return;
  const leavingReview = timelineReview; timelineReview = false;
  const times = pairTimes(); renderPair(times.reference_ms, times.attempt_ms);
  text('phase-name', human(times.phase)); $('comparison-position').value = String(Math.round(position * 1000));
  text('timeline-status', `${Math.round(position * 100)}% · ${$('alignment-mode').value === 'phase' && report.status === 'compared' ? 'Matching movement phases; original timestamps preserved' : 'Both recordings at the same elapsed time; finished recordings become empty'}`);
  updateStageControls(); updateEvidenceTimeline();renderTrainingFeedback();
  $('body-practice-moment').disabled=busy||!report;
  $('body-practice-retry').disabled=busy||!attemptSample||!canRetryAttempt||snapshot.saved;
  $('body-practice-teach').disabled=busy||unsaved();
  $('body-practice-clear').disabled=busy||!report; if (leavingReview) refreshButtons();
}
function playbackDuration() {
  if ($('alignment-mode').value === 'phase' && report?.status === 'compared') return Math.max(report.reference.cycles[report.selected.reference_cycle].duration_ms, report.attempt.cycles[report.selected.attempt_cycle].duration_ms);
  return Math.max(report?.reference.duration_ms || 0, report?.attempt.duration_ms || 0);
}
function playComparison() {
  if (blocked() || !report || !focused()) throw new Error('Keep the page focused and finish review before comparison playback.');
  if (timelineReview) { position = 0; renderComparison(); }
  selectStage($('show-ghost').checked ? 'overlay' : 'comparison'); exposeStage();
  if (position >= 1) position = 0; playback = { last: now() }; refreshButtons();
}
function pausePlayback() { playback = null; refreshButtons(); }
function stepFrame(direction) {
  if (!report || blocked()) return; pausePlayback();
  const candidates = [0, 1];
  for (const [side, sample] of [['reference', referenceSample], ['attempt', attemptSample]]) for (const frame of sample.frames) {
    const p = cycleProgressFor(side, frame.t_ms); if (Number.isFinite(p) && p >= 0 && p <= 1) candidates.push(p); }
  const ordered = [...new Set(candidates)].sort((a,b) => a-b);
  position = direction > 0 ? ordered.find(value => value > position + 1e-6) ?? 1 : ordered.filter(value => value < position - 1e-6).at(-1) ?? 0;
  renderComparison();
}
function seekObservation(side, time) {
  if (!report || blocked()) return; pausePlayback();
  // Quality problems can fall outside a selected clean cycle. Elapsed view keeps
  // their actual original time reachable instead of snapping to a good phase.
  $('alignment-mode').value = 'elapsed'; position = Math.max(0, Math.min(1, cycleProgressFor(side, time))); renderComparison();
}
function renderReport() {
  renderBodyPractice();
  timeline = report ? createComparisonTimeline(report) : null;
  for (const id of ['phase-timings', 'observations', 'quality-intervals']) $(id).replaceChildren();
  $('recording-suggestion').hidden = true; suggestion = null;
  if (!report) {
    text('comparison-status', 'Review and accept both recordings to compare.'); text('similarity-value', '—'); text('duration-difference', '—');
    text('quality-summary', 'Evidence quality appears after comparison.'); text('comparison-notes', 'Jumping-jack comparison uses the original recorded skeleton.');
    text('phase-name', 'Ready for your recordings'); return;
  }
  const good = report.status === 'compared';
  text('comparison-status', good ? 'Complete cycles compared' : human(report.status));
  text('similarity-value', report.similarity.value === null ? 'Not scored' : report.similarity.value.toFixed(3));
  const total = report.differences.timing.find(row => row.phase === 'complete-cycle');
  text('duration-difference', total ? `${total.delta_ms >= 0 ? '+' : ''}${seconds(total.delta_ms)}` : '—');
  text('quality-summary', `Reference ${report.reference.quality.valid_frames}/${report.reference.quality.total_frames} clear frames · attempt ${report.attempt.quality.valid_frames}/${report.attempt.quality.total_frames} clear frames`);
  text('comparison-notes', good ? 'Similarity is an uncalibrated comparison of 2D movement features. It is not a probability, identity match, or assessment of physical technique.' : `No similarity was assigned: ${human(report.reason)}. Missing evidence is not reconstructed.`);
  for (const timing of report.differences.timing) {
    const row = element('div', undefined, 'timing-row'); row.append(element('strong', human(timing.phase)), element('span', `${seconds(timing.reference_ms)} reference`), element('span', `${seconds(timing.attempt_ms)} attempt`), element('span', `${timing.delta_ms >= 0 ? '+' : ''}${seconds(timing.delta_ms)}`)); $('phase-timings').append(row);
  }
  for (const metric of report.differences.joints) {
    const row = element('div', undefined, 'observation-row');
    const format = value => Number.isFinite(value) ? value.toFixed(metric.unit === 'degrees' ? 1 : 3) : 'unavailable';
    row.append(element('strong', metric.label), element('p', `Reference ${format(metric.reference)} · attempt ${format(metric.attempt)} · difference ${format(metric.delta)} ${metric.unit}`));
    const at = report.alignment.find(value => value.phase === 'open'); if (at) { const button = element('button', 'Inspect open phase', 'small'); button.addEventListener('click', () => seekObservation('attempt', at.attempt_ms)); row.append(button); }
    $('observations').append(row);
  }
  if (report.differences.arm_timing) { const row = report.differences.arm_timing;
    $('observations').append(element('p', `Arm-arrival timing (right minus left): reference ${Math.round(row.reference_ms)} ms · attempt ${Math.round(row.attempt_ms)} ms · difference ${Math.round(row.delta_ms)} ms.`, 'legal-note')); }
  let intervals = 0;
  for (const side of ['reference', 'attempt']) for (const interval of report[side].quality.intervals) {
    intervals++; const row = element('div', undefined, 'quality-row');
    const names = (interval.missing_joints || []).map(index => human(BODY_LANDMARK_NAMES[index].replaceAll('_', '-'))).join(', ');
    row.append(element('strong', `${side === 'reference' ? 'Reference' : 'Attempt'} · ${seconds(interval.start_ms)}–${seconds(interval.end_ms)}`), element('p', `${human(interval.reason)}${names ? `: ${names}` : ''}`));
    const button = element('button', 'Inspect interval', 'small'); button.addEventListener('click', () => seekObservation(side, interval.start_ms)); row.append(button); $('quality-intervals').append(row);
  }
  if (!intervals) $('quality-intervals').append(element('p', 'No missing required evidence was found in these sampled skeletons. Physical tracking accuracy still needs camera validation.', 'legal-note'));
  if (report.suggestions.length) { suggestion = report.suggestions[0]; text('suggestion-reason', `${suggestion.side === 'reference' ? 'Reference' : 'Attempt'}: ${suggestion.reason}`); $('recording-suggestion').hidden = false; }
  if (!good) $('alignment-mode').value = 'elapsed';
}

async function saveComparison() {
  if (blocked() || !report) throw new Error('Compare the reviewed attempt before saving.');
  if (session.snapshot().saved) return;
  pausePlayback(); const bundle = session.bundle(), token = generation, target = session, mode = sourceMode;
  operation = 'saving'; refreshButtons();
  try { const receipt = await comparisonStores[mode].save(bundle, { reviewed: true });
    if (token !== generation || target !== session || disposed) return;
    session.markSaved(bundle.comparison_id); status(receipt.duplicate ? 'This comparison was already saved; no duplicate was created.' : 'Comparison saved privately with its original reference and attempt skeletons.', 'success');
    await refreshHistory();
  } finally { if (token === generation) operation = null; refreshButtons(); }
}
async function refreshHistory() {
  const token = ++historyRefresh, mode = sourceMode;
  try { const rows = await comparisonStores[mode].list(); if (token !== historyRefresh || mode !== sourceMode || disposed) return;
    comparisonRows = rows; const host = $('saved-comparisons'); host.replaceChildren(); text('comparison-count', rows.length);
    text('storage-status', `${mode === 'simulated' ? 'Practice' : 'Camera'} comparisons stay private in this browser. Snapshots include skeletons and the report, without video bytes.`);
    for (const row of rows) {
      const card = element('article', undefined, 'saved-row'), details = element('div');
      details.append(element('strong', row.label), element('p', `${human(row.status)} · ${row.comparison_created_at || row.created_at} · ${row.comparison_id.slice(0,8)}`, 'legal-note'));
      const actions = element('div', undefined, 'buttons');
      for (const [label, action] of [['Open', () => loadSaved(row.comparison_id)], ['Export', () => exportSaved(row.comparison_id)], ['Delete', () => deleteSaved(row.comparison_id)]]) {
        const button = element('button', label, 'small'); button.addEventListener('click', guard(action)); actions.append(button);
      }
      card.append(details, actions); host.append(card);
    }
    if (!rows.length) host.append(element('p', 'No saved comparisons yet. Review, compare, then save when ready.', 'legal-note'));
  } catch (error) { if (token === historyRefresh && mode === sourceMode) text('storage-status', `${error.message} Export a comparison to retain it.`); }
  refreshButtons();
}
async function loadSaved(id) {
  requireReplaceable(); pausePlayback(); const token = ++generation, mode = sourceMode; operation = 'loading-comparison'; refreshButtons();
  try { const bundle = await comparisonStores[mode].get(id); if (token !== generation || mode !== sourceMode || disposed) return;
    if (!bundle) throw new Error('This comparison no longer exists.');
    session.loadBundle(bundle, { reviewed: true, saved: true }); attemptOrigin = 'Saved comparison replay · not a new attempt';
    referenceCandidate = referenceReview = pendingImportBundle = null; syncSession(); position = 0; selectStage('comparison', { force: true }); renderComparison(); labShell.select('analysis');
    text('attempt-review-status', 'Restored reviewed comparison. Playback produces no live observations.'); status('Saved comparison restored from its original evidence snapshots.');
  } finally { if (token === generation) operation = null; refreshButtons(); }
}
async function exportSaved(id) {
  if (blocked()) throw new Error('Finish the current operation before exporting.'); const token = generation, mode = sourceMode;
  operation = 'exporting'; refreshButtons(); try { const bundle = await comparisonStores[mode].get(id);
    if (token === generation && mode === sourceMode && bundle) download(`pinch-comparison-${id}.json`, exportComparisonBundle(bundle));
  } finally { operation = null; refreshButtons(); }
}
async function deleteSaved(id) {
  requireReplaceable(); pausePlayback(); const token = generation, mode = sourceMode; operation = 'deleting'; refreshButtons();
  try { await comparisonStores[mode].delete(id); if (token !== generation || mode !== sourceMode || disposed) return;
    if (report?.comparison_id === id) { session.discardAttempt(); attemptOrigin = ''; syncSession(); renderPair(0, null); }
    await refreshHistory(); status('Comparison deleted. Its training reference and other recordings remain unchanged.');
  } finally { operation = null; refreshButtons(); }
}
async function importComparison(file) {
  requireReplaceable(); if (!file || file.size > COMPARISON_STORAGE_LIMITS.maxBundleBytes * 3) throw new Error('Choose a bounded comparison JSON backup.');
  pausePlayback(); const token = ++generation; operation = 'importing-comparison'; refreshButtons();
  try { const bundle = importComparisonBundle(await file.text()); if (token !== generation || disposed) return;
    camera.stop('imported-review'); resetSession(bundle.report.origin); operation = 'importing-comparison';
    referenceCandidate = bundle.reference; pendingImportBundle = bundle;
    renderSelection(); selectStage('comparison', { force: true }); renderPair(0, null); labShell.select('reference'); text('reference-review-status', 'Imported comparison. Replay and accept the reference first, then its attempt.');
    status('Backup validated against both original skeletons. Nothing has been saved automatically.');
    await Promise.allSettled([refreshReferences(), refreshHistory()]);
  } finally { operation = null; refreshButtons(); }
}

function demoSamples(kind = 'complete') {
  const reference = makeMotionSample({ seed: 120101, cycles: 2, noise: .0003 });
  const attempt = makeMotionSample({ seed: 120203, cycles: 2, scale: .82, offsetX: .025, noise: .0004,
    kind: kind === 'partial' ? 'partial' : kind === 'still' ? 'standing' : 'jumping-jacks', partialAmplitude: .7 });
  if (kind === 'slower') for (const frame of attempt.frames) { frame.t_ms *= 1.3; frame.body.t_ms *= 1.3; }
  if (kind === 'occluded') for (const frame of attempt.frames) if (frame.t_ms >= 650 && frame.t_ms <= 1350 || frame.t_ms >= 2400 && frame.t_ms <= 3150) {
    frame.body.landmarks[15] = null; frame.body.landmarks[13] = null;
  }
  return { reference, attempt };
}
async function loadDemo() {
  requireReplaceable();
  camera.stop('practice-selected'); resetSession('simulated'); const pair = demoSamples($('demo-case').value);
  session.setReference(pair.reference, { reviewed: true }); session.setAttempt(pair.attempt, { origin: 'simulated' });
  attemptOrigin = 'Synthetic demo · not camera evidence'; syncSession(); selectStage('comparison', { force: true }); renderPair(0, 0); labShell.select('capture');
  text('reference-review-status', 'Synthetic reference fixture. Original camera examples are unchanged.');
  text('attempt-review-status', 'Replay the complete demo attempt, then Accept attempt and Compare.');
  status('Demo loaded. Every simulated comparison is labeled and stored separately.');
  await Promise.allSettled([refreshReferences(), refreshHistory()]);
}
async function leaveDemo() { requireReplaceable(); camera.stop('source-change'); resetSession('camera');
  status('Camera mode. Start the camera explicitly when ready.'); await Promise.allSettled([refreshReferences(), refreshHistory()]); }
function acceptSuggestion() {
  if (!suggestion || blocked()) return;
  $('recording-suggestion').hidden = true;
  if (suggestion.side === 'reference') status('Choose a clearer reviewed reference, or record one in VP3 Vision Lab motion capture. Save or discard this attempt before replacing it.');
  else status('A fresh attempt is suggested. Save or discard this attempt, then press Start recording when ready.');
  labShell.select(suggestion.side === 'reference' ? 'reference' : 'capture');
  $(suggestion.side === 'reference' ? 'reference-select' : 'record-attempt').focus({ preventScroll: true }); refreshButtons();
}

function tickReview(time) {
  const rate = Number($('comparison-speed').value || 1);
  if (referenceReview?.active) {
    const delta = time - referenceReview.last;
    if (!focused() || delta < 0 || delta > 600) { pauseReviews('review-interrupted'); return; }
    referenceReview.last = time; referenceReview.at = Math.min(referenceReview.sample.frames.at(-1).t_ms, referenceReview.at + delta * rate);
    renderPair(referenceReview.at, null); text('reference-review-status', `Reference review ${seconds(referenceReview.at)} / ${seconds(referenceReview.sample.frames.at(-1).t_ms)}`);
    if (referenceReview.at >= referenceReview.sample.frames.at(-1).t_ms) { referenceReview.active = false; referenceReview.complete = true;
      text('reference-review-status', referenceCandidate ? 'Full reference replay complete. Accept reference when ready.' : 'Full reference replay complete.'); refreshButtons(); }
  }
  if (session.snapshot().reviewing) {
    if (!focused()) { pauseReviews('focus-loss'); return; }
    const value = session.advanceReview(time, { rate }); renderPair(value.positionMs, value.positionMs);
    text('attempt-review-status', value.complete ? 'Full replay complete. Accept attempt when ready.' : value.reviewing ? `Attempt review ${seconds(value.positionMs)} / ${seconds(value.durationMs)}` : 'Review interrupted. Replay from the beginning before accepting.');
    refreshButtons();
  }
}
function scheduleFrame() { if (!disposed && animationFrame === null) animationFrame = requestAnimationFrame(animate); }
function animate() {
  animationFrame = null;
  if (disposed) return;
  // rAF's queued frame timestamp may predate the click that starts review.
  // Use the same monotonic host clock as beginReview/recording at delivery time.
  const time = now();
  camera.tick(time);recordingDelay.timer.tick(time);
  if (captureBusy()) { recorder.tick(time); syncRecording(); }
  tickReview(time);
  if (playback) {
    const delta = time - playback.last; if (!focused() || delta < 0 || delta > 600) pausePlayback();
    else { playback.last = time; position = Math.min(1, position + delta * Number($('comparison-speed').value || 1) / Math.max(1, playbackDuration())); renderComparison(); if (position >= 1) pausePlayback(); }
  }
  const paint = liveView.render(currentFrame, { source: sourceMode === 'camera' ? 'camera' : 'off', mirrored: preferences.mirror, videoVisible: true, now: time });
  $('live-empty').hidden = !!paint.painted || camera.isRunning && $('camera-video').readyState >= 2;
  if (time - lastUI >= 150) {
    const diagnostics = camera.snapshot(time); text('live-source', sourceMode === 'simulated' ? 'CAMERA OFF · PRACTICE' : camera.isRunning ? 'LIVE CAMERA' : 'CAMERA OFF');
    text('body-channel', paint.visibleLandmarks ? `${paint.visibleLandmarks} / 33 visible` : 'Not observed');
    for (const side of ['left','right']) text(`${side}-channel`, diagnostics.handStates?.[side] || 'Not observed');
    text('participant-ref', diagnostics.participantRef || 'No temporary participant'); lastUI = time; refreshButtons();
  }
  scheduleFrame();
}

$('start-camera').addEventListener('click', guard(async () => { if (sourceMode !== 'camera' || blocked()) throw new Error('Finish the current operation before starting the camera.'); await camera.start(); if (disposed) return; selectStage('live'); labShell.select('capture'); refreshButtons(); }));
$('stop-camera').addEventListener('click', () => { camera.stop('camera-stopped'); interrupted({ reason: 'camera-stopped' }); });
$('record-attempt').addEventListener('click', guard(requestRecording));
$('stop-recording').addEventListener('click', guard(stopRecording));
$('discard-attempt').addEventListener('click', guard(discardAttempt));
$('retry-example').addEventListener('click',guard(retryRecording));$('retry-capture').addEventListener('click',guard(retryRecording));
$('refresh-references').addEventListener('click', guard(refreshReferences));
$('reference-select').addEventListener('change', refreshButtons);
$('load-reference').addEventListener('click', guard(loadReference));
for (const [id, role] of [['import-reference','reference'],['import-attempt','attempt']]) $(id).addEventListener('change', guard(async event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) await importSample(file, role); }));
$('replay-reference').addEventListener('click', guard(beginReferenceReview));
$('accept-reference').addEventListener('click', guard(acceptReference));
$('review-attempt').addEventListener('click', guard(beginAttemptReview));
$('pause-attempt').addEventListener('click', () => pauseReviews());
$('accept-attempt').addEventListener('click', guard(acceptAttempt));
$('compare-button').addEventListener('click', guard(compare));
for (const id of ['reference-cycle','attempt-cycle']) $(id).addEventListener('change', guard(compare));
$('alignment-mode').addEventListener('change', () => { pausePlayback(); position = 0; renderComparison(); });
$('show-ghost').addEventListener('change', () => selectStage($('show-ghost').checked ? 'overlay' : 'comparison'));
$('view-live').addEventListener('click', () => selectStage('live'));
$('view-comparison').addEventListener('click', () => selectStage('comparison'));
$('play-comparison').addEventListener('click', guard(playComparison));
$('pause-comparison').addEventListener('click', pausePlayback);
$('comparison-position').addEventListener('input', () => { if (blocked() || !report) return; pausePlayback(); position = Math.max(0,Math.min(1,Number($('comparison-position').value)/1000)); renderComparison(); });
$('previous-frame').addEventListener('click', () => stepFrame(-1)); $('next-frame').addEventListener('click', () => stepFrame(1));
$('comparison-speed').addEventListener('change', () => { if (playback) playback.last = now(); });
$('display-mirror').addEventListener('change', () => { preferences.mirror = $('display-mirror').checked; camera.configure({ displayMirrored: preferences.mirror }); savePreferences(); if (report) renderComparison(); else renderPair(0, attemptSample ? 0 : null); });
$('keep-camera').addEventListener('change', () => { preferences.keepCamera = $('keep-camera').checked; camera.configure({ keepCameraOnBlur: preferences.keepCamera }); savePreferences(); });
$('load-demo').addEventListener('click', guard(loadDemo)); $('leave-demo').addEventListener('click', guard(leaveDemo));
$('accept-suggestion').addEventListener('click', guard(acceptSuggestion)); $('dismiss-suggestion').addEventListener('click', () => { suggestion = null; $('recording-suggestion').hidden = true; });
$('save-comparison').addEventListener('click', guard(saveComparison));
$('export-comparison').addEventListener('click', guard(() => download(`pinch-comparison-${report.comparison_id}.json`, exportComparisonBundle(session.bundle()))));
$('import-comparison').addEventListener('change', guard(async event => { const file = event.target.files?.[0]; event.target.value = ''; if (file) await importComparison(file); }));

function renderBodyPractice(){
  $('body-practice').hidden=!report;if(!report)return;
  const cue=guideBodyPractice(report),progress=practiceSession.progress(report);
  text('body-practice-title',cue.title);text('body-practice-observation',cue.observation);text('body-practice-adjustment',cue.adjustment);
  text('body-practice-boundary',`${cue.source==='simulated'?'Simulated practice. ':''}${cue.boundary}`);
  text('body-practice-progress',progress.text+' Counts stay in this tab, with up to 100 fresh comparisons per visit, and use this exact reference and selected reference cycle.');
  text('body-practice-suggestion',progress.suggestion||'Practice summaries never add training examples. Imported and saved replays are excluded from fresh-attempt counts.');
  $('body-practice-moment').hidden=cue.timeMs===null;
  $('body-practice-teach').hidden=!progress.suggestion;
}
$('body-practice-moment').addEventListener('click',guard(()=>{
  if(!report||blocked())return;const cue=guideBodyPractice(report);
  if(cue.timeMs!==null){seekObservation(cue.side,cue.timeMs);selectStage('comparison',{force:true});exposeStage();status(cue.observation);}
}));
$('body-practice-retry').addEventListener('click',guard(retryRecording));
$('body-practice-teach').addEventListener('click',guard(()=>{
  if(blocked()||unsaved())throw new Error('Save or discard this comparison before teaching a new reference.');
  location.assign('./motion-v1.19.0.html');
}));
$('body-practice-clear').addEventListener('click',guard(()=>{
  if(!report||blocked())return;practiceSession.clear(report);renderBodyPractice();status('This reference’s session progress was cleared. Recordings and saved comparisons are unchanged.');
}));

$('active-stop').addEventListener('click', guard(() => { if(recordingDelay.timer.cancel())return;if (captureBusy()) stopRecording(); else { pauseReviews(); pausePlayback(); } }));
function pageInterrupted(reason) { recordingDelay?.timer.cancel(`Recording canceled: ${human(reason)}. Nothing was recorded.`);pauseReviews(reason); pausePlayback(); if (captureBusy()) { recorder.interrupt(reason); syncRecording(); } }
window.addEventListener('blur', () => pageInterrupted('focus-loss'));
document.addEventListener('visibilitychange', () => { if (document.hidden) pageInterrupted('page-hidden'); });
window.addEventListener('pagehide', () => { pageInterrupted('page-leave'); generation++; disposed = true;
  if (animationFrame !== null) cancelAnimationFrame(animationFrame); animationFrame = null;
  camera.stop('page-leave'); labShell.dispose();
  for (const family of [trainingStores, videoStores, comparisonStores]) for (const store of Object.values(family)) store.close(); });
window.addEventListener('pageshow', event => {
  if (!event.persisted || !disposed) return;
  generation++; disposed = false; operation = null; currentFrame = null;
  labShell = initVisionLabShell({ workspace: 'compare', initial: labShell.active || 'reference' });
  pauseReviews('page-restored'); pausePlayback();
  if (report) renderComparison(); else renderPair(0, attemptSample ? session.snapshot().positionMs : null);
  status('Page restored with the camera off. Saved comparisons remain available; start the camera explicitly when ready.');
  Promise.allSettled([refreshReferences(), refreshHistory()]); refreshButtons(); scheduleFrame();
});
window.addEventListener('beforeunload', event => { if (captureBusy() || unsaved() || operation === 'saving') { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('resize', repaintStage);
document.addEventListener('visionlab:layout', event => {
  if (event.detail?.workspace !== 'compare' || disposed) return;
  if (event.detail.sidebarOpen && window.matchMedia?.('(max-width: 900px)').matches && reviewBusy()) {
    pauseReviews('review-hidden-by-sidebar');
    status('Review paused while the sidebar covers the stage. Replay the complete movement before accepting.', 'warning');
  }
  repaintStage();
});
document.addEventListener('workspacemenu:change', event => {
  if (event.detail?.workspace !== 'compare' || !event.detail.open || disposed || !window.matchMedia?.('(max-width: 900px)')?.matches || !reviewBusy()) return;
  pauseReviews('review-hidden-by-menu');
  status('Review paused while the menu covers the stage. Replay the complete movement before accepting.', 'warning');
});
document.addEventListener('visionlab:tabchange', event => {
  if (event.detail?.workspace !== 'compare' || disposed) return;
  // Inspecting other controls never restarts the sensor or changes review state.
  if (!captureBusy() && !reviewBusy()) {
    if (event.detail.tab === 'capture' && camera.isRunning && !attemptSample) selectStage('live');
    else if (event.detail.tab === 'analysis' || event.detail.tab === 'reference') selectStage('comparison');
  }
});

status('Choose a reviewed reference or try the demo. The camera is off until you start it.');
renderSelection(); renderReport(); refreshButtons();
Promise.allSettled([refreshReferences(), refreshHistory()]).then(() => { document.documentElement.dataset.compareState = 'ready'; });
scheduleFrame();

export const comparisonEditor = { camera, recorder, get state() { return { sourceMode, referenceSample, attemptSample, countdown:recordingDelay.timer.snapshot() }; } };
