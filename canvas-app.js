import { workspaceMenuMarkup, initWorkspaceMenu } from './workspace-menu.js';
import { GestureEngine } from './gesture-engine.js?v=1.19.0';
import { HandTracker } from './hand-tracker.js?v=1.19.0';
import { HandActionRecognizer } from './hand-actions.js?v=1.19.0';
import { StickyTargetResolver } from './sticky-targets.js?v=1.19.0';
import { CALIBRATION_DEFAULTS, CALIBRATION_CONTROLS, normalizeCalibration, calibrationOptions } from './calibration.js?v=1.19.0';
import { WorkspaceController } from './workspace-controller.js?v=1.19.0';
import { SelectionGestureEngine } from './selection-gestures.js?v=1.19.0';
import { geometry, selectionContains } from './scene-model.js?v=1.19.0';
import { HandPoseRecognizer, HAND_POSE_DEFAULTS, classifyThreeFingers } from './hand-poses.js?v=1.19.0';
import { HandSwipeRecognizer, wristMotionSample, wristContinuationSample } from './hand-swipes.js?v=1.19.0';
import { swipeFeedback } from './swipe-feedback.js?v=1.19.0';
import { HandGripRecognizer, classifyHandGrip } from './hand-grips.js?v=1.19.0';
import { GrabGestureEngine } from './grab-gestures.js?v=1.19.0';
import { HandSignalRecognizer, classifyHandSignal } from './hand-signals.js?v=1.19.0';
import { FistRotationRecognizer } from './fist-rotation.js?v=1.19.0';
import { simulatedSignalHand } from './demo-signals.js?v=1.19.0';
import { TrackingHealth, TrackingHealthView } from './tracking-health.js?v=1.19.0';

import { BodySession, normalizeBodySettings } from './body-session.js?v=1.19.0';
import { SwipeSidebarActions } from './swipe-actions.js?v=1.19.0';
import { mapNavigationPoint, HandCursorFeedback } from './hand-navigation.js?v=1.19.0';
import { drawHandContactFeedback } from './hand-contact-view.js';
import * as viewUpdates from './canvas-performance.js?v=1.19.0';

const $ = (id) => document.getElementById(id);
const navigationHost = document.querySelector('[data-canvas-navigation]');
if (navigationHost) navigationHost.innerHTML = workspaceMenuMarkup({version:document.documentElement.dataset.pinchVersion,workspace:'canvas'});
const workspaceMenu = initWorkspaceMenu({element:navigationHost?.querySelector('[data-workspace-menu]')});
const canvas = $('drawing-canvas');
const ctx = canvas.getContext('2d');
const preview = $('preview-overlay');
const previewCtx = preview.getContext('2d');
const settingsKey = 'pinch-canvas-settings-v1';
const SWIPE_ENERGY_VERSION = 3;
const palette = ['#253143', '#695cf5', '#079b8c', '#e76951', '#c7458a'];
const widths = [3, 5, 8, 1.5];
const clamp = (n) => Math.min(.99, Math.max(.01, n));
const point = (event) => ({ x: clamp(event.clientX / innerWidth), y: clamp(event.clientY / innerHeight) });

let mode = 'idle';
let bodySession = null;
const swipeSidebarActions = new SwipeSidebarActions();
const swipeIntentLock = { left: false, right: false };
let startGeneration = 0;
let cameraLoading = false;
let latestHands = { left: null, right: null };
let trackingQuality = null;
const cursorFeedback = new HandCursorFeedback({ holdMs: 180 });
let cursorPresentation = { left: null, right: null };
let lastFrameAt = 0;
let snapshot = null;
let activeStyle = null;
let mouseDraft = null;
let mousePointerId = null;
let lines = [];
let workspace = null;
let movingPointerId = null;
let color = palette[0];
let lineWidth = widths[0];
let dirty = true;
let storageWorks = true;
let noticeTimeout;
let lastMessage = '';
let opened = false;
let actionSnapshot = null;
let pointerSnapshot = { left: null, right: null };
let drawingLock = false;
let selectionLock = false;
let selectionSnapshot = null;
let poseSnapshot = { left: null, right: null };
let swipeSnapshot = null;
let gripSnapshot = { left: null, right: null };
let grabSnapshot = null;
const gripInputLock = { left: false, right: false };
const gripStartBlocked = { left: false, right: false };
const demoGripSince = { left: null, right: null };
let signalSnapshot = { left: null, right: null };
let fistRotationSnapshot = { left: null, right: null };
const signalInputLock = { left: false, right: false };
const waveTotals = { left: 0, right: 0 };
let demoSignalMotion = null;
let demoFistMotion = null;
let demoMotion = null;
let demoContentLoading = false;
let backgrounded = document.hidden;
let gestureSource = null;
let menuReturnFocus = null;
let settingsReturnFocus = null;
const settingsBackground = new Map();
let settingsStorageWorks = true;
let settingsSaved = false;
let settingsMigrationPending = false;
let menuSide = 'right';
let demoWideOpen = false;
let actionEpoch = 0;
const pendingActions = [];
const pendingSwipes = [];
const pendingSignals = [];
const demoPoseSince = { left: null, right: null };
const swipeTotals = { left: { left: 0, right: 0, up: 0, down: 0 }, right: { left: 0, right: 0, up: 0, down: 0 } };
const lastSwipes = { left: null, right: null };
const swipeFeedbackNodes = Object.fromEntries(['left', 'right'].map(side => [side,
  Object.fromEntries(['state', 'last', 'total', 'energy', 'energy-fill', 'energy-value', 'energy-peak', 'reason']
    .map(key => [key, [...document.querySelectorAll(`[data-swipe-${key}="${side}"]`)]])),
]));
const trackingHealthFeedback = { left: null, right: null };
const hoverTargets = { left: null, right: null };
const clickCounts = { left: 0, right: 0 };
const demoPointers = new Map();
let settings = { together: true, grid: true, preview: true, lowLightAssist: false, swipeEnergyVersion: SWIPE_ENERGY_VERSION, calibration: normalizeCalibration(), cameraId: '', body: normalizeBodySettings() };
const demo = { left: { x: .44, y: .52, pinched: false, threeUp: false, grip: 0 }, right: { x: .56, y: .52, pinched: false, threeUp: false, grip: 0 } };

try {
  let prefs = {};
  const stored = localStorage.getItem(settingsKey);
  try { prefs = JSON.parse(stored || '{}'); } catch { /* Recover malformed settings with the original defaults. */ }
  if (!prefs || typeof prefs !== 'object' || Array.isArray(prefs)) prefs = {};
  for (const key of ['together', 'grid', 'preview', 'lowLightAssist']) if (typeof prefs[key] === 'boolean') settings[key] = prefs[key];
  // Adopt the requested 10% starting threshold once for older installations,
  // including v2 preferences that still contain 100%. Preserve all other
  // calibration values. Choices saved with v3 retain their direct meaning.
  const migrateSwipeEnergy = prefs.swipeEnergyVersion !== SWIPE_ENERGY_VERSION;
  settings.calibration = normalizeCalibration(migrateSwipeEnergy
    ? { ...prefs.calibration, swipeActionEnergy: CALIBRATION_DEFAULTS.swipeActionEnergy } : prefs.calibration, prefs.sensitivity);
  settingsMigrationPending = migrateSwipeEnergy && Object.keys(prefs).length > 0;
  settings.body = normalizeBodySettings(prefs.body);
  if (typeof prefs.cameraId === 'string' && prefs.cameraId.length < 1024) settings.cameraId = prefs.cameraId;
  settingsSaved = Object.keys(prefs).length > 0;
} catch { settingsStorageWorks = false; }

const engine = new GestureEngine({
  requireTogether: settings.together,
  onEvent(event) {
    if (event.type === 'start') activeStyle = workspace?.draftStyle({ color, width: lineWidth }) || { type: 'line', color, width: lineWidth };
    if (event.type === 'commit') {
      addLine({ ...event.line, ...(activeStyle || { color, width: lineWidth }) });
      activeStyle = null;
    }
    if (event.type === 'cancel') {
      activeStyle = null;
      if (event.reason === 'tracking-lost') notify('Tracking lost. The unfinished shape was cancelled.');
    }
    dirty = true;
  },
});

const handActions = new HandActionRecognizer({ onEvent: event => pendingActions.push(event) });
const stickyTargets = new StickyTargetResolver();
const handPoses = new HandPoseRecognizer();
const handSwipes = new HandSwipeRecognizer({ minimumEnergy: settings.calibration.swipeActionEnergy, onEvent: event => pendingSwipes.push(event) });
const handGrips = new HandGripRecognizer();
const handSignals = new HandSignalRecognizer({ onEvent: event => pendingSignals.push(event) });
const fistRotations = new FistRotationRecognizer();
swipeSnapshot = handSwipes.getSnapshot();

const grabGestures = new GrabGestureEngine({
  onEvent(event) {
    if (event.type === 'start') {
      workspace?.store.select(event.itemId);
      const started = workspace?.beginTransform(event) === true;
      dirty = true;
      return started;
    }
    if (event.type === 'update' && !workspace?.updateTransform(event)) grabGestures.cancel('workspace-changed');
    else if (event.type === 'commit') workspace?.endTransform(event);
    else if (event.type === 'cancel') {
      workspace?.cancelTransform();
      if (event.reason === 'tracking-lost') notify('Grab tracking lost. The item returned to its last placed position.');
    }
    dirty = true;
  },
});
grabSnapshot = grabGestures.getSnapshot();

const selectionGestures = new SelectionGestureEngine({
  onEvent(event) {
    if (event.type === 'start') {
      selectionLock = true;
      resetHandActions();
      workspace?.beginTransform(event);
    } else if (event.type === 'update' || event.type === 'mode') {
      workspace?.updateTransform(event);
    } else if (event.type === 'commit') {
      workspace?.endTransform(event);
    } else if (event.type === 'cancel') {
      workspace?.cancelTransform();
      if (event.reason === 'tracking-lost') notify('Tracking lost. The layer returned to its last placed position.');
    }
    dirty = true;
  },
});

const tracker = new HandTracker({
  video: $('webcam'),
  onFrame(hands, meta = {}) {
    if (mode !== 'camera' || backgrounded || document.hidden) return;
    latestHands = hands;
    trackingQuality = meta.quality || null;
    lastFrameAt = performance.now();
    processHands(bodySession.acceptHands(hands, meta), lastFrameAt);
    bodySession.setGestureHands(snapshot?.hands, gripSnapshot);
    drawPreview(hands);
  },
  onStatus(status) {
    if (mode !== 'camera') return;
    if (status.state === 'loading') {
      setInstruction(status.message);
      $('camera-button').querySelector('span').textContent = 'Cancel';
    }
    if (status.state === 'ready') {
      cameraLoading = false;
      bodySession?.setReady(true);
      $('camera-button').querySelector('span').textContent = 'Stop camera';
      showPreview();
      refreshCameras();
      if (backgrounded || document.hidden) tracker.pauseProcessing();
    }
    if (status.state === 'error') {
      showError(status.message);
      stopInput('camera-error', { keepError: true });
    }
  },
});

bodySession = new BodySession({ video: $('webcam'), canvas: $('body-mirror-canvas'), statusElement: $('body-monitor'),
  navigationPoint: point => mapNavigationPoint(point, { width: innerWidth, height: innerHeight, marginPercent: settings.calibration.reachMargin }),
  onStatus(status) { $('body-retry').hidden = status.state !== 'error' && !bodySession?.blocked; },
  onMappingChange(reason) { cancelDraft(reason); },
  onBlockedChange(blocked) {
    cancelDraft('body-controller-changed');
    if (blocked) notify('Body ownership is uncertain. Hand controls are paused; show one clear body or choose Use hands only.');
  },
  onControlsChange(state) { updateBodyControlsUI(state); },
  onFrame(frame) { window.dispatchEvent(new CustomEvent('pinchcanvas:motionframe', { detail: frame })); },
});

function updateBodyControlsUI(state = {}) {
  const blocked = !!state.blocked;
  document.body.classList.toggle('body-controls-blocked', blocked);
  $('body-monitor').classList.toggle('controls-blocked', blocked);
  $('body-recovery-actions').hidden = !blocked;
  $('body-retry').hidden = !blocked && bodySession?.status?.state !== 'error';
  if (blocked) {
    resetCursorFeedback();
    setInstruction(state.recovering
      ? 'Recovering hand controls. Keep one clear body steady, then open your hands before retrying.'
      : 'Hand controls paused: body ownership is uncertain. Show one clear body, or click Use hands only.');
  }
  updateSwipeFeedback();
}

function applyBodySettings() {
  settings.body = normalizeBodySettings(settings.body);
  bodySession.configure(settings.body);
  $('body-enabled-setting').checked = settings.body.enabled;
  $('body-video-setting').checked = settings.body.video;
  $('body-fit-setting').value = settings.body.fit;
  for (const name of ['opacity', 'visibility']) {
    $(`body-${name}-setting`).value = String(settings.body[name]);
    $(`body-${name}-value`).textContent = `${settings.body[name]}%`;
  }
  $('body-mirror-button').setAttribute('aria-pressed', String(settings.body.enabled));
  $('body-mirror-button').setAttribute('aria-label', settings.body.enabled ? 'Hide body mirror' : 'Show body mirror');
  $('demo-body-toggle').setAttribute('aria-pressed', String(settings.body.enabled));
  $('demo-body-toggle').textContent = settings.body.enabled ? 'Hide mirror' : 'Show mirror';
}

function setBodySetting(name, value) {
  settings.body = normalizeBodySettings({ ...settings.body, [name]: value });
  applyBodySettings(); saveSettings();
}

function applySwipeSidebarAction(action) {
  if (!action) return;
  const last = lastSwipes[action.hand];
  if (last) { last.energy = Math.max(last.energy || 0, action.energy / 100); last.action = action.action; }
  cancelDraft('swipe-sidebar');
  if (action.action === 'open-layers') workspace?.openLayers();
  else if (workspace?.ui.panel === 'layers') workspace.closePanels();
  if (last) last.actionAt = performance.now();
  const label = `${action.hand === 'left' ? 'Left' : 'Right'} hand · ${action.action === 'open-layers' ? 'Layers opened' : 'Layers closed'} · ${Math.floor(action.energy + 1e-8)}% energy`;
  $('swipe-announcement').textContent = label;
  $('demo-swipe-result').textContent = label;
  notify(label);
}

function persist() {
  workspace?.persist();
  storageWorks = workspace?.storageWorks !== false;
  updateCounts();
}

function saveSettings() {
  try {
    localStorage.setItem(settingsKey, JSON.stringify(settings));
    settingsStorageWorks = true;
    settingsSaved = true;
  } catch { settingsStorageWorks = false; }
  updateSettingsSaveStatus();
}

function updateSettingsSaveStatus() {
  $('calibration-save-status').textContent = !settingsStorageWorks
    ? 'Session only · settings could not be saved'
    : settingsSaved ? 'Saved on this device' : 'Changes save automatically on this device';
}

function addLine(line) {
  if (!workspace?.commit(line)) return;
  opened = true;
  $('welcome').hidden = true;
  persist();
  dirty = true;
}

function updateCounts() {
  viewUpdates.setText($('line-count'), `${lines.length} ${lines.length === 1 ? 'item' : 'items'}`);
  viewUpdates.setText($('corner-note').lastElementChild, storageWorks ? 'Saved on this device' : 'Session only');
  viewUpdates.setProperty($('undo-button'), 'disabled', !workspace?.store.canUndo && !snapshot?.line && !mouseDraft && !workspace?.transforming);
  viewUpdates.setProperty($('clear-button'), 'disabled', lines.length === 0 && !snapshot?.line && !mouseDraft);
  viewUpdates.setProperty($('export-button'), 'disabled', lines.length === 0);
  viewUpdates.setProperty($('menu-undo'), 'disabled', !workspace?.store.canUndo);
  viewUpdates.setProperty($('menu-redo'), 'disabled', !workspace?.store.canRedo);
}

