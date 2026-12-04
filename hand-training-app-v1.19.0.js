import {localAccountKey} from './account-context-v1.19.0.js';
import { LivePracticeClient } from './live-practice-client-v1.19.0.js';
import { LivePracticeView, livePracticeCue } from './live-practice-view-v1.19.0.js';
import { programReference, sampleFromContribution } from './training-program-v1.19.0.js';
import { validateLiveRoutine } from './live-practice-v1.19.0.js';
import { TeachingSession, renderTeachingSession } from './teaching-session-v1.19.0.js';
import { GuidedValidationSession } from './guided-validation-v1.19.0.js';
import { GuidedValidationView } from './guided-validation-view-v1.19.0.js';
import { reliabilityEvidence, validationScope, buildReliabilityReport, teachingConflicts, renderReliabilityReport, setReliabilityBusy } from './movement-reliability-v1.19.0.js';
import { analyzeHandPractice, handPracticeProgress, handPracticeValidation } from './hand-practice-v1.19.0.js';
import { trainingReadiness, trainingLiveFeedback, inspectTrainingRecording, TrainingFeedbackView } from './training-feedback-v1.19.0.js';
import { mountRecordingCountdown } from './recording-countdown-v1.19.0.js';
import { HAND_CONTROLS } from './hand-control-catalog-v1.19.0.js';
import { HandTrainingRecorder, prepareHandRecognizer, classifyHandAttempt, makeHandTrainingDemo, handTrainingId, handTeachingEvidence } from './personal-hand-training-v1.19.0.js';
import { PersonalHandStore } from './personal-hand-storage-v1.19.0.js';
import { PersonalHandCamera } from './personal-hand-camera-v1.19.0.js';
import { PersonalHandView } from './personal-hand-view-v1.19.0.js';
import { HandReplayTimeline } from './hand-replay-timeline-v1.19.0.js';
import { initVisionLabShell } from './vision-lab-shell-v1.19.0.js';

const $ = id => document.getElementById(id);
const controlLabel = (id, value) => { const button=$(id); if(button.textContent!==value)button.textContent=value; };
const element = (tag, text, className) => { const node = document.createElement(tag); if (text !== undefined) node.textContent = text; if (className) node.className = className; return node; };
const seconds = ms => `${(ms / 1000).toFixed(1)} s`;
const sourceName = source => source === 'camera' ? 'Camera' : 'Simulated';
const handName = hand => hand === 'both' ? 'Both hands' : hand === 'left' ? 'Left hand' : 'Right hand';
const statusNames = { active: 'Active control', feedback: 'Feedback only', planned: 'Planned' };
const prefsKey = localAccountKey('pinch-personal-hand-preferences-v1');
const store = new PersonalHandStore({name:localAccountKey('pinch-hand-training-v1')});
const recorder = new HandTrainingRecorder();
const teaching = new TeachingSession({key:localAccountKey('pinch-hand-teaching-session-v1')});
const validation = new GuidedValidationSession({key:localAccountKey('pinch-hand-validation-session-v1')});
let preferences = { profileId: '', source: 'camera', mirrored: true, showVideo: true, keepCamera: true, lowLightAssist: false, demoVariant: 1 };
try {
  const saved = JSON.parse(localStorage.getItem(prefsKey) || '{}');
  for (const key of ['mirrored', 'showVideo', 'keepCamera', 'lowLightAssist']) if (typeof saved[key] === 'boolean') preferences[key] = saved[key];
  if (typeof saved.profileId === 'string') preferences.profileId = saved.profileId;
  if (['camera', 'simulated'].includes(saved.source)) preferences.source = saved.source;
  if (Number.isInteger(saved.demoVariant) && saved.demoVariant > 0 && saved.demoVariant < 998) preferences.demoVariant = saved.demoVariant;
} catch { /* Storage failure is surfaced by the durable example store below. */ }
let profiles = [], samples = [], evaluations = [], teachingEntries = [], profileId = '', model = null;
let busy = false, epoch = 0, storageReady = false, activity = null, review = null, replay = null;
let liveFrame = null, lastMeta = {}, editorMode = null, deleteArmed = false;
let relabelSampleId = null, lastUI = 0, lastPaint = 0, appClosed = false;
let reviewFeedback=null,captureIssue=null,practice=null;
const feedbackView=new TrainingFeedbackView();
let recordingDelay, dataGeneration = 0, renderedModelId = null;
const view = new PersonalHandView($('hand-view'), $('hand-video'));
const labShell = initVisionLabShell({ workspace: 'hands', initial: location.hash === '#controls' ? 'controls' : 'capture' });
const showStage = () => { if (window.matchMedia?.('(max-width: 900px)').matches) labShell.setSidebarOpen(false); };
const validationView = new GuidedValidationView($('hand-validation-session'),{
  start:options=>run(()=>{if(activity||review||recordingDelay.timer.active)throw Error('Finish or discard the current recording first.');validation.start(handValidationScope(),options);renderHandValidation();announce('Validation session ready. Start the camera, then record the prompted fresh test.');}),
  record:()=>run(()=>requestCapture('attempt')),camera:()=>$('start-camera').click(),end:()=>endHandValidation(),
  teach:label=>run(()=>{if(activity||review||recordingDelay.timer.active)throw Error('Finish or discard the current recording first.');validation.end();$('motion-name').value=label;labShell.select('capture');announce('Record, replay and Save a clearer example. Start a fresh retest after teaching updates.');}),
  retest:()=>run(()=>{if(activity||review||recordingDelay.timer.active)throw Error('Finish or discard the current recording first.');const state=validation.status(handValidationScope()),scope=handValidationScope(),weak=state.movements.filter(r=>r.missed).map(r=>r.label),labels=(weak.length?weak:state.labels||[]).filter(name=>scope?.labels.includes(name));validation.start(scope,{labels:labels.length?labels:scope?.labels,takes:state.takes||3,negatives:state.negatives||3});renderHandValidation();announce('Fresh retest ready. Previous results remain in history.');}),
  export:()=>download(JSON.parse(validation.export(handValidationScope())),'pinch-hand-validation-session.json')
});
const livePractice=new LivePracticeClient({
  onChange:()=>updateControls(),
  onFinish:(state,result)=>livePracticeView.save(state,result),
  isCurrent:()=>!appClosed&&preferences.source==='camera'&&$('training-hand').value===livePractice.options?.hand
    &&(livePractice.options?.program?programIsCurrent(livePractice.options.program):profileId===livePractice.options?.model.profile_id&&model?.model_id===livePractice.options?.model.model_id),
  validateStart:()=>!livePractice.options?.program||livePracticeView.program.authorize(livePractice.options.program.version_id),
  validateCurrent:async()=>{if(livePractice.options?.program)return programIsCurrent(livePractice.options.program);const expected=livePractice.options?.model;if(!expected||preferences.source!=='camera'||expected.profile_id!==profileId)return false;const current=await store.getModel(profileId,'camera');if(current?.model_id!==expected.model_id){await refreshData();return false;}return true;}
});
const livePracticeView=new LivePracticeView($('hand-live-practice'),{
  camera:()=>$('start-camera').click(),start:options=>run(()=>requestLivePractice(options)),
  resume:()=>run(()=>requestLivePractice(livePractice.options,true)),
  stop:()=>{if(recordingDelay.timer.snapshot().kind==='live-practice')recordingDelay.timer.cancel('Practice countdown canceled.');else livePractice.finish();updateControls();},
  teach:label=>run(()=>{if(activity||review||recordingDelay.timer.active)throw Error('Finish the current recording first.');livePractice.end('Returning to teaching.');$('motion-name').value=label;labShell.select('capture');announce('Record, replay and Save a clearer example, then start a fresh practice session.');}),
  export:()=>download(JSON.parse(livePractice.export()),'pinch-hand-live-practice.json'),
  program:{
    update:()=>updateControls(),reviewHost:$('review-box'),prepare:prepareProgram,
    teachingStatus:announce,
    teach:async(label,channel)=>{await prepareProgram(channel);await ensureProgramProfile();$('motion-name').value=label;labShell.select('capture');announce('Record a take, play it through, then choose Submit reviewed take.');updateControls();},
    finishTeaching:()=>{closeReview();labShell.select('capture');},
    prepareComparison:async(label,channel)=>{
      await prepareProgram(channel);await ensureProgramProfile();$('motion-name').value=label;
      labShell.select('capture');announce('Perform the expected reps, pause briefly, then stop and replay the whole take.');updateControls();
    },
    finishComparison:()=>{closeReview();labShell.select('recognizer');},
    review:async packet=>{await prepareProgram(packet.channel);await ensureProgramProfile();openReview(sampleFromContribution(packet,profileId));},
  },
},'hand');
function programIsCurrent(reference){return livePracticeView.program?.current?.version_id===reference.version_id;}
async function prepareProgram(channel){
  if(activity||review||editorMode||recordingDelay?.timer.active||livePractice.active)throw Error('Finish the current capture or workout first.');
  if(preferences.source!=='camera')await switchTrainingSource('camera');
  $('training-hand').value=channel;
}
async function ensureProgramProfile(){
  if(profileId)return;
  const profile=await store.createProfile('Routine teaching');
  profiles=await store.listProfiles();await switchProfile(profile.profile_id);renderProfiles();
}
function renderLivePractice(){
  const program=livePracticeView.program?.current, editing=livePracticeView.program?.editing;
  const recognition=program?.model||editing?.model||model, channel=editing?.channel||$('training-hand').value;
  const labels=recognition?.source==='camera'?[...new Set(recognition.training.filter(row=>row.hand===channel).map(row=>row.label))].sort():[];
  livePracticeView.render(livePractice.state,{key:`${program?.version_id||recognition?.model_id}:${channel}:${preferences.source}`,labels,channel,localModel:model,
    busy:busy||!!activity||!!review||!!editorMode||livePractice.starting,cameraRunning:camera.running||!!camera.starting,canStart:!editing&&(!!program||storageReady&&!!profileId)&&!!labels.length&&preferences.source==='camera'&&camera.running&&camera.active,countdown:recordingDelay?.timer.snapshot().kind==='live-practice',error:livePractice.error||''});
  livePracticeView.program?.reviewed(review?.sample,!!review?.reviewed&&!review.saved);
}
function requestLivePractice(options,resume=false){
  if(activity||review||editorMode||recordingDelay.timer.active||livePractice.active)throw Error('Finish the current recording or practice first.');
  const program=livePracticeView.program?.current, recognition=program?.model||model;
  if(!recognition||preferences.source!=='camera'||!camera.running||!camera.active)throw Error('Choose a ready routine and start the camera first.');
  const labels=[...new Set(recognition.training.filter(row=>row.hand===$('training-hand').value).map(row=>row.label))];
  if(!labels.length)throw Error('Teach a movement for this hand channel first.');
  const setup={kind:'hand',model:structuredClone(recognition),hand:$('training-hand').value,mode:program?'routine':options.mode,
    routine:program?program.steps:options.mode==='routine'?validateLiveRoutine(options.routine,labels):[],
    ...(program?{program:programReference(program),captureExamples:resume?options.captureExamples:livePracticeView.program.capture.checked}:{})};
  recordingDelay.timer.request({seconds:recordingDelay.seconds,kind:'live-practice',context:{epoch,profileId,source:'camera',sessionId:camera.sessionId,modelId:program?null:recognition.model_id,liveOptions:setup,resume}});showStage();announce('Practice starts after your saved countdown.');
}
async function beginLivePractice(context){if(!canUseCamera()||activity||review)throw Error('Show the selected hand fully before practice starts.');await livePractice.start(context.liveOptions,{resume:context.resume});updateControls();}
function handValidationScope(){return validationScope('hand',model,$('training-hand').value);}
function renderHandValidation(){const scope=handValidationScope(),state=validation.status(scope);if(state.active){$('expected-motion').disabled=true;if(!activity&&!recordingDelay?.timer.active)$('expected-motion').value=state.next.expected===null?'negative':'label:'+encodeURIComponent(state.next.expected);}validationView.render(state,scope,{busy:busy||livePractice.active||!!activity||!!review||!!editorMode||!!recordingDelay?.timer.active,canRecord:storageReady&&!!profileId&&(preferences.source==='simulated'||camera.running&&camera.active),canEnd:!busy&&!review&&!editorMode,cameraRunning:camera.running||!!camera.starting});}
function endHandValidation(){if(busy)return;const own=!!activity?.validation&&activity.validation.sessionId===validation.plan?.id;if(own)validation.noteIssue(activity.validation,'The session ended before this take finished.');validation.end();if(recordingDelay?.timer.snapshot().context?.validation)recordingDelay.timer.cancel('Validation session ended. Nothing was recorded.');if(own)interrupt('validation-session-ended');updateControls();announce('Validation session ended. Teaching and completed results are preserved.');}

