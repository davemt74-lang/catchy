import {localAccountKey,localAccountStorage} from './account-context-v1.19.0.js';
import { LivePracticeClient } from './live-practice-client-v1.19.0.js';
import { LivePracticeView, livePracticeCue } from './live-practice-view-v1.19.0.js';
import { programReference, sampleFromContribution } from './training-program-v1.19.0.js';
import { validateLiveRoutine } from './live-practice-v1.19.0.js';
import { TeachingSession, renderTeachingSession } from './teaching-session-v1.19.0.js';
import { GuidedValidationSession } from './guided-validation-v1.19.0.js';
import { GuidedValidationView } from './guided-validation-view-v1.19.0.js';
import { reliabilityEvidence, validationScope, buildReliabilityReport, teachingConflicts, renderReliabilityReport, setReliabilityBusy } from './movement-reliability-v1.19.0.js';
import { prepareCustomBodyRecognizer, classifyCustomBodyAttempt, customBodyEvidence, CUSTOM_BODY_VERSION } from './custom-body-recognition-v1.19.0.js';
import { CustomBodyEvaluation } from './custom-body-evaluation-v1.19.0.js';
import { trainingReadiness, trainingLiveFeedback, inspectTrainingRecording, TrainingFeedbackView } from './training-feedback-v1.19.0.js';
import { mountRecordingCountdown } from './recording-countdown-v1.19.0.js';
import { initVisionLabShell } from './vision-lab-shell-v1.19.0.js';
import { VisionMotionTimeline, observedFrameIndex } from './vision-motion-timeline-v1.19.0.js';
import { MotionCamera, MotionPerformanceProbe } from './motion-camera-v1.19.0.js';
import { MotionView } from './motion-view-v1.19.0.js';
import { MotionRecorder } from './motion-recorder-v1.19.0.js';
import { MotionStore } from './motion-storage-v1.19.0.js';
import { importMotionSample, exportMotionSample } from './motion-contract-v1.19.0.js';
import { prepareRecognizer, PersonalMotionSession, exportRecognizer, bodyFeatures } from './motion-recognition-v1.19.0.js';
import { makeMotionSample, makeMotionFrames } from './motion-fixtures-v1.19.0.js';
import { EvaluationLedger } from './motion-evaluation-v1.19.0.js';
import { MotionEventPreview } from './motion-events-v1.19.0.js';
import { RecordingSuggestions } from './motion-suggestions-v1.19.0.js';
import { MotionVideoCapture } from './motion-video-capture-v1.19.0.js';
import { MotionVideoStore } from './motion-video-storage-v1.19.0.js';
import { createVideoRecord, validateVideoAttachment, sha256Blob, exportVideoBundle, importVideoBundle } from './motion-video-contract-v1.19.0.js';
import { MotionVideoReview, mediaTimeFromSample, sampleTimeFromMedia, frameAtTime, analysisCaptureFrame } from './motion-video-review-v1.19.0.js';
import { VideoMotionProcessor } from './motion-video-processing-v1.19.0.js';