function setInstruction(message) {
  if (message === lastMessage) return;
  lastMessage = message;
  $('gesture-instruction').textContent = message;
}

function notify(message) {
  clearTimeout(noticeTimeout);
  $('notice').textContent = message;
  $('notice').hidden = false;
  noticeTimeout = setTimeout(() => { $('notice').hidden = true; }, 3200);
}

function showError(message) {
  $('error-message').textContent = message;
  $('error-banner').hidden = false;
}

function cancelDraft(reason) {
  resetCursorFeedback();
  swipeSidebarActions.reset();
  swipeIntentLock.left = swipeIntentLock.right = false;
  const hadDraft = !!engine.getSnapshot().line || !!mouseDraft || !!workspace?.transforming || !!workspace?.moving;
  selectionSnapshot = selectionGestures.cancel(reason);
  grabSnapshot = grabGestures.cancel(reason);
  workspace?.cancelTransform();
  snapshot = engine.cancel(reason);
  poseSnapshot = handPoses.reset();
  gripSnapshot = handGrips.reset();
  gripInputLock.left = gripInputLock.right = false;
  gripStartBlocked.left = gripStartBlocked.right = false;
  signalInputLock.left = signalInputLock.right = false;
  signalSnapshot = handSignals.reset(reason);
  fistRotationSnapshot = fistRotations.reset(reason);
  pendingSignals.length = 0;
  demoSignalMotion = null;
  demoFistMotion = null;
  demoGripSince.left = demoGripSince.right = null;
  swipeSnapshot = handSwipes.reset(reason);
  pendingSwipes.length = 0;
  demoPoseSince.left = demoPoseSince.right = null;
  demoMotion = null;
  mouseDraft = null;
  mousePointerId = null;
  movingPointerId = null;
  if (workspace?.moving) workspace.cancelMove();
  activeStyle = null;
  resetHandActions();
  dirty = true;
  updateCounts();
  return hadDraft;
}

function stopInput(reason = 'stopped', { keepError = false } = {}) {
  startGeneration += 1;
  cameraLoading = false;
  mode = 'idle';
  bodySession?.setMode('idle');
  demoWideOpen = false;
  tracker.stop();
  cancelDraft(reason);
  drawingLock = false;
  selectionLock = false;
  closePopovers();
  latestHands = { left: null, right: null };
  trackingQuality = null;
  resetCursorFeedback();
  updateTrackingQualityUI();
  lastFrameAt = 0;
  document.body.classList.remove('camera-active', 'demo-active');
  for (const id of ['camera-preview', 'hand-status', 'swipe-monitor', 'demo-tray', 'demo-left', 'demo-right', 'cursor-left', 'cursor-right', 'gesture-instruction']) $(id).hidden = true;
  $('camera-button').querySelector('span').textContent = 'Start camera';
  $('camera-button').querySelector('use').setAttribute('href', '#i-camera');
  $('camera-button').setAttribute('aria-label', 'Start camera');
  demo.left.pinched = demo.right.pinched = false;
  demoPointers.clear();
  updateDemoButtons();
  if (!keepError) $('error-banner').hidden = true;
  $('welcome').hidden = opened || lines.length > 0;
}

async function startCamera() {
  if (mode === 'camera' || cameraLoading) { stopInput(); return; }
  stopInput('mode-change');
  closePopovers();
  const generation = ++startGeneration;
  mode = 'camera';
  bodySession?.setMode('camera');
  cameraLoading = true;
  workspace?.enterHandMode();
  opened = true;
  $('welcome').hidden = true;
  $('hand-status').hidden = false;
  $('swipe-monitor').hidden = false;
  $('hand-status').classList.remove('demo-status');
  $('gesture-instruction').hidden = false;
  document.body.classList.add('camera-active');
  $('camera-button').querySelector('use').setAttribute('href', '#i-stop');
  $('camera-button').querySelector('span').textContent = 'Cancel';
  $('camera-button').setAttribute('aria-label', 'Stop or cancel camera');
  setInstruction('Waiting for camera permission…');
  try {
    await tracker.start(settings.cameraId || undefined);
    if (generation !== startGeneration) return;
    cameraLoading = false;
  } catch (error) {
    if (generation !== startGeneration || error?.name === 'AbortError') return;
    cameraLoading = false;
    if (mode === 'camera') {
      showError(error?.message || 'The camera could not start. Try practice mode while checking browser permissions.');
      stopInput('camera-error', { keepError: true });
    }
  }
}

function showPreview() {
  $('camera-preview').hidden = mode !== 'camera' || !tracker.running || !settings.preview;
}

async function refreshCameras() {
  try {
    const devices = await tracker.listCameras();
    const select = $('camera-select');
    select.replaceChildren(new Option('Default camera', ''));
    devices.forEach(device => select.add(new Option(device.label, device.deviceId)));
    if (devices.some(device => device.deviceId === settings.cameraId)) select.value = settings.cameraId;
  } catch { /* Browsers can limit enumeration before permission. */ }
}

function startDemo() {
  stopInput('mode-change');
  closePopovers();
  mode = 'demo';
  bodySession?.setMode('demo');
  workspace?.enterHandMode();
  opened = true;
  document.body.classList.add('demo-active');
  $('welcome').hidden = true;
  for (const id of ['demo-tray', 'demo-left', 'demo-right', 'hand-status', 'swipe-monitor', 'gesture-instruction']) $(id).hidden = false;
  $('hand-status').classList.add('demo-status');
  const y = innerHeight < 470 ? .66 : .52;
  demo.left = { x: .44, y, pinched: false, threeUp: false, grip: 0 };
  demo.right = { x: .56, y, pinched: false, threeUp: false, grip: 0 };
  $('demo-grip-controls').open = false;
  $('demo-swipe-controls').open = innerHeight > 600;
  updateDemoButtons();
  updateDemoHandles();
  updateDemoLayout();
  setInstruction('Pinch both handles, then drag them apart.');
}

function startMouse() {
  stopInput('mode-change');
  closePopovers();
  mode = 'mouse';
  opened = true;
  $('welcome').hidden = true;
  $('gesture-instruction').hidden = false;
  setInstruction(workspace?.tool === 'select' ? 'Hover over an item to select it. Drag to move; click empty space to clear the selection.' : `Drag anywhere to draw a ${workspace?.tool || 'line'}. Release to place it.`);
}

function updateDemoButtons() {
  for (const side of ['left', 'right']) {
    const button = $(`pinch-${side}`);
    button.setAttribute('aria-pressed', String(demo[side].pinched));
    button.firstChild.textContent = `${demo[side].pinched ? 'Open' : 'Pinch'} ${side} `;
    const calibrationButton = $(`calibration-pinch-${side}`);
    calibrationButton.setAttribute('aria-pressed', String(demo[side].pinched));
    calibrationButton.textContent = `${demo[side].pinched ? 'Open' : 'Pinch'} ${side}`;
    for (const prefix of ['demo', 'calibration']) {
      const poseButton = $(`${prefix}-three-${side}`);
      if (poseButton) poseButton.setAttribute('aria-pressed', String(!!demo[side].threeUp));
    }
    const gripControl = $(`demo-grip-${side}`);
    if (gripControl) gripControl.value = String(demo[side].grip);
  }
  const signalSide = $('demo-signal-hand')?.value === 'right' ? 'right' : 'left';
  if ($('demo-fist')) {
    const isFist = demo[signalSide].signal === 'fist';
    $('demo-fist').setAttribute('aria-pressed', String(isFist));
    $('demo-fist').textContent = isFist ? 'Open fist' : 'Make fist';
    for (const direction of ['cw', 'ccw']) $(`demo-fist-${direction}`).disabled = !isFist || !!demoSignalMotion;
  }
  $('calibration-demo-spread').setAttribute('aria-pressed', String(demoWideOpen));
  $('calibration-demo-spread').textContent = demoWideOpen ? 'Relax fingers' : 'Spread fingers';
}

function updateDemoHandles() {
  for (const side of ['left', 'right']) {
    $(`demo-${side}`).style.left = `${demo[side].x * 100}%`;
    $(`demo-${side}`).style.top = `${demo[side].y * 100}%`;
  }
}

function updateDemoLayout() {
  if (mode !== 'demo') return;
  const tray = $('demo-tray').getBoundingClientRect();
  document.body.style.setProperty('--demo-tray-bottom', `${Math.ceil(tray.bottom)}px`);
  // Layout events can put the practice controls over an idle drag handle. Keep
  // active input fixed; this runs on toggles/resize, never in the frame loop.
  if (demoMotion || demoSignalMotion || demoFistMotion || snapshot?.line
    || selectionSnapshot?.active || drawingLock || selectionLock
    || !(innerWidth > 0 && innerHeight > 0 && tray.width > 0 && tray.height > 0)) return;
  const width = innerWidth, height = innerHeight;
  const sampleOffsets = [[0, 0], ...Array.from({ length: 16 }, (_, index) => {
    const angle = index * Math.PI / 8; return [Math.cos(angle), Math.sin(angle)];
  })];
  const normalized = point => ({ x: point.x / width, y: point.y / height });
  const overlapsTray = (point, radius) => {
    const x = Math.max(tray.left, Math.min(tray.right, point.x));
    const y = Math.max(tray.top, Math.min(tray.bottom, point.y));
    return Math.hypot(point.x - x, point.y - y) < radius;
  };
  const clearCircle = (point, radius) => point.x >= radius && point.x <= width - radius
    && point.y >= radius && point.y <= height - radius && !overlapsTray(point, radius)
    && sampleOffsets.every(([x, y]) => exposedCanvasAt(normalized({ x: point.x + x * radius, y: point.y + y * radius })));
  let changed = false;
  for (const side of ['left', 'right']) {
    const hand = demo[side];
    if (hand.pinched || snapshot?.hands?.[side]?.pinched || hand.signal
      || grabSnapshot?.[side]?.owned || grabSnapshot?.active && grabSnapshot.hand === side
      || demoPointers.has(side)) continue;
    const bounds = $(`demo-${side}`).getBoundingClientRect();
    const radius = Math.max(bounds.width || 64, bounds.height || 64) / 2 + 4;
    const origin = { x: hand.x * width, y: hand.y * height };
    if (!overlapsTray(origin, radius) || clearCircle(origin, radius)) continue;
    // Include exact panel-edge positions, then a bounded grid for other UI
    // blockers. Sort by distance so relocation stays near the user's pointer.
    const step = Math.max(24, Math.ceil(Math.sqrt(width * height / 600)));
    const xs = new Set([origin.x, radius, width - radius, 4, width - 4, tray.left - radius, tray.right + radius]);
    const ys = new Set([origin.y, radius, height - radius, 4, height - 4, tray.top - radius, tray.bottom + radius]);
    for (let x = radius; x <= width - radius; x += step) xs.add(x);
    for (let y = radius; y <= height - radius; y += step) ys.add(y);
    const candidates = [];
    for (const x of xs) for (const y of ys) {
      if (x >= 4 && x <= width - 4 && y >= 4 && y <= height - 4) {
        candidates.push({ x, y, distance: (x - origin.x) ** 2 + (y - origin.y) ** 2 });
      }
    }
    candidates.sort((a, b) => a.distance - b.distance);
    let nearestVisible = null, next = null;
    for (const candidate of candidates) {
      if (!exposedCanvasAt(normalized(candidate))) continue;
      nearestVisible ??= candidate;
      if (clearCircle(candidate, radius)) { next = candidate; break; }
    }
    // Very short screens may have room for only the center. Do not move again
    // on identical layout events if that is already the nearest exposed point.
    next ??= nearestVisible;
    if (next && next.distance > .01) {
      Object.assign(hand, normalized(next)); changed = true;
    }
  }
  if (changed) updateDemoHandles();
}

function simulatedPoses(hands, now) {
  const poses = {};
  for (const side of ['left', 'right']) {
    const hand = hands[side];
    const eligible = hand?.known && hand.pinched && demo[side].threeUp;
    if (!eligible) demoPoseSince[side] = null;
    else demoPoseSince[side] ??= now;
    const stable = eligible && now - demoPoseSince[side] >= HAND_POSE_DEFAULTS.stabilityMs;
    poses[side] = { known: !!hand?.known, threeUp: !!stable,
      pose: !hand?.known ? 'unknown' : !hand.pinched ? 'open' : stable ? 'pinch-three-up' : 'pinch' };
  }
  return poses;
}

function simulatedGrips(hands, now) {
  return Object.fromEntries(['left', 'right'].map(side => {
    const hand = hands[side], fingers = demo[side].grip;
    if (!hand?.known) { demoGripSince[side] = null; return [side, { known: false, closed: null, fingers: null, pose: 'unknown', point: null }]; }
    if (!hand.pinched || ![2, 3].includes(fingers)) {
      demoGripSince[side] = null;
      return [side, { known: true, closed: false, fingers: null, pose: 'none', point: { x: hand.x, y: hand.y } }];
    }
    demoGripSince[side] ??= now;
    if (now - demoGripSince[side] < 120) return [side, { known: false, closed: null, fingers: null,
      pose: 'unknown', point: { x: hand.x, y: hand.y }, reason: 'stabilizing', settling: true, candidateFingers: fingers }];
    return [side, { known: true, closed: true, fingers, pose: fingers === 2 ? 'thumb-two' : 'thumb-three', point: { x: hand.x, y: hand.y }, stable: true }];
  }));
}

const demoPalmSize = () => Math.max(36, Math.min(96, Math.min(innerWidth, innerHeight) * .16)) / innerHeight;
const swipeTotal = side => Object.values(swipeTotals[side]).reduce((total, value) => total + value, 0);