function announce(message, tone = '') { $('app-status').textContent = message; $('app-status').title = message; $('app-status').dataset.tone = tone; }
function savePreferences() {
  try { localStorage.setItem(prefsKey, JSON.stringify({ ...preferences, profileId })); }
  catch { announce('Preferences could not be saved. Your current choices still apply for this visit.', 'error'); }
}
const camera = new PersonalHandCamera({ video: $('hand-video'),
  onFrame: (frame, meta) => {
    lastMeta = meta;
    livePractice.observe(frame);
    // HandTracker is mirrored. Capture consumes that raw adapter output; the
    // presentation adapter unmirrors separately, exactly once, for its view.
    liveFrame = { timestamp: frame.timestamp, hands: Object.fromEntries(['left', 'right'].map(side => [side, frame.hands[side] ? {
      landmarks: frame.hands[side].landmarks.map(point => ({ x: 1 - point.x, y: point.y, z: null })) } : null])) };
    if (activity && frame.timestamp >= recorder.startedAt) {
      recorder.observe({ ...frame, profileId: activity.profileId });
      finishAutomatic();
    }
  },
  onStatus: state => {
    $('camera-state').textContent = !state.active && (state.running || state.starting) ? 'Tracking paused' : state.starting ? 'Starting…' : state.running ? 'Camera on' : state.state === 'error' ? 'Camera error' : 'Camera off';
    if (state.state === 'error') announce(state.message, 'error');
    updateControls();
  },
  onInterruption: reason => interrupt(reason),
});
camera.configure(preferences);
$('training-source').value = preferences.source;
for (const [id, key] of [['display-mirror', 'mirrored'], ['show-video', 'showVideo'], ['keep-camera', 'keepCamera'], ['low-light-assist', 'lowLightAssist']]) $(id).checked = preferences[key];

function renderCatalog() {
  const query = $('control-search').value.trim().toLowerCase(), status = $('control-status').value, category = $('control-category').value;
  const matches = HAND_CONTROLS.filter(control => (status === 'all' || control.status === status) && (category === 'all' || control.category === category)
    && (!query || [control.name, control.gesture, control.action, control.tip, control.category].join(' ').toLowerCase().includes(query)));
  const list = document.createDocumentFragment();
  for (const control of matches) {
    const card = element('article', undefined, 'control-card'); card.dataset.controlId = control.id; card.dataset.status = control.status;
    const meta = element('div', undefined, 'control-meta'); meta.append(element('span', control.category), element('span', statusNames[control.status], `badge ${control.status}`));
    card.append(meta, element('h2', control.name), element('p', control.gesture, 'gesture'), element('p', control.action, 'control-action'));
    const details = element('details'); details.append(element('summary', 'Good to know'), element('p', control.tip)); card.append(details);
    const footer = element('div', undefined, 'control-footer');
    footer.append(element('span', control.hand === 'either' ? 'Either hand' : handName(control.hand), 'hand-tag'));
    if (control.trainable) {
      const button = element('button', 'Teach this movement'); button.type = 'button'; button.setAttribute('aria-label', `Teach ${control.name}`);
      button.addEventListener('click', () => {
        if (livePractice.active || activity || review || busy) { labShell.select('capture'); announce('Finish or discard the current recording before choosing another movement.'); return; }
        $('training-control').value = control.id; chooseControl(); labShell.select('capture'); $('training-control').focus({ preventScroll: true });
      }); footer.append(button);
    } else footer.append(element('span', control.status === 'planned' ? 'Coming later' : 'Canvas context', 'hand-tag'));
    card.append(footer); list.append(card);
  }
  $('control-list').replaceChildren(list); $('catalog-count').textContent = `${matches.length} of ${HAND_CONTROLS.length} controls`;
  $('catalog-empty').hidden = matches.length > 0; $('catalog-total').textContent = String(HAND_CONTROLS.length);
}
for (const category of [...new Set(HAND_CONTROLS.map(control => control.category))]) $('control-category').append(new Option(category, category));
for (const id of ['control-search', 'control-status', 'control-category']) $(id).addEventListener(id === 'control-search' ? 'input' : 'change', renderCatalog);
for (const control of HAND_CONTROLS.filter(control => control.trainable)) $('training-control').append(new Option(control.name, control.id));