const $ = id => document.getElementById(id);
// Preserve the text node between status refreshes so WebKit can finish a tap.
const text = (id, value) => { const node = $(id), next = String(value); if (node.textContent !== next) node.textContent = next; };
const time = () => performance.now();
const labShell = initVisionLabShell({workspace:'motion',initial:'capture'});
const showEditorStage = () => {if(window.matchMedia?.('(max-width: 900px)')?.matches)labShell.setSidebarOpen(false);};
const formatEditorTime = value => {const ms=Math.max(0,Number(value)||0),seconds=Math.floor(ms/1000);return `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}.${String(Math.floor(ms%1000/10)).padStart(2,'0')}`;};
const clone = value => structuredClone(value);
const preferencesKey = localAccountKey('pinch-motion-preferences-v1');
let preferences = { mirror:true,video:true,keepCamera:true,device:'',mode:'camera',recognizerKind:'cycles' };
try { const saved=JSON.parse(localStorage.getItem(preferencesKey)||'{}');
  for(const key of ['mirror','video','keepCamera'])if(typeof saved[key]==='boolean')preferences[key]=saved[key];
  if(typeof saved.device==='string')preferences.device=saved.device.slice(0,120);
  if(saved.mode==='simulated')preferences.mode='simulated';
  if(saved.recognizerKind==='custom')preferences.recognizerKind='custom';
} catch { /* The default settings work without preference storage. */ }
function savePreferences() { try {localStorage.setItem(preferencesKey,JSON.stringify(preferences));}catch{status('Settings could not be saved. They will apply for this visit.','warning');} }
function status(message,tone='') { text('app-status',message);$('app-status').dataset.tone=tone; }
function humanReason(reason) { return String(reason||'Waiting for a complete movement').replaceAll('-',' '); }
function fail(error) { status(error?.message||String(error),'error');refreshButtons(); }
function guard(callback) { return (...args)=>Promise.resolve().then(()=>callback(...args)).catch(fail); }
function download(filename,content) {const blob=new Blob([content],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}

const cameraStore = new MotionStore({name:localAccountKey('pinch-motion-examples-v2')});
const practiceStore = new MotionStore({allowSimulated:true,name:localAccountKey('pinch-motion-practice-v2')});
const videoStore = new MotionVideoStore({name:localAccountKey('pinch-motion-video-v1')});
const practiceVideoStore = new MotionVideoStore({allowSimulated:true,name:localAccountKey('pinch-motion-video-practice-v1')});
let sourceMode=preferences.mode, rows=[], model=null, currentFrame=null, cameraStatus={state:'idle'}, pendingReview=null, reviewSaved=false, reviewComplete=false, importQueue=[];
let recordingDelay, reviewFeedback=null, reviewCanRetry=false, captureIssue=null;
const feedbackView=new TrainingFeedbackView();
const teaching=new TeachingSession({key:localAccountKey('pinch-body-teaching-session-v1')});
const customResults=new CustomBodyEvaluation({storage:localAccountStorage(localStorage)});
const validation=new GuidedValidationSession({key:localAccountKey('pinch-body-validation-session-v1')});
let recognizerKind=preferences.recognizerKind,customGuideEntries=[],customGeneration=0;
let playing=null, testRun=null, saving=false, preparing=false, switching=false, unknownAttempts=0, lastUI=0;
let editorReviewFrame=null,editorReviewPosition=0,editorTimelineKey='';
const editorTimeline=new VisionMotionTimeline({canvas:$('motion-timeline'),playhead:$('timeline-playhead'),onSeek:guard(target=>seekReview(target))});
let media=null,videoStarting=false,videoFinalizing=false,videoProcessing=false,videoSession=null,videoGeneration=0,reviewGeneration=0,processGeneration=0,examplesRefresh=0,analysisReviewed=false,analysisSaved=false,mediaReady=false;
const validationView=new GuidedValidationView($('body-validation-session'),{
  start:options=>guard(()=>{if(busy()||playing||pendingReview)throw Error('Finish or discard the current recording first.');validation.start(bodyValidationScope(),options);refreshButtons();status('Validation session ready. Record the prompted fresh test after your saved countdown.');})(),
  record:()=>guard(()=>requestRecording('attempt'))(),camera:()=>$('start-camera').click(),end:()=>endBodyValidation(),
  teach:label=>guard(()=>{if(busy()||playing||pendingReview)throw Error('Finish or discard the current recording first.');validation.end();$('motion-label').value=label;labShell.select('capture');status('Record, replay and Save a clearer example. Start a fresh retest after teaching updates.');})(),
  retest:()=>guard(()=>{if(busy()||playing||pendingReview)throw Error('Finish or discard the current recording first.');const scope=bodyValidationScope(),state=validation.status(scope),weak=state.movements.filter(r=>r.missed).map(r=>r.label),labels=(weak.length?weak:state.labels||[]).filter(name=>scope?.labels.includes(name));validation.start(scope,{labels:labels.length?labels:scope?.labels,takes:state.takes||3,negatives:state.negatives||3});refreshButtons();status('Fresh retest ready. Previous results remain in history.');})(),
  export:()=>download('pinch-body-validation-session.json',validation.export(bodyValidationScope()))
});
const livePractice=new LivePracticeClient({
  onChange:()=>refreshButtons(),
  onFinish:(state,result)=>livePracticeView.save(state,result),
  isCurrent:()=>sourceMode==='camera'&&(livePractice.options?.program?programIsCurrent(livePractice.options.program):recognizerKind==='custom'&&model?.model_id===livePractice.options?.model.model_id),
  validateStart:()=>!livePractice.options?.program||livePracticeView.program.authorize(livePractice.options.program.version_id),
  validateCurrent:async()=>{if(livePractice.options?.program)return programIsCurrent(livePractice.options.program);if(sourceMode!=='camera'||recognizerKind!=='custom'||!livePractice.options?.model)return false;const current=prepareCustomBodyRecognizer(await readCustomExamples());if(current.model_id!==livePractice.options.model.model_id){await refreshExamples();return false;}return true;}
});
const livePracticeView=new LivePracticeView($('body-live-practice'),{
  camera:()=>$('start-camera').click(),start:options=>guard(()=>requestLivePractice(options))(),resume:()=>guard(()=>requestLivePractice(livePractice.options,true))(),
  stop:()=>{if(recordingDelay.timer.snapshot().kind==='live-practice')recordingDelay.timer.cancel('Practice countdown canceled.');else livePractice.finish();refreshButtons();},
  teach:label=>guard(()=>{if(busy()&&!livePractice.active||pendingReview||playing)throw Error('Finish the current recording first.');livePractice.end('Returning to teaching.');$('motion-label').value=label;$('model-motion-label').value=label;labShell.select('capture');status('Record, replay and Save a clearer example, then start a fresh practice session.');})(),
  export:()=>download('pinch-body-live-practice.json',livePractice.export()),
  program:{
    update:()=>refreshButtons(),reviewHost:$('review-box'),prepare:prepareProgram,
    teachingStatus:status,
    teach:async label=>{await prepareProgram();await enableProgramTeaching();$('motion-label').value=label;$('model-motion-label').value=label;labShell.select('capture');status('Record a take, play it through, then choose Submit reviewed take.');refreshButtons();},
    finishTeaching:()=>{discardReview();labShell.select('capture');refreshButtons();},
    prepareComparison:async label=>{
      await prepareProgram();await enableProgramTeaching();$('motion-label').value=label;$('model-motion-label').value=label;$('record-video').checked=false;
      labShell.select('capture');status('Perform the expected reps, pause briefly, then stop and replay the whole take.');refreshButtons();
    },
    finishComparison:()=>{discardReview();labShell.select('test');refreshButtons();},
    review:async packet=>{await prepareProgram();await enableProgramTeaching();showReview(sampleFromContribution(packet),false);},
  },
},'body');
function programIsCurrent(reference){return livePracticeView.program?.current?.version_id===reference.version_id;}
async function prepareProgram(){
  if(busy()||playing||pendingReview)throw Error('Finish the current capture or workout first.');
  if(sourceMode!=='camera')await leavePractice();
}
async function enableProgramTeaching(){
  if(recognizerKind==='custom')return;
  recognizerKind='custom';preferences.recognizerKind='custom';$('recognizer-kind').value='custom';customGeneration++;invalidateModel();savePreferences();
  preparing=true;try{await rebuildCustomModel();}finally{preparing=false;}
}
function renderLivePractice(){
  const program=livePracticeView.program?.current,editing=livePracticeView.program?.editing;
  const localModel=recognizerKind==='custom'&&sourceMode==='camera'?model:null,recognition=program?.model||editing?.model||localModel;
  const labels=recognition?.source==='camera'?recognition.labels:[];
  $('body-live-practice').hidden=(!program&&!editing&&recognizerKind!=='custom')||sourceMode!=='camera';
  livePracticeView.render(livePractice.state,{key:`${program?.version_id||recognition?.model_id}:${sourceMode}:${recognizerKind}`,labels,localModel,
    busy:saving||preparing||switching||videoStarting||videoFinalizing||videoProcessing||recorder.state==='recording'||!!testRun||!!playing||!!pendingReview||livePractice.starting,
    cameraRunning:camera.isRunning||camera.isStarting,canStart:!editing&&cameraReady()&&!!labels.length,countdown:recordingDelay?.timer.snapshot().kind==='live-practice',error:livePractice.error||''});
  livePracticeView.program?.reviewed(pendingReview,reviewComplete&&!reviewSaved&&!playing);
}
function requestLivePractice(options,resume=false){
  if(busy()||playing||pendingReview)throw Error('Finish the current recording or practice first.');
  const program=livePracticeView.program?.current,recognition=program?.model||(recognizerKind==='custom'?model:null);
  if(!cameraReady()||recognition?.source!=='camera')throw Error('Choose a ready routine and start the camera first.');
  const setup={kind:'body',model:clone(recognition),mode:program?'routine':options.mode,
    routine:program?program.steps:options.mode==='routine'?validateLiveRoutine(options.routine,recognition.labels):[],
    ...(program?{program:programReference(program),captureExamples:resume?options.captureExamples:livePracticeView.program.capture.checked}:{})};
  recordingDelay.timer.request({seconds:recordingDelay.seconds,kind:'live-practice',context:{sessionId:camera.sessionId,modelId:program?null:recognition.model_id,liveOptions:setup,resume}});showEditorStage();status('Practice starts after your saved countdown.');refreshButtons();
}
async function beginLivePractice(context){if(!liveReady()||testRun||pendingReview||playing||recorder.state==='recording')throw Error('Show one clear full-body track before practice starts.');await livePractice.start(context.liveOptions,{resume:context.resume});refreshButtons();}
function bodyValidationScope(){return recognizerKind==='custom'&&sourceMode==='camera'&&model?.source==='camera'&&model?.contract===CUSTOM_BODY_VERSION?validationScope('body',model):null;}
function renderBodyValidation(){const scope=bodyValidationScope(),state=validation.status(scope),working=saving||preparing||switching||videoStarting||videoFinalizing||videoProcessing;$('body-validation-session').hidden=recognizerKind!=='custom'||sourceMode!=='camera';if(state.active){$('custom-expected').disabled=true;if(!testRun&&!recordingDelay?.timer.active)$('custom-expected').value=state.next.expected===null?'negative':'positive:'+encodeURIComponent(state.next.expected);}validationView.render(state,scope,{busy:busy()||!!playing||!!pendingReview,canRecord:cameraReady()&&!!scope,canEnd:!working&&!pendingReview&&!playing,cameraRunning:camera.isRunning||camera.isStarting});}
function endBodyValidation(){if(saving||preparing||switching)return;const own=!!testRun?.validation&&testRun.validation.sessionId===validation.plan?.id;if(own)validation.noteIssue(testRun.validation,'The session ended before this take finished.');validation.end();if(recordingDelay?.timer.snapshot().context?.validation)recordingDelay.timer.cancel('Validation session ended. Nothing was recorded.');if(own)finishTest(true,'validation-session-ended');refreshButtons();status('Validation session ended. Teaching and completed results are preserved.');}
const videoCapture=new MotionVideoCapture();
const mediaView=new MotionView({canvas:$('review-overlay')});
const mediaPlayer=new MotionVideoReview({video:$('review-video'),onError:error=>{stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;fail(error);}});
const videoProcessor=new VideoMotionProcessor({onProgress:progress=>{text('video-process-status',progress.message||`${progress.state} · ${Math.round(progress.progress*100)}%`);$('video-process-progress').value=progress.progress||0;}});
const recorder = new MotionRecorder();
const ledger = new EvaluationLedger({storage:localAccountStorage(localStorage)});
const preview = new MotionEventPreview();
const suggestions = new RecordingSuggestions({maxPending:1});
const probe = new MotionPerformanceProbe();
const view = new MotionView({canvas:$('motion-overlay'),video:$('motion-video')});
const activeStore = () => sourceMode==='simulated'?practiceStore:cameraStore;
const activeVideoStore = () => sourceMode==='simulated'?practiceVideoStore:videoStore;
const rowStore = row => row.storage==='video'?activeVideoStore():activeStore();
const sampleForRow = async row => {const value=await rowStore(row).get(row.sample_id);return row.storage==='video'?value?.sample:value;};
const camera = new MotionCamera({video:$('motion-video'),onFrame:receiveCameraFrame,onInterruption:interrupted,
  onStatus:state=>{const previousState=cameraStatus.state;cameraStatus=state; if(['error','loading','ready','paused','stopped'].includes(state.state)&&state.state!==previousState){
    if(state.state==='error')status(state.message,'error');
    else if(state.state==='loading')status(state.message);
    else if(state.state==='ready'&&!testRun&&recorder.state!=='recording')status('Camera ready. Wait for one clear full-body track, then press Start recording. A countdown gives you time to get into position.');
  }refreshButtons();}});
camera.configure({keepCameraOnBlur:preferences.keepCamera,displayMirrored:preferences.mirror});
$('recognizer-kind').value=recognizerKind;
if(teaching.plan?.context.source===sourceMode){$('motion-label').value=teaching.plan.context.label;$('model-motion-label').value=teaching.plan.context.label;}
$('display-mirror').checked=preferences.mirror;$('show-video').checked=preferences.video;$('keep-camera').checked=preferences.keepCamera;$('test-device').value=preferences.device;

function liveReady() {
  return sourceMode==='camera' && camera.isRunning && camera.active && currentFrame?.source==='camera'
    && currentFrame.participant_count===1 && currentFrame.participant_ref && currentFrame.body
    && time()>=currentFrame.body.timestamp_ms && time()-currentFrame.body.timestamp_ms<=600 && bodyFeatures(currentFrame).valid && !document.hidden && document.hasFocus();
}
function cameraReady() {return sourceMode==='camera'&&camera.isRunning&&camera.active&&!document.hidden&&document.hasFocus();}
recordingDelay=mountRecordingCountdown({
  isCurrent:context=>cameraReady()&&camera.sessionId===context.sessionId&&(!context.modelId||model?.model_id===context.modelId)
    &&(!context.liveOptions?.program||programIsCurrent(context.liveOptions.program))&&validation.isCurrent(context.validation,bodyValidationScope()),
  readiness:()=>({ready:!!liveReady(),message:currentFrame?.participant_count>1?'Keep only one person in view. Nothing is recording yet.':'Show your full body, including hands and feet. Recording starts when tracking is clear.'}),
  onStart:request=>request.kind==='live-practice'?beginLivePractice(request.context):request.kind==='example'?beginRecording():beginTest(request.context.validation||null),
  onChange:()=>refreshButtons(),
  onCancel:message=>{if(livePractice.starting)livePractice.pause('Practice start canceled.');if(videoStarting||videoFinalizing){cancelVideoCapture('countdown-canceled');recorder.discard();}text('record-status',message);text('test-status',message);status(message);refreshButtons();},
  onError:fail,
});
function requestRecording(kind) {
  captureIssue=null;
  if(!cameraReady())throw new Error('Start the camera and keep this page active first.');
  if(busy()||recordingDelay.timer.active||playing||pendingReview)throw new Error('Finish or discard the current item first.');
  if(kind==='example'&&!$('motion-label').value.trim())throw new Error('Name your movement first.');
  if(kind==='attempt'&&(!model||model.source!=='camera'))throw new Error('Prepare camera examples before a fresh test.');
  const tag=kind==='attempt'&&recognizerKind==='custom'?validation.forCapture(bodyValidationScope()):null;
  if(tag){const step=validation.status(bodyValidationScope()).next;$('custom-expected').value=step.expected===null?'negative':'positive:'+encodeURIComponent(step.expected);}
  recordingDelay.timer.request({seconds:recordingDelay.seconds,kind,context:{sessionId:camera.sessionId,modelId:kind==='attempt'?model.model_id:null,validation:tag}});
  showEditorStage();status('Countdown started. Get into position; nothing is recording yet.');refreshButtons();
}
function unsavedReview() {return !!pendingReview&&(!reviewSaved||!!media?.analysis&&!analysisSaved);}
function busy() {return livePractice.active||recorder.state==='recording'||!!testRun||saving||preparing||switching||videoStarting||videoFinalizing||videoProcessing||!!recordingDelay?.timer.pending;}
function refreshButtons() {
  const live=liveReady(), occupied=busy(), replaying=playing?.kind==='replay'&&!playing.scrubbed&&!playing.paused;
  $('start-camera').disabled=camera.isRunning||camera.isStarting||sourceMode==='simulated'||occupied;
  $('stop-camera').disabled=!camera.isRunning&&!camera.isStarting;
  $('record-example').disabled=!cameraReady()||occupied||!!playing||!!pendingReview||!$('motion-label').value.trim();
  $('stop-recording').disabled=recorder.state!=='recording'&&!recordingDelay?.timer.active;
  $('discard-recording').disabled=saving||preparing||switching||videoProcessing||!pendingReview&&!videoStarting&&!videoFinalizing&&recorder.state!=='recording'&&recorder.state!=='invalid';
  text('discard-recording',reviewSaved?'Close review':'Discard');
  $('replay-example').disabled=!pendingReview||occupied||replaying||!!media?.blob&&!mediaReady;
  $('stop-replay').disabled=!replaying||playing?.starting;
  $('restart-review').disabled=!pendingReview||occupied||!!media?.blob&&!mediaReady;
  $('save-example').disabled=!pendingReview||!reviewComplete||reviewSaved||saving||occupied||replaying||!!media?.analysis&&!analysisReviewed&&!analysisSaved||livePracticeView.program?.revisions.isFreshSample(pendingReview);
  $('prepare-recognizer').disabled=!rows.length||occupied||!!playing||preparing;
  $('export-model').disabled=!model;
  $('start-test').disabled=!cameraReady()||!model||model.source!=='camera'||occupied||!!playing||!!pendingReview;
  $('stop-test').disabled=!testRun&&!recordingDelay?.timer.active;
  $('measure-performance').disabled=!live||probe.active||occupied||!!playing;
  $('export-performance').disabled=!probe.result;
  $('export-examples').disabled=!rows.length;
  $('export-evaluation').disabled=recognizerKind==='custom'?!customResults.rows.length:!ledger.runs.length;
  $('practice-jacks').disabled=recognizerKind==='custom'||sourceMode!=='simulated'||!model||occupied||!!playing;
  $('practice-negative').disabled=$('practice-jacks').disabled;
  $('load-practice').disabled=occupied||!!playing||unsavedReview();
  $('leave-practice').hidden=sourceMode!=='simulated';
  $('leave-practice').disabled=occupied||unsavedReview();
  $('import-example').disabled=occupied||!!playing||!!pendingReview;
  $('import-video-record').disabled=$('import-example').disabled;
  $('record-video').disabled=occupied||!!pendingReview;
  $('keep-recorded-video').disabled=occupied||reviewSaved||!media?.blob;
  $('process-video').disabled=!media?.blob||!mediaReady||occupied||!!playing;
  $('cancel-video-process').hidden=!videoProcessing;
  $('save-video-analysis').hidden=!reviewSaved||!media?.analysis;
  $('save-video-analysis').disabled=occupied||!analysisReviewed||analysisSaved||!!playing;
  $('export-video-record').disabled=!pendingReview||occupied||!media;
  $('use-skeleton-only').hidden=reviewSaved||!media?.blob;
  $('use-skeleton-only').disabled=occupied||!!playing;
  $('delete-saved-video').hidden=!reviewSaved||!media?.blob;
  $('delete-saved-video').disabled=occupied||!!playing;
  $('review-overlay-source').disabled=occupied||!!playing||!media?.analysis;
  $('discard-video-analysis').hidden=!media?.analysis||analysisSaved;
  $('discard-video-analysis').disabled=occupied||!!playing;
  $('replay-position').disabled=!pendingReview||occupied||!!media?.blob&&!mediaReady;
  $('previous-frame').disabled=$('next-frame').disabled=$('replay-position').disabled;
  for(const id of ['motion-label','expected-motion','expected-reps','test-duration'])$(id).disabled=occupied;
  $('accept-suggestion').disabled=occupied;
  const countdown=recordingDelay?.timer.snapshot(),pending=recordingDelay?.timer.active;
  if(countdown?.phase==='counting')text('record-status',`Recording starts in ${countdown.remaining} seconds. Get into position.`);
  else if(countdown?.phase==='waiting')text('record-status',countdown.message);
  const recording=recorder.state==='recording';
  $('active-controls').hidden=!recording&&!testRun&&!playing&&!videoStarting&&!videoFinalizing&&!videoProcessing;
  text('active-title',videoStarting?'Starting optional video':videoFinalizing?'Finishing recorded clip':videoProcessing?'Processing recorded frames':recording?videoSession?'Recording video + skeleton':'Recording skeleton':testRun?(testRun.kind==='custom'?'Fresh named movement':`Fresh attempt · ${testRun.count} reps`):playing?.kind==='simulation'?`Simulation · ${playing.run.count} reps`:'Recorded review');
  text('active-detail',recording?`${(recorder.durationMs/1000).toFixed(1)} / 15 seconds · not saved`:testRun?'Evaluation only · separate from training':'Local review · no live actions');
  text('active-stop',videoStarting||videoFinalizing||videoProcessing?'Cancel':'Stop');
  $('active-controls').hidden=!pending&&!recording&&!testRun&&(!playing||playing.paused||playing.scrubbed)&&!videoStarting&&!videoFinalizing&&!videoProcessing;
  if(pending){text('active-title',countdown.phase==='waiting'?'Waiting for tracking':`Recording in ${countdown.remaining}`);text('active-detail',countdown.message);text('active-stop','Cancel');}
  $('recognizer-kind').disabled=occupied||!!playing||!!pendingReview;
  $('custom-expected').disabled=occupied;$('custom-test-duration').disabled=occupied;
  $('custom-test-fields').hidden=recognizerKind!=='custom';
  $('body-reliability').hidden=recognizerKind!=='custom';
  setReliabilityBusy($('body-reliability'),occupied||!!playing||!!pendingReview);
  for(const id of ['expected-motion','expected-reps','test-duration'])$(id).closest('label').hidden=recognizerKind==='custom';
  text('repetition-title',recognizerKind==='custom'?'Recognized attempt · 0 or 1':'Accepted full reps');
  text('capture-movement-hint',recognizerKind==='custom'?'Teach a named body movement, such as a wave, reach or squat. Record one natural take with your whole body visible.':'Jumping-jack mode: begin standing closed, open fully, then return closed.');
  renderTeachingSession($('body-teaching-session'),bodyTeachingState(),{busy:occupied||!!playing||!!pendingReview});
  renderBodyValidation();renderLivePractice();
  if(livePractice.active){$('active-controls').hidden=false;text('active-title','Live practice');text('active-detail',livePracticeCue(livePractice.state)?.title||'Starting live recognition');text('active-stop','End practice');}
  syncEditorState();renderTrainingFeedback();
}

function renderTrainingFeedback() {
  const readiness=trainingReadiness({mode:'body',source:sourceMode,running:camera.isRunning,active:camera.active&&!document.hidden&&document.hasFocus(),frame:currentFrame,now:time()});
  const recording=recorder.state==='recording'||!!testRun;
  feedbackView.render('live',livePracticeCue(livePractice.state)||trainingLiveFeedback({readiness,countdown:recordingDelay?.timer.snapshot(),recording,
    snapshot:testRun?{frameCount:testRun.frameCount||0,durationMs:testRun.kind==='custom'?testRun.recorder.durationMs:time()-testRun.startedAt}:recorder.snapshot(),issue:captureIssue,reviewing:!!pendingReview}));
  feedbackView.render('review',pendingReview?reviewFeedback:null);
  $('retry-example').hidden=!pendingReview||reviewSaved||!reviewCanRetry;
  $('retry-example').disabled=busy();$('coach-replay').disabled=$('replay-example').disabled;
  $('retry-capture').hidden=!captureIssue||!!pendingReview;
  $('retry-capture').disabled=busy()||!!playing;
}
async function retryRecording() {
  if(busy())throw new Error('Finish the current operation before Retry.');
  if(pendingReview&&(!reviewCanRetry||reviewSaved))throw new Error('Open a new recording to keep the saved example unchanged.');
  const label=pendingReview?.label||$('motion-label').value, video=!!media?.blob||$('record-video').checked;
  discardReview();$('motion-label').value=label;$('model-motion-label').value=label;$('record-video').checked=video;captureIssue=null;
  labShell.select('capture');
  if(cameraReady())requestRecording('example');else status('Start the camera, then choose Start recording to try again.');
}

function renderTracking(now) {
  const frame=playing?playing.displayFrame:pendingReview?editorReviewFrame:currentFrame, source=playing?(playing.kind==='replay'?'replay':'simulated'):pendingReview?'replay':frame?.source|| (sourceMode==='simulated'?'simulated':camera.isRunning?'camera':'off');
  $('source-tag').dataset.source=source;text('source-tag',source==='camera'?'LIVE CAMERA':source==='replay'?(pendingReview?.source==='simulated'?'SIMULATED REPLAY':'RECORDED REPLAY'):source==='simulated'?'SIMULATED':'CAMERA OFF');
  text('view-mirror-label',preferences.mirror?'Mirrored display':'Unmirrored display');
  const paint=view.render(frame,{mirrored:preferences.mirror,videoVisible:preferences.video,now,source});
  if(source==='camera')probe.record(paint);
  $('stage-empty').hidden=!!paint.painted||source==='camera'&&$('motion-video').readyState>=2;
  if(now-lastUI<130)return;
  const diag=source==='camera'?camera.snapshot(now):null;
  const visible=paint.visibleLandmarks||0;
  text('body-channel',visible?`${visible} / 33 visible`:source==='camera'?humanReason(diag?.ownership):'Not tracking');
  text('body-detail',diag?.participantCount>1?'Multiple people · capture blocked':visible?(source==='replay'?'Recorded visibility':source==='simulated'?'Synthetic landmarks':'One temporary track'):'Keep full body in view');
  for(const side of ['left','right'])text(`${side}-channel`,source==='camera'?(diag?.handStates?.[side]==='tracked'?'Tracked':diag?.unknownHands?'Unassigned':'Not visible'):frame?.hands?.[side]&&paint.painted?'Recorded':'Not visible');
  text('ownership',diag?.ownership|| (source==='simulated'?'Simulated participant':source==='replay'?'Replay only':'No participant'));
  text('participant-ref',diag?.participantRef|| (source==='camera'?'—':frame?.participant_ref||'—'));
  text('tracker-version',diag?.tracker?`${diag.tracker.name} ${diag.tracker.version} · ${diag.mode||'loading'}`:'MediaPipe Pose Lite · 0.10.22-rc.20250304');
  if(probe.startedAt!==null) {
    const result=probe.report(now);text('pose-rate',result.average_pose_hz.toFixed(1));text('pose-latency',result.p95_frame_to_overlay_ms===null?'—':`${Math.round(result.p95_frame_to_overlay_ms)} ms`);
    text('performance-status',result.complete?`${result.status.toUpperCase()} · ${result.unique_pose_updates} unique pose updates in 60s · minimum ${result.minimum_one_second_pose_updates} in a one-second bin. ${result.interruptions.length?'Interrupted; repeat this check.':''}`:`Measuring actual camera poses · ${(result.elapsed_ms/1000).toFixed(0)} / 60 seconds`);
  }
  lastUI=now;refreshButtons();
}

function receiveCameraFrame(frame) {
  if(sourceMode!=='camera')return;
  currentFrame=frame;
  livePractice.observe(frame);
  if(recorder.state==='recording') {
    recorder.observe(frame);syncRecording();
  }
  if(testRun && testRun.source==='camera') {
    if(frame.session_id!==testRun.sessionId||frame.participant_ref!==testRun.participantRef){finishTest(true,'participant-or-session-changed');return;}
    if(testRun.kind==='custom'){
      testRun.recorder.observe(frame);testRun.frameCount=testRun.recorder.frames.length;
      if(testRun.recorder.state==='invalid')finishTest(true,testRun.recorder.reason);
      else if(testRun.recorder.state==='review')finishTest();
    }else{testRun.frameCount=(testRun.frameCount||0)+(bodyFeatures(frame).valid?1:0);updateTest(frame);}
  }
}

function interrupted(event) {
  const reason=event?.reason||'tracking-interrupted';
  if(livePractice.active)livePractice.pause(reason);
  if(!['tracking-gap','ambiguous-participants','participant-discontinuity'].includes(reason))recordingDelay?.timer.cancel(`Recording canceled: ${humanReason(reason)}. Nothing was recorded.`);
  if(videoStarting||videoFinalizing){cancelVideoCapture(reason);recorder.discard();text('record-status',`Discarded: ${humanReason(reason)}. No recording was saved.`);}
  if(recorder.state==='recording'){recorder.interrupt(reason);syncRecording();}
  if(testRun?.source==='camera')finishTest(true,reason);
  probe.interrupt(reason);currentFrame=null;
  if(!playing)view.clear();refreshButtons();
}

function syncRecording() {
  const snapshot=recorder.snapshot();text('record-clock',`${(snapshot.durationMs/1000).toFixed(1)} / 15s`);
  $('record-progress').style.width=`${Math.min(100,snapshot.durationMs/150)}%`;
  if(snapshot.state==='recording') {
    text('record-status',`Recording skeleton · ${snapshot.frameCount} frames · Stop after a complete movement.`);text('stage-phase','Recording example');
  } else if(snapshot.state==='review'&&!pendingReview&&!videoFinalizing) {
    if(videoSession){finalizeVideoRecording().catch(fail);}
    else {showReview(recorder.packet(),false,null,{retry:true});
      status('Recording stopped. Replay the skeleton, then choose Save or Discard.','success');}
  } else if(snapshot.state==='invalid') {
    captureIssue=snapshot.reason;reviewFeedback=null;reviewCanRetry=false;cancelVideoCapture(snapshot.reason);
    pendingReview=null;reviewComplete=false;$('review-box').hidden=true;
    text('record-status',`Discarded: ${humanReason(snapshot.reason)}. No example was saved.`);text('stage-phase','Recording interrupted');
    status(`Recording discarded: ${humanReason(snapshot.reason)}. Begin a fresh example when tracking is clear.`,'warning');
  }
  refreshButtons();
}

async function beginRecording() {
  if(!liveReady())throw new Error('Show one clear full-body track before recording starts.');
  if(pendingReview||busy()||playing)throw new Error('Finish reviewing or discard the current item first.');
  if(recorder.state==='invalid')recorder.discard();
  const frame=currentFrame,sampleId=crypto.randomUUID(),generation=++videoGeneration;
  if($('record-video').checked){
    videoStarting=true;refreshButtons();text('record-status','Starting optional video on the existing camera. No audio is recorded.');
    try{
      const stream=camera.handTracker?.stream||$('motion-video').srcObject;
      const result=await videoCapture.start({stream,consent:true,sampleId,source:'camera',width:$('motion-video').videoWidth,height:$('motion-video').videoHeight});
      if(generation!==videoGeneration||!liveReady()||!$('record-video').checked||currentFrame.session_id!==frame.session_id||currentFrame.participant_ref!==frame.participant_ref)throw new Error('Recording start was interrupted. Begin a fresh example.');
      videoSession={generation,sampleId,captureStartMs:result.captureStartMs,capturedAt:new Date().toISOString()};
      videoCapture.completion.then(()=>{if(videoSession?.generation===generation&&recorder.state==='recording'){try{recorder.finish();}catch(error){fail(error);}syncRecording();}},error=>{if(videoSession?.generation===generation){recorder.interrupt('video-capture-failed');syncRecording();fail(error);}});
    }catch(error){if(generation===videoGeneration){cancelVideoCapture('start-failed');}throw error;}
    finally{if(generation===videoGeneration)videoStarting=false;refreshButtons();}
  }
  try{
    recorder.begin({label:$('motion-label').value.trim(),consent:true,source:'camera',sampleId,sessionId:frame.session_id,
      participantRef:frame.participant_ref,imageAspect:frame.image_aspect,displayMirrored:preferences.mirror,extractor:frame.extractor,now:time()});
  }catch(error){cancelVideoCapture('skeleton-start-failed');throw error;}
  livePracticeView.program?.revisions.recordingStarted(sampleId);
  reviewComplete=false;reviewSaved=false;showEditorStage();syncRecording();status(`Recording a new ${videoSession?'video and skeleton':'skeleton'} example. ${recognizerKind==='custom'?'Perform the named movement naturally, then Stop.':'Start closed, complete your movement, and return closed.'}`);
}

function cancelVideoCapture(reason='discarded') {
  videoGeneration++;videoSession=null;videoStarting=false;videoFinalizing=false;videoCapture.cancel(reason);
}
async function finalizeVideoRecording() {
  const session=videoSession;if(!session||videoFinalizing)return;
  videoFinalizing=true;refreshButtons();const sample=recorder.packet(),firstCaptureAt=recorder.firstCaptureAt;
  text('record-status','Finishing the recorded clip. Nothing is saved yet.');
  try{
    const result=await videoCapture.stop();const sha256=await sha256Blob(result.blob);
    if(videoSession!==session||session.generation!==videoGeneration)return;
    const clip=validateVideoAttachment({contract:'pinch.motion.video-attachment.v1',clip_id:crypto.randomUUID(),sample_id:sample.sample_id,
      source:sample.source,mime_type:result.mimeType,bytes:result.blob.size,sha256,duration_ms:result.durationMs,width:result.width,height:result.height,
      has_audio:false,consent:true,sample_offset_ms:firstCaptureAt-result.captureStartMs,sync_method:'recorder-start-clock',captured_at:session.capturedAt});
    createVideoRecord({sample,clip});videoSession=null;videoFinalizing=false;$('record-video').checked=false;
    showReview(sample,false,{clip,blob:result.blob,analysis:null},{retry:true});videoCapture.cancel('transferred-to-review');status('Clip ready for review. Choose separately whether to keep its video when you save.','success');
  }catch(error){if(videoSession===session){cancelVideoCapture('clip-finalization-failed');recorder.discard();text('record-status','The clip could not finish. No example was saved.');}throw error;}
  finally{if(session.generation===videoGeneration)videoFinalizing=false;refreshButtons();}
}
function showReview(sample,saved,evidence=null,{retry=false}={}) {
  reviewFeedback=inspectTrainingRecording(sample,{requireCompleteCycle:recognizerKind!=='custom'});reviewCanRetry=retry;captureIssue=null;
  const generation=++reviewGeneration;mediaPlayer.unload();mediaView.clear();media=evidence;mediaReady=false;analysisReviewed=false;analysisSaved=!!evidence?.analysis&&saved;
  pendingReview=sample;reviewSaved=saved;reviewComplete=saved;$('review-box').hidden=false;
  editorReviewFrame=replayFrame(sample,0);editorReviewPosition=0;editorTimeline.setSample(sample,{hasVideo:!!evidence?.blob,mirrored:preferences.mirror});
  labShell.select('examples');
  text('review-duration',`${(sample.frames.at(-1).t_ms/1000).toFixed(2)}s · ${sample.frames.length} frames`);
  text('review-status',saved?'This example is already saved. Replay or export it below.':'Not saved. Replay from beginning to end, then choose Save.');
  $('replay-position').value='0';$('keep-recorded-video').checked=false;
  $('video-review-panel').hidden=!evidence;$('review-media').hidden=!evidence?.blob;
  $('keep-video-choice').hidden=!evidence?.blob||saved;
  $('review-overlay-source').value='original';$('processed-overlay-option').disabled=!evidence?.analysis;
  text('replay-example','Play');
  text('video-process-status',evidence?.analysis?'Saved processed analysis available. Original training landmarks are unchanged.':'Reprocess recorded frames locally to inspect tracking quality.');
  updateVideoQuality();
  if(evidence?.blob){$('review-video').style.visibility='hidden';text('video-time','Preparing recorded frames · review not started');
    mediaPlayer.load(evidence.blob,evidence.clip).then(()=>{if(generation!==reviewGeneration)return;mediaReady=true;$('review-video').style.visibility='visible';refreshButtons();}).catch(error=>{if(generation===reviewGeneration){mediaReady=false;fail(error);}});}
  refreshButtons();
}

function replayFrame(sample,index,source='replay') {
  const frame=sample.frames[index];
  return {schema:'pinch.motion.capture-frame.v1',source,session_id:`${source}-${sample.sample_id}`,participant_ref:`${source}-${sample.sample_id}`,
    participant_count:1,timestamp_ms:frame.t_ms,image_aspect:sample.image_aspect,display_mirrored:sample.display_mirrored,extractor:sample.extractor,
    body:frame.body?{timestamp_ms:frame.body.t_ms,landmarks:frame.body.landmarks}:null,
    hands:Object.fromEntries(['left','right'].map(side=>{const hand=frame.hands[side];return [side,hand?{timestamp_ms:hand.t_ms,landmarks:hand.landmarks,confidence:hand.confidence}:null];}))};
}
function reviewFrames() {return media?.analysis&&$('review-overlay-source').value==='processed'?media.analysis.frames:pendingReview?.frames||[];}
function reviewDuration() {return media?.analysis&&$('review-overlay-source').value==='processed'?media.analysis.media_duration_ms:pendingReview?.frames.at(-1)?.t_ms||0;}
function reviewOffset() {return media?.analysis&&$('review-overlay-source').value==='processed'?0:media?.clip?.sample_offset_ms||0;}

async function startReplay() {
  if(!pendingReview||busy())return;
  if(playing?.kind==='replay'&&playing.paused&&!playing.scrubbed)return resumeReview();
  if(media?.blob&&!mediaReady){status('The recorded clip is still opening. Replay will be available when it is ready.');return;}
  stopPlayback();showEditorStage();editorReviewPosition=0;const sample=clone(pendingReview);
  const player={kind:'replay',sample,index:0,elapsed:0,lastTick:time(),displayFrame:replayFrame(sample,0),complete:false,media:!!media?.blob,starting:!!media?.blob,analysis:!!media?.analysis&&$('review-overlay-source').value==='processed',duration:reviewDuration()};playing=player;
  text('stage-phase','Recorded replay · no live recognition');text('review-status',media?.blob?'Reviewing video and skeleton on the clip’s original media clock.':'Reviewing skeleton only. Playback does not affect training, counts or live events.');
  text('event-source','REPLAY · NO ACTION');text('event-preview','Recorded replay is visual review only. It creates no live-source recognition events or external actions.');
  refreshButtons();
  if(player.media){try{await mediaPlayer.play({startMs:reviewOffset(),endMs:reviewOffset()+player.duration,rate:Number($('replay-speed').value)});
    if(playing!==player){mediaPlayer.stop();return;}player.starting=false;
  }catch(error){if(playing===player){stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;fail(error);}}}
}

function pauseReview() {
  const player=playing;if(!player||player.kind!=='replay'||player.paused||player.scrubbed||player.starting)return;
  tickPlayback(time());if(playing!==player)return;
  player.paused=true;mediaPlayer.stop();editorReviewFrame=player.displayFrame;editorReviewPosition=Math.min(player.duration,player.elapsed);
  text('review-status','Review paused. Resume to continue from this frame.');refreshButtons();
}
async function resumeReview() {
  const player=playing;if(!player||!player.paused||player.scrubbed||busy())return;
  showEditorStage();player.paused=false;player.lastTick=time();
  if(player.media){player.starting=true;try{await mediaPlayer.play({startMs:reviewOffset()+player.elapsed,endMs:reviewOffset()+player.duration,rate:Number($('replay-speed').value)});
    if(playing!==player){mediaPlayer.stop();return;}player.starting=false;
  }catch(error){if(playing===player){stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;fail(error);}}}
  text('review-status','Continuing the original recording. Review the remaining frames before Save.');refreshButtons();
}
async function restartReview(){if(!pendingReview||busy())return;stopPlayback();reviewComplete=reviewSaved;analysisReviewed=analysisSaved;return startReplay();}

function stopPlayback() {mediaPlayer.stop();if(playing){if(playing.kind==='replay')currentFrame=sourceMode==='camera'?camera.frame:null;playing=null;text('stage-phase','No capture in progress');}refreshButtons();}
function discardReview() {
  reviewFeedback=null;reviewCanRetry=false;captureIssue=null;
  recordingDelay?.timer.cancel();
  if(saving)return;
  cancelVideoCapture('discarded');cancelVideoProcessing('discarded');reviewGeneration++;stopPlayback();mediaPlayer.unload();mediaView.clear();media=null;mediaReady=false;analysisReviewed=analysisSaved=false;
  recorder.discard();pendingReview=null;reviewSaved=reviewComplete=false;$('review-box').hidden=true;editorReviewFrame=null;editorReviewPosition=0;editorTimeline.setSample(null);$('review-media').hidden=true;
  $('record-video').checked=false;text('record-status','Discarded. No new example was saved.');text('record-clock','0.0 / 15s');$('record-progress').style.width='0';refreshButtons();
  nextImportedReview();
}
function nextImportedReview() {if(!pendingReview&&importQueue.length){showReview(importQueue.shift(),false);text('review-status',`Imported example awaiting full replay and Save. ${importQueue.length} more in this restore queue.`);}}
function invalidateModel(message='Examples changed. Prepare a new recognizer before evaluating again.') {
  if(livePractice.active||livePractice.resumable)livePractice.end('Teaching changed. Start a fresh practice session.');
  if(testRun)finishTest(true,'training-set-changed');model=null;ledger.current=null;unknownAttempts=0;
  text('model-status',message);text('model-preview','No active frozen recognizer. Previous evaluation results remain available in the export.');updateLedger();refreshButtons();
}
async function refreshExamples() {
  const generation=++examplesRefresh,source=sourceMode,store=activeStore(),mediaStore=activeVideoStore();
  const [plain,withVideo]=await Promise.all([store.list(),mediaStore.list()]);
  if(generation!==examplesRefresh||source!==sourceMode)return;
  const duplicate=plain.find(row=>withVideo.some(video=>video.sample_id===row.sample_id));
  if(duplicate)throw new Error('The same sample ID exists in two stores. Export and remove one copy before preparing a recognizer.');
  rows=[...plain.map(row=>({...row,storage:'skeleton'})),...withVideo.map(row=>({...row,storage:'video'}))];
  const host=$('example-list');host.replaceChildren();text('example-count',rows.length);
  if(!rows.length){const empty=document.createElement('p');empty.className='empty-list';empty.textContent=sourceMode==='simulated'?'No practice examples. Load the synthetic set below.':'Your saved camera examples will appear here.';host.append(empty);}
  for(const row of rows) {
    const item=document.createElement('article');item.className='example-row';item.dataset.sampleId=row.sample_id;
    const title=document.createElement('div');title.className='example-title';const label=document.createElement('input');label.value=row.label;label.maxLength=80;label.setAttribute('aria-label',`Motion name for ${row.label}`);
    const rename=document.createElement('button');rename.className='small';rename.textContent='Relabel';rename.addEventListener('click',guard(async()=>{
      if(busy())throw new Error('Finish the current capture before editing examples.');
      if(unsavedReview())throw new Error('Save or discard the current review before relabeling examples.');
      saving=true;refreshButtons();try{await rowStore(row).relabel(row.sample_id,label.value.trim());if(pendingReview?.sample_id===row.sample_id){saving=false;discardReview();saving=true;}invalidateModel();await refreshExamples();status('Example relabeled. Its skeleton and capture metadata are unchanged.','success');}finally{saving=false;refreshButtons();}
    }));title.append(label,rename);
    const meta=document.createElement('p');meta.className='example-meta';meta.textContent=`${(row.duration_ms/1000).toFixed(2)}s · ${row.frame_count} frames · ${row.source==='simulated'?'Simulated practice':'Camera example'}${row.has_video?' · Video retained':''}${row.has_analysis?' · Processed review':''}`;
    const buttons=document.createElement('div');buttons.className='example-actions';
    const button=(name,callback,danger=false)=>{const b=document.createElement('button');b.className=`small${danger?' danger':''}`;b.textContent=name;b.addEventListener('click',guard(callback));buttons.append(b);};
    button('Review',async()=>{if(busy()||unsavedReview())throw new Error('Save or discard the current recording before opening another.');stopPlayback();preparing=true;refreshButtons();let value;try{value=await rowStore(row).get(row.sample_id);if(!value)throw new Error('This example was removed in another page.');showReview(row.storage==='video'?value.sample:value,true,row.storage==='video'?value:null);}finally{preparing=false;refreshButtons();}if(!value.blob)await startReplay();});
    button('Export',async()=>{if(row.storage==='video')download(`pinch-video-${row.sample_id}.json`,await exportVideoBundle(await rowStore(row).get(row.sample_id)));else download(`pinch-motion-${row.sample_id}.json`,exportMotionSample(await sampleForRow(row)));});
    button('Delete',async()=>{if(busy())throw new Error('Finish the current capture before deleting examples.');if(unsavedReview())throw new Error('Save or discard the current review before deleting examples.');saving=true;refreshButtons();try{await rowStore(row).delete(row.sample_id);if(pendingReview?.sample_id===row.sample_id){saving=false;discardReview();saving=true;}invalidateModel();await refreshExamples();status('Example and any retained clip deleted from this browser.','success');}finally{saving=false;refreshButtons();}},true);
    item.append(title,meta,buttons);host.append(item);
  }
  if(recognizerKind==='custom')await rebuildCustomModel();
  text('storage-status',sourceMode==='simulated'?'Separate practice database. These are never camera training examples.':'Saved privately in this browser profile. Export a backup before clearing site data.');refreshButtons();
}

async function saveReviewedExample() {
  if(!pendingReview||!reviewComplete||reviewSaved||saving) return;
  if (livePracticeView.program?.revisions.isFreshSample(pendingReview)) throw Error('Use Compare this take to finish the fresh test.');
  saving=true;refreshButtons();
  try {const sample=clone(pendingReview);
    const existingPlain=await activeStore().get(sample.sample_id),existingVideo=await activeVideoStore().get(sample.sample_id);
    if(media&&existingPlain||!media&&existingVideo)throw new Error('This sample ID is already saved in another format. Open the existing example instead.');
    if(media?.analysis&&!analysisReviewed&&!analysisSaved)throw new Error('Replay the processed overlay before saving its analysis, or switch back and discard the processed analysis.');
    const receipt=media?await activeVideoStore().save({sample,...media},{reviewed:true,keepVideo:!!media.blob&&$('keep-recorded-video').checked}):await activeStore().save(sample,{reviewed:true});
    reviewSaved=true;invalidateModel();text('review-status',receipt.duplicate?'This sample was already saved. No duplicate was created.':'Saved. This skeleton example is now available after reopening this browser.');
    recorder.discard();pendingReview=null;reviewGeneration++;mediaPlayer.unload();mediaView.clear();media=null;mediaReady=false;$('review-box').hidden=true;editorReviewFrame=null;editorReviewPosition=0;editorTimeline.setSample(null);$('review-media').hidden=true;await refreshExamples();nextImportedReview();
    const plan=bodyTeachingState();
    if(plan.active&&!pendingReview){labShell.select(plan.complete&&model?'test':'capture');status(plan.complete&&model?'Teaching examples ready. Test fresh named movements and other movements.':`Example ${Math.min(plan.count,plan.target)} of ${plan.target} saved. Follow the next prompt in Capture.`,'success');}
    else status(importQueue.length||pendingReview?'Example saved. Review the next imported example before saving it.':'Reviewed example saved. You can record another or prepare the recognizer.','success');
  } finally {saving=false;refreshButtons();}
}

function bodyTeachingContext(){return {kind:'body',source:sourceMode,label:$('motion-label').value.trim()};}
function bodyTeachingState(){const value=teaching.status(recognizerKind==='custom'?bodyTeachingContext():null,customGuideEntries);if(value.complete&&!model){value.title=preparing||saving?'Preparing recognition':'Examples saved; recognition needs attention';value.hint=preparing||saving?'Your examples are saved. Recognition is preparing before you test.':'Your examples are saved. Open Train to resolve the recognition preparation issue before testing.';}return value;}
async function readCustomExamples(){
  const source=sourceMode,plain=activeStore(),video=activeVideoStore();
  const [a,b]=await Promise.all([plain.list(),video.list()]);
  if(a.some(row=>b.some(other=>other.sample_id===row.sample_id)))throw new Error('One sample ID exists in both stores. Keep one copy before preparing.');
  const samples=await Promise.all([...a.map(row=>plain.get(row.sample_id)),...b.map(async row=>(await video.get(row.sample_id))?.sample)]);
  if(source!==sourceMode)throw new Error('Training source changed.');return samples;
}
async function rebuildCustomModel({required=false}={}){
  const generation=++customGeneration,source=sourceMode,previousModelId=model?.model_id;
  try{
    const samples=await readCustomExamples();
    if(generation!==customGeneration||source!==sourceMode||recognizerKind!=='custom')return;
    customGuideEntries=samples.map(sample=>({kind:'body',source:sample.source,label:sample.label,evidence:customBodyEvidence(sample,{timing:false}),reviewed:true}));
    model=samples.length?prepareCustomBodyRecognizer(samples):null;
    const selected=$('custom-expected').value;
    $('custom-expected').replaceChildren(new Option('Other movement · negative check','negative'));
    for(const label of model?.labels||[])$('custom-expected').append(new Option(label,'positive:'+encodeURIComponent(label)));
    const preferred='positive:'+encodeURIComponent($('motion-label').value.trim());
    if(previousModelId!==model?.model_id&&model?.labels.length)$('custom-expected').value=[...$('custom-expected').options].some(o=>o.value===preferred)?preferred:$('custom-expected').options[1].value;
    else if([...$('custom-expected').options].some(o=>o.value===selected))$('custom-expected').value=selected;
    else if([...$('custom-expected').options].some(o=>o.value===preferred))$('custom-expected').value=preferred;
    else if(model?.labels.length)$('custom-expected').selectedIndex=1;
    text('model-status',model?`Custom movements ready: ${model.labels.length} movement(s), ${model.training.length} distinct examples. Saving, relabeling or deleting an example refreshes this frozen model.`:'Save a reviewed body example to teach your first named movement.');
    text('model-preview',model?JSON.stringify({contract:model.contract,model_id:model.model_id,labels:model.labels,threshold:model.settings.threshold,margin:model.settings.margin,training:model.training.map(row=>({sample_id:row.sample_id,label:row.label,fingerprint:row.fingerprint}))},null,2):'No custom recognizer prepared.');
    updateLedger();if(required&&!model)throw new Error('Save at least one reviewed custom body example first.');
  }catch(error){if(generation===customGeneration&&source===sourceMode&&recognizerKind==='custom'){model=null;text('model-status',`Your saved examples are safe. Custom recognition could not prepare: ${error.message}`);updateLedger();}if(required)throw error;}
}
$('recognizer-kind').addEventListener('change',guard(async()=>{
  if(busy()||playing||pendingReview)throw new Error('Finish the current capture or review first.');
  recognizerKind=$('recognizer-kind').value;preferences.recognizerKind=recognizerKind;customGeneration++;invalidateModel();savePreferences();
  if(recognizerKind==='custom'){preparing=true;try{await rebuildCustomModel();}finally{preparing=false;}}
  refreshButtons();
}));
$('body-teaching-start').addEventListener('click',guard(async()=>{
  if(busy()||playing||pendingReview)throw new Error('Finish the current capture or review first.');
  teaching.start(bodyTeachingContext(),$('body-teaching-goal').value);
  recognizerKind='custom';preferences.recognizerKind='custom';$('recognizer-kind').value='custom';savePreferences();
  preparing=true;try{await rebuildCustomModel();}finally{preparing=false;}
  status('Guided session started. Record, replay and Save each natural example.');refreshButtons();
}));
$('body-teaching-stop').addEventListener('click',guard(()=>{if(busy())return;teaching.end();status('Teaching session ended. Saved examples and recognition remain available.');refreshButtons();}));
function beginCustomTest(tag=null){
  if(tag&&!validation.isCurrent(tag,bodyValidationScope()))throw Error('The guided session changed before recording started.');
  if(!liveReady()||!model||model.contract!==CUSTOM_BODY_VERSION||model.source!=='camera')throw new Error('Show one clear full-body track and prepare camera examples first.');
  if(busy()||playing||pendingReview)throw new Error('Finish the current operation first.');
  const duration=Number($('custom-test-duration').value);if(!Number.isInteger(duration)||duration<2||duration>15)throw new Error('Choose a custom test time from 2 to 15 seconds.');
  const value=$('custom-expected').value;if(value!=='negative'&&!value.startsWith('positive:'))throw new Error('Choose the intended movement before testing.');const expectedLabel=value.startsWith('positive:')?decodeURIComponent(value.slice(9)):null;
  if(expectedLabel!==null&&!model.labels.includes(expectedLabel))throw new Error('Choose a movement from this frozen model.');
  const frame=currentFrame,attemptRecorder=new MotionRecorder({clock:time});
  attemptRecorder.begin({label:expectedLabel||'Other movement test',consent:true,source:'camera',sessionId:frame.session_id,participantRef:frame.participant_ref,imageAspect:frame.image_aspect,displayMirrored:frame.display_mirrored,extractor:frame.extractor,now:time()});
  testRun={kind:'custom',id:attemptRecorder.snapshot().sampleId,source:'camera',model:clone(model),recorder:attemptRecorder,expectedLabel,sessionId:frame.session_id,participantRef:frame.participant_ref,startedAt:time(),limitMs:duration*1000,count:0,frameCount:0,validation:tag};
  resetResult();text('motion-phase','Named movement');text('stage-phase','Custom movement test · no actions');text('test-status','Perform one fresh take, then Finish. This test never becomes a teaching example.');showEditorStage();refreshButtons();
}
async function finishCustomTest(run,interrupted,reason){
  preparing=true;text('test-status','Comparing this fresh take with your frozen examples…');status('Scoring the fresh named movement…');refreshButtons();let result=null,packet=null,trainingChanged=false;
  try{
    if(run.validation&&!validation.isCurrent(run.validation,bodyValidationScope())){interrupted=true;reason='The guided session or teaching context changed.';}
    if(!interrupted){
      try{packet=run.recorder.finish(time());if(run.validation){const quality=inspectTrainingRecording(packet);if(quality.status!=='clear')throw Error(quality.detail);}let current;try{current=prepareCustomBodyRecognizer(await readCustomExamples());}catch(error){trainingChanged=true;throw error;}if(current.model_id!==run.model.model_id){trainingChanged=true;throw new Error('Teaching examples changed during this test.');}result=classifyCustomBodyAttempt(run.model,packet);}
      catch(error){interrupted=true;reason=error.message;}
    }
    const saved=customResults.record({attemptId:run.id,modelId:run.model.model_id,source:run.source,expectedKind:run.expectedLabel===null?'negative':'positive',expectedLabel:run.expectedLabel,recognizedLabel:interrupted?null:result.label,nearestLabel:result?.predictedLabel||null,similarity:result?.similarity||0,interrupted,reason:String(interrupted?reason||'interrupted':result?.reason||'finished').slice(0,300),durationMs:Math.min(15000,Math.max(0,time()-run.startedAt)),...(!interrupted&&packet?{reliability:reliabilityEvidence('body',run.model,packet)}:{}),...(run.validation?{validation:run.validation}:{})});
    if(run.validation)validation.accept(saved,{history:customResults.rows});
    text('prediction',interrupted?'Attempt interrupted':result.label||'Unknown movement');text('score-value',result?result.similarity.toFixed(3):'—');$('score-fill').style.width=`${(result?.similarity||0)*100}%`;
    text('repetition-count',result?.accepted&&!interrupted?1:0);text('motion-phase','Named movement');setRecognitionState(interrupted?'rejected':result.accepted?'recognized':'unknown');
    const outcome=interrupted?`Test excluded: ${reason}`:run.expectedLabel===null?(result.accepted?'Unwanted match in an other-movement test.':'Other movement stayed separate.'):(result.label===run.expectedLabel?'Correct named movement matched.':`Missed the intended movement${result.label?'; recognized '+result.label:''}.`);
    text('recognition-reason',outcome+(result?.reason==='ambiguous'?' Two learned movements are too similar.':result?.reason==='below-threshold'?' Similarity was below the frozen threshold.':'')+' Similarity is not a calibrated probability. No action was triggered.');text('test-status',outcome);status(outcome,!interrupted&&(run.expectedLabel===null?!result.accepted:result.label===run.expectedLabel)?'success':'warning');
    updateLedger();
    if(customResults.summary(run.model).suggestion)text('recognition-reason',outcome+' '+customResults.summary(run.model).suggestion);
    if(trainingChanged){invalidateModel('Examples changed. Refreshing custom recognition for a new test.');await refreshExamples();}
  }finally{run.recorder.discard();packet=null;preparing=false;refreshButtons();}
}
function renderCustomResults(){
  validation.reconcile(customResults.rows);
  renderBodyReliability();
  const summary=customResults.summary(model);text('positive-result',`${summary.positiveHits} / ${summary.positiveAttempts}`);text('negative-result',`${summary.falsePositives} / ${summary.negativeAttempts}`);text('invalid-result',summary.interrupted);text('missed-result',summary.missed);text('confused-result',summary.confused);
  text('evaluation-target',`Custom recognition results use this frozen model and source only. Test unseen positive and other-movement takes. ${customResults.error?'Result storage is unavailable; Export preserves the current visit results.':''}`);
  const host=$('evaluation-history');host.replaceChildren();for(const result of [...summary.rows].reverse()){const li=document.createElement('li');li.textContent=`${result.interrupted?'Interrupted · excluded':result.expectedKind==='negative'?(result.recognizedLabel?'Unwanted match':'Other movement separated'):result.recognizedLabel===result.expectedLabel?'Correct match':'Missed match'} · ${result.expectedLabel||'Other movement'} · ${result.recognizedLabel||'Unknown'} · ${result.source}`;host.append(li);}
}
function renderBodyReliability(){
  const current=model?.contract===CUSTOM_BODY_VERSION?model:null;
  const report=buildReliabilityReport({kind:'body',model:current,rows:customResults.rows});
  renderReliabilityReport($('body-reliability'),report,current?teachingConflicts('body',current):null,{
    busy:busy()||!!playing||!!pendingReview,
    onReview:id=>guard(async()=>{
      if(busy()||playing||pendingReview)throw new Error('Finish or discard the current capture or review first.');
      const row=rows.find(row=>row.sample_id===id);if(!row)throw new Error('That example is no longer available. Refresh the saved examples.');
      preparing=true;refreshButtons();try{const value=await rowStore(row).get(id);if(!value)throw new Error('This example was removed in another page.');showReview(row.storage==='video'?value.sample:value,true,row.storage==='video'?value:null);}
      finally{preparing=false;refreshButtons();}if(!media?.blob)await startReplay();
    })(),
    onTeach:label=>guard(()=>{
      if(busy()||playing||pendingReview)throw new Error('Finish or discard the current capture or review first.');
      $('motion-label').value=label;labShell.select('capture');status('Record a clearer distinction, replay it, then Save. Your existing examples are preserved.');
    })(),
    onExport:report=>download('pinch-body-reliability.json',JSON.stringify(report,null,2))
  });
}

async function prepareModel() {
  if(recognizerKind==='custom'){if(busy()||playing)throw new Error('Finish the current operation first.');preparing=true;refreshButtons();try{await rebuildCustomModel({required:true});}finally{preparing=false;refreshButtons();}return;}
  if(busy()||playing)throw new Error('Finish the current operation first.');preparing=true;refreshButtons();
  try {const label=$('motion-label').value.trim(), selected=rows.filter(row=>row.label===label);
    if(!selected.length)throw new Error(`No saved examples are named “${label}”. Choose the motion name used by your examples.`);
    const samples=await Promise.all(selected.map(sampleForRow));
    model=prepareRecognizer(samples,{kind:'jumping-jacks',allowSimulated:sourceMode==='simulated'});
    ledger.begin(model,{source:model.source,device:preferences.device,browser:navigator.userAgent});
    text('model-status',`${samples.length} distinct ${model.source==='camera'?'camera':'practice'} examples frozen. ${samples.length<5?'Five examples are recommended. ':''}Threshold ${model.settings.threshold.toFixed(2)}. New tests use this model only.`);
    text('model-preview',JSON.stringify({version:model.version,algorithm:model.algorithm,model_id:model.model_id,source:model.source,score_kind:model.score_kind,calibrated_probability:false,settings:model.settings,training:model.training},null,2));
    text('prediction','Ready for a fresh attempt');text('recognition-reason','Begin closed, move fully open, then return closed. Each accepted complete cycle adds one repetition.');
    unknownAttempts=0;updateLedger();status(model.source==='camera'?'Recognizer frozen. Test unseen camera attempts without changing the examples or thresholds.':'Practice recognizer ready. Simulation results do not count toward camera acceptance.','success');
  }finally{preparing=false;refreshButtons();}
}

function beginTest(tag=null) {
  if(recognizerKind==='custom')return beginCustomTest(tag);
  if(!liveReady()||!model||model.source!=='camera')throw new Error('A clear live body track and a prepared camera recognizer are required.');
  if(busy()||playing)throw new Error('Finish the current recording or replay first.');
  const expected=$('expected-motion').value, expectedReps=Number($('expected-reps').value);
  if(!Number.isInteger(expectedReps)||expectedReps<0||expectedReps>100)throw new Error('Expected repetitions must be a whole number from 0 to 100.');
  testRun={id:crypto.randomUUID(),source:'camera',session:new PersonalMotionSession(model),model,sessionId:currentFrame.session_id,participantRef:currentFrame.participant_ref,
    expected,expectedReps,startedAt:time(),lastGoodAt:time(),limitMs:Number($('test-duration').value)*1000,count:0,score:0,prediction:null,seenCycles:0};
  resetResult();text('stage-phase','Evaluating unseen camera motion');text('test-status',`Testing ${expected==='positive'?'complete jumping jacks':expected}. This attempt will not become a training example.`);
  showEditorStage();status('Fresh evaluation started. Finish the attempt or let its time limit stop it.');refreshButtons();
}

function resetResult() {text('repetition-count','0');text('attempt-time','0.0s');text('motion-phase','Closed');text('prediction','Waiting for a full cycle');text('score-value','—');$('score-fill').style.width='0';setRecognitionState('unknown');}
function setRecognitionState(state) {text('recognition-state',state.toUpperCase());$('recognition-state').dataset.state=state;}
function updateTest(frame,run=testRun) {
  if(!run)return;
  const result=run.session.update(frame);run.count=result.count;
  text('repetition-count',result.count);text('motion-phase',({ 'waiting-closed':'Closed',ready:'Ready',opening:'Opening',open:'Open',closing:'Closing' })[result.phase]||humanReason(result.phase));
  if(!result.tracking) {text('recognition-reason',`Tracking: ${humanReason(result.reason)}. An unfinished cycle will not count.`);if(run===testRun&&time()-run.lastGoodAt>600)finishTest(true,'required-body-tracking-gap');return;}
  run.lastGoodAt=time();
  if(result.cycleResult) {
    const recognition=result.cycleResult;run.seenCycles++;run.score=Math.max(run.score,recognition.score||0);
    if(recognition.accepted)run.prediction=recognition.predictedMotion;
    text('prediction',recognition.predictedMotion||'Unknown movement');text('score-value',(recognition.score||0).toFixed(3));$('score-fill').style.width=`${(recognition.score||0)*100}%`;
    setRecognitionState(recognition.state);text('recognition-reason',recognition.accepted?'Complete cycle matches your frozen examples.':'Unknown: '+humanReason(recognition.reason));
    if(recognition.accepted) {
      const event=preview.accept(recognition,{source:run.source,participantRef:frame.participant_ref,modelId:run.model.model_id,cycleRef:`${run.id}-${run.seenCycles}`});
      if(event){text('event-preview',JSON.stringify(event,null,2));text('event-source',run.source==='camera'?'LIVE · LOCAL PREVIEW':'SIMULATED · LOCAL PREVIEW');$('event-source').dataset.source=run.source;}
      const counts=preview.counts();text('event-counts',`Live events: ${counts.camera} · Replay events: ${counts.replay} · Simulated events: ${counts.simulated}`);
    }
  } else if(result.tracking)text('recognition-reason',result.phase==='ready'?'Closed baseline acquired. Complete a full open-and-return cycle.':'Tracking a complete movement. A held pose cannot add another count.');
}

function finishTest(wasInterrupted=false,reason='finished') {
  if(testRun?.kind==='custom'){const run=testRun;testRun=null;finishCustomTest(run,wasInterrupted,reason).catch(fail);return;}
  const run=testRun;if(!run)return;testRun=null;run.session.interrupt(reason);
  const durationMs=Math.min(120000,time()-run.startedAt),accepted=!wasInterrupted&&run.count>0;
  ledger.record({attemptId:run.id,expected:run.expected,expectedReps:run.expectedReps,count:run.count,accepted,score:run.score,state:wasInterrupted?'rejected':accepted?'recognized':'unknown',reason,durationMs,source:run.source,interrupted:wasInterrupted});
  setRecognitionState(wasInterrupted?'rejected':accepted?'recognized':'unknown');
  text('test-status',wasInterrupted?`Attempt interrupted: ${humanReason(reason)}. Excluded from accuracy totals; start a fresh complete cycle.`:`Attempt finished: ${run.count} accepted full repetitions; expected ${run.expectedReps}. This result is separate from training.`);
  if(!accepted) {text('prediction',wasInterrupted?'Attempt rejected':'Unknown / no complete motion');text('recognition-reason',wasInterrupted?humanReason(reason):'No accepted complete cycle. Standing still, unrelated movement and partial repetitions should remain unknown.');}
  text('stage-phase','No capture in progress');updateLedger();refreshButtons();
  if(!wasInterrupted && run.expected==='positive'&&!accepted){unknownAttempts++;if(unknownAttempts>=2)offerRecordingSuggestion({label:$('motion-label').value.trim(),reason:'Two fresh attempts were not recognized. A clear additional example may help. Saving one requires a new frozen model and a new evaluation run.',source:'local-diagnostics',requestId:`unknown-${run.id}`});}
}

function updateLedger() {
  if(recognizerKind==='custom'){renderCustomResults();return;}
  text('missed-result','—');text('confused-result','—');
  const result=ledger.summary();text('positive-result',`${result.positiveHits} / ${result.positiveAttempts}`);text('negative-result',`${result.falsePositives} / ${result.negativeAttempts}`);text('invalid-result',result.interrupted);
  text('evaluation-target',result.source==='simulated'?'SIMULATION ONLY. These results are excluded from physical-camera acceptance.':'Physical target: at least 18 / 20 positive hits, at most 1 / 20 negative false hits.');
  const host=$('evaluation-history');host.replaceChildren();
  for(const attempt of [...(ledger.current?.attempts||[])].reverse()) {const li=document.createElement('li');li.textContent=`${attempt.interrupted?'Interrupted':attempt.accepted?'Recognized':'Unknown'} · ${attempt.expected} · ${attempt.count} / ${attempt.expected_reps} reps · ${(attempt.duration_ms/1000).toFixed(1)}s${attempt.interrupted?' · excluded':''}`;host.append(li);}
  if(ledger.error)status(`${ledger.error.message} Export the evaluation report to retain these results.`,'warning');
}

async function loadPractice() {
  if(busy()||unsavedReview())throw new Error('Save or discard the current review first.');switching=true;
  try{camera.stop('switch-to-simulation');stopPlayback();importQueue=[];discardReview();sourceMode='simulated';recognizerKind='cycles';preferences.recognizerKind='cycles';$('recognizer-kind').value='cycles';currentFrame=null;
    for(let i=0;i<5;i++)await practiceStore.save(makeMotionSample({seed:101+i,cycles:3,scale:.83+i*.035}),{reviewed:true});
    preferences.mode='simulated';savePreferences();$('motion-label').value='Jumping jacks';await refreshExamples();
  }finally{switching=false;refreshButtons();}
  await prepareModel();
  const sample=makeMotionSample({seed:901,cycles:2});currentFrame=replayFrame(sample,0,'simulated');
  text('practice-status','Five synthetic examples are loaded in a separate database. Review one, or play a fresh simulation.');refreshButtons();
}

function startPractice(kind) {
  if(!model||model.source!=='simulated'||busy())return;
  stopPlayback();const frames=makeMotionFrames({kind,seed:902,cycles:10,durationMs:kind==='standing'?30000:undefined});
  const sample={...makeMotionSample({seed:902,cycles:2}),frames};
  const run={id:crypto.randomUUID(),source:'simulated',session:new PersonalMotionSession(model),model,count:0,score:0,prediction:null,seenCycles:0};
  playing={kind:'simulation',sample,index:0,elapsed:0,lastTick:time(),displayFrame:replayFrame(sample,0,'simulated'),run};resetResult();
  text('stage-phase','Synthetic motion · no camera evidence');text('practice-status',kind==='standing'?'Playing 30 seconds of synthetic stillness. Expected count: 0.':'Playing 10 synthetic complete jumping jacks. Expected count: 10.');refreshButtons();
}

function tickPlayback(now) {
  if(!playing)return;const player=playing;
  if(player.starting||player.paused||player.scrubbed)return;
  const speed=player.kind==='replay'?Number($('replay-speed').value):1;
  let mediaComplete=false;
  if(player.media){const tick=mediaPlayer.tick();player.elapsed=Math.max(0,tick.mediaTimeMs-reviewOffset());mediaComplete=tick.complete;}
  else player.elapsed+=Math.max(0,now-player.lastTick)*speed;
  player.lastTick=now;
  while(player.index<player.sample.frames.length&&player.sample.frames[player.index].t_ms<=player.elapsed) {
    player.displayFrame=replayFrame(player.sample,player.index,player.kind==='replay'?'replay':'simulated');player.index++;
    if(player.kind==='simulation')updateTest(player.displayFrame,player.run);
  }
  if(player.media){const frame=frameAtTime(player.sample.frames,player.elapsed);player.displayFrame=frame?replayFrame(player.sample,player.sample.frames.indexOf(frame)):null;}
  if(player.analysis)player.displayFrame=analysisCaptureFrame(media.analysis,player.elapsed);
  if(player.kind==='replay'){editorReviewPosition=Math.min(player.duration,player.elapsed);editorReviewFrame=player.displayFrame;editorTimeline.setPosition(editorReviewPosition);$('replay-position').value=String(Math.min(1000,player.elapsed/player.duration*1000));text('editor-time',`${formatEditorTime(editorReviewPosition)} / ${formatEditorTime(player.duration)}`);}
  else text('attempt-time',`${(Math.min(player.elapsed,player.sample.frames.at(-1).t_ms)/1000).toFixed(1)}s`);
  if(player.media?mediaComplete:player.analysis?player.elapsed>=player.duration:player.index>=player.sample.frames.length) {
    currentFrame=player.displayFrame;
    if(player.kind==='replay') {reviewComplete=true;if(media?.analysis&&$('review-overlay-source').value==='processed')analysisReviewed=true;text('review-status',reviewSaved?'Replay complete. This example is already saved.':'Replay complete. Choose Save reviewed example or Discard.');}
    else {text('practice-status',`Synthetic playback complete: ${player.run.count} accepted full repetitions. This does not establish camera accuracy.`);setRecognitionState(player.run.count?'recognized':'unknown');}
    playing=null;text('stage-phase','Playback complete');refreshButtons();
  }
}

function renderMediaReview(now) {
  if(!media?.blob||!mediaReady||!pendingReview){mediaView.clear();return;}
  $('review-video').style.transform=preferences.mirror?'scaleX(-1)':'none';
  const mediaMs=mediaPlayer.mediaMs,elapsed=sampleTimeFromMedia(mediaMs,media.clip);
  const frame=frameAtTime(pendingReview.frames,elapsed);
  const display=media.analysis&&$('review-overlay-source').value==='processed'?analysisCaptureFrame(media.analysis,mediaMs):frame?replayFrame(pendingReview,pendingReview.frames.indexOf(frame)):null;
  mediaView.render(display,{mirrored:preferences.mirror,videoVisible:false,now,source:'replay'});
  text('video-time',`${(mediaMs/1000).toFixed(2)}s · ${$('review-overlay-source').value==='processed'?'processed':'original'} skeleton`);
}
function updateVideoQuality() {
  const host=$('quality-intervals');host.replaceChildren();const analysis=media?.analysis;
  $('video-quality').hidden=!analysis;
  if(!analysis)return;
  const diagnostics=analysis.diagnostics;
  text('quality-summary',`${diagnostics.eligible?'Required body landmarks present':'Tracking needs review'} · ${diagnostics.frame_count} sampled frames · ${diagnostics.sampled_hz.toFixed(1)} samples/s`);
  text('quality-message',diagnostics.reasons.length?diagnostics.reasons.map(humanReason).join(' · '):'No required-body tracking gaps were found in the sampled frames. This does not establish recognition accuracy.');
  text('quality-timing',`${diagnostics.timestamp_source} timestamps · sampled frames, not every encoded frame. Playback speed never changes stored times.`);
  for(const interval of diagnostics.quality_intervals.slice(0,20)){
    const button=document.createElement('button');button.className='quality-interval';button.textContent=`${(interval.start_ms/1000).toFixed(2)}–${(interval.end_ms/1000).toFixed(2)}s · ${humanReason(interval.reason)}${interval.missing_joints.length?` · ${interval.missing_joints.length} required joints`:''}`;
    button.addEventListener('click',guard(()=>seekReview(Math.max(0,interval.start_ms-reviewOffset()))));host.append(button);
  }
  if(diagnostics.quality_intervals.length>20){const note=document.createElement('p');note.className='legal-note';note.textContent=`Showing 20 of ${diagnostics.quality_intervals.length} intervals. The complete timeline is included in the export.`;host.append(note);}
}
function cancelVideoProcessing(reason='cancelled') {
  if(!videoProcessing)return;processGeneration++;videoProcessor.cancel(reason);videoProcessing=false;text('video-process-status',`Processing cancelled: ${humanReason(reason)}. No analysis was saved.`);refreshButtons();
}
async function processVideoRecording() {
  if(!pendingReview||!media?.blob||busy()||playing)return;
  const generation=++processGeneration,review=reviewGeneration,record=media,sample=pendingReview;
  videoProcessing=true;camera.stop('recorded-video-processing');currentFrame=null;$('video-process-progress').value=0;refreshButtons();
  status('Live tracking stopped while recorded frames are processed locally. You can restart the camera when processing finishes.');
  try{
    const analysis=await videoProcessor.process({blob:record.blob,clip:record.clip,sample});
    if(generation!==processGeneration||review!==reviewGeneration||media!==record)return;
    media.analysis=analysis;analysisReviewed=false;analysisSaved=false;reviewComplete=reviewSaved;
    $('review-overlay-source').value='processed';$('processed-overlay-option').disabled=false;updateVideoQuality();
    text('review-status','Processing complete. Replay the processed overlay before explicitly saving this analysis.');
    text('video-process-status','Processed locally. Original training landmarks and the frozen recognizer are unchanged.');
    status(analysis.diagnostics.eligible?'Recorded-frame analysis ready for review.':'Analysis ready with tracking warnings. Inspect the marked intervals before deciding whether to record again.',analysis.diagnostics.eligible?'success':'warning');
  }catch(error){if(generation===processGeneration){text('video-process-status',error.message||String(error));fail(error);}}
  finally{if(generation===processGeneration)videoProcessing=false;refreshButtons();}
}
async function saveVideoAnalysis() {
  if(!reviewSaved||!media?.analysis||!analysisReviewed||analysisSaved||busy()||playing)return;
  saving=true;refreshButtons();
  try{await activeVideoStore().saveAnalysis(pendingReview.sample_id,media.analysis,{reviewed:true});analysisSaved=true;await refreshExamples();status('Reviewed analysis saved. Original examples and the frozen recognizer are unchanged.','success');}
  finally{saving=false;refreshButtons();}
}
async function exportCurrentVideo() {
  if(!pendingReview||!media||busy())return;
  const record={...createVideoRecord({sample:pendingReview,clip:media.clip,analysis:media.analysis}),blob:media.blob};
  download(`pinch-video-${pendingReview.sample_id}.json`,await exportVideoBundle(record));
}

// Suggestions never invoke capture. Only the user-operated Record handler can.
let suggestion=null;
function offerRecordingSuggestion(input) {
  try{const result=suggestions.suggest(input);if(!result.suggestion)return false;suggestion=result.suggestion;
    $('recording-suggestion').hidden=false;text('suggestion-reason',suggestion.reason);text('suggestion-label',`Suggested recording: ${suggestion.label}`);return true;
  }catch{return false;}
}
window.addEventListener('pinchcanvas:suggest-recording',event=>offerRecordingSuggestion(event.detail));

$('start-camera').addEventListener('click',guard(async()=>{stopPlayback();currentFrame=null;await camera.start();refreshButtons();}));
$('stop-camera').addEventListener('click',()=>camera.stop('camera-stop'));
$('record-example').addEventListener('click',guard(()=>requestRecording('example')));
$('stop-recording').addEventListener('click',guard(()=>{if(recordingDelay.timer.cancel())return;try{recorder.finish();}finally{syncRecording();}}));
$('discard-recording').addEventListener('click',discardReview);
$('retry-example').addEventListener('click',guard(retryRecording));$('retry-capture').addEventListener('click',guard(retryRecording));$('coach-replay').addEventListener('click',guard(startReplay));
$('replay-example').addEventListener('click',guard(startReplay));$('stop-replay').addEventListener('click',pauseReview);
$('restart-review').addEventListener('click',guard(restartReview));
$('save-example').addEventListener('click',guard(saveReviewedExample));
$('prepare-recognizer').addEventListener('click',guard(prepareModel));
$('export-model').addEventListener('click',()=>{if(model)download(`pinch-${model.model_id}.json`,model.contract===CUSTOM_BODY_VERSION?JSON.stringify(model,null,2):exportRecognizer(model));});
$('start-test').addEventListener('click',guard(()=>requestRecording('attempt')));$('stop-test').addEventListener('click',guard(()=>{if(!recordingDelay.timer.cancel())finishTest();}));
$('export-evaluation').addEventListener('click',()=>download('pinch-motion-evaluation-results.json',recognizerKind==='custom'?customResults.export():ledger.export()));
$('load-practice').addEventListener('click',guard(loadPractice));
$('practice-jacks').addEventListener('click',()=>startPractice('jumping-jacks'));
$('practice-negative').addEventListener('click',()=>startPractice('standing'));
async function leavePractice(){if(busy()||unsavedReview())throw new Error('Save or discard the current review first.');switching=true;try{stopPlayback();importQueue=[];discardReview();sourceMode='camera';preferences.mode='camera';savePreferences();currentFrame=null;invalidateModel('Back in camera mode. Prepare your saved camera examples when ready.');await refreshExamples();status('Camera mode. No camera has been started.');}finally{switching=false;refreshButtons();}}
$('leave-practice').addEventListener('click',guard(leavePractice));
$('export-examples').addEventListener('click',guard(async()=>{const samples=await Promise.all(rows.map(sampleForRow));download('pinch-motion-examples-v2.json',JSON.stringify({contract:'pinch.motion.bundle.v1',source:sourceMode,samples},null,2));status('Original skeleton examples exported. Use each video example’s Export button to include retained media and processed analysis.');}));
$('import-video-record').addEventListener('change',guard(async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;
  if(file.size>72*1024*1024)throw new Error('Choose a recorded-video backup below 72 MB.');
  if(busy()||pendingReview||playing)throw new Error('Finish the current capture or review first.');
  switching=true;refreshButtons();
  try{const record=await importVideoBundle(await file.text());if(record.sample.source!==sourceMode)throw new Error('Switch to the matching camera or simulated mode before restoring this recording.');
    showReview(record.sample,false,record);status('Backup opened and its video hash checked. Replay and Save explicitly; nothing was saved automatically.');
  }finally{switching=false;refreshButtons();}
}));
$('import-example').addEventListener('change',guard(async event=>{const file=event.target.files?.[0];event.target.value='';if(!file)return;
  if(file.size>24*1024*1024)throw new Error('Choose an example or backup below 24 MB.');
  const raw=await file.text(),parsed=JSON.parse(raw);
  if(parsed?.contract==='pinch.motion.bundle.v1') {
    if(!['camera','simulated'].includes(parsed.source)||parsed.source!==sourceMode||!Array.isArray(parsed.samples)||!parsed.samples.length||parsed.samples.length>100)throw new Error('Choose a supported backup for the current camera or practice mode.');
    const samples=parsed.samples.map(sample=>importMotionSample(JSON.stringify(sample)));
    if(samples.some(sample=>sample.contract!=='vp3.motion.sample.v2'||sample.source!==sourceMode)||new Set(samples.map(sample=>sample.sample_id)).size!==samples.length)throw new Error('Backup samples must have distinct IDs and a matching source.');
    if(busy()||unsavedReview())throw new Error('Save or discard the current recording first.');
    stopPlayback();pendingReview=null;importQueue=samples;nextImportedReview();status('Backup opened. Replay and Save each example explicitly; nothing was saved automatically.');return;
  }
  const sample=importMotionSample(raw);
  if(sample.contract==='vp3.motion.sample.v1'){text('event-preview',exportMotionSample(sample));text('event-source','LEGACY HAND V1');status('Existing v1 hand example loaded unchanged for inspection. It is not added to body training.');return;}
  if(sample.source!==sourceMode)throw new Error('Switch to the matching camera or simulated mode before importing this example.');
  if(busy()||unsavedReview())throw new Error('Save or discard the current recording first.');showReview(sample,false);status('Imported skeleton loaded for review. Replay it, then explicitly Save.');
}));
$('record-video').addEventListener('change',()=>{if(!$('record-video').checked&&(videoSession||videoStarting))interrupted({reason:'video-consent-withdrawn'});refreshButtons();});
$('expected-motion').addEventListener('change',()=>{$('expected-reps').value=$('expected-motion').value==='positive'?'10':'0';});
async function seekReview(target) {if(!pendingReview||busy()||media?.blob&&!mediaReady)return;
  const frames=reviewFrames();target=Math.max(0,Math.min(reviewDuration(),target));
  let index=observedFrameIndex(frames,target);if(index<0)return;
  // Scrubbing is review only and cannot by itself unlock Save.
  stopPlayback();currentFrame=media?.analysis&&$('review-overlay-source').value==='processed'?analysisCaptureFrame(media.analysis,target):replayFrame(pendingReview,index);
  const player={kind:'replay',sample:pendingReview,index:index+1,elapsed:target,lastTick:time(),displayFrame:currentFrame,scrubbed:true};playing=player;
  reviewComplete=reviewSaved;analysisReviewed=false;playing.index=pendingReview.frames.length+1;
  editorReviewFrame=currentFrame;editorReviewPosition=target;editorTimeline.setPosition(target);$('replay-position').value=String(target/reviewDuration()*1000);
  text('review-status',`Frame ${index+1} / ${frames.length} · ${frames[index].t_ms.toFixed(1)} ms. Replay from the beginning before Save.`);refreshButtons();
  if(media?.blob){mediaView.clear();try{await mediaPlayer.seek(target+reviewOffset());}catch(error){if(playing===player){stopPlayback();fail(error);}}}
}
$('replay-position').addEventListener('input',guard(()=>{if(pendingReview)return seekReview(Number($('replay-position').value)/1000*reviewDuration());}));
$('replay-speed').addEventListener('change',guard(()=>mediaPlayer.setRate(Number($('replay-speed').value))));
for(const [id,direction] of [['previous-frame',-1],['next-frame',1]])$(id).addEventListener('click',guard(()=>{if(!pendingReview)return;const frames=reviewFrames(),target=Number($('replay-position').value)/1000*frames.at(-1).t_ms;const index=observedFrameIndex(frames,target,direction);if(index>=0)return seekReview(frames[index].t_ms);}));
$('review-overlay-source').addEventListener('change',()=>{stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;updateVideoQuality();refreshButtons();});
$('process-video').addEventListener('click',guard(processVideoRecording));
$('cancel-video-process').addEventListener('click',()=>cancelVideoProcessing());
$('save-video-analysis').addEventListener('click',guard(saveVideoAnalysis));
$('export-video-record').addEventListener('click',guard(exportCurrentVideo));
$('use-skeleton-only').addEventListener('click',()=>{if(reviewSaved||!pendingReview||!media?.blob||busy()||playing)return;const sample=pendingReview,retry=reviewCanRetry;showReview(sample,false,null,{retry});status('Optional video and processed review discarded. Replay the original skeleton, then choose Save.');});
$('discard-video-analysis').addEventListener('click',()=>{if(busy()||playing||!media||analysisSaved)return;media.analysis=null;analysisReviewed=false;$('review-overlay-source').value='original';$('processed-overlay-option').disabled=true;updateVideoQuality();text('video-process-status','New analysis discarded. The original skeleton remains unchanged.');refreshButtons();});
$('delete-saved-video').addEventListener('click',guard(async()=>{if(!reviewSaved||!media?.blob||busy()||playing)return;saving=true;refreshButtons();try{await activeVideoStore().deleteVideo(pendingReview.sample_id);mediaPlayer.unload();mediaView.clear();media={...media,clip:null,blob:null};mediaReady=false;$('review-media').hidden=true;text('replay-example','Replay skeleton');await refreshExamples();status('Retained video deleted. The original skeleton and saved analysis remain.','success');}finally{saving=false;refreshButtons();}}));
$('suggest-better-recording').addEventListener('click',()=>{if(!media?.analysis||!pendingReview)return;const reasons=media.analysis.diagnostics.reasons;
  offerRecordingSuggestion({label:pendingReview.label,reason:(reasons.length?`Review found ${reasons.map(humanReason).join(', ')}. A fresh recording with your whole movement visible may help.`:'You can record another complete example at a comfortable distance. Video is optional and requires your explicit choice.').slice(0,240),source:'local-diagnostics',requestId:`quality-${media.analysis.analysis_id}`});
});
for(const [id,key] of [['display-mirror','mirror'],['show-video','video'],['keep-camera','keepCamera']])$(id).addEventListener('change',()=>{
  preferences[key]=$(id).checked;savePreferences();
  if(key==='mirror'&&(recorder.state==='recording'||testRun||videoStarting||videoFinalizing))interrupted({reason:'display-mirror-changed'});
  camera.configure({displayMirrored:preferences.mirror,keepCameraOnBlur:preferences.keepCamera});
});
$('test-device').addEventListener('change',()=>{preferences.device=$('test-device').value.trim();savePreferences();});
$('measure-performance').addEventListener('click',guard(()=>{if(!liveReady())return;preferences.device=$('test-device').value.trim();if(!preferences.device)throw new Error('Enter the test PC and camera before measuring performance.');savePreferences();probe.begin({device:preferences.device,browser:navigator.userAgent});status('Measuring 60 seconds of actual camera pose updates. Keep this page active and the full body visible.');refreshButtons();}));
$('export-performance').addEventListener('click',()=>{if(probe.result)download('pinch-motion-performance.json',JSON.stringify(probe.result,null,2));});
$('accept-suggestion').addEventListener('click',guard(()=>{if(!suggestion||busy())return;const accepted=suggestions.accept(suggestion.suggestion_id);$('motion-label').value=accepted.label;$('recording-suggestion').hidden=true;suggestion=null;labShell.select('capture');$('record-example').focus({preventScroll:true});status('Suggested motion selected. Press Start recording when ready.');}));
$('dismiss-suggestion').addEventListener('click',()=>{if(suggestion)suggestions.dismiss(suggestion.suggestion_id);suggestion=null;$('recording-suggestion').hidden=true;});
$('active-stop').addEventListener('click',guard(()=>{if(recordingDelay.timer.cancel())return;if(livePractice.active){livePractice.finish();refreshButtons();return;}if(videoProcessing)cancelVideoProcessing();else if(videoStarting||videoFinalizing)discardReview();else if(recorder.state==='recording'){try{recorder.finish();}finally{syncRecording();}}else if(testRun)finishTest();else stopPlayback();}));