function updateSwipeFeedback() {
  const live = ['camera', 'demo'].includes(mode) && !backgrounded && !cameraLoading;
  const canvasOwns = drawingLock || selectionLock || selectionSnapshot?.active;
  const bodyControls = bodySession?.getControlState?.();
  for (const side of ['left', 'right']) {
    const state = swipeSnapshot?.[side];
    const hand = snapshot?.hands[side];
    const last = lastSwipes[side];
    const resultAge = performance.now() - (last?.actionAt ?? -Infinity);
    const actionResult = last?.action && last.source === (mode === 'demo' ? 'simulated' : 'camera')
      && resultAge >= 0 && resultAge < 2200 ? last : null;
    const feedback = swipeFeedback({ swipe: state, hand, pose: poseSnapshot?.[side], live,
      loading: cameraLoading, paused: backgrounded, canvasOwns,
      bodyBlocked: bodyControls?.blocked ?? !!bodySession?.blocked, bodyRecovering: !!bodyControls?.recovering,
      minimumEnergy: settings.calibration.swipeActionEnergy, actionResult,
      buttonCaptured: !!actionSnapshot?.[side]?.capturedTargetId,
      holdFired: !!actionSnapshot?.[side]?.holdFired,
      holdProgress: actionSnapshot?.[side]?.holdProgress || 0, hovered: !!hoverTargets[side],
      grabOwned: !!grabSnapshot?.[side]?.owned,
      grabActive: grabSnapshot?.active && grabSnapshot.hand === side,
      grabPaused: grabSnapshot?.state === 'paused' && grabSnapshot.hand === side,
      gripReserved: gripInputLock[side],
      grip: gripSnapshot?.[side],
      signal: signalSnapshot?.[side], fistRotation: fistRotationSnapshot?.[side],
      signalReserved: signalInputLock[side],
    });
    const nodes = swipeFeedbackNodes[side];
    // Recognition emits once. The same stroke can still show a larger peak as
    // the hand follows through, and that last result remains after release.
    if (last && state?.state === 'detected' && last.direction === state.direction) {
      last.energy = Math.max(last.energy || 0, state.peakEnergy || 0);
    }
    for (const el of nodes.state) {
      const compact = (innerWidth <= 600 || innerHeight <= 470) && !!el.closest('#swipe-monitor,.demo-swipe-feedback');
      const label = compact ? feedback.chip || feedback.status : feedback.status;
      if (el.textContent !== label) el.textContent = label;
      viewUpdates.setDataset(el, 'state', state?.state || 'idle');
    }
    const waitingAction = swipeSidebarActions.waiting(side);
    const actionHint = bodyControls?.blocked || bodySession?.blocked || state?.active && state.paused ? feedback.hint
      : waitingAction ? `Keep moving: ${Math.floor((state?.peakEnergy || 0) * 100 + 1e-8)} / ${settings.calibration.swipeActionEnergy}% to ${waitingAction.direction === 'left' ? 'open' : 'close'} Layers.`
      : actionResult && !state?.active ? `${last.action === 'open-layers' ? 'Layers opened' : 'Layers closed'} · ${Math.floor(last.energy * 100 + 1e-8)}% energy. Open this hand before the next swipe.` : feedback.hint;
    trackingHealthFeedback[side] = { ...feedback, hint: actionHint };
    for (const el of nodes.reason) if (el.textContent !== actionHint) el.textContent = actionHint;
    for (const el of nodes.energy) {
      viewUpdates.setAttribute(el, 'aria-valuenow', feedback.percent);
      viewUpdates.setAttribute(el, 'aria-valuetext', feedback.meterText);
      viewUpdates.setDataset(el, 'state', feedback.tone);
    }
    for (const el of nodes['energy-fill']) viewUpdates.setStyle(el, 'width', `${feedback.fill * 100}%`);
    for (const el of nodes['energy-value']) viewUpdates.setText(el, `${feedback.percent}%`);
    const peakText = feedback.peakPercent > 0 ? `Peak ${feedback.peakPercent}%`
      : last ? `Last peak ${Math.floor((last.energy || 0) * 100 + 1e-8)}%` : 'Peak 0%';
    for (const el of nodes['energy-peak']) viewUpdates.setText(el, peakText);
    for (const el of nodes.last) {
      const value = last ? `${last.direction[0].toUpperCase() + last.direction.slice(1)} · ${last.source}` : 'No swipe yet';
      if (el.textContent !== value) el.textContent = value;
    }
    // One presentation result owns both labels. Pose recognition stays distinct
    // from action readiness instead of being overwritten by a second renderer.
    viewUpdates.setText($(`${side}-status`).querySelector('b'), feedback.chip);
    viewUpdates.setText($(`calibration-${side}-state`), feedback.chip);
    for (const el of nodes.total) viewUpdates.setText(el, swipeTotal(side));
    for (const direction of ['left', 'right', 'up', 'down']) {
      const el = $(`swipe-count-${side}-${direction}`);
      if (el) viewUpdates.setText(el, swipeTotals[side][direction]);
    }
  }
}

function recordSwipe(event) {
  if (!Object.hasOwn(swipeTotals, event.hand) || !Object.hasOwn(swipeTotals[event.hand], event.direction)) return;
  swipeTotals[event.hand][event.direction] += 1;
  lastSwipes[event.hand] = { direction: event.direction, source: mode === 'demo' ? 'simulated' : 'camera',
    energy: Math.max(0, Math.min(2, swipeSnapshot?.[event.hand]?.peakEnergy || 0)) };
  const label = `${event.hand === 'left' ? 'Left' : 'Right'} hand: ${event.direction} swipe detected`;
  $('swipe-announcement').textContent = `${label}. ${mode === 'demo' ? 'Simulated input. ' : ''}${['left', 'right'].includes(event.direction) ? `Sidebar action needs ${settings.calibration.swipeActionEnergy}% energy.` : 'Up/down reports feedback only.'}`;
  $('demo-swipe-result').textContent = `${label} · total ${swipeTotal(event.hand)}`;
  updateSwipeFeedback();
}

function recordSignal(event) {
  if (event.type !== 'fingerwave' || !Object.hasOwn(waveTotals, event.hand)) return;
  waveTotals[event.hand] += 1;
  const label = `${event.hand === 'left' ? 'Left' : 'Right'} finger wave detected · ${waveTotals[event.hand]}`;
  $('signal-announcement').textContent = `${label}. ${mode === 'demo' ? 'Simulated input. ' : ''}No command assigned.`;
  $('demo-signal-result').textContent = `${label}. ${mode === 'demo' ? 'Simulated · ' : ''}feedback only.`;
  for (const side of ['left', 'right']) {
    for (const el of document.querySelectorAll(`[data-wave-total="${side}"]`)) el.textContent = String(waveTotals[side]);
  }
}

function releaseDemoSignals(side = null) {
  for (const hand of side ? [side] : ['left', 'right']) {
    demo[hand].signal = null;
    demo[hand].rotationDegrees = 0;
  }
  if (!side || demoSignalMotion?.side === side) demoSignalMotion = null;
  if (!side || demoFistMotion?.side === side) demoFistMotion = null;
}

function startDemoSignal(kind) {
  if (mode !== 'demo') return;
  const side = $('demo-signal-hand').value === 'right' ? 'right' : 'left';
  const opening = kind === 'fist' && demo[side].signal === 'fist';
  cancelDraft('practice-signal');
  demo.left.pinched = demo.right.pinched = false;
  demoWideOpen = false;
  Object.assign(demo[side], { grip: 0, threeUp: false, signal: opening || kind === 'wave' ? 'open-palm' : 'fist', rotationDegrees: 0 });
  if (kind === 'wave') {
    demoSignalMotion = { side, started: null };
    $('demo-signal-result').textContent = `Simulating ${side} open–curl–open twice…`;
  } else $('demo-signal-result').textContent = opening ? 'Open palm · ready for another pose.' : 'Simulated fist. Try turning it clockwise or counterclockwise.';
  updateDemoButtons();
}

function stepDemoSignals(now) {
  if (demoSignalMotion) {
    demoSignalMotion.started ??= now;
    const elapsed = now - demoSignalMotion.started;
    const hand = demo[demoSignalMotion.side];
    hand.signal = (elapsed >= 260 && elapsed < 500) || (elapsed >= 760 && elapsed < 1000) ? 'fist' : 'open-palm';
    if (elapsed >= 1400) demoSignalMotion = null;
    updateDemoButtons();
  }
  if (demoFistMotion) {
    demoFistMotion.started ??= now;
    const amount = Math.min(1, Math.max(0, (now - demoFistMotion.started) / 180));
    demo[demoFistMotion.side].rotationDegrees = demoFistMotion.from + (demoFistMotion.to - demoFistMotion.from) * amount;
    if (amount === 1) demoFistMotion = null;
  }
}

async function addDemoLayers({ practice = false } = {}) {
  if (demoContentLoading) return;
  demoContentLoading = true;
  const inputGeneration = startGeneration;
  for (const button of document.querySelectorAll('[data-add-demo]')) button.disabled = true;
  try {
    cancelDraft('demo-content');
    const result = await workspace.addDemoContent({ width: innerWidth, height: innerHeight });
    if (!result?.ok) return;
    opened = true;
    $('welcome').hidden = true;
    // A delayed image decode must not restart practice after the user changes
    // input mode or exits. The workspace still owns the successfully added set.
    if (inputGeneration !== startGeneration) return;
    if (practice || mode !== 'camera') startDemo();
    if (mode === 'demo' && workspace.store.selected) {
      // Start with the image unobstructed; the swipe test is one disclosure away.
      $('demo-swipe-controls').open = false;
      updateDemoLayout();
      const g = geometry(workspace.store.selected, innerWidth, innerHeight);
      const gap = Math.min(g.width * .3, innerWidth * .07);
      demo.left.x = clamp((g.cx - gap) / innerWidth);
      demo.right.x = clamp((g.cx + gap) / innerWidth);
      demo.left.y = demo.right.y = clamp(g.cy / innerHeight);
      if (![demo.left, demo.right].every(exposedCanvasAt)) {
        // On short screens the practice tray sits beside the canvas. Place
        // handles in the exposed part of the selected frame when possible.
        const candidates = [];
        for (const dx of [0, -.2, .2, -.42, .42]) for (const dy of [0, -.2, .2, -.42, .42]) {
          const p = { x: (g.cx + g.width * dx) / innerWidth, y: (g.cy + g.height * dy) / innerHeight };
          if (exposedCanvasAt(p) && selectionContains(workspace.store.selected, p, innerWidth, innerHeight)) candidates.push(p);
        }
        let pair = null, span = 32;
        for (const a of candidates) for (const b of candidates) {
          const distance = Math.hypot((a.x - b.x) * innerWidth, (a.y - b.y) * innerHeight);
          if (distance > span) { span = distance; pair = a.x <= b.x ? [a, b] : [b, a]; }
        }
        if (pair) { Object.assign(demo.left, pair[0]); Object.assign(demo.right, pair[1]); }
      }
      updateDemoHandles();
    }
    notify(result.persistent === false ? 'Demo layers are ready for this session. Device storage is unavailable.'
      : result.reused ? 'Demo layers selected. Open Swipe test to try each direction.'
        : 'Four demo layers added. Undo removes the set. Try resizing the selected image.');
    dirty = true;
  } catch (error) { notify(error?.message || 'Demo content could not be added. Your canvas is unchanged.'); }
  finally {
    demoContentLoading = false;
    for (const button of document.querySelectorAll('[data-add-demo]')) button.disabled = false;
  }
}

function simulateSwipe(direction) {
  if (mode !== 'demo' || !['left', 'right', 'up', 'down'].includes(direction)) return;
  const side = $('demo-swipe-hand').value === 'right' ? 'right' : 'left';
  cancelDraft('practice-swipe');
  closePopovers('layers');
  $('demo-swipe-controls').open = false;
  $('demo-body-controls').open = false;
  $('demo-grip-controls').open = false;
  updateDemoLayout();
  demoWideOpen = false;
  demo.left.pinched = demo.right.pinched = false;
  demo.left.threeUp = demo.right.threeUp = false;
  demo.left.grip = demo.right.grip = 0;
  releaseDemoSignals();
  const distance = demoPalmSize() * innerHeight * 1.65;
  const dx = direction === 'left' ? -distance : direction === 'right' ? distance : 0;
  const dy = direction === 'up' ? -distance : direction === 'down' ? distance : 0;
  let path = null;
  for (const [x, y] of [[.5, .65], [.25, .6], [.75, .6], [.22, .45], [.78, .45], [.5, .48]]) {
    const start = { x: x - dx / innerWidth / 2, y: y - dy / innerHeight / 2 };
    const end = { x: x + dx / innerWidth / 2, y: y + dy / innerHeight / 2 };
    const samples = Array.from({ length: 9 }, (_, i) => ({ x: start.x + (end.x - start.x) * i / 8, y: start.y + (end.y - start.y) * i / 8 }));
    if (samples.every(p => p.x > .04 && p.x < .96 && p.y > .1 && p.y < .88 && exposedCanvasAt(p))) { path = { start, end }; break; }
  }
  if (!path) { notify('Make more room on the canvas to run the swipe test.'); updateDemoButtons(); return; }
  Object.assign(demo[side], path.start, { threeUp: true });
  demoMotion = { side, direction, ...path, started: null, lastFrameAt: null, restartCount: 0, previousCount: swipeTotal(side) };
  $('demo-swipe-result').textContent = `Simulating ${side} hand ${direction} swipe…`;
  updateDemoButtons(); updateDemoHandles();
}

function stepDemoMotion(now) {
  const motion = demoMotion;
  if (!motion) return;
  // A stalled animation must not skip the open/pinch evidence that the real
  // recognizers require. Retry this path from open after the same gap limit
  // used for camera observations; completed or externally cancelled scripts
  // remain null and cannot be restarted by a later display frame.
  if (motion.lastFrameAt !== null && now - motion.lastFrameAt > handSwipes.options.maxGapMs) {
    const alreadyRecognized = swipeTotal(motion.side) > motion.previousCount;
    cancelDraft('practice-frame-gap');
    if (alreadyRecognized) {
      // Recognition can precede a higher sidebar energy threshold. Replaying
      // that partially completed script would count a second swipe from one
      // test-button click, even though only one sidebar action eventually runs.
      demo.left.pinched = demo.right.pinched = false;
      demo.left.threeUp = demo.right.threeUp = false;
      const message = ['left', 'right'].includes(motion.direction)
        ? 'Swipe recognized. Practice playback paused before the action finished. Run the swipe test again.'
        : 'Swipe recognized. Practice playback paused. Run the swipe test again when ready.';
      $('demo-swipe-result').textContent = message;
      notify(message);
      updateDemoButtons(); updateDemoHandles();
      return;
    }
    if (motion.restartCount >= 2) {
      demo.left.pinched = demo.right.pinched = false;
      demo.left.threeUp = demo.right.threeUp = false;
      const message = 'The browser is pausing practice animation. Try the manual hand controls or keep this tab active.';
      $('demo-swipe-result').textContent = message;
      notify(message);
      updateDemoButtons(); updateDemoHandles();
      return;
    }
    motion.restartCount += 1;
    motion.started = now;
    demoMotion = motion;
  }
  motion.lastFrameAt = now;
  motion.started ??= now;
  const elapsed = now - motion.started;
  const hand = demo[motion.side];
  hand.pinched = elapsed >= 180 && elapsed < 970;
  const amount = Math.max(0, Math.min(1, (elapsed - 500) / 320));
  hand.x = motion.start.x + (motion.end.x - motion.start.x) * amount;
  hand.y = motion.start.y + (motion.end.y - motion.start.y) * amount;
  updateDemoButtons(); updateDemoHandles();
  if (elapsed >= 1150) {
    demoMotion = null;
    if (swipeTotal(motion.side) === motion.previousCount) $('demo-swipe-result').textContent = 'No swipe matched. Open your hand and try the test again.';
  }
}

function resetCursorFeedback() {
  cursorFeedback.reset();
  cursorPresentation = { left: null, right: null };
  for (const side of ['left', 'right']) $(`cursor-${side}`).hidden = true;
}

function trackingQualityText() {
  if (mode === 'demo') return 'Practice uses simulated hands. Lighting feedback needs the camera.';
  if (mode !== 'camera' || cameraLoading) return cameraLoading ? 'Checking camera lighting…' : 'Start the camera to check lighting.';
  if (backgrounded || document.hidden) return 'Camera connected · tracking paused while this tab is away.';
  if (!trackingQuality?.available) return 'Lighting feedback unavailable. Keep your full hand in view.';
  const assisted = trackingQuality.assistApplied ? ' Brightness assist is active.'
    : trackingQuality.assistEnabled && trackingQuality.assistSupported === false ? ' Brightness assist is unavailable in this browser.' : '';
  if (trackingQuality.level === 'dark') return `Very low light. Add light in front of your hands.${assisted}`;
  if (trackingQuality.level === 'dim') return `Dim camera image. A light facing your hands can help.${assisted}`;
  return 'Camera brightness looks sufficient. Keep fingers and wrist inside the camera view.';
}

function updateTrackingQualityUI() {
  const text = trackingQualityText();
  const readout = $('tracking-quality-status');
  if (readout && readout.textContent !== text) readout.textContent = text;
  const warning = $('tracking-quality-hint');
  if (!warning) return;
  const low = mode === 'camera' && !cameraLoading && !backgrounded && !document.hidden
    && trackingQuality?.available && ['dark', 'dim'].includes(trackingQuality.level);
  viewUpdates.setProperty(warning, 'hidden', !low);
  if (low && warning.textContent !== text) warning.textContent = text;
}