const demoFor = { 'pinch-click': 'pinch',
  'grip-drag-drop': 'grip', 'open-palm': 'open', fist: 'fist',
  'finger-wave': 'wave', 'swipe-left': 'swipe-left', 'swipe-right': 'swipe-right' };
function chooseControl() {
  const control = HAND_CONTROLS.find(item => item.id === $('training-control').value);
  if (control) {
    $('motion-name').value = control.name;
    if (control.hand !== 'either') $('training-hand').value = control.hand;
    if (demoFor[control.id]) $('demo-kind').value = demoFor[control.id];
  }
  $('control-training-tip').textContent = control
    ? `${control.gesture} Training scores the skeleton movement; ${control.status === 'feedback' ? 'this pose currently has no canvas action.' : 'its canvas context and action rules remain unchanged.'}`
    : 'Start relaxed, perform one movement, then return to rest. Keep the required hand fully visible.';
  updateControls();
}
$('training-control').addEventListener('change', chooseControl);
$('training-hand').addEventListener('input',()=>{if(livePractice.state)livePractice.end('Hand channel changed. Start a fresh practice session.');if(livePracticeView.program?.current)livePracticeView.program.useLocal();});
for (const id of ['motion-name', 'training-hand', 'expected-motion']) $(id).addEventListener('input', updateControls);

async function run(task) {
  if (busy || appClosed) return;
  busy = true; updateControls();
  try { await task(); } catch (error) { announce(error?.message || 'The operation could not finish.', 'error'); }
  finally { busy = false; updateControls(); }
}
const action = (id, task) => $(id).addEventListener('click', () => run(task));

function resetResult() {
  practice=null; $('practice-coach').hidden=true;
  $('predicted-motion').textContent = 'Waiting for a fresh attempt';
  $('recognition-detail').textContent = model ? 'Ready. Record a fresh movement to try what you taught.' : 'Teach a movement: record, review, and save an example first.';
  $('recognition-meter').value = 0; delete $('recognition-result').dataset.accepted;
}
function renderProfiles() {
  $('profile-select').replaceChildren(new Option(profiles.length ? 'Choose a profile' : 'Create a profile to begin', ''));
  for (const profile of profiles) $('profile-select').append(new Option(profile.name, profile.profile_id));
  $('profile-select').value = profileId;
}
async function refreshData() {
  const currentEpoch = epoch, currentProfile = profileId, source = preferences.source, generation = ++dataGeneration;
  const current = () => generation === dataGeneration && currentEpoch === epoch && currentProfile === profileId && source === preferences.source && !appClosed;
  if (!profileId) { samples = []; evaluations = []; teachingEntries=[];model = null; renderData(); return; }
  const data = await Promise.all([store.listSamples(currentProfile, { source }), store.getModel(currentProfile, source), store.listEvaluations(currentProfile, { source })]);
  if (!current()) return;
  [samples, model, evaluations] = data;
  teachingEntries=(model?.training||[]).map(row=>({kind:'hand',source:preferences.source,profileId,label:row.label,hand:row.hand,evidence:row.geometry_fingerprint,reviewed:true}));
  // Saving, renaming, deleting or importing invalidates only this source's
  // model. Rebuild automatically; the store fences concurrent example edits.
  if (!model && samples.length) {
    try {
      const examples = await Promise.all(samples.map(row => store.getSample(currentProfile, row.sample_id)));
      if (!current()) return;
      teachingEntries=examples.map(sample=>({kind:'hand',source:sample.source,profileId:currentProfile,label:sample.label,hand:sample.hand,evidence:handTeachingEvidence(sample),reviewed:true}));
      const prepared = prepareHandRecognizer(examples, { profileId: currentProfile });
      await store.saveModel(currentProfile, prepared);
      if (!current()) return;
      model = prepared;
    } catch (error) {
      if (!current()) return;
      model = null; renderData();
      throw new Error(`Your saved examples are safe, but learning could not update: ${error.message}`);
    }
  }
  renderData();
}
function renderData() {
  validation.reconcile(evaluations);
  $('sample-count').textContent = String(samples.length);
  $('profile-count').textContent = profileId ? `${samples.length} reviewed ${preferences.source === 'camera' ? 'camera' : 'simulated'} example${samples.length === 1 ? '' : 's'}` : 'Separate examples for each person';
  $('sample-list').replaceChildren(); $('samples-empty').hidden = samples.length > 0;
  for (const sample of samples) {
    const row = element('div', undefined, 'sample-row'), info = element('div', undefined, 'sample-info');
    info.append(element('strong', sample.label), element('p', `${handName(sample.hand)} · ${seconds(sample.duration_ms)} · ${sample.frame_count} frames · ${sample.origin === 'imported' ? 'Imported · ' : ''}${sourceName(sample.source)}`));
    const buttons = element('div', undefined, 'button-row');
    for (const [title, handler] of [
      ['Replay', async () => { if (activity || review) throw new Error('Finish or discard the current recording first.'); const id = profileId, version = epoch; const value = await store.getSample(id, sample.sample_id); if (version !== epoch || id !== profileId) return; if (!value) throw new Error('That example is no longer available.'); openReview(value, { saved: true }); startReplay(); }],
      ['Rename', () => { relabelSampleId = sample.sample_id; $('relabel-name').value = sample.label; $('relabel-dialog').returnValue = ''; $('relabel-dialog').showModal(); $('relabel-name').focus(); }],
      ['Delete', async () => { await store.deleteSample(profileId, sample.sample_id); await refreshData(); resetResult(); announce('Example deleted. Learning updated automatically.', 'success'); }],
    ]) {
      const button = element('button', title); button.type = 'button'; button.dataset.sampleAction = title; button.setAttribute('aria-label', `${title} ${sample.label}`);
      button.addEventListener('click', () => run(handler)); buttons.append(button);
    }
    row.append(info, buttons); $('sample-list').append(row);
  }
  const chosenExpected = $('expected-motion').value;
  $('expected-motion').replaceChildren(new Option('Other movement · negative check', 'negative'));
  for (const label of model?.labels || []) $('expected-motion').append(new Option(label, `label:${encodeURIComponent(label)}`));
  if (renderedModelId !== model?.model_id && model?.labels.length) $('expected-motion').value = `label:${encodeURIComponent(model.labels[0])}`;
  else if ([...$('expected-motion').options].some(option => option.value === chosenExpected)) $('expected-motion').value = chosenExpected;
  renderedModelId = model?.model_id || null;
  $('model-status').textContent = model
    ? `Ready to try · ${model.training.length} example${model.training.length === 1 ? '' : 's'} · ${model.labels.length} movement${model.labels.length === 1 ? '' : 's'} · ${sourceName(model.source)}.`
    : 'Save a reviewed example in Teach. Learning updates automatically.';
  $('evaluation-list').replaceChildren(); $('evaluation-empty').hidden = evaluations.length > 0;
  $('evaluation-count').textContent = `${evaluations.length} attempt${evaluations.length === 1 ? '' : 's'}`;
  for (const result of evaluations.slice(0, 30)) {
    const row = element('div', undefined, 'evaluation-row'), info = element('div', undefined, 'evaluation-info'), status = element('div', undefined, 'evaluation-status');
    info.append(element('strong', result.label || (result.reason?.startsWith('interrupted') ? 'Interrupted' : 'Unknown / rejected')),
      element('p', `Expected: ${result.expectedKind === 'negative' || !result.expectedKind && result.expectedLabel === 'unknown' ? 'Other movement' : result.expectedLabel || 'Not specified'} · ${sourceName(result.source)} · ${handName(result.hand)} · ${new Date(result.created_at).toLocaleString()}`));
    status.append(element('strong', `${Math.round(result.similarity * 100)}/100`), element('span', 'Similarity'));
    row.append(info, status); $('evaluation-list').append(row);
  }
  renderPracticeProgress(); updateControls();
}