function interruptPlaybackReview() {
  if(videoStarting||videoFinalizing||recorder.state==='recording')interrupted({reason:document.hidden?'page-hidden':'focus-lost'});
  cancelVideoProcessing(document.hidden?'page-hidden':'focus-lost');
  if(playing?.kind==='simulation'){stopPlayback();text('practice-status','Simulation paused on focus loss. Restart for a fresh complete cycle.');}
  else if(playing?.kind==='replay'){stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;text('review-status','Review paused when this page lost focus. Replay from the beginning before saving.');refreshButtons();}
}
window.addEventListener('blur',interruptPlaybackReview);
document.addEventListener('visibilitychange',()=>{if(document.hidden)interruptPlaybackReview();});
window.addEventListener('storage',event=>{if(event.key!==validation.key)return;validation.reload();const pending=recordingDelay.timer.snapshot().context?.validation;if(pending&&!validation.isCurrent(pending,bodyValidationScope()))recordingDelay.timer.cancel('The guided session changed in another tab. Nothing was recorded.');if(testRun?.validation&&!validation.isCurrent(testRun.validation,bodyValidationScope()))finishTest(true,'validation-session-changed');renderBodyValidation();});
window.addEventListener('pagehide',()=>{livePractice.dispose();recordingDelay.timer.cancel('Page closed. Nothing was recorded.');cancelVideoCapture('page-leave');cancelVideoProcessing('page-leave');mediaPlayer.dispose();videoProcessor.dispose();recorder.interrupt('page-leave');if(testRun)finishTest(true,'page-leave');camera.stop('page-leave');cameraStore.close();practiceStore.close();videoStore.close();practiceVideoStore.close();editorTimeline.dispose();labShell.dispose();});
// A cached document still owns the disposed session; rebuild with the camera off.
window.addEventListener('pageshow',event=>{if(event.persisted)window.location.reload();});