function updateGestureUI(now = performance.now(), observe = true) {
  const bodyControls = bodySession?.getControlState?.();
  const waitingForSwipeOpen = side => swipeIntentLock[side]
    && snapshot?.hands[side]?.known === true && snapshot.hands[side].pinched === true
    && !swipeSnapshot?.[side]?.owned && !swipeSnapshot?.[side]?.active
    && (swipeSnapshot?.[side]?.state === 'cancelled' || swipeSnapshot?.[side]?.armed === false);
  const pointerLive = ['camera', 'demo'].includes(mode) && !cameraLoading && !backgrounded && !document.hidden && !bodySession?.blocked;
  if (!pointerLive) resetCursorFeedback();
  else if (observe) {
    const observed = Object.fromEntries(['left', 'right'].map(side => {
      const hand = snapshot.hands[side];
      return [side, hand ? { ...hand, ...(pointerSnapshot[side] || {}) } : null];
    }));
    cursorPresentation = cursorFeedback.update(observed, now);
  } else cursorPresentation = cursorFeedback.getSnapshot(now);
  updateTrackingQualityUI();
  if (!snapshot) return;
  if (!cameraLoading) {
    const holdingMenu = ['left', 'right'].some(side => actionSnapshot?.[side]?.holdProgress > .12);
    const holdingButton = ['left', 'right'].some(side => actionSnapshot?.[side]?.clickEligible);
    const overButton = ['left', 'right'].some(side => hoverTargets[side]);
    const singleHand = !!snapshot.hands.left !== !!snapshot.hands.right;
    const panelOpen = !!document.querySelector('.popover:not([hidden])') || workspace?.isOpen;
    const shapeName = activeStyle?.type || workspace?.item(workspace.editingId)?.type
      || (workspace?.tool === 'select' ? 'item' : workspace?.tool || 'line');
    const gestureMessage = snapshot.message.replace(/\bline\b/gi, word =>
      word[0] === word[0].toUpperCase() ? shapeName[0].toUpperCase() + shapeName.slice(1) : shapeName);
    const selected = workspace?.store.selected;
    const selectedReady = selected?.visible && !workspace?.editingId;
    const layersOpen = !workspace?.isOpen || workspace.ui.panel === 'layers';
    const experimentalGrip = ['left', 'right'].some(side => gripSnapshot?.[side]?.known && gripSnapshot[side].closed && gripSnapshot[side].fingers === 3);
    const waveInProgress = ['left', 'right'].some(side => signalSnapshot?.[side]?.waveState === 'waving');
    const fistVisible = ['left', 'right'].some(side => signalSnapshot?.[side]?.fist === true);
    const activeSwipe = ['left', 'right'].map(side => swipeSnapshot?.[side]).find(swipe => swipe?.active);
    const insufficientSwipe = ['left', 'right'].map(side => swipeSnapshot?.[side]).find(swipe =>
      !swipe?.active && ['insufficient', 'detected'].includes(swipe?.outcome)
        && (swipe.peakEnergy || 0) * 100 + 1e-8 < settings.calibration.swipeActionEnergy);
    setInstruction(bodySession?.blocked ? bodyControls?.recovering
      ? 'Recovering hand controls. Keep one clear body steady, then open your hands before retrying.'
      : 'Hand controls paused: body ownership is uncertain. Show one clear body, or click Use hands only.'
      : grabSnapshot?.active ? grabSnapshot.message
      : selectionSnapshot?.active ? selectionSnapshot.message
      : snapshot.line ? gestureMessage
      : drawingLock || selectionLock ? 'Open both pinches to use the controls.'
      : ['left', 'right'].some(side => grabSnapshot?.[side]?.owned) ? 'Grab cancelled. Open that hand to use it again.'
      : activeSwipe ? activeSwipe.paused
        ? `Swipe paused at ${Math.floor((activeSwipe.peakEnergy || 0) * 100 + 1e-8)}%. Bring the wrist back into view; unseen movement adds no energy.`
        : `Swipe ready: move left to open Layers or right to close. ${Math.floor((activeSwipe.energy || 0) * 100 + 1e-8)}% / ${settings.calibration.swipeActionEnergy}% energy. Brief pinch changes are allowed.`
      : experimentalGrip ? 'Three fingers + thumb detected. Experimental pose; no action assigned.'
      : gripInputLock.left || gripInputLock.right ? 'Open the grip, aim over an item, then touch thumb, index, and middle to grab.'
      : ['left', 'right'].some(side => swipeSnapshot?.[side]?.owned) ? 'Swipe recognized or in progress. Open that hand to reset.'
      : insufficientSwipe ? `Not enough swipe energy: ${Math.floor((insufficientSwipe.peakEnergy || 0) * 100 + 1e-8)}% / ${settings.calibration.swipeActionEnergy}%. Open your hand and try again.`
      : ['left', 'right'].some(waitingForSwipeOpen) ? 'Swipe interrupted. Open thumb and index fully, then pinch with three fingers up and wait for Swipe ready.'
      : waveInProgress ? 'Finger wave: keep the wrist still and thumb free. Open, curl, and reopen twice.'
      : fistVisible ? 'Fist detected. Turn it clockwise or counterclockwise in the camera view. Feedback only.'
      : ['left', 'right'].some(side => swipeSnapshot?.[side]?.state === 'ready' && poseSnapshot?.[side]?.supported === false) ? 'Keep three fingers extended and steady. Wait for Swipe ready before moving.'
      : ['left', 'right'].some(side => swipeSnapshot?.[side]?.state === 'ready') ? 'Swipe mode: left opens Layers; right closes. Reach the energy threshold. Open to finish.'
      : holdingMenu ? holdingButton ? 'Release to click, or hold 3 seconds for this hand’s menu.' : 'Keep holding to open this hand’s menu.'
      : selectedReady && layersOpen && !overButton ? 'One hand: thumb + index + middle to grab. Two index pinches: resize. Left open: rotate. Right open: drop.'
      : panelOpen || overButton ? 'Pinch once, then release to click. Pull away or spread fingers to free the pointer.'
      : singleHand ? 'Pinch a button to click. Hold 3s: left Workspace, right Draw.'
      : workspace?.editingId ? 'Resize selected item: pinch both hands, move, then open both.'
      : workspace?.tool === 'select' ? selectedReady
        ? 'Selection stays in place. Pinch both hands inside its blue border to resize.'
        : 'Move either hand pointer over an item to select it. No pinch needed.'
      : `${gestureMessage} Hold 3s: left Workspace, right Draw.`);
  }
  for (const side of ['left', 'right']) {
    const hand = snapshot.hands[side];
    const chip = $(`${side}-status`);
    viewUpdates.setClass(chip, 'tracked', !!hand);
    viewUpdates.setClass(chip, 'pinched', !!hand?.pinched);
    const grip = gripSnapshot?.[side];
    viewUpdates.setDataset(chip, 'pose', poseSnapshot[side]?.pose || 'unknown');
    const cursor = $(`cursor-${side}`);
    const presentation = cursorPresentation[side];
    viewUpdates.setProperty(cursor, 'hidden', !presentation || !pointerLive);
    viewUpdates.setClass(cursor, 'tracking-gap', presentation?.state === 'paused');
    viewUpdates.setClass(cursor, 'grip-closed', !!hand && grip?.known === true && grip.closed === true);
    viewUpdates.setClass(cursor, 'grip-settling', !!hand && (grip?.settling === true || grip?.transitioning === true));
    if (!hand && presentation && pointerLive) {
      viewUpdates.setStyle(cursor, 'left', `${presentation.x * 100}%`);
      viewUpdates.setStyle(cursor, 'top', `${presentation.y * 100}%`);
      viewUpdates.setDataset(cursor, 'targetId', '');
      for (const name of ['pinched', 'sticky', 'counting-hold']) viewUpdates.setClass(cursor, name, false);
      viewUpdates.setClass(cursor, 'paused', true);
      viewUpdates.setStyle(cursor, '--hold-progress', '0');
      viewUpdates.setText(cursor.querySelector('.cursor-label'), 'TRACKING PAUSED');
    }
    if (presentation) {
      viewUpdates.setClass(cursor, 'edge-bottom', presentation.y * innerHeight > innerHeight - 85);
      viewUpdates.setClass(cursor, 'edge-left', presentation.x * innerWidth < 110);
      viewUpdates.setClass(cursor, 'edge-right', presentation.x * innerWidth > innerWidth - 110);
    }
    if (hand) {
      const action = actionSnapshot?.[side];
      const swipe = swipeSnapshot?.[side];
      const signal = signalSnapshot?.[side], rotation = fistRotationSnapshot?.[side];
      const pointer = pointerSnapshot[side] || hand;
      const progress = action?.holdProgress || 0;
      const remaining = Math.max(0, 3 - progress * 3);
      viewUpdates.setStyle(cursor, 'left', `${pointer.x * 100}%`);
      viewUpdates.setStyle(cursor, 'top', `${pointer.y * 100}%`);
      viewUpdates.setDataset(cursor, 'targetId', pointer.targetId || '');
      viewUpdates.setClass(cursor, 'pinched', hand.pinched);
      viewUpdates.setClass(cursor, 'sticky', !!pointer.sticky && !!hoverTargets[side]);
      viewUpdates.setClass(cursor, 'paused', snapshot.state === 'paused' || selectionSnapshot?.state === 'paused'
        || (grabSnapshot?.hand === side && grabSnapshot.state === 'paused'));
      viewUpdates.setClass(cursor, 'counting-hold', progress > .12 && progress < 1);
      viewUpdates.setStyle(cursor, '--hold-progress', String(progress * 100));
      viewUpdates.setText(cursor.querySelector('.cursor-label'), grabSnapshot?.[side]?.owned
        ? grabSnapshot.active ? grabSnapshot.state === 'paused' ? 'GRAB PAUSED' : 'DRAG · OPEN TO DROP' : 'OPEN TO RESET'
        : snapshot.line ? snapshot.state === 'paused' ? 'DRAWING PAUSED'
          : `${(activeStyle?.type || workspace?.tool || 'line').toUpperCase()} · OPEN TO PLACE`
        : drawingLock ? 'TWO HANDS · OPEN TO RESET'
        : selectionSnapshot?.active
        ? selectionSnapshot.state === 'paused' ? 'TRACKING PAUSED'
          : side === 'right' ? `${selectionSnapshot.mode === 'rotate' ? 'ROTATE' : 'RESIZE'} · OPEN TO DROP`
            : selectionSnapshot.mode === 'rotate' ? 'PINCH TO RESIZE' : 'OPEN TO ROTATE'
        : swipe?.active ? swipe.paused ? `SWIPE PAUSED · ${Math.floor((swipe.peakEnergy || 0) * 100 + 1e-8)}%`
          : swipe.energy > .04 || swipe.window || swipe.state === 'tracking' || swipe.state === 'detected'
            ? `SWIPING · ${Math.floor((swipe.energy || 0) * 100 + 1e-8)}%` : 'SWIPE READY'
        : swipe?.owned ? swipe.state === 'detected' ? `${swipe.direction.toUpperCase()} · OPEN TO RESET`
          : swipe.state === 'tracking' ? 'SWIPING…' : 'OPEN TO RESET'
        : grip?.known && grip.closed ? grip.fingers === 3 ? '3 + THUMB · TEST' : '2 + THUMB · OPEN TO RETRY'
        : grip?.settling || grip?.transitioning ? `${grip.candidateFingers === 3 ? '3' : '2'} + THUMB · STEADY`
        : waitingForSwipeOpen(side) ? 'OPEN TO RESET SWIPE'
        : rotation?.active && rotation.direction ? `FIST ${rotation.direction === 'clockwise' ? '↻' : '↺'} ${Math.round(Math.abs(rotation.angleDegrees))}°`
        : signal?.waveState === 'detected' ? 'FINGER WAVE'
        : signal?.waveState === 'waving' ? `WAVE · ${signal.cycles || 0}/2`
        : signal?.fist ? 'FIST · TURN TO TEST'
        : progress > .12 && progress < 1 ? `MENU IN ${remaining.toFixed(1)}s`
        : action?.clickEligible ? 'RELEASE TO CLICK'
        : hoverTargets[side] ? `${side.toUpperCase()} · PINCH TO CLICK`
        : pointer.released ? 'POINTER FREE'
        : swipe?.state === 'ready' ? poseSnapshot?.[side]?.supported === false ? 'STEADY THREE FINGERS' : 'SWIPE READY'
        : `${side.toUpperCase()}${hand.pinched ? ' · HELD' : ''}`);
    }
  }
  updateCalibrationReadouts();
  updateSwipeFeedback();
  updateCounts();
}

function resetHandActions() {
  actionEpoch += 1;
  handActions.reset();
  stickyTargets.reset();
  pointerSnapshot = { left: null, right: null };
  actionSnapshot = handActions.getSnapshot();
  pendingActions.length = 0;
  clearHoverTargets();
}

function clearHoverTargets() {
  for (const side of ['left', 'right']) setHoverTarget(side, null, false);
}

function setHoverTarget(side, target, pressed) {
  if (hoverTargets[side] !== target) {
    viewUpdates.setClass(hoverTargets[side], `gesture-hover-${side}`, false);
    viewUpdates.setClass(hoverTargets[side], `gesture-pressed-${side}`, false);
    hoverTargets[side] = target;
  }
  viewUpdates.setClass(target, `gesture-hover-${side}`, !!target);
  viewUpdates.setClass(target, `gesture-pressed-${side}`, !!target && pressed);
}

function actionable(element) {
  return !!element && element.isConnected && !element.disabled
    && !element.closest('[hidden],[inert]') && element.getClientRects().length > 0
    && element.matches('[data-gesture-click],[data-hand-target]');
}

function targetAt(hand) {
  if (!hand || !Number.isFinite(hand.x) || !Number.isFinite(hand.y)) return null;
  const elements = document.elementsFromPoint(hand.x * innerWidth, hand.y * innerHeight);
  for (const element of elements) {
    // Practice handles represent the pointer itself, so look immediately below them.
    if (element.closest('.demo-handle')) continue;
    const control = element.closest('[data-gesture-click],[data-hand-target]');
    return actionable(control) ? control : null;
  }
  return null;
}

function visibleControlRect(control) {
  const rect = control.getBoundingClientRect();
  let left = Math.max(0, rect.left), top = Math.max(0, rect.top);
  let right = Math.min(innerWidth, rect.left + rect.width), bottom = Math.min(innerHeight, rect.top + rect.height);
  for (let parent = control.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    const clipsX = /^(auto|scroll|hidden|clip)$/.test(style.overflowX);
    const clipsY = /^(auto|scroll|hidden|clip)$/.test(style.overflowY);
    if (!clipsX && !clipsY) continue;
    const bounds = parent.getBoundingClientRect();
    const x = bounds.left + (parent.clientLeft || 0), y = bounds.top + (parent.clientTop || 0);
    const width = Number.isFinite(parent.clientWidth) ? parent.clientWidth : bounds.width;
    const height = Number.isFinite(parent.clientHeight) ? parent.clientHeight : bounds.height;
    if (clipsX) { left = Math.max(left, x); right = Math.min(right, x + width); }
    if (clipsY) { top = Math.max(top, y); bottom = Math.min(bottom, y + height); }
  }
  return [left, top, right, bottom].every(Number.isFinite) && right > left && bottom > top
    ? { left, top, width: right - left, height: bottom - top } : null;
}

function scanVisibleButtonTargets() {
  const targets = [];
  for (const control of document.querySelectorAll('[data-gesture-click],[data-hand-target]')) {
    if (!actionable(control)) continue;
    const rect = visibleControlRect(control);
    if (!rect) continue;
    const center = { x: (rect.left + rect.width / 2) / innerWidth, y: (rect.top + rect.height / 2) / innerHeight };
    // Hidden, disabled, or covered buttons must never retain a hand pointer.
    if (targetAt(center) !== control) continue;
    targets.push({ id: control.id, left: rect.left, top: rect.top, width: rect.width, height: rect.height });
  }
  return targets;
}

let buttonTargetCache = null;
function visibleButtonTargets() {
  buttonTargetCache ||= new viewUpdates.TargetGeometryCache({ readTargets: scanVisibleButtonTargets, document,
    window: typeof window === 'undefined' ? undefined : window });
  return buttonTargetCache.get();
}

function getCanvasPerformance() {
  return { ...viewUpdates.getDiagnostics(), targets: buttonTargetCache?.getDiagnostics() || null };
}

function exposedCanvasAt(hand) {
  if (!hand || !Number.isFinite(hand.x) || !Number.isFinite(hand.y)) return false;
  // A panel's plain background is a blocker too, even when it has no button.
  const top = document.elementsFromPoint(hand.x * innerWidth, hand.y * innerHeight)
    .find(element => !element.closest('.demo-handle,.hand-cursor'));
  return top === canvas;
}