function canUseCamera() {
  const frame = camera.latest, now = performance.now();
  if (!camera.running || !camera.active || !frame || now < frame.timestamp || now - frame.timestamp > 600) return false;
  const selected = $('training-hand').value === 'both' ? ['left', 'right'] : [$('training-hand').value];
  return selected.every(side => frame.hands[side]?.landmarks?.length === 21 && frame.hands[side].landmarks.every(point =>
    Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1));
}
function updateControls() {
  if (!$('record-example')) return;
  const locked = busy || livePractice.active || !!activity || !!review || !!editorMode || !!recordingDelay?.timer.active, ready = storageReady && !!profileId;
  const source = preferences.source, captureReady = source === 'simulated' || camera.running && camera.active && !document.hidden && document.hasFocus();
  for (const id of ['profile-select', 'new-profile', 'training-source', 'training-control', 'motion-name', 'training-hand', 'demo-kind', 'import-profile', 'try-demo']) $(id).disabled = locked || !storageReady;
  for (const id of ['manage-profile', 'export-profile']) $(id).disabled = locked || !ready;
  for (const id of ['save-profile', 'cancel-profile', 'delete-profile', 'profile-name']) $(id).disabled = busy || !!activity || !!review;
  for (const id of ['display-mirror', 'low-light-assist']) $(id).disabled = !!activity || !!review || busy;
  $('start-camera').disabled = source !== 'camera' || camera.running || !!camera.starting || busy || !!review;
  $('stop-camera').disabled = !camera.running && !camera.starting;
  $('record-example').disabled = locked || !ready || !captureReady || !$('motion-name').value.trim();
  $('record-attempt').disabled = locked || !ready || !model || !captureReady;
  $('stop-recording').disabled = activity?.kind !== 'example' && !recordingDelay?.timer.active; $('stop-attempt').disabled = activity?.kind !== 'attempt' && !recordingDelay?.timer.active;
  $('expected-motion').disabled = locked;
  $('save-sample').disabled = busy || !review || review.saved || !review.reviewed || livePracticeView.program?.revisions.isFreshSample(review.sample);
  $('discard-sample').disabled = busy; $('replay-sample').disabled = busy || !review; $('review-replay').disabled = busy || !review;
  for (const id of ['replay-toggle', 'replay-position', 'replay-speed']) $(id).disabled = busy || !review;
  $('replay-previous').disabled = busy || !review || review.position <= 0;
  $('replay-next').disabled = busy || !review || review.position >= (replay?.duration || 0);
  controlLabel('replay-toggle',replay?.playing ? 'Pause' : 'Play');
  for (const button of document.querySelectorAll('[data-sample-action]')) button.disabled = locked;
  $('capture-dock').hidden = !activity&&!livePractice.active;
  if(livePractice.active){$('dock-title').textContent='Live practice';$('dock-time').textContent=livePractice.state?.routine[livePractice.state.stepIndex]?`${livePractice.state.stepReps} / ${livePractice.state.routine[livePractice.state.stepIndex].reps} reps`:`${livePractice.state?.detections||0} detections`;}
  controlLabel('record-example',source === 'simulated' ? 'Load simulated example' : 'Start recording');
  controlLabel('record-attempt',source === 'simulated' ? 'Test simulated attempt' : 'Start test recording');
  $('demo-options').hidden = source !== 'simulated';
  $('source-note').textContent = source === 'simulated'
    ? 'Simulated examples and results are kept separate from your camera training. They test software behavior only.'
    : 'Record your hands, review the skeleton, then choose Save. Keep one person in view.';
  renderTeachingSession($('hand-teaching-session'),teachingState(),{busy:locked||!ready});
  renderTrainingFeedback();
  renderPractice();
  $('practice-teach-next').disabled=busy||!!activity||!!review||!!recordingDelay?.timer.active;
  setReliabilityBusy($('hand-reliability'), locked || !ready);
  renderHandValidation();renderLivePractice();
  if (!activity && !review && !recordingDelay?.timer.active) $('record-status').textContent = !profileId ? 'Choose or create your profile to begin.' : source === 'camera' && !captureReady ? 'Start the camera and show the selected hand channel fully.' : 'Ready. Press Start recording, wait for the countdown, then perform one movement.';
}

function teachingContext(){return {kind:'hand',source:preferences.source,profileId,label:$('motion-name').value.trim(),hand:$('training-hand').value};}
function teachingState(){const state=teaching.status(teachingContext(),teachingEntries);if(state.complete&&!model){state.title=busy?'Finishing learning':'Examples saved; learning needs attention';state.hint=busy?'Your reviewed examples are saved. Learning is finishing before you test.':'Your reviewed examples are safe. Open Try it for the learning issue before testing.';}return state;}
action('hand-teaching-start',()=>{
  if(!profileId||activity||review||recordingDelay.timer.active)throw new Error('Choose a profile and finish the current recording first.');
  teaching.start(teachingContext(),$('hand-teaching-goal').value);labShell.select('capture');
  announce('Teaching session started. Record, replay and Save each example.');
});
action('hand-teaching-stop',()=>{teaching.end();announce('Teaching session ended. Your saved examples and learning are unchanged.');});

function renderTrainingFeedback() {
  const readiness=trainingReadiness({mode:'hand',source:preferences.source,running:camera.running,active:camera.active&&!document.hidden&&document.hasFocus(),frame:camera.latest,
    now:performance.now(),hand:$('training-hand').value,lighting:lastMeta.quality?.level,profileReady:!!profileId});
  feedbackView.render('live',livePracticeCue(livePractice.state)||trainingLiveFeedback({readiness,countdown:recordingDelay?.timer.snapshot(),recording:!!activity,snapshot:recorder.snapshot(),issue:captureIssue,reviewing:!!review}));
  feedbackView.render('review',review?reviewFeedback:null);
  $('retry-example').hidden=!review||review.saved;$('retry-example').disabled=busy;
  $('retry-capture').hidden=!captureIssue||!!review;$('retry-capture').disabled=busy||!!activity||!!recordingDelay?.timer.active;
}
function retryRecording() {
  if(activity||recordingDelay.timer.active)throw new Error('Finish the current recording before Retry.');
  if(review?.saved)throw new Error('Teach another example to keep the saved example unchanged.');
  const sample=review?.sample;
  if(sample){$('motion-name').value=sample.label;$('training-hand').value=sample.hand;}
  closeReview();captureIssue=null;labShell.select('capture');
  if(preferences.source==='simulated'||camera.running&&camera.active)requestCapture('example');
  else announce('Start the camera, then choose Start recording to try again.');
}