function syncEditorState(){
  text('editor-review-name',pendingReview?.label||'Motion capture');
  const routine=livePracticeView.program?.current;
  text('editor-model-state',routine?`Routine v${routine.revision} ready`:model?`Recognizer: ${model.source==='simulated'?'practice ready':'prepared'}`:'Recognizer: not prepared');
  text('replay-example',playing?.paused&&!playing.scrubbed?'Resume':'Play');
  $('replay-example').setAttribute('aria-label',playing?.paused&&!playing.scrubbed?'Resume recording review':'Play recording');
  text('editor-time',`${formatEditorTime(editorReviewPosition)} / ${formatEditorTime(pendingReview?reviewDuration():0)}`);
  $('view-video-skeleton').setAttribute('aria-pressed',String(preferences.video));
  $('view-skeleton-only').setAttribute('aria-pressed',String(!preferences.video));
  $('editor-stage').dataset.mediaReview=String(!!pendingReview&&!!media?.blob);
  if(media?.blob)$('review-video').style.visibility=preferences.video&&mediaReady?'visible':'hidden';
  const processed=media?.analysis&&$('review-overlay-source').value==='processed';
  const timelineKey=pendingReview?`${pendingReview.sample_id}:${processed?media.analysis.analysis_id:'original'}:${!!media?.blob}:${preferences.mirror}`:'none';
  if(timelineKey!==editorTimelineKey){
    editorTimelineKey=timelineKey;
    if(processed)editorTimeline.setAnalysis(media.analysis,{mirrored:preferences.mirror,hasVideo:!!media?.blob});
    else editorTimeline.setSample(pendingReview,{mirrored:preferences.mirror,hasVideo:!!media?.blob});
    editorTimeline.setPosition(editorReviewPosition);
  }
  for(const row of $('example-list').querySelectorAll?.('[data-sample-id]')||[])row.dataset.selected=String(row.dataset.sampleId===pendingReview?.sample_id);
}
function setEditorVideo(value){preferences.video=!!value;$('show-video').checked=preferences.video;savePreferences();syncEditorState();}
$('view-video-skeleton').addEventListener('click',()=>setEditorVideo(true));
$('view-skeleton-only').addEventListener('click',()=>setEditorVideo(false));
$('model-motion-label').addEventListener('change',()=>{$('motion-label').value=$('model-motion-label').value.trim();});
$('motion-label').addEventListener('input',()=>{$('model-motion-label').value=$('motion-label').value;});
$('stage-fullscreen').addEventListener('click',guard(async()=>{const stage=$('editor-stage');if(document.fullscreenElement===stage)await document.exitFullscreen?.();else await stage.requestFullscreen?.();}));
document.addEventListener('visionlab:layout',event=>{
  if(event.detail?.workspace!=='motion')return;
  editorTimeline.render();
  if(event.detail.sidebarOpen&&window.matchMedia?.('(max-width: 900px)')?.matches&&playing?.kind==='replay'){
    stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;
    text('review-status','Review paused while the tools cover the preview. Replay the whole recording before Save.');refreshButtons();
  }
});
document.addEventListener('workspacemenu:change',event=>{
  if(event.detail?.workspace!=='motion'||!event.detail.open||!window.matchMedia?.('(max-width: 900px)')?.matches||playing?.kind!=='replay')return;
  stopPlayback();reviewComplete=reviewSaved;analysisReviewed=false;
  text('review-status','Review paused while the menu covers the preview. Replay the whole recording before Save.');refreshButtons();
});