function processHands(hands, now) {
  if (backgrounded || document.hidden) return;
  const processingStartedAt = viewUpdates.now();
  const previousArtwork = viewUpdates.artworkKey(snapshot, selectionSnapshot);
  const previousSwipeIntent = { ...swipeIntentLock };
  // A supported swipe start reserves this hand before travel claims it.
  // Apparent release must not transfer it to another gesture recognizer.
  const previousSwipeOwned = Object.fromEntries(['left', 'right'].map(side => [side, !!(swipeSnapshot?.[side]?.active || swipeSnapshot?.[side]?.owned)]));
  const previousGrabOwned = Object.fromEntries(['left', 'right'].map(side => [side, !!grabSnapshot?.[side]?.owned]));
  const previousGripLock = { ...gripInputLock };
  const previousSignalLock = { ...signalInputLock };
  const swipeInProgress = previousSwipeOwned.left || previousSwipeOwned.right;
  const wasGrabbing = !!grabSnapshot?.active;
  const aspect = mode === 'demo' ? innerWidth / innerHeight : $('webcam').videoWidth / $('webcam').videoHeight;
  const panelOpen = !!document.querySelector('.popover:not([hidden])') || workspace?.isOpen;
  const transformPanelBlocked = !!document.querySelector('.popover:not([hidden]):not(#layers-panel)');
  const wasDrawing = !!snapshot?.line;
  const wasTransforming = !!selectionSnapshot?.active;
  const selected = workspace?.store.selected;
  const transformEnabled = !!selected?.visible && !workspace?.editingId && !wasDrawing && !transformPanelBlocked && !cameraLoading;
  const selectionZone = transformEnabled && !workspace?.moving && ['left', 'right'].every(side =>
    exposedCanvasAt(hands[side]) && selectionContains(selected, hands[side], innerWidth, innerHeight));
  const rawTargets = {};
  for (const side of ['left', 'right']) rawTargets[side] = targetAt(hands[side]);
  const rawGrips = {}, rawSignals = {}, threeUp = {}, swipeCandidates = {};
  for (const side of ['left', 'right']) {
    threeUp[side] = mode === 'demo' ? demo[side].threeUp : classifyThreeFingers(hands[side], aspect).threeUp === true;
    rawSignals[side] = classifyHandSignal(hands[side], aspect);
    if (!previousSwipeOwned[side]) {
      if (threeUp[side]) signalInputLock[side] = false;
      else if (rawSignals[side].known && rawSignals[side].pose === 'fist') signalInputLock[side] = true;
      else if (rawSignals[side].known) signalInputLock[side] = false;
      else if (mode === 'demo' && !demo[side].signal) signalInputLock[side] = false;
    }
    rawGrips[side] = mode === 'demo'
      ? { known: true, closed: demo[side].pinched && [2, 3].includes(demo[side].grip) }
      : classifyHandGrip(hands[side], aspect);
    // Reserve the gesture on positive geometry before its stability timer, so
    // the shorter ordinary pinch debounce cannot start a competing action.
    // An uncommitted grip candidate is contradicted by visibly extended middle,
    // ring and pinky fingers, even when projected tip contact stays ambiguous.
    // Actual grab ownership still requires its own release and cannot transfer.
    if (!previousSwipeOwned[side] && !previousGrabOwned[side] && threeUp[side]) {
      gripInputLock[side] = false;
      gripStartBlocked[side] = false;
    } else if (!previousSwipeOwned[side] && (rawGrips[side].known && rawGrips[side].closed || rawGrips[side].transitioning === true)) {
      if (!gripInputLock[side]) gripStartBlocked[side] = previousSwipeOwned[side]
        || !!actionSnapshot?.[side]?.capturedTargetId || !!actionSnapshot?.[side]?.holdFired
        || !!rawTargets[side] || !exposedCanvasAt(hands[side])
        || wasDrawing || drawingLock || wasTransforming || selectionLock || transformPanelBlocked;
      gripInputLock[side] = true;
    }
    const rawPinch = hands[side] && Number.isFinite(hands[side].ratio) && hands[side].ratio <= engine.options.pinchThreshold;
    // Resolve the current sticky button first. Three raised fingers are also
    // a natural button-click posture and cannot steal a button-origin pinch.
    swipeCandidates[side] = threeUp[side] && rawPinch && !wasDrawing && !wasTransforming && !drawingLock && !selectionLock
      && !gripInputLock[side] && !signalInputLock[side]
      && !actionSnapshot?.[side]?.capturedTargetId && !actionSnapshot?.[side]?.holdFired;
  }
  const gripInProgress = wasGrabbing || previousGrabOwned.left || previousGrabOwned.right
    || previousGripLock.left || previousGripLock.right || gripInputLock.left || gripInputLock.right
    || previousSignalLock.left || previousSignalLock.right || signalInputLock.left || signalInputLock.right;
  const reserved = side => previousSwipeIntent[side] || swipeIntentLock[side] || previousSwipeOwned[side] || previousGrabOwned[side] || previousGripLock[side] || gripInputLock[side]
    || previousSignalLock[side] || signalInputLock[side];
  const pointerHands = {};
  for (const side of ['left', 'right']) pointerHands[side] = hands[side] && !reserved(side)
    ? { ...hands[side], pinched: snapshot?.hands[side]?.known ? snapshot.hands[side].pinched : undefined } : null;
  pointerSnapshot = stickyTargets.update(pointerHands, {
    width: innerWidth, height: innerHeight,
    targets: visibleButtonTargets(),
    hitTargets: Object.fromEntries(['left', 'right'].map(side => [side, reserved(side) ? null : rawTargets[side]?.id || null])),
    suppressed: wasDrawing || drawingLock || wasTransforming || selectionLock || cameraLoading,
  });
  const targets = {};
  for (const side of ['left', 'right']) {
    const pointer = pointerSnapshot[side];
    const target = pointer?.targetId ? $(pointer.targetId) : null;
    // Geometry is cached; active capture still uses a current visibility/hit
    // check so a covered, moved, hidden or removed button loses ownership now.
    targets[side] = target && actionable(target) && targetAt(pointer) === target ? target : null;
    if (target && !targets[side]) {
      buttonTargetCache?.invalidate('active-target-unavailable');
      pointerSnapshot[side] = hands[side] ? { ...hands[side], targetId: null, sticky: false, released: true } : null;
    }
  }
  for (const side of ['left', 'right']) if (swipeCandidates[side] && !rawTargets[side] && !targets[side]) swipeIntentLock[side] = true;
  const pressInProgress = ['left', 'right'].some(side => actionSnapshot?.[side]?.capturedTargetId != null);
  // A stationary, ready swipe has not used the pinch. A second thumb/index
  // pinch joining it belongs to drawing before either menu/pose timer can win.
  // Keep actual stroke, button, grab and selection ownership through release.
  const swipeClaimed = ['left', 'right'].some(side => swipeSnapshot?.[side]?.owned
    || swipeSnapshot?.[side]?.active && swipeSnapshot[side].window);
  const canvasPairAvailable = !gripInProgress && !swipeClaimed && !wasTransforming
    && !selectionLock && !selectionZone && !cameraLoading && !panelOpen
    && !targets.left && !targets.right && !pressInProgress
    && !['left', 'right'].some(side => rawGrips[side]?.closed === true
      || rawGrips[side]?.transitioning || rawSignals[side]?.pose === 'fist')
    && !['left', 'right'].some(side => actionSnapshot?.[side]?.holdFired);
  const canvasDrawingAvailable = canvasPairAvailable && workspace?.canDraw;
  const pairedPinches = canvasPairAvailable && ['left', 'right'].every(side => {
    const hand = hands[side];
    const boundary = snapshot?.hands[side]?.known && snapshot.hands[side].pinched
      ? engine.options.releaseThreshold : engine.options.pinchThreshold;
    const pinched = snapshot?.hands[side]?.known && snapshot.hands[side].pinched
      ? hand?.ratio < boundary : hand?.ratio <= boundary;
    return hand && Number.isFinite(hand.ratio) && hand.ratio >= 0 && pinched
      && exposedCanvasAt(hand);
  }) && (!engine.options.requireTogether && workspace?.canDraw
    || Math.hypot(hands.left.x - hands.right.x, hands.left.y - hands.right.y) <= engine.options.togetherThreshold);
  if (pairedPinches) drawingLock = true;
  // Readiness may temporarily block a start, but must not disarm drawing while
  // the other hand is joining. Once reserved, suppress all one-hand actions
  // until both pinches reopen, including the raw-to-debounced transition.
  const allowDrawing = wasDrawing || drawingLock && workspace?.canDraw || canvasDrawingAvailable;
  const canStartDrawing = drawingLock || (!swipeInProgress && !swipeIntentLock.left && !swipeIntentLock.right);
  // The line always follows raw tracking coordinates, never snapped UI pointers.
  snapshot = engine.update(hands, now, { allowDrawing, canStart: canStartDrawing });
  poseSnapshot = mode === 'demo' ? simulatedPoses(snapshot.hands, now) : handPoses.update(hands, snapshot.hands, now, {
    aspect,
    enabled: mode === 'camera' && !cameraLoading,
  });
  gripSnapshot = mode === 'demo' ? simulatedGrips(snapshot.hands, now) : handGrips.update(hands, snapshot.hands, now, {
    aspect, enabled: mode === 'camera' && !cameraLoading, smoothingMs: settings.calibration.smoothingMs,
  });
  // Grip points are camera coordinates, unlike already mapped pointer x/y.
  if (mode === 'camera' && bodySession) gripSnapshot = Object.fromEntries(['left', 'right'].map(side =>
    [side, { ...gripSnapshot[side], point: bodySession.mapPoint(gripSnapshot[side]?.point) }]));
  for (const side of ['left', 'right']) {
    if (snapshot.hands[side]?.known && !snapshot.hands[side].pinched && !swipeSnapshot?.[side]?.active) swipeIntentLock[side] = false;
    if (gripSnapshot[side]?.known && gripSnapshot[side].closed === false) {
      gripInputLock[side] = false;
      gripStartBlocked[side] = false;
    }
  }
  if (wasTransforming && !workspace?.transforming) selectionGestures.cancel('workspace-changed');
  selectionSnapshot = selectionGestures.update(snapshot.hands, now, {
    item: selected, width: innerWidth, height: innerHeight,
    // Clear two-hand arming while a different grip owns input. Merely blocking
    // start would let a middle-only release fall through into a resize.
    enabled: transformEnabled && !snapshot.line && (wasTransforming || !gripInProgress && !swipeInProgress && !swipeIntentLock.left && !swipeIntentLock.right),
    canStart: !gripInProgress && !swipeInProgress && !swipeIntentLock.left && !swipeIntentLock.right && selectionZone && !drawingLock && !selectionLock && !targets.left && !targets.right && !pressInProgress,
  });
  if (selectionSnapshot.active || selectionLock) {
    // A latched grab follows tracking coordinates immediately, never a button's
    // sticky center, including the frame on which the grab starts.
    for (const side of ['left', 'right']) pointerSnapshot[side] = snapshot.hands[side] ? { ...snapshot.hands[side], targetId: null } : null;
  }
  if (wasDrawing || snapshot.line) drawingLock = true;
  const suppressed = drawingLock || selectionLock || selectionSnapshot.active || cameraLoading;
  const grips = {}, grabTargets = {}, canGrab = {};
  for (const side of ['left', 'right']) {
    const grip = gripSnapshot[side];
    grips[side] = { ...grip, ...(grip?.point || {}), tracked: snapshot.hands[side]?.tracked !== false };
    const onCanvas = exposedCanvasAt(grip?.point);
    grabTargets[side] = onCanvas ? workspace?.hit(grip.point)
      || (selected?.visible && selectionContains(selected, grip.point, innerWidth, innerHeight) ? selected : null) : null;
    canGrab[side] = !threeUp[side] && !gripStartBlocked[side] && !previousSwipeOwned[side]
      && !previousSignalLock[side] && !signalInputLock[side]
      && !actionSnapshot?.[side]?.capturedTargetId && !actionSnapshot?.[side]?.holdFired
      && !transformPanelBlocked && !workspace?.editingId && !workspace?.moving && onCanvas;
  }
  if (wasGrabbing && !workspace?.transforming) grabGestures.cancel('workspace-changed');
  grabSnapshot = grabGestures.update(grips, now, {
    targets: grabTargets, item: workspace?.item(grabSnapshot?.itemId), selectedId: workspace?.store.selectedId,
    width: innerWidth, height: innerHeight, sceneToken: workspace?.store,
    canStart: canGrab, enabled: ['camera', 'demo'].includes(mode) && !suppressed,
  });
  const signalBlocked = Object.fromEntries(['left', 'right'].map(side => [side, suppressed
    || previousSwipeOwned[side] || previousGrabOwned[side] || grabSnapshot[side].owned
    || previousGripLock[side] || gripInputLock[side]
    || !!actionSnapshot?.[side]?.capturedTargetId || !!actionSnapshot?.[side]?.holdFired]));
  signalSnapshot = handSignals.update(hands, snapshot.hands, now, {
    aspect, enabled: ['camera', 'demo'].includes(mode) && !cameraLoading, blocked: signalBlocked,
  });
  fistRotationSnapshot = fistRotations.update(hands, signalSnapshot, now, {
    aspect, enabled: ['camera', 'demo'].includes(mode) && !cameraLoading, blocked: signalBlocked,
  });
  const samples = {};
  const blocked = {};
  for (const side of ['left', 'right']) {
    samples[side] = mode === 'demo' ? { x: demo[side].x * innerWidth / innerHeight, y: demo[side].y, palmSize: demoPalmSize() }
      : swipeSnapshot?.[side]?.active ? wristContinuationSample(hands[side], swipeSnapshot[side].palmSize, aspect)
      : wristMotionSample(hands[side], aspect);
    // A button-origin pinch belongs to its original target through release,
    // even after it moves too far to click. Only an unclaimed swipe checks hover.
    // Raw grip/fist candidates reserve clicks while settling, but have not used
    // the pinch. Only an actual owner may consume the swipe's observed-open arm.
    blocked[side] = previousGrabOwned[side] || grabSnapshot[side].owned
      || !!actionSnapshot?.[side]?.capturedTargetId || !!actionSnapshot?.[side]?.holdFired
      || (!previousSwipeOwned[side] && !swipeIntentLock[side] && !!(targets[side] || rawTargets[side]));
  }
  const swipePanelBlocked = !!document.querySelector('.popover:not([hidden]):not(#layers-panel):not(#settings-panel)');
  swipeSnapshot = handSwipes.update(samples, snapshot.hands, poseSnapshot, now, {
    enabled: ['camera', 'demo'].includes(mode) && !cameraLoading,
    blocked,
    suppressed: suppressed || swipePanelBlocked,
  });
  const suppressedHands = {};
  for (const side of ['left', 'right']) {
    if (snapshot.hands[side]?.known && !snapshot.hands[side].pinched && !swipeSnapshot[side].active) swipeIntentLock[side] = false;
    // Include ownership from the prior frame: the release must not also click.
    suppressedHands[side] = previousSwipeIntent[side] || swipeIntentLock[side] || previousSwipeOwned[side] || swipeSnapshot[side].owned || swipeSnapshot[side].active
      || previousGripLock[side] || gripInputLock[side] || previousGrabOwned[side] || grabSnapshot[side].owned
      || previousSignalLock[side] || signalInputLock[side]
      || (rawGrips[side].known && rawGrips[side].closed);
    if (suppressedHands[side]) {
      targets[side] = null;
      pointerSnapshot[side] = snapshot.hands[side] ? { ...snapshot.hands[side],
        ...((gripInputLock[side] || grabSnapshot[side].owned) ? gripSnapshot[side]?.point : {}), targetId: null } : null;
    }
  }
  const actionHands = {};
  for (const side of ['left', 'right']) {
    const hand = snapshot.hands[side], pointer = pointerSnapshot[side];
    actionHands[side] = hand && pointer && !suppressed ? { ...hand, x: pointer.x, y: pointer.y } : hand;
  }
  actionSnapshot = handActions.update(actionHands, now, {
    suppressed, suppressedHands,
    targets: { left: targets.left?.id || null, right: targets.right?.id || null },
  });
  for (const side of ['left', 'right']) {
    const target = !suppressed && snapshot.hands[side]?.known && !suppressedHands[side] ? targets[side] : null;
    setHoverTarget(side, target, actionSnapshot[side].clickEligible && actionSnapshot[side].pressedTargetId === target?.id);
  }
  // Release after this frame, so a drawing release never becomes a UI tap.
  if (!snapshot.line && ['left', 'right'].every(side => snapshot.hands[side]?.known && !snapshot.hands[side].pinched
    && Number.isFinite(hands[side]?.ratio) && hands[side].ratio >= engine.options.releaseThreshold)) drawingLock = false;
  if (!selectionSnapshot.active && ['left', 'right'].every(side => snapshot.hands[side]?.known && !snapshot.hands[side].pinched)) selectionLock = false;
  const events = [...pendingSwipes.splice(0), ...pendingSignals.splice(0), ...pendingActions.splice(0)];
  const clicked = new Set();
  const epoch = actionEpoch;
  for (const event of events) {
    if (epoch !== actionEpoch) break;
    if (event.type === 'swipe') { swipeSidebarActions.recognize(event); recordSwipe(event); }
    if (event.type === 'fingerwave') recordSignal(event);
    window.dispatchEvent(new CustomEvent('pinchcanvas:gesture', { detail: { ...event, source: mode === 'demo' ? 'simulated' : 'camera' } }));
    if (epoch !== actionEpoch) break;
    if (event.type === 'hold') {
      // Calibration stays open while the user checks a hold or a button press.
      // The recognizer still consumes the hold, so release cannot also click.
      if (!$('settings-panel').hidden || workspace?.isOpen) continue;
      if ($('actions-panel').hidden || menuSide !== event.hand) openActionsMenu(event.hand, event);
      continue;
    }
    // Double-pinch events remain available to integrations without a third click.
    if (event.type !== 'pinchclick') continue;
    const target = event.targetId ? $(event.targetId) : null;
    const sideName = event.hand === 'left' ? 'Left' : 'Right';
    if (!target) continue;
    if (!actionable(target) || targetAt(event) !== target || clicked.has(target)) continue;
    clicked.add(target);
    gestureSource = event.hand;
    target.classList.remove('gesture-clicked');
    // The reflow makes consecutive clicks visibly distinct.
    void target.offsetWidth;
    target.classList.add('gesture-clicked');
    setTimeout(() => target.classList.remove('gesture-clicked'), 450);
    try {
      if (target.matches('input,textarea,select')) target.focus({ preventScroll: true });
      target.click();
      if (!['gesture-test', 'calibration-test'].includes(target.id)) notify(`${sideName} pinch · ${target.getAttribute('aria-label') || target.innerText.trim().replace(/\s+/g, ' ')}`);
    } finally { gestureSource = null; }
  }
  applySwipeSidebarAction(swipeSidebarActions.update(swipeSnapshot, { minimumEnergy: settings.calibration?.swipeActionEnergy, enabled: !suppressed && !backgrounded }));
  // Resolve gesture owners first. Hover only fills an empty selection, and the
  // next frame may arm a transform; selection itself never starts one.
  const hoverBlocked = cameraLoading || wasDrawing || wasTransforming || wasGrabbing
    || drawingLock || selectionLock || !!snapshot.line || selectionSnapshot.active || grabSnapshot.active
    || pressInProgress || events.length > 0 || epoch !== actionEpoch || transformPanelBlocked
    || ['left', 'right'].some(side => reserved(side) || suppressedHands[side]
      || actionSnapshot?.[side]?.capturedTargetId != null || actionSnapshot?.[side]?.holdFired);
  if (['camera', 'demo'].includes(mode) && !hoverBlocked && workspace?.tool === 'select' && workspace.store.selectedId == null) {
    // Right is the stable tie-break when both hands arrive on the same frame.
    for (const side of ['right', 'left']) {
      const hand = snapshot.hands[side], raw = hands[side];
      if (!hand?.known || hand.tracked !== true || !raw || raw.tracked === false
        || targets[side] || rawTargets[side] || !exposedCanvasAt(raw)) continue;
      if (workspace.selectOnHover(raw)) break;
    }
  }
  updateGestureUI(now);
  // Pause/resume changes draft styling without necessarily emitting a geometry
  // event. Other pointer/status motion must not repaint all scene artwork.
  if (viewUpdates.artworkKey(snapshot, selectionSnapshot) !== previousArtwork) dirty = true;
  viewUpdates.recordHandProcessing(viewUpdates.now() - processingStartedAt);
}