action('new-profile', () => { editorMode = 'new'; deleteArmed = false; $('profile-editor-title').textContent = 'New profile'; $('profile-name').value = ''; $('save-profile').textContent = 'Create profile'; $('delete-profile').hidden = true; $('delete-profile-note').hidden = true; $('profile-editor').hidden = false; labShell.select('settings'); $('profile-name').focus({ preventScroll: true }); });
action('manage-profile', () => { editorMode = 'edit'; deleteArmed = false; $('profile-editor-title').textContent = 'Manage profile'; $('profile-name').value = profiles.find(profile => profile.profile_id === profileId)?.name || ''; $('save-profile').textContent = 'Save name'; $('delete-profile').hidden = false; $('delete-profile-note').hidden = true; $('profile-editor').hidden = false; labShell.select('settings'); $('profile-name').focus({ preventScroll: true }); });
action('cancel-profile', () => { editorMode = null; deleteArmed = false; $('profile-editor').hidden = true; labShell.select('capture'); });
action('save-profile', async () => {
  if (activity || review) throw new Error('Finish or discard the recording before changing profiles.');
  const name = $('profile-name').value.trim();
  if (editorMode === 'new') { const profile = await store.createProfile(name); await switchProfile(profile.profile_id); }
  else if (editorMode === 'edit') await store.renameProfile(profileId, name);
  profiles = await store.listProfiles(); renderProfiles(); $('profile-editor').hidden = true; editorMode = null; savePreferences();
  labShell.select('capture');
  announce('Profile saved. Choose a control or name your own movement.', 'success');
});
action('delete-profile', async () => {
  if (activity || review) throw new Error('Finish or discard the recording before deleting a profile.');
  if (!deleteArmed) { deleteArmed = true; $('delete-profile-note').hidden = false; return; }
  await store.deleteProfile(profileId); profiles = await store.listProfiles(); await switchProfile(''); renderProfiles();
  $('profile-editor').hidden = true; editorMode = null; deleteArmed = false; announce('Profile and its hand-training data deleted.', 'success');
  labShell.select('capture');
});
async function switchProfile(id) {
  if (activity || review) throw new Error('Finish or discard the current recording before switching profiles.');
  livePractice.end('Profile changed.');
  recordingDelay?.timer.cancel('Profile changed. Nothing was recorded.');
  captureIssue=null;reviewFeedback=null;epoch += 1; camera.stop('profile-changed'); liveFrame = null; profileId = id; model = null; resetResult(); recorder.discard();

  await refreshData(); savePreferences();
}
$('profile-select').addEventListener('change', () => run(async () => { await switchProfile($('profile-select').value); $('profile-editor').hidden = true; editorMode = null; announce('Profile selected. Start the camera when you are ready.'); }));
$('training-source').addEventListener('change', () => run(()=>switchTrainingSource($('training-source').value)));
async function switchTrainingSource(source) {
  livePractice.end('Training source changed.');
  recordingDelay?.timer.cancel('Source changed. Nothing was recorded.');
  captureIssue=null;reviewFeedback=null;epoch += 1; camera.stop('source-changed'); liveFrame = null; preferences.source = source;$('training-source').value=source;
  recorder.discard(); resetResult(); await refreshData(); savePreferences();
}
action('try-demo', async () => {
  camera.stop('simulation'); liveFrame = null; epoch += 1; preferences.source = 'simulated'; $('training-source').value = 'simulated';
  if (!profileId) { const used = new Set(profiles.map(profile => profile.name)); let name = 'My practice'; let number = 2; while (used.has(name)) name = `My practice ${number++}`;
    const profile = await store.createProfile(name); profileId = profile.profile_id; profiles = await store.listProfiles(); renderProfiles(); }
  resetResult(); await refreshData(); savePreferences(); announce('Simulation selected. Load an example, replay it fully, then Save. Camera stays off.');
});
action('start-camera', async () => { await camera.start(); showStage(); announce('Camera ready. Keep one person in view and show the selected hand channel fully.'); });
$('stop-camera').addEventListener('click', () => { camera.stop(); liveFrame = null; updateControls(); });
for (const [id, key] of [['display-mirror', 'mirrored'], ['show-video', 'showVideo'], ['keep-camera', 'keepCamera'], ['low-light-assist', 'lowLightAssist']]) $(id).addEventListener('change', () => {
  preferences[key] = $(id).checked; camera.configure(preferences); savePreferences();
});

function makeDemo(kind, label) {
  const variant = preferences.demoVariant;
  preferences.demoVariant = variant % 997 + 1; savePreferences();
  return makeHandTrainingDemo({ profileId, label, controlId: `simulated-${kind}`, hand: $('training-hand').value,
    kind, variant });
}
function expectedMovement() {
  const value = $('expected-motion').value;
  return value.startsWith('label:') ? { expectedLabel: decodeURIComponent(value.slice(6)), expectedKind: 'positive' }
    : { expectedLabel: '', expectedKind: 'negative' };
}
recordingDelay = mountRecordingCountdown({
  isCurrent:context=>!appClosed&&context.epoch===epoch&&context.profileId===profileId&&context.source===preferences.source
    &&(!context.modelId||context.modelId===model?.model_id)&&validation.isCurrent(context.validation,handValidationScope())
    &&(!context.liveOptions?.program||programIsCurrent(context.liveOptions.program))
    &&(context.source==='simulated'||camera.running&&camera.active&&context.sessionId===camera.sessionId),
  readiness:()=>({ready:preferences.source==='simulated'||canUseCamera(),message:'Show the selected hand fully. Recording starts when tracking is clear.'}),
  onStart:request=>request.kind==='live-practice'?beginLivePractice(request.context):begin(request.kind,request.context.validation||null),
  onChange:state=>{if(state.phase!=='idle')$('record-status').textContent=state.phase==='waiting'?state.message:`Recording starts in ${state.remaining} seconds. Get into position.`;updateControls();},
  onCancel:message=>{if(livePractice.starting)livePractice.pause('Practice start canceled.');announce(message);$('record-status').textContent=message;updateControls();},
  onError:error=>{announce(error.message,'error');updateControls();},
});
function requestCapture(kind) {
  captureIssue=null;
  if(livePractice.active||activity||review||editorMode||recordingDelay.timer.active)throw new Error('Finish or discard the current item first.');
  if(!profileId)throw new Error('Choose a profile first.');
  if(kind==='attempt'&&!model)throw new Error('Teach and save a movement before trying a fresh attempt.');
  if(preferences.source==='camera'&&(!camera.running||!camera.active))throw new Error('Start the camera first.');
  const tag=kind==='attempt'?validation.forCapture(handValidationScope()):null;
  if(tag){const step=validation.status(handValidationScope()).next;$('expected-motion').value=step.expected===null?'negative':'label:'+encodeURIComponent(step.expected);}
  recordingDelay.timer.request({seconds:recordingDelay.seconds,kind,context:{epoch,profileId,source:preferences.source,sessionId:camera.sessionId,modelId:kind==='attempt'?model.model_id:null,validation:tag}});
  showStage();announce('Countdown started. Get into position; nothing is recording yet.');
}
async function begin(kind,tag=null) {
  if(tag&&!validation.isCurrent(tag,handValidationScope()))throw Error('The guided session changed before recording started.');
  if (activity || review) throw new Error('Finish or discard the current recording first.');
  if (!profileId) throw new Error('Choose a profile first.');
  const consent = true; // The user's Record click requested this capture.
  if (kind === 'attempt') resetResult();
  const label = $('motion-name').value.trim() || 'Fresh attempt';
  if (preferences.source === 'simulated') {
    const simulationLabel = $('demo-kind').options[$('demo-kind').selectedIndex].text;
    const packet = makeDemo($('demo-kind').value, `${simulationLabel} (simulated)`);
    if (kind === 'example') openReview(packet);
    else { if (!model) throw new Error('Teach and save a movement first.'); await evaluate(packet, { model, profileId, epoch, ...expectedMovement(), origin: 'simulated',validation:tag }); }
    return;
  }
  if (!canUseCamera()) throw new Error('Show the required hand channel fully in a fresh camera frame first.');
  const frame = camera.latest; recorder.discard();
  recorder.begin({ profileId, label, controlId: $('training-control').value, hand: $('training-hand').value, consent,
    source: 'camera', sessionId: frame.sessionId, extractor: frame.extractor, imageAspect: frame.imageAspect,
    displayMirrored: frame.displayMirrored, now: performance.now() });
  activity = { kind, profileId, epoch, model: kind === 'attempt' ? structuredClone(model) : null,
    ...expectedMovement(), origin: 'live-capture', sampleId: recorder.snapshot().sampleId,validation:tag };
  if(kind==='example')livePracticeView.program?.revisions.recordingStarted(activity.sampleId);
  $('dock-title').textContent = kind === 'example' ? 'Recording example' : 'Recording fresh attempt';
  showStage();
  announce(kind === 'example' ? 'Recording your hand skeleton. Perform one movement, then Stop.' : 'Recording a separate fresh attempt. It will not become a training example.');
  updateControls();
}
action('record-example', () => requestCapture('example')); action('record-attempt', () => requestCapture('attempt'));
for (const id of ['stop-recording', 'stop-attempt', 'dock-stop']) $(id).addEventListener('click', () => finishCapture());
function finishCapture() {
  if(livePractice.active){livePractice.finish();updateControls();return;}
  if (!activity) { recordingDelay.timer.cancel(); return; }
  recordingDelay.timer.cancel('Recording stopped.');
  let packet;
  try { packet = recorder.finish(performance.now()); }
  catch (error) { invalidCapture(error.message); return; }
  const current = activity; activity = null;
  if (current.kind === 'example') openReview(packet);
  else { recorder.discard(); run(() => evaluate(packet, current)); }
  updateReplayTime(); updateControls();
}
function finishAutomatic() {
  if (!activity) return;
  if (recorder.state === 'review') finishCapture();
  else if (recorder.state === 'invalid') invalidCapture(`Recording interrupted: ${recorder.reason?.replaceAll('-', ' ') || 'tracking unavailable'}. Begin a fresh recording.`);
}
function invalidCapture(message) {
  captureIssue=message;reviewFeedback=null;
  const previous = activity; activity = null; recorder.discard();
  if (!previous) return;
  if(previous.validation){captureIssue=null;validation.noteIssue(previous.validation,message);}
  if (previous.kind === 'attempt') {
    $('predicted-motion').textContent = 'Interrupted — no result'; $('recognition-detail').textContent = message;
    $('recognition-meter').value = 0; $('recognition-result').dataset.accepted = 'false';
  }
  announce(message, 'error'); $('record-status').textContent = message; updateReplayTime(); updateControls();
}
function interrupt(reason) {
  if(livePractice.active)livePractice.pause(reason);
  if(!['stale-tracking','tracking-gap'].includes(reason))recordingDelay?.timer.cancel(`Recording canceled: ${String(reason).replaceAll('-', ' ')}. Nothing was recorded.`);
  if (!activity) return;
  recorder.interrupt(reason); invalidCapture(`Recording interrupted: ${String(reason).replaceAll('-', ' ')}. No example was saved. Begin again when ready.`);
}