function animate() {
  const now=time();
  try {
    camera.tick(now);recordingDelay.timer.tick(now);livePractice.tick(now);
    if(recorder.state==='recording'){recorder.tick(now);syncRecording();}
    if(testRun?.kind==='custom'){testRun.recorder.tick(now);if(testRun.recorder.state==='invalid')finishTest(true,testRun.recorder.reason);else if(testRun.recorder.state==='review'||testRun.recorder.durationMs>=testRun.limitMs)finishTest();}
    if(testRun) {text('attempt-time',`${((now-testRun.startedAt)/1000).toFixed(1)}s`);if(testRun.kind!=='custom'&&now-testRun.startedAt>=testRun.limitMs)finishTest();}
    if(playing&&!playing.scrubbed&&!playing.paused)tickPlayback(now);
    renderMediaReview(now);
    renderTracking(now);
  } catch(error) {fail(error);if(testRun)finishTest(true,'processing-error');if(recorder.state==='recording')recorder.interrupt('processing-error');stopPlayback();}
  requestAnimationFrame(animate);
}
requestAnimationFrame(animate);
refreshExamples().then(()=>{status(sourceMode==='simulated'?'Practice examples restored. Your camera is off. Review them or prepare a new practice recognizer.':'Ready. Your camera is off. Start tracking, or explore the separate simulated practice.');refreshButtons();}).catch(error=>{text('storage-status',error.message);fail(error);});

// Read-only state and the real camera adapter support diagnostics and synthetic UI verification.
export const motionEditor = { camera, recorder, get state() { return { sourceMode, recognizerKind, model, teaching:bodyTeachingState(), validation:validation.status(bodyValidationScope()), livePractice:livePractice.snapshot(), customValidation:customResults.summary(model), pendingReview, reviewComplete, testRun, countdown:recordingDelay.timer.snapshot() }; } };