function positionActionsMenu(anchor = null) {
  const panel = $('actions-panel');
  panel.style.left = '12px';
  panel.style.top = '12px';
  const { width, height } = panel.getBoundingClientRect();
  const margin = 12;
  let x = anchor ? anchor.x * innerWidth + 38 : (innerWidth - width) / 2;
  let y = anchor ? anchor.y * innerHeight - 26 : innerHeight - height - 96;
  if (anchor && x + width > innerWidth - margin) x = anchor.x * innerWidth - width - 38;
  x = Math.max(margin, Math.min(innerWidth - width - margin, x));
  y = Math.max(margin, Math.min(innerHeight - height - margin, y));
  panel.style.left = `${x}px`;
  panel.style.top = `${y}px`;
}

function selectActionsMenu(side) {
  menuSide = side === 'left' ? 'left' : 'right';
  $('actions-panel').dataset.hand = menuSide;
  $('actions-title').textContent = menuSide === 'left' ? 'Workspace' : 'Draw';
  $('actions-origin').textContent = `${menuSide.toUpperCase()} HAND`;
  for (const hand of ['left', 'right']) {
    $(`${hand}-menu-content`).hidden = hand !== menuSide;
    $(`menu-${hand}-tab`).setAttribute('aria-pressed', String(hand === menuSide));
  }
}

function openActionsMenu(side = menuSide, anchor = null) {
  menuReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : $('actions-button');
  closePopovers();
  cancelDraft('options-open');
  selectActionsMenu(side);
  if (anchor) $('actions-origin').textContent += ' · 3-SECOND HOLD';
  $('actions-panel').hidden = false;
  $('actions-button').setAttribute('aria-expanded', 'true');
  positionActionsMenu(anchor);
  if (!anchor) $('actions-close').focus({ preventScroll: true });
}

function drawLine(context, line, w, h, alpha = 1) {
  if (!line) return;
  workspace?.drawDraft(context, { type: 'line', color, width: lineWidth, ...line }, w, h, alpha);
}

function render() {
  viewUpdates.recordArtworkDraw();
  const w = innerWidth, h = innerHeight;
  ctx.clearRect(0, 0, w, h);
  workspace?.draw(ctx, w, h);
  if (selectionSnapshot?.active && workspace?.transforming) {
    const g = geometry(workspace.transforming.draft, w, h), right = snapshot?.hands.right;
    ctx.save(); ctx.strokeStyle = '#695cf5'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = 1.5;
    if (selectionSnapshot.mode === 'rotate' && right?.known) {
      ctx.setLineDash([3, 5]); ctx.beginPath(); ctx.moveTo(g.cx, g.cy);
      ctx.lineTo(right.x * w, right.y * h); ctx.stroke(); ctx.setLineDash([]);
    }
    ctx.beginPath(); ctx.arc(g.cx, g.cy, 5, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); ctx.restore();
  }
  if (snapshot?.line && ['camera', 'demo'].includes(mode)) {
    if (snapshot.state === 'paused') ctx.setLineDash([7, 6]);
    drawLine(ctx, { ...snapshot.line, ...(activeStyle || { color, width: lineWidth }) }, w, h, snapshot.state === 'paused' ? .4 : 1);
    ctx.setLineDash([]);
  }
  if (mouseDraft) drawLine(ctx, mouseDraft, w, h);
  dirty = false;
}

function resize() {
  resetCursorFeedback();
  if (selectionSnapshot?.active || grabSnapshot?.active) cancelDraft('viewport-changed');
  swipeSnapshot = handSwipes.reset('viewport-changed');
  pendingSwipes.length = 0;
  signalSnapshot = handSignals.reset('viewport-changed');
  fistRotationSnapshot = fistRotations.reset('viewport-changed');
  pendingSignals.length = 0;
  demoSignalMotion = demoFistMotion = null;
  if (demoMotion) {
    demoMotion = null;
    demo.left.pinched = demo.right.pinched = false;
    updateDemoButtons();
  }
  bodySession?.resize(innerWidth, innerHeight);
  const ratio = Math.min(devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * ratio);
  canvas.height = Math.round(innerHeight * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  dirty = true;
  if (mode === 'demo') { updateDemoHandles(); updateDemoLayout(); }
  if (!$('actions-panel').hidden) positionActionsMenu();
}

function drawPreview(hands) {
  if (!settings.preview || $('camera-preview').hidden) return;
  const video = $('webcam');
  const w = video.videoWidth || 640, h = video.videoHeight || 480;
  if (preview.width !== w || preview.height !== h) { preview.width = w; preview.height = h; }
  previewCtx.clearRect(0, 0, w, h);
  for (const side of ['left', 'right']) {
    const landmarks = hands[side]?.landmarks;
    if (!landmarks?.[4] || !landmarks?.[8]) continue;
    previewCtx.strokeStyle = side === 'left' ? '#72f0ce' : '#ffb392';
    previewCtx.fillStyle = previewCtx.strokeStyle;
    previewCtx.lineWidth = 3;
    for (const chain of [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]]) {
      previewCtx.beginPath();
      chain.forEach((index, i) => {
        const p = landmarks[index];
        if (i === 0) previewCtx.moveTo(p.x * w, p.y * h); else previewCtx.lineTo(p.x * w, p.y * h);
      });
      previewCtx.stroke();
    }
    for (const index of [4, 8, 12, 16, 20]) {
      previewCtx.beginPath(); previewCtx.arc(landmarks[index].x * w, landmarks[index].y * h, index <= 8 ? 7 : 4, 0, Math.PI * 2); previewCtx.fill();
    }
    drawHandContactFeedback(previewCtx, { ...hands[side], pinched: snapshot.hands[side]?.known ? snapshot.hands[side].pinched : undefined }, {
      mapPoint: point => ({ x: point.x * w, y: point.y * h }), grip: gripSnapshot[side],
      color: side === 'left' ? '#72f0ce' : '#ffb392', background: '#253143', scale: Math.max(1, w / 640),
    });
  }
}

function closePopovers(except = '') {
  if (except !== 'layers') workspace?.closePanels();
  let closed = false;
  for (const name of ['help', 'settings', 'color', 'actions']) {
    if (name === except) continue;
    if (!$(`${name}-panel`).hidden) closed = true;
    if (name === 'settings') { closeSettings(false); continue; }
    $(`${name}-panel`).hidden = true;
    $(`${name}-button`).setAttribute('aria-expanded', 'false');
  }
  if (closed) resetHandActions();
}

function togglePopover(name) {
  if (name === 'settings') { toggleSettings(document.activeElement); return; }
  const willOpen = $(`${name}-panel`).hidden;
  closePopovers();
  $(`${name}-panel`).hidden = !willOpen;
  $(`${name}-button`).setAttribute('aria-expanded', String(willOpen));
  if (willOpen) {
    cancelDraft('panel-open');
    if (mode === 'demo') { demo.left.pinched = false; demo.right.pinched = false; updateDemoButtons(); }
  }
}

function closeSettings(restoreFocus = true) {
  const wasOpen = !$('settings-panel').hidden;
  $('settings-panel').hidden = true;
  $('settings-backdrop').hidden = true;
  document.body.classList.remove('calibration-open');
  for (const id of ['settings-button', 'calibration-button']) $(id).setAttribute('aria-expanded', 'false');
  for (const [element, wasInert] of settingsBackground) element.inert = wasInert;
  settingsBackground.clear();
  if (!wasOpen) return;
  resetHandActions();
  if (restoreFocus) {
    const trigger = settingsReturnFocus?.isConnected && !settingsReturnFocus.closest('[hidden],[inert]')
      ? settingsReturnFocus : $('calibration-button');
    trigger.focus({ preventScroll: true });
  }
}

function toggleSettings(opener = $('calibration-button')) {
  if (!$('settings-panel').hidden) { closeSettings(); return; }
  settingsReturnFocus = opener instanceof HTMLElement ? opener : $('calibration-button');
  closePopovers();
  cancelDraft('settings-open');
  drawingLock = false;
  if (mode === 'demo') { demo.left.pinched = demo.right.pinched = false; updateDemoButtons(); }
  $('settings-panel').hidden = false;
  $('settings-backdrop').hidden = false;
  document.body.classList.add('calibration-open');
  for (const id of ['settings-button', 'calibration-button']) $(id).setAttribute('aria-expanded', 'true');
  for (const element of document.body.children) {
    if (!(element instanceof HTMLElement) || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(element.tagName)
      || ['settings-panel', 'settings-backdrop', 'cursor-left', 'cursor-right', 'notice'].includes(element.id)) continue;
    settingsBackground.set(element, element.inert);
    element.inert = true;
  }
  updateCalibrationReadouts();
  updateSettingsSaveStatus();
  $('settings-close').focus({ preventScroll: true });
}

function calibrationText(key, value) {
  if (key === 'spreadRatio') return `${value.toFixed(2)}×`;
  if (key === 'breakawayPx') return `${value} px`;
  if (key === 'swipeGraceMs') return `${value} ms`;
  if (key === 'smoothingMs') return value === 0 ? 'Off' : `${value} ms`;
  return key === 'stickiness' && value === 0 ? 'Off' : `${value}%`;
}

function renderCalibrationControls() {
  for (const control of CALIBRATION_CONTROLS) {
    const value = settings.calibration[control.key];
    const input = $(`calibration-${control.key}`);
    input.value = String(value);
    const label = calibrationText(control.key, value);
    input.setAttribute('aria-valuetext', label);
    $(`calibration-${control.key}-value`).textContent = label;
    for (const button of document.querySelectorAll(`[data-calibration-step="${control.key}"]`)) {
      const direction = Number(button.dataset.stepDirection);
      button.disabled = direction < 0 ? value <= control.min : value >= control.max;
    }
  }
}