function openReview(sample, { saved = false, practiceView = false } = {}) {
  captureIssue=null;reviewFeedback=inspectTrainingRecording(sample);
  review = { sample, saved, practiceView, reviewed: false, position: 0 }; replay = new HandReplayTimeline(sample.frames);
  replay.setSpeed(Number($('replay-speed').value), performance.now());
  $('review-box').hidden = false; $('review-title').textContent = saved ? 'Replay saved example' : 'Review before saving';
  $('review-description').textContent = `${sample.label} · ${handName(sample.hand)} · ${seconds(sample.frames.at(-1).t_ms)} · ${sample.frames.length} observed frames`;
  $('review-source').textContent = `Replay · ${sourceName(sample.source)}`; $('replay-position').value = '0';
  $('review-note').textContent = saved ? 'Replay never counts as a fresh attempt or triggers a canvas control.' : 'Watch the whole replay before saving. Nothing is saved automatically.';
  $('discard-sample').textContent = saved ? 'Close replay' : 'Discard';
  $('save-sample').hidden = saved; updateReplayTime(); updateControls(); labShell.select('examples');
}
function renderTimelineEvidence(frames, duration) {
  const count = frames?.length || 0, previous = renderTimelineEvidence.previous;
  if (previous?.frames === frames && previous.count === count && previous.duration === duration) return;
  renderTimelineEvidence.previous = { frames, count, duration };
  for (const side of ['left', 'right']) {
    const track = $(`timeline-${side}-track`), observed = (frames || []).filter(frame => frame.hands[side]);
    const description = observed.length ? `${observed.length} observed frames` : 'Not recorded';
    track.replaceChildren(); track.setAttribute('aria-label', `${handName(side)}: ${description}`); track.title = description;
    if (!observed.length) { track.append(element('span', 'Not recorded', 'hand-track-empty')); continue; }
    // Each mark represents one observed timestamp, without filling tracking gaps.
    for (const frame of observed) {
      const mark = element('span', undefined, 'hand-track-mark');
      mark.setAttribute('style', `left:${duration > 0 ? frame.t_ms / duration * 100 : 0}%`);
      mark.setAttribute('aria-hidden', 'true'); track.append(mark);
    }
  }
}
function updateReplayTime() {
  const snapshot = replay?.snapshot();
  if (review && snapshot) { review.position = snapshot.position; review.reviewed = snapshot.reviewed; }
  const duration = review ? snapshot.duration : 8000, position = review ? snapshot.position : activity ? recorder.durationMs : 0;
  $('replay-time').textContent = `${seconds(position)} / ${seconds(review || activity ? duration : 0)}`;
  $('replay-position').value = String(duration > 0 ? Math.round(position / duration * 1000) : 0);
  $('replay-position').setAttribute('aria-valuetext', `${seconds(position)} of ${seconds(review || activity ? duration : 0)}`);
  $('timeline-label').textContent = review ? `${review.sample.label} · ${sourceName(review.sample.source)} replay`
    : activity ? `${activity.kind === 'example' ? 'Recording example' : 'Fresh attempt'} · Camera` : 'No recording selected';
  $('timeline-label').title = $('timeline-label').textContent;
  $('timeline-frame').textContent = review ? `Frame ${snapshot.frameIndex + 1} / ${snapshot.frameCount}`
    : activity ? `${recorder.frames.length} frames` : '0 frames';
  renderTimelineEvidence(review?.sample.frames || (activity ? recorder.frames : null), duration);
  $('hand-timeline-tracks').dataset.active = String(!!review || !!activity);
  $('hand-timeline-tracks').setAttribute('style', `--hand-timeline-position:${duration > 0 ? position / duration * 100 : 0}%`);
  for (const tick of document.querySelectorAll('[data-hand-tick]')) tick.textContent = `${(Number(tick.dataset.handTick) * duration / 4000).toFixed(duration % 4000 === 0 ? 0 : 1)} s`;
}
function startReplay() {
  if (!review || !replay) return;
  replay.play(performance.now(), { restart: true });
  $('review-note').textContent = 'Replaying observed frames. No commands are executed.';
  updateReplayTime(); updateControls(); showStage();
}
$('replay-sample').addEventListener('click', startReplay);
$('review-replay').addEventListener('click', startReplay);
$('replay-toggle').addEventListener('click', () => {
  if (!review || !replay || busy) return;
  if (replay.playing) replay.pause(performance.now()); else replay.play(performance.now());
  $('review-note').textContent = replay.playing
    ? replay.eligible ? 'Playing observed frames. No commands are executed.' : 'Playing from this position. Restart for a complete review before Save.'
    : 'Playback paused. Play resumes from this observed position.';
  updateReplayTime(); updateControls(); showStage();
});
function seekReplay(position) {
  if (!review || !replay || busy) return;
  replay.seek(position); updateReplayTime(); updateControls();
  $('review-note').textContent = review.saved ? 'Inspecting observed frames. Replay never becomes a fresh attempt.' : 'Frame inspected. Restart and watch the full replay before Save.';
}
$('replay-position').addEventListener('input', () => { if (replay) seekReplay(Number($('replay-position').value) / 1000 * replay.duration); });
for (const [id, direction] of [['replay-previous', -1], ['replay-next', 1]]) $(id).addEventListener('click', () => {
  if (!review || !replay || busy) return;
  const snapshot = replay.step(direction); seekReplay(snapshot.position);
});
$('replay-speed').addEventListener('change', () => {
  if (!review || !replay || busy) return;
  replay.setSpeed(Number($('replay-speed').value), performance.now()); updateReplayTime(); updateControls();
});
function closeReview() { const returnToPractice=review?.practiceView; reviewFeedback=null;captureIssue=null;review = null; replay = null; recorder.discard(); $('review-box').hidden = true; updateReplayTime(); updateControls(); if(returnToPractice)labShell.select('recognizer'); }
action('retry-example',retryRecording);action('retry-capture',retryRecording);
action('discard-sample', () => { const saved = review?.saved, practiceView=review?.practiceView; closeReview(); announce(practiceView ? 'Practice replay closed. Nothing was added to training.' : saved ? 'Replay closed. The saved example is unchanged.' : 'Recording discarded. No example was saved.'); });
action('save-sample', async () => {
  if (!review?.reviewed || review.saved) throw new Error('Replay the whole recording before Save.');
  if (livePracticeView.program?.revisions.isFreshSample(review.sample)) throw new Error('Use Compare this take to finish the fresh test.');
  const packet = review.sample, id = profileId, version = epoch;
  await store.saveSample(id, packet, { reviewed: true });
  if (version !== epoch || id !== profileId) return;
  closeReview(); await refreshData(); resetResult();
  if(model?.labels.includes(packet.label))$('expected-motion').value=`label:${encodeURIComponent(packet.label)}`;
  const plan=teachingState();
  if(plan.active){labShell.select(plan.complete?'recognizer':'capture');announce(plan.complete?'Teaching examples ready. Try fresh attempts and other movements.':`Example ${Math.min(plan.count,plan.target)} of ${plan.target} saved. Follow the next prompt in Teach.`,'success');}
  else {labShell.select('recognizer'); announce('Example saved. Learning updated automatically. Try a fresh movement, or teach another example.', 'success');}
});

async function evaluate(packet, context) {
  if (context.profileId !== profileId || (context.epoch !== undefined && context.epoch !== epoch)) return;
  if(context.validation&&!validation.isCurrent(context.validation,handValidationScope())){validation.noteIssue(context.validation,'The session or teaching context changed.');resetResult();renderHandValidation();return;}
  if(context.validation){const quality=inspectTrainingRecording(packet);if(quality.status!=='clear'){validation.noteIssue(context.validation,quality.detail);resetResult();renderHandValidation();labShell.select('recognizer');announce('Guided test excluded: '+quality.detail+' Record the same step again.','warning');return;}}
  const feedback = analyzeHandPractice(context.model, packet, context);
  const result = { ...feedback.result, expectedLabel: context.expectedLabel, expectedKind: context.expectedKind, origin: context.origin, reliability: reliabilityEvidence('hand', context.model, packet),...(context.validation?{validation:context.validation}:{}) };
  // Storage verifies that this frozen model is still current. Another tab may
  // have edited examples while the attempt was being captured.
  try { await store.saveEvaluation(context.profileId, result); }
  catch (error) {
    if(context.validation)validation.noteIssue(context.validation,'The result could not be saved with the frozen teaching model.');
    resetResult(); await refreshData();
    if(['model-changed','training-changed'].includes(error.code))throw new Error('Your examples changed while testing. Learning updated automatically; record a fresh test attempt.');
    throw error;
  }
  if (context.profileId !== profileId || (context.epoch !== undefined && context.epoch !== epoch)) return;
  $('predicted-motion').textContent = result.accepted ? result.label : 'Unknown / rejected';
  const explanation = result.reason === 'ambiguous' ? 'Two learned movements are too similar.' : result.reason === 'hand-not-trained' ? 'This hand channel has no trained examples.' : result.accepted ? 'Matched your reviewed examples.' : 'This attempt did not meet the frozen recognition threshold.';
  $('recognition-detail').textContent = `${Math.round(result.similarity * 100)}/100 similarity · ${explanation} ${sourceName(result.source)} attempt. This is not a calibrated probability.`;
  $('recognition-meter').value = result.similarity; $('recognition-result').dataset.accepted = String(result.accepted);
  await refreshData();
  if(context.validation){const saved=evaluations.find(row=>row.sampleId===packet.sample_id&&row.modelId===context.model.model_id);if(saved)validation.accept(saved,{history:evaluations});renderHandValidation();}
  if(context.profileId!==profileId||context.model.model_id!==model?.model_id||(context.epoch!==undefined&&context.epoch!==epoch))return;
  practice={packet:structuredClone(packet),feedback,modelId:model.model_id,profileId,source:preferences.source,epoch};
  renderPractice(); renderPracticeProgress(); labShell.select('recognizer');
  (context.validation?$('hand-validation-session'):$('practice-coach')).scrollIntoView({block:'start'});
  announce(context.validation?validation.status(handValidationScope()).feedback:'Practice feedback is ready. Only the result summary was saved. The skeleton stays in memory for replay until another test, a context change or reload.', 'success');
}


function practiceCurrent() { return practice&&practice.epoch===epoch&&practice.profileId===profileId&&practice.source===preferences.source&&practice.modelId===model?.model_id; }
function renderPractice() {
  if(practice&&!practiceCurrent())practice=null;
  $('practice-coach').hidden=!practice;
  if(!practice)return;
  const f=practice.feedback;
  for(const [id,value] of [['practice-title',f.title],['practice-observation',f.observation],['practice-adjustment',f.adjustment],['practice-boundary',`${f.source==='simulated'?'Simulated practice. ':''}${f.boundary}`]])
    if($(id).textContent!==value)$(id).textContent=value;
  const locked=busy||!!activity||!!review||!!recordingDelay?.timer.active;
  $('practice-moment').disabled=locked;const label=f.momentMs===null?'Replay practice attempt':'Inspect highlighted moment';if($('practice-moment').textContent!==label)$('practice-moment').textContent=label;
  $('practice-again').disabled=locked;
  $('practice-teach').hidden=f.expectedKind!=='positive';$('practice-teach').disabled=locked;
}
function renderPracticeProgress() {
  renderHandReliability();
  const expected=expectedMovement();
  const progress=handPracticeProgress(evaluations,model,{hand:$('training-hand').value,expectedLabel:expected.expectedLabel});
  const validation=handPracticeValidation(evaluations,model,{hand:$('training-hand').value});
  $('hand-validation-summary').textContent=`Correct matches: ${validation.correct} / ${validation.positive}. Missed matches: ${validation.missed}. Unwanted matches: ${validation.unwanted} / ${validation.negative} other-movement tests. Wrong learned movement: ${validation.confused}.`;
  $('practice-progress').textContent=expected.expectedKind==='negative'?'Other-movement tests stay separate from progress toward a taught movement.':progress.trend;
  $('practice-suggestion').textContent=progress.suggestion?.detail||'Progress uses fresh attempts with the same examples, source and hand. Similarity is not an accuracy percentage.';
  $('practice-teach-next').hidden=!progress.suggestion;
  $('practice-teach-next').disabled=busy||!!activity||!!review||!!recordingDelay?.timer.active;
}
function renderHandReliability() {
  const hand=$('training-hand').value, report=buildReliabilityReport({kind:'hand',model,rows:evaluations,hand});
  renderReliabilityReport($('hand-reliability'),report,model?teachingConflicts('hand',model,hand):null,{
    busy:busy||!!activity||!!review||!!recordingDelay?.timer.active,
    onReview:id=>run(async()=>{
      if(activity||review||recordingDelay.timer.active)throw new Error('Finish or discard the current recording first.');
      const version=epoch,person=profileId,value=await store.getSample(person,id);
      if(version!==epoch||person!==profileId)return;if(!value)throw new Error('That example is no longer available. Refresh your saved examples.');
      if(value.source!==preferences.source||value.hand!==hand)throw new Error('The example belongs to another source or hand channel.');
      openReview(value,{saved:true});startReplay();
    }),
    onTeach:label=>run(()=>{
      if(activity||review||recordingDelay.timer.active)throw new Error('Finish or discard the current recording first.');
      $('motion-name').value=label;labShell.select('capture');announce('Record a clearer distinction, replay it, then Save. Your existing examples are preserved.');
    }),
    onExport:report=>download(report,'pinch-hand-reliability.json')
  });
}
async function currentPractice() {
  if(!practiceCurrent())throw new Error('Record a fresh practice attempt first.');
  const current=practice, frozen=await store.getModel(profileId,preferences.source);
  if(!practiceCurrent()||practice!==current||frozen?.model_id!==current.modelId){resetResult();await refreshData();throw new Error('Your teaching examples changed. Record a fresh practice attempt.');}
  return current;
}
action('practice-moment',async()=>{
  const current=await currentPractice();openReview(current.packet,{saved:true,practiceView:true});
  $('review-title').textContent='Inspect practice attempt';
  if(current.feedback.momentMs!==null){seekReplay(current.feedback.momentMs);$('review-note').textContent=current.feedback.observation+' Restart to watch the whole attempt.';}
  else startReplay();
});
action('practice-teach',async()=>{
  const current=await currentPractice();
  if(current.feedback.expectedKind!=='positive')throw new Error('Choose a named teaching movement first.');
  openReview({...structuredClone(current.packet),label:current.feedback.expectedLabel},{practiceView:true});
  $('review-title').textContent='Review practice as a teaching example';
  $('review-note').textContent='This is still a practice attempt. Watch the full replay, then Save example to add it to teaching.';
});
action('practice-again',()=>requestCapture('attempt'));
action('practice-teach-next',()=>{
  if(activity||review||recordingDelay.timer.active)throw new Error('Finish the current recording or replay first.');
  const expected=expectedMovement();if(expected.expectedKind!=='positive')return;
  $('motion-name').value=expected.expectedLabel;labShell.select('capture');
  announce('Teach another natural example. Record, replay and Save when you are ready.');
});
$('expected-motion').addEventListener('change',renderPracticeProgress);
$('training-hand').addEventListener('change',renderPracticeProgress);