function updateCalibrationReadouts() {
  if ($('settings-panel').hidden) return;
  viewUpdates.setProperty($('calibration-practice'), 'hidden', mode !== 'demo');
  const live = ['camera', 'demo'].includes(mode) && !backgrounded && !document.hidden;
  for (const side of ['left', 'right']) {
    const hand = live ? snapshot?.hands[side] : null;
    const stateLabel = $(`calibration-${side}-state`);
    const gap = hand ? `Gap ${hand.ratio.toFixed(2)}×` : 'Gap —';
    const gapLabel = $(`calibration-${side}-gap`);
    if (gapLabel.textContent !== gap) gapLabel.textContent = gap;
    const poseLabel = $(`calibration-${side}-pose`);
    if (poseLabel) {
      const pose = poseSnapshot[side];
      const label = !live ? '3-finger pose · start camera or practice'
        : mode === 'demo' ? pose?.pose === 'pinch-three-up' ? 'Simulated pinch + 3 up'
          : demo[side].threeUp ? hand?.pinched ? 'Simulated pose · stabilizing' : 'Simulated 3 up · pinch to test' : 'Simulated pose · 3 up off'
        : pose?.pose === 'pinch-three-up' ? 'Pinch + 3 up detected'
        : pose?.threeUp === null || !pose?.known ? '3-finger pose · not clear'
        : '3-finger pose · not detected';
      if (poseLabel.textContent !== label) poseLabel.textContent = label;
    }
    const gripLabel = $(`calibration-${side}-grip`);
    if (gripLabel) {
      const grip = gripSnapshot[side];
      const label = !live ? 'Finger grip · start camera or practice'
        : grip?.known && grip.closed ? grip.fingers === 3 ? '3 + thumb · experimental, no action' : '2 + thumb · grab detected'
        : grip?.settling ? 'Finger grip · stabilizing'
        : !grip?.known ? 'Finger grip · not clear' : 'Finger grip · open';
      if (gripLabel.textContent !== label) gripLabel.textContent = label;
    }
    const signalLabel = $(`calibration-${side}-signal`);
    if (signalLabel) {
      const signal = signalSnapshot[side], rotation = fistRotationSnapshot[side];
      const label = !live ? 'Fist / wave · start tracking'
        : rotation?.active && rotation.direction ? `Fist ${rotation.direction} · ${Math.round(Math.abs(rotation.angleDegrees))}°`
        : rotation?.state === 'paused' ? 'Fist rotation · paused'
        : signal?.waveState === 'detected' ? 'Finger wave detected'
        : signal?.waveState === 'waving' ? `Finger wave · ${signal.cycles || 0}/2 cycles`
        : signal?.fist === true ? 'Fist detected · turn to test'
        : signal?.known ? signal.pose === 'open-palm' ? 'Open palm detected' : 'Fist / wave · no match'
        : 'Fist / wave · not clear';
      if (signalLabel.textContent !== label) signalLabel.textContent = label;
    }
    viewUpdates.setClass(stateLabel.closest('.calibration-hand'), 'is-tracked', !!hand);
    viewUpdates.setClass(stateLabel.closest('.calibration-hand'), 'is-pinched', !!hand?.pinched);
  }
  const note = backgrounded ? 'Tracking pauses while this tab is away.'
    : mode === 'demo' ? 'Practice hands are simulated. Use your camera to tune movement and finger spacing.'
    : cameraLoading ? 'The camera is starting…'
    : mode === 'camera' ? 'Open normally to click. Spread wider or pull away to cancel a press.'
    : 'Start the camera to see live hand feedback.';
  if ($('calibration-live-note').textContent !== note) $('calibration-live-note').textContent = note;
}

function setCalibration(key, value) {
  const next = normalizeCalibration({ ...settings.calibration, [key]: value });
  if (Object.keys(next).every(name => next[name] === settings.calibration[name])) return;
  settings.calibration = next;
  cancelDraft('calibration-changed');
  applySettings();
  saveSettings();
}

function applySettings() {
  $('together-setting').checked = settings.together;
  $('grid-setting').checked = settings.grid;
  $('preview-setting').checked = settings.preview;
  $('low-light-assist-setting').checked = settings.lowLightAssist;
  renderCalibrationControls();
  applyBodySettings();
  for (const node of document.querySelectorAll('[data-swipe-action-energy]')) node.textContent = `${settings.calibration.swipeActionEnergy}%`;
  // The meter still spans 0–200% of the unchanged travel reference.
  document.body.style.setProperty('--swipe-activation-position', `${settings.calibration.swipeActionEnergy / 2}%`);
  document.body.classList.toggle('no-grid', !settings.grid);
  const options = calibrationOptions(settings.calibration);
  snapshot = engine.configure({ requireTogether: workspace?.editingId ? false : settings.together, ...options.gesture });
  selectionSnapshot = selectionGestures.configure({ lossTimeoutMs: engine.options.lossTimeoutMs });
  stickyTargets.configure(options.sticky);
  tracker.configure({ ...options.tracker, lowLightAssist: settings.lowLightAssist });
  swipeSnapshot = handSwipes.configure(options.swipe);
  resetHandActions();
  resetCursorFeedback();
  updateTrackingQualityUI();
  updateCalibrationReadouts();
  updateSettingsSaveStatus();
  updateMenuLabels();
  showPreview();
  dirty = true;
}

function updateMenuLabels() {
  const colorButton = document.querySelector(`[data-color="${color}"]`);
  $('menu-color-label').textContent = colorButton?.getAttribute('aria-label') || 'Graphite';
  $('menu-width-label').textContent = `${lineWidth} px`;
  $('menu-grid-label').textContent = settings.grid ? 'On' : 'Off';
  $('menu-grid').setAttribute('aria-pressed', String(settings.grid));
  $('menu-grid').setAttribute('aria-label', `Dot grid: ${settings.grid ? 'On' : 'Off'}`);
  $('menu-color').setAttribute('aria-label', `Line color: ${$('menu-color-label').textContent}`);
  $('menu-width').setAttribute('aria-label', `Line width: ${lineWidth} pixels`);
}

function setColor(nextColor) {
  color = nextColor;
  document.documentElement.style.setProperty('--line', color);
  document.querySelectorAll('[data-color]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.color === color)));
  const name = document.querySelector(`[data-color="${color}"]`).getAttribute('aria-label');
  $('color-button').setAttribute('aria-label', `Line color: ${name}`);
  updateMenuLabels();
  dirty = true;
}

function cycleWidth() {
  lineWidth = widths[(widths.indexOf(lineWidth) + 1) % widths.length];
  document.documentElement.style.setProperty('--stroke', `${lineWidth}px`);
  $('width-button').setAttribute('aria-label', `Line width: ${lineWidth} pixels. Click to change.`);
  updateMenuLabels();
  if (!gestureSource) notify(`Line width: ${lineWidth} px`);
  dirty = true;
}

function undo() {
  if (cancelDraft('undo')) { notify('Unfinished edit cancelled.'); return; }
  workspace?.undo();
}

function redo() {
  if (cancelDraft('redo')) return;
  workspace?.redo();
}

function clearCanvas() {
  cancelDraft('clear');
  if (!lines.length) return;
  workspace?.clear();
  notify('Canvas cleared. Undo will bring it back.');
}

async function exportPNG() {
  if (!lines.length) return;
  try { await workspace.prepareExport(); }
  catch (error) { notify(error.message); return; }
  const ratio = Math.min(devicePixelRatio || 1, 2);
  const output = document.createElement('canvas');
  output.width = Math.round(innerWidth * ratio); output.height = Math.round(innerHeight * ratio);
  const context = output.getContext('2d');
  context.scale(ratio, ratio); context.fillStyle = '#ffffff'; context.fillRect(0, 0, innerWidth, innerHeight);
  workspace?.draw(context, innerWidth, innerHeight, { selection: false });
  output.toBlob(blob => {
    if (!blob) { notify('The drawing could not be exported. Please try again.'); return; }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a'); link.href = url;
    link.download = `pinch-canvas-${new Date().toISOString().slice(0, 10)}.png`;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    notify('Your drawing was downloaded.');
  }, 'image/png');
}

$('camera-button').addEventListener('click', startCamera);
$('welcome-start').addEventListener('click', startCamera);
$('demo-start').addEventListener('click', () => addDemoLayers({ practice: true }));
$('help-demo').addEventListener('click', startDemo);
$('settings-demo').addEventListener('click', startDemo);
for (const button of document.querySelectorAll('[data-add-demo]')) button.addEventListener('click', () => addDemoLayers());
for (const button of document.querySelectorAll('[data-demo-swipe]')) button.addEventListener('click', () => simulateSwipe(button.dataset.demoSwipe));
$('demo-swipe-controls').addEventListener('toggle', updateDemoLayout);
$('demo-body-controls').addEventListener('toggle', updateDemoLayout);
$('demo-grip-controls').addEventListener('toggle', updateDemoLayout);
for (const side of ['left', 'right']) $(`demo-grip-${side}`).addEventListener('change', event => {
  cancelDraft('practice-grip-change');
  demoWideOpen = false;
  demo.left.pinched = demo.right.pinched = false;
  releaseDemoSignals(side);
  demo[side].grip = [2, 3].includes(Number(event.target.value)) ? Number(event.target.value) : 0;
  if (demo[side].grip) demo[side].threeUp = false;
  updateDemoButtons();
});
$('demo-signal-hand').addEventListener('change', updateDemoButtons);
$('demo-fist').addEventListener('click', () => startDemoSignal('fist'));
$('demo-finger-wave').addEventListener('click', () => startDemoSignal('wave'));
for (const direction of ['cw', 'ccw']) $(`demo-fist-${direction}`).addEventListener('click', () => {
  const side = $('demo-signal-hand').value === 'right' ? 'right' : 'left';
  if (mode !== 'demo' || demo[side].signal !== 'fist' || demoSignalMotion) return;
  const current = demo[side].rotationDegrees || 0;
  const target = demoFistMotion?.side === side ? demoFistMotion.to : current;
  demoFistMotion = { side, from: current, to: target + (direction === 'cw' ? 20 : -20), started: null };
});
$('reset-swipe-counts').addEventListener('click', () => {
  if (demoMotion) {
    demoMotion = null;
    demo.left.pinched = demo.right.pinched = false;
    updateDemoButtons();
  }
  for (const side of ['left', 'right']) {
    for (const direction of ['left', 'right', 'up', 'down']) swipeTotals[side][direction] = 0;
    lastSwipes[side] = null;
  }
  $('swipe-announcement').textContent = 'Swipe counts reset.';
  $('demo-swipe-result').textContent = 'Swipe counts reset. Choose a hand and direction to try again.';
  updateSwipeFeedback();
});
for (const side of ['left', 'right']) {
  for (const prefix of ['demo', 'calibration']) $(`${prefix}-three-${side}`).addEventListener('click', () => {
    if (mode !== 'demo') return;
    demoMotion = null;
    releaseDemoSignals(side);
    demo[side].threeUp = !demo[side].threeUp;
    if (demo[side].threeUp) demo[side].grip = 0;
    updateDemoButtons();
  });
}
$('error-demo').addEventListener('click', startDemo);
$('mouse-start').addEventListener('click', startMouse);
$('demo-exit').addEventListener('click', () => { stopInput(); notify('Practice ended. You can still draw with your mouse or finger.'); });
$('undo-button').addEventListener('click', undo);
$('clear-button').addEventListener('click', clearCanvas);
$('export-button').addEventListener('click', exportPNG);
$('dismiss-error').addEventListener('click', () => { $('error-banner').hidden = true; });
$('hide-preview').addEventListener('click', () => { settings.preview = false; $('preview-setting').checked = false; saveSettings(); showPreview(); });
for (const name of ['help', 'color']) $(`${name}-button`).addEventListener('click', () => togglePopover(name));
for (const id of ['calibration-button', 'settings-button']) $(id).addEventListener('click', event => toggleSettings(event.currentTarget));
$('settings-backdrop').addEventListener('pointerdown', event => { event.preventDefault(); closeSettings(); });
$('settings-scroll').addEventListener('scroll', resetHandActions, { passive: true });
$('actions-button').addEventListener('click', () => {
  if ($('actions-panel').hidden) openActionsMenu('right');
  else closePopovers();
});
for (const button of document.querySelectorAll('[data-close]')) button.addEventListener('click', () => {
  if (button.dataset.close === 'settings-panel') { closeSettings(); return; }
  closePopovers();
  const name = button.dataset.close.replace('-panel', '');
  const trigger = name === 'actions' && menuReturnFocus?.isConnected ? menuReturnFocus : $(`${name}-button`);
  if (trigger && !trigger.closest('[hidden]')) trigger.focus({ preventScroll: true });
  else $('actions-button').focus({ preventScroll: true });
});

for (const button of document.querySelectorAll('[data-color]')) {
  button.addEventListener('click', () => {
    setColor(button.dataset.color);
    closePopovers(); dirty = true;
  });
}
$('width-button').addEventListener('click', cycleWidth);
$('menu-color').addEventListener('click', () => setColor(palette[(palette.indexOf(color) + 1) % palette.length]));
$('menu-width').addEventListener('click', cycleWidth);
$('menu-undo').addEventListener('click', undo);
$('menu-redo').addEventListener('click', redo);
$('menu-help').addEventListener('click', () => togglePopover('help'));
for (const side of ['left', 'right']) $(`menu-${side}-tab`).addEventListener('click', () => {
  resetHandActions();
  selectActionsMenu(side);
  positionActionsMenu();
});
$('menu-grid').addEventListener('click', () => {
  settings.grid = !settings.grid;
  applySettings(); saveSettings();
});
$('gesture-test').addEventListener('click', () => {
  if (gestureSource) {
    clickCounts[gestureSource] += 1;
    $(`${gestureSource}-click-count`).textContent = `${gestureSource === 'left' ? 'L' : 'R'} ${clickCounts[gestureSource]}`;
    $('gesture-result').textContent = `${gestureSource === 'left' ? 'Left' : 'Right'} hand clicked!`;
  } else {
    $('gesture-result').textContent = 'Mouse / touch click received';
  }
});
const calibrationClicks = { left: 0, right: 0 };
$('calibration-test').addEventListener('click', () => {
  if (gestureSource) {
    calibrationClicks[gestureSource] += 1;
    $(`calibration-${gestureSource}-count`).textContent = `${gestureSource === 'left' ? 'L' : 'R'} ${calibrationClicks[gestureSource]}`;
    $('calibration-test-result').textContent = `${gestureSource === 'left' ? 'Left' : 'Right'} hand · click received`;
  } else $('calibration-test-result').textContent = 'Mouse / touch click received';
});
for (const control of CALIBRATION_CONTROLS) {
  $(`calibration-${control.key}`).addEventListener('input', event => setCalibration(control.key, Number(event.target.value)));
}
for (const button of document.querySelectorAll('[data-calibration-step]')) {
  button.addEventListener('click', () => {
    const control = CALIBRATION_CONTROLS.find(item => item.key === button.dataset.calibrationStep);
    const step = control.key === 'swipeActionEnergy' ? control.step
      : Math.max(control.step, control.unit === '%' ? 5 : control.step);
    setCalibration(control.key, settings.calibration[control.key] + step * Number(button.dataset.stepDirection));
  });
}
$('calibration-reset').addEventListener('click', () => {
  settings.calibration = { ...CALIBRATION_DEFAULTS };
  settings.lowLightAssist = false;
  cancelDraft('calibration-reset');
  applySettings(); saveSettings();
  $('calibration-test-result').textContent = 'Original calibration restored. Open your fingers to try again.';
});
$('low-light-assist-setting').addEventListener('change', event => {
  settings.lowLightAssist = event.target.checked;
  cancelDraft('tracking-assist-changed');
  applySettings(); saveSettings();
});
for (const side of ['left', 'right']) {
  $(`calibration-pinch-${side}`).addEventListener('click', () => {
    if (mode !== 'demo') return;
    demoMotion = null;
    demoWideOpen = false;
    releaseDemoSignals(side);
    demo[side].pinched = !demo[side].pinched;
    updateDemoButtons();
  });
}
$('calibration-demo-aim').addEventListener('click', () => {
  if (mode !== 'demo') return;
  demoMotion = null;
  demoWideOpen = false;
  demo.left.pinched = demo.right.pinched = false;
  demo.left.grip = demo.right.grip = 0;
  releaseDemoSignals();
  resetHandActions();
  $('calibration-test').scrollIntoView({ block: 'nearest' });
  const rect = $('calibration-test').getBoundingClientRect();
  for (const side of ['left', 'right']) {
    demo[side].x = clamp((rect.left + rect.width / 2) / innerWidth);
    demo[side].y = clamp((rect.top + rect.height / 2) / innerHeight);
  }
  updateDemoButtons(); updateDemoHandles();
});
$('calibration-demo-spread').addEventListener('click', () => {
  if (mode !== 'demo') return;
  demoMotion = null;
  releaseDemoSignals();
  demoWideOpen = !demoWideOpen;
  demo.left.pinched = demo.right.pinched = false;
  updateDemoButtons();
});
$('body-mirror-button').addEventListener('click', async () => {
  setBodySetting('enabled', !settings.body.enabled);
  if (settings.body.enabled && !['camera', 'demo'].includes(mode)) await startCamera();
});
$('body-enabled-setting').addEventListener('change', event => setBodySetting('enabled', event.target.checked));
$('body-video-setting').addEventListener('change', event => setBodySetting('video', event.target.checked));
$('body-fit-setting').addEventListener('change', event => setBodySetting('fit', event.target.value));
for (const name of ['opacity', 'visibility']) $(`body-${name}-setting`).addEventListener('input', event => setBodySetting(name, Number(event.target.value)));
$('body-retry').addEventListener('click', () => bodySession.retry());
$('body-recovery-retry').addEventListener('click', () => bodySession.retry());
$('body-hands-only').addEventListener('click', () => {
  setBodySetting('enabled', false);
  notify('Body mirror is off. Open your hands before resuming hand controls.');
});
$('demo-body-toggle').addEventListener('click', () => setBodySetting('enabled', !settings.body.enabled));
$('demo-body-upper').addEventListener('change', event => { bodySession.upperOnly = event.target.checked; });
for (const key of ['together', 'grid', 'preview']) $(`${key}-setting`).addEventListener('change', event => { settings[key] = event.target.checked; applySettings(); saveSettings(); });
$('camera-select').addEventListener('change', async event => {
  settings.cameraId = event.target.value;
  saveSettings();
  if (mode === 'camera') { stopInput('camera-change'); await startCamera(); }
});

for (const side of ['left', 'right']) {
  $(`pinch-${side}`).addEventListener('click', () => { demoMotion = null; releaseDemoSignals(side); demoWideOpen = false; demo[side].pinched = !demo[side].pinched; updateDemoButtons(); });
  const handle = $(`demo-${side}`);
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    if (demoPointers.has(side)) return;
    demoMotion = null;
    event.preventDefault(); demoPointers.set(side, event.pointerId);
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (!handle.hasPointerCapture(event.pointerId) || demoPointers.get(side) !== event.pointerId) return;
    Object.assign(demo[side], point(event)); updateDemoHandles();
  });
  const release = event => {
    if (demoPointers.get(side) !== event.pointerId) return;
    if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
    demoPointers.delete(side);
  };
  handle.addEventListener('pointerup', release);
  handle.addEventListener('pointercancel', release);
  handle.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    demoMotion = null;
    event.preventDefault();
    const delta = event.shiftKey ? .04 : .012;
    if (event.key === 'ArrowLeft') demo[side].x = clamp(demo[side].x - delta);
    if (event.key === 'ArrowRight') demo[side].x = clamp(demo[side].x + delta);
    if (event.key === 'ArrowUp') demo[side].y = clamp(demo[side].y - delta);
    if (event.key === 'ArrowDown') demo[side].y = clamp(demo[side].y + delta);
    updateDemoHandles();
  });
}
$('demo-together').addEventListener('click', () => {
  cancelDraft('practice-reset');
  const y = innerHeight < 470 ? .66 : .52;
  demo.left = { x: .44, y, pinched: false, threeUp: false, grip: 0 }; demo.right = { x: .56, y, pinched: false, threeUp: false, grip: 0 };
  updateDemoButtons(); updateDemoHandles();
});

canvas.addEventListener('pointerdown', event => {
  if (event.button !== 0 || mode === 'camera' || mode === 'demo') return;
  if (document.querySelector('.popover:not([hidden])') || workspace?.isOpen) { closePopovers(); return; }
  startMouse();
  canvas.setPointerCapture(event.pointerId); mousePointerId = event.pointerId;
  const p = point(event);
  if (workspace.tool === 'select' && !workspace.editingId) {
    if (workspace.beginMove(p)) movingPointerId = event.pointerId;
    else {
      mousePointerId = null;
      if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    }
    dirty = true; return;
  }
  mouseDraft = { start: p, end: p, ...workspace.draftStyle({ color, width: lineWidth }) };
  dirty = true; updateCounts();
});
canvas.addEventListener('pointermove', event => {
  if (movingPointerId === event.pointerId) { workspace.move(point(event)); return; }
  if (!mouseDraft && mousePointerId === null && event.buttons === 0
    && !['camera', 'demo'].includes(mode) && !backgrounded && !document.hidden
    && !document.querySelector('.popover:not([hidden]):not(#layers-panel)')) {
    workspace?.selectOnHover(point(event));
  }
  if (!mouseDraft || mousePointerId !== event.pointerId) return;
  mouseDraft.end = point(event); dirty = true;
});
canvas.addEventListener('pointerup', event => {
  if (movingPointerId === event.pointerId) {
    movingPointerId = null; mousePointerId = null;
    workspace.endMove(point(event));
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
    return;
  }
  if (!mouseDraft || mousePointerId !== event.pointerId) return;
  mouseDraft.end = point(event); const completed = mouseDraft;
  mouseDraft = null; mousePointerId = null;
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  addLine(completed); dirty = true; updateCounts();
});
canvas.addEventListener('pointercancel', () => cancelDraft('pointer-cancelled'));
canvas.addEventListener('lostpointercapture', () => { if (mouseDraft || workspace?.moving) cancelDraft('pointer-capture-lost'); });

document.addEventListener('pointerdown', event => {
  if (!$('settings-panel').hidden) return;
  if (event.target.closest('[data-workspace]')) return;
  if (!event.target.closest('.popover,.demo-tray,.demo-handle') && !event.target.closest('[aria-controls$="-panel"]')) closePopovers();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && (selectionSnapshot?.active || grabSnapshot?.active)) {
    event.preventDefault(); cancelDraft('escape'); return;
  }
  const textInput = event.target.matches('input,select,textarea');
  const layerShortcut = workspace?.ui.panel === 'layers' && !textInput && (
    (mode === 'demo' && ['l', 'r'].includes(event.key.toLowerCase()))
    || (mode === 'demo' && event.code === 'Space' && (event.target === document.body || event.target === canvas || event.target.closest('.demo-handle')))
    || ((event.ctrlKey || event.metaKey) && ['z', 'y'].includes(event.key.toLowerCase())));
  if (workspace?.isOpen && !layerShortcut) {
    if (event.key === 'Escape') { event.preventDefault(); workspace.closePanels(); resetHandActions(); }
    return;
  }
  if (!$('settings-panel').hidden) {
    if (event.key === 'Escape') { event.preventDefault(); closeSettings(); return; }
    if (event.key === 'Tab') {
      const controls = [...$('settings-panel').querySelectorAll('button,input,select,[tabindex="0"]')]
        .filter(element => !element.disabled && !element.closest('[hidden],[inert]') && element.getClientRects().length);
      const first = controls[0], last = controls.at(-1);
      const active = document.activeElement;
      if (!controls.length) { event.preventDefault(); $('settings-panel').focus(); }
      else if (event.shiftKey && (active === first || !controls.includes(active))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (active === last || !controls.includes(active))) { event.preventDefault(); first.focus(); }
    }
    return;
  }
  if (event.key === 'Escape') {
    const visiblePanel = document.querySelector('.popover:not([hidden])');
    const trigger = visiblePanel ? $(visiblePanel.id.replace('-panel', '-button')) : null;
    closePopovers(); cancelDraft('escape');
    if (mode === 'demo') { demo.left.pinched = demo.right.pinched = false; updateDemoButtons(); }
    if (trigger && !trigger.closest('[hidden]')) trigger.focus();
    else if (visiblePanel) $('actions-button').focus();
    return;
  }
  if (event.target.matches('input,select,textarea')) return;
  if (mode === 'demo' && event.code === 'Space'
      && (event.target === document.body || event.target === canvas || event.target.closest('.demo-handle'))) {
    event.preventDefault();
    demoMotion = null;
    releaseDemoSignals();
    demoWideOpen = true;
    demo.left.pinched = demo.right.pinched = false;
    updateDemoButtons();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); event.shiftKey ? redo() : undo(); return; }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'y') { event.preventDefault(); redo(); return; }
  if (mode === 'demo' && !event.repeat && !event.ctrlKey && !event.metaKey && ['l', 'r'].includes(event.key.toLowerCase())) {
    if (demoWideOpen) return;
    releaseDemoSignals(event.key.toLowerCase() === 'l' ? 'left' : 'right');
    demoMotion = null;
    event.preventDefault(); demo[event.key.toLowerCase() === 'l' ? 'left' : 'right'].pinched = true; updateDemoButtons();
  }
});
document.addEventListener('keyup', event => {
  if (event.code === 'Space') demoWideOpen = false;
  if (mode === 'demo' && ['l', 'r'].includes(event.key.toLowerCase())) {
    demo[event.key.toLowerCase() === 'l' ? 'left' : 'right'].pinched = false; updateDemoButtons();
  }
});
window.addEventListener('blur', () => {
  resetCursorFeedback();
  demoWideOpen = false;
  if (mode === 'demo') { demo.left.pinched = demo.right.pinched = false; cancelDraft('focus-lost'); updateDemoButtons(); }
  if (mouseDraft || workspace?.moving || workspace?.transforming) cancelDraft('focus-lost');
});
document.addEventListener('visibilitychange', () => {
  backgrounded = document.hidden;
  resetCursorFeedback();
  if (backgrounded) workspace?.pauseVoice();
  demoWideOpen = false;
  if (!['camera', 'demo'].includes(mode)) return;
  cancelDraft(backgrounded ? 'page-hidden' : 'page-visible');
  drawingLock = false;
  latestHands = { left: null, right: null };
  lastFrameAt = 0;
  if (mode === 'demo') {
    demo.left.pinched = demo.right.pinched = false;
    demoPointers.clear();
    updateDemoButtons();
  }
  if (backgrounded) {
    if (mode === 'camera') tracker.pauseProcessing();
    bodySession?.pause();
    $('cursor-left').hidden = $('cursor-right').hidden = true;
    setInstruction(mode === 'camera' ? 'Camera on · gestures paused while this tab is away.' : 'Practice paused while this tab is away.');
  } else {
    if (mode === 'camera') tracker.resumeProcessing();
    bodySession?.resume();
    setInstruction(mode === 'camera' ? 'Open your pinches to resume. Your camera is still connected.' : 'Open your pinches to resume practice.');
  }
});
window.addEventListener('pagehide', event => { if (event.persisted) workspaceMenu.close(); else workspaceMenu.dispose(); stopInput('page-exit'); workspace?.dispose(); buttonTargetCache?.dispose(); buttonTargetCache = null; });
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  backgrounded = document.hidden;
  workspace?.resume();
  dirty = true;
});
window.addEventListener('resize', resize);

function tick(now) {
  if (mode === 'demo' && !backgrounded && !document.hidden) {
    stepDemoMotion(now);
    stepDemoSignals(now);
    const hands = {};
    for (const side of ['left', 'right']) hands[side] = demo[side].signal
      ? simulatedSignalHand({ pose: demo[side].signal, side, x: demo[side].x, y: demo[side].y,
        aspect: innerWidth / innerHeight, rotationDegrees: demo[side].rotationDegrees || 0 })
      : { x: demo[side].x, y: demo[side].y, ratio: demoWideOpen ? Math.max(1.25, settings.calibration.spreadRatio + .1) : demo[side].pinched ? .08 : .8 };
    processHands(bodySession.acceptHands(hands, { timestamp: now }), now);
    bodySession.setGestureHands(snapshot?.hands, gripSnapshot);
  } else if (mode === 'camera' && !backgrounded && !document.hidden && !cameraLoading && (!lastFrameAt || now - lastFrameAt > 500)) {
    processHands({ left: null, right: null }, now);
  }
  bodySession.tick(now);
  if (mode === 'camera' && ['left', 'right'].some(side => cursorPresentation[side]?.state === 'paused')) updateGestureUI(performance.now(), false);
  if (dirty) render();
  requestAnimationFrame(tick);
}

let gestureControlId = 0;
for (const control of document.querySelectorAll('button,input[type="checkbox"]')) {
  if (control.closest('.demo-tray,.demo-handle') || control.hasAttribute('data-demo-control')) continue;
  control.id ||= `gesture-control-${++gestureControlId}`;
  control.setAttribute('data-gesture-click', '');
}

workspace = new WorkspaceController({
  notify,
  getInputMode: () => mode,
  onChange(editor) {
    lines = editor.store.items;
    storageWorks = editor.storageWorks;
    dirty = true;
    updateCounts();
  },
  onInteractionChange(editor) {
    cancelDraft('workspace-action');
    drawingLock = false;
    snapshot = engine.configure({ requireTogether: editor.editingId ? false : settings.together });
    if (mode === 'demo') { demo.left.pinched = demo.right.pinched = false; updateDemoButtons(); }
    dirty = true;
  },
  onPanelChange({ open, reason }) {
    if (open && reason !== 'targets' && reason !== 'scroll') {
      for (const name of ['help', 'color', 'actions']) {
        $(`${name}-panel`).hidden = true;
        $(`${name}-button`).setAttribute('aria-expanded', 'false');
      }
      closeSettings(false);
      cancelDraft('workspace-panel');
      drawingLock = false;
      if (mode === 'demo') { demo.left.pinched = demo.right.pinched = false; updateDemoButtons(); }
    } else resetHandActions();
  },
});
lines = workspace.store.items;
storageWorks = workspace.storageWorks;
document.addEventListener('workspace:scroll', resetHandActions);
applySettings();
if (settingsMigrationPending) { saveSettings(); settingsMigrationPending = false; }
updateCounts();
resize();
if (lines.length) { opened = true; $('welcome').hidden = true; }
requestAnimationFrame(tick);

// Diagnostics observe existing adapters and recognizers. They never schedule
// inference, open a camera, or feed retained display positions into gestures.
const trackingHealth = new TrackingHealth({ version: document.documentElement.dataset.pinchVersion });
const originalTrackerStatus = tracker.onStatus;
tracker.onStatus = status => {
  trackingHealth.status(status, performance.now());
  originalTrackerStatus(status);
};
function readTrackingHealth() {
  const now = performance.now(), perf = getCanvasPerformance();
  const body = bodySession, bodyTracker = body?.tracker;
  return trackingHealth.snapshot({
    mode, paused: backgrounded || document.hidden, loading: cameraLoading,
    tracking: tracker.diagnostics(now),
    width: $('webcam').videoWidth || null, height: $('webcam').videoHeight || null,
    hands: mode === 'camera' ? latestHands : snapshot?.hands,
    swipes: swipeSnapshot, feedback: trackingHealthFeedback,
    calibration: settings.calibration, lowLightAssist: settings.lowLightAssist,
    body: {
      enabled: body?.options.enabled, running: bodyTracker?.isRunning,
      paused: body?.paused, sessionId: body?.sessionId, epoch: bodyTracker?._epoch,
      status: body?.status, blocked: body?.blocked, meta: body?.rawMeta,
      visibleBodyCount: body?.pose?.visibleBodyCount,
      mode: bodyTracker?.processingMode, delegate: bodyTracker?.delegate,
      tracking: bodyTracker?.diagnostics?.(now),
    },
    performance: {
      handUpdates: perf.handProcessingCalls, artworkDraws: perf.artworkDraws,
      meanHandUpdateMs: perf.handProcessingCalls ? perf.handProcessingMs / perf.handProcessingCalls : null,
      maxHandUpdateMs: perf.maxHandProcessingMs, targets: perf.targets,
    },
  }, now);
}
const trackingHealthView = new TrackingHealthView({
  root: $('tracking-health'), read: readTrackingHealth,
  download(report) {
    const blob = new Blob([report], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url;
    link.download = `Pinch-tracking-diagnostics-${new Date().toISOString().replace(/[:.]/g, '-')}.txt`;
    link.hidden = true; document.body.appendChild(link);
    try { link.click(); } finally { link.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  },
});
function paintTrackingHealth() {
  if (document.hidden || $('settings-panel').hidden) return;
  trackingHealthView.render(readTrackingHealth(), performance.now());
}
let trackingHealthTimer = setInterval(paintTrackingHealth, 250);
window.addEventListener('pagehide', () => { clearInterval(trackingHealthTimer); trackingHealthTimer = null; });
window.addEventListener('pageshow', () => {
  if (trackingHealthTimer === null) trackingHealthTimer = setInterval(paintTrackingHealth, 250);
});
trackingHealthView.render(readTrackingHealth(), performance.now(), { force: true });