$('relabel-dialog').addEventListener('close', () => {
  const id = relabelSampleId; relabelSampleId = null;
  if ($('relabel-dialog').returnValue !== 'save' || !id) return;
  run(async () => { await store.relabelSample(profileId, id, $('relabel-name').value.trim()); await refreshData(); resetResult(); announce('Movement renamed. Learning updated automatically.', 'success'); });
});
function download(value, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], { type: 'application/json' }));
  const link = element('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
action('export-profile', async () => { const bundle = await store.exportProfile(profileId); download(bundle, `pinch-hand-profile-${profileId}.json`); announce('Profile backup prepared with reviewed examples. Keep it private.'); });
$('import-profile').addEventListener('click', () => $('profile-file').click());
$('profile-file').addEventListener('change', () => run(async () => {
  const file = $('profile-file').files[0]; $('profile-file').value = ''; if (!file) return;
  if (file.size > 20 * 1024 * 1024) throw new Error('Choose a hand-profile JSON backup smaller than 20 MB.');
  const backup = JSON.parse(await file.text());
  const currentProfiles = await store.listProfiles();
  const usedNames = new Set(currentProfiles.map(profile => profile.name.toLocaleLowerCase()));
  const baseName = typeof backup?.profile?.name === 'string' ? backup.profile.name.slice(0, 50) : 'Hand profile';
  let name = `${baseName} (imported)`, number = 2;
  while (usedNames.has(name.toLocaleLowerCase())) name = `${baseName} (imported ${number++})`;
  const imported = await store.importProfile(backup, { name });
  profiles = await store.listProfiles(); await switchProfile(imported.profile_id); renderProfiles();
  announce('Backup restored into a new profile. Learning updated automatically; imported examples are not fresh test attempts.', 'success');
}));

function frameAt(sample, time) {
  let frame = sample.frames[0]; for (const candidate of sample.frames) { if (candidate.t_ms > time) break; frame = candidate; } return frame;
}
function tick() {
  if (appClosed) return;
  // A queued animation timestamp can predate a detector result delivered
  // before this callback. The recorder and detector share the delivery clock.
  const now = performance.now();
  livePractice.tick(now);
  if(activity?.validation&&!validation.isCurrent(activity.validation,handValidationScope()))interrupt('validation-context-changed');
  recordingDelay.timer.tick(now);
  if (activity) { recorder.tick(now); finishAutomatic(); }
  if (review && replay?.playing && !document.hidden) {
    const snapshot = replay.update(now);
    updateReplayTime();
    if (!snapshot.playing) {
      $('review-note').textContent = snapshot.interrupted ? 'Replay interrupted. Restart to finish the full review.'
        : review.saved ? 'Replay complete. It produced no recognition event.'
          : snapshot.reviewed ? 'Review complete. Save this example or discard it.' : 'Partial replay complete. Restart to review the whole recording before Save.';
      updateControls();
      if (!review.saved && snapshot.reviewed) { labShell.select('examples'); announce('Review complete. Choose Save example or Discard in Examples.'); }
    }
  }
  if (now - lastUI >= 160) {
    lastUI = now;
    if (activity) {
      const time = recorder.durationMs;
      $('record-status').textContent = `${activity.kind === 'example' ? 'Example' : 'Fresh attempt'} · ${seconds(time)} · ${recorder.frames.length} frames. Stops at 8 seconds.`;
      $('dock-time').textContent = `${seconds(time)} / 8.0 s`;
      updateReplayTime();
    }
    const fresh = liveFrame && now >= liveFrame.timestamp && now - liveFrame.timestamp <= 600;
    const recordedFrame = review ? frameAt(review.sample, review.position) : null;
    for (const side of ['left', 'right']) $(`${side}-hand-state`).textContent = review
      ? recordedFrame.hands[side] ? 'Recorded · 21 points' : 'Not recorded'
      : fresh && liveFrame.hands[side] ? 'Tracked · 21 points' : 'Not in view';
    $('tracking-rate').textContent = review ? 'Replay' : fresh && Number.isFinite(lastMeta.fps) ? `${lastMeta.fps} / sec` : '—';
    $('tracking-detail').textContent = review ? 'Recorded landmarks. The source stays separate from live camera input.' : fresh
      ? `${Math.round(lastMeta.inferenceMs || 0)} ms detector time · ${Math.round(now - liveFrame.timestamp)} ms result age · ${lastMeta.quality?.level || 'unknown'} lighting. L/R channels are tracking labels, not identity.`
      : 'The L/R channels follow the tracker’s hand labels. They do not identify a person.';
    updateControls();
  }
  if (!document.hidden && now - lastPaint >= 33) {
    lastPaint = now;
    const frame = review ? frameAt(review.sample, review.position) : liveFrame;
    const source = review ? 'replay' : 'camera';
    view.render(frame, { source, aspect: review?.sample.image_aspect || camera.latest?.imageAspect || 4 / 3,
      mirrored: preferences.mirrored, showVideo: preferences.showVideo && camera.running, now });
    $('view-source').textContent = review ? `Replay · ${sourceName(review.sample.source)}` : activity ? 'Recording · Camera' : camera.running ? 'Live camera' : 'Camera off';
    $('stage-empty').hidden = !!review || camera.running;
  }
  requestAnimationFrame(tick);
}
window.addEventListener('storage',event=>{if(event.key!==validation.key)return;validation.reload();const pending=recordingDelay.timer.snapshot().context?.validation;if(pending&&!validation.isCurrent(pending,handValidationScope()))recordingDelay.timer.cancel('The guided session changed in another tab. Nothing was recorded.');if(activity?.validation&&!validation.isCurrent(activity.validation,handValidationScope()))interrupt('validation-session-changed');renderHandValidation();});
window.addEventListener('pagehide', () => { livePractice.dispose();practice=null;appClosed = true; epoch += 1; recordingDelay.dispose(); labShell.dispose(); camera.dispose(); store.close(); });
// A cached document still owns the disposed session; rebuild with the camera off.
window.addEventListener('pageshow', event => { if (event.persisted) window.location.reload(); });
function interruptReplay() {
  if (!review || !replay?.playing) return;
  replay.pause(performance.now(), { invalidate: true }); updateReplayTime(); updateControls();
  $('review-note').textContent = 'Replay paused while the page was away. Restart for a complete review.';
}
document.addEventListener('visibilitychange', () => { if (document.hidden) interruptReplay(); });
window.addEventListener('blur', interruptReplay);
document.addEventListener('visionlab:layout', event => {
  lastPaint = 0;
  if (event.detail?.workspace === 'hands' && event.detail.sidebarOpen && window.matchMedia?.('(max-width: 900px)').matches) interruptReplay();
});
document.addEventListener('workspacemenu:change', event => {
  if (event.detail?.workspace !== 'hands' || !event.detail.open || !window.matchMedia?.('(max-width: 900px)')?.matches || !review || !replay?.playing) return;
  interruptReplay();
  $('review-note').textContent = 'Replay paused while the menu covers the preview. Restart for a complete review.';
});

renderCatalog(); updateReplayTime(); updateControls();
requestAnimationFrame(tick);
run(async () => {
  await store.ready(); storageReady = true; profiles = await store.listProfiles();
  profileId = profiles.some(profile => profile.profile_id === preferences.profileId) ? preferences.profileId : '';
  renderProfiles();
  const plan=teaching.plan?.context;
  if(plan?.profileId===profileId&&plan.source===preferences.source){$('motion-name').value=plan.label;$('training-hand').value=plan.hand;}
  await refreshData();
  $('storage-note').textContent = 'Reviewed examples are saved in this browser. Export a profile before clearing site data or moving devices.';
  announce('Choose a profile and source in Teach. Your hand preview and timeline stay visible while you use the tools.');
});

// Diagnostics use the same adapter and durable store as the visible editor.
export const handTrainingEditor = { camera, recorder, store, get state() { return { profileId, source:preferences.source, model, samples, evaluations, activity, review, teaching:teachingState(), validation:validation.status(handValidationScope()), livePractice:livePractice.snapshot(), practice:practice?{feedback:structuredClone(practice.feedback),sampleId:practice.packet.sample_id}:null, countdown:recordingDelay.timer.snapshot() }; } };
