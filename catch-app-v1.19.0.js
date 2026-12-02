import { CatchGame, CATCH_GAME_RULES } from './catch-game-v1.19.0.js';
import { CatchMotionTracker } from './catch-motion-v1.19.0.js';
import { CatchScene } from './catch-view-v1.19.0.js';
import { CatchCameraSession, loadCatchPreferences } from './catch-camera-v1.19.0.js';
import { CatchTrackingView } from './catch-tracking-view-v1.19.0.js';
import { CatchFeedback } from './catch-feedback-v1.19.0.js';
import { CatchDiagnostics } from './catch-diagnostics-v1.19.0.js';
import { CatchSkeletonReview, drawCatchSkeletonReview } from './catch-skeleton-review-v1.19.0.js';
import { BODY_CONNECTIONS, isBodyPoseFresh } from './body-pose-v1.19.0.js';
import { drawHandContactFeedback } from './hand-contact-view-v1.19.0.js';
import { workspaceMenuMarkup, initWorkspaceMenu } from './workspace-menu-v1.19.0.js';

const SIDES = ['left', 'right'];
const PHASE_LABELS = { ready: 'READY', held: 'BALL IN HAND', outbound: 'YOUR THROW', retrieving: 'ORBIT IS RETRIEVING', 'partner-hold': 'RETURN PREPARING', returning: 'CATCH THE RETURN', missed: 'TRY AGAIN', paused: 'PAUSED' };
const PARTNER_LABELS = { watching: 'Ready when you are', tracking: 'Moving to your throw', retrieving: 'Going to collect the ball', 'picking-up': 'Picking up the ball', carrying: 'Carrying the ball back', aiming: 'Lining up the return', throwing: 'Your turn to catch', holding: 'Lining up the return', returning: 'Your turn to catch', waiting: 'Waiting for your open hand' };
const HAND_LINKS = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],[9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const finite = Number.isFinite;
const boundCatchPoint = point => point && finite(point.x) && finite(point.y)
  ? { x: Math.max(-3.6, Math.min(3.6, point.x)), y: Math.max(.25, Math.min(4.6, point.y)), z: 0 } : null;
const cleanLabel = value => String(value || '').replaceAll('-', ' ');
const isRecovering = snapshot => snapshot.phase === 'paused' && ['tracking', 'timing'].includes(snapshot.pauseKind);

export const createCatchMotionTracker = (preferences = {}) => new CatchMotionTracker({
  ...preferences.motion, smoothingMs:preferences.tracker?.smoothingMs, assistedToss:true,
});

/** Browser host only. The game, input interpretation and perspective renderer are independent modules. */
export class CatchLabApp {
  constructor({ document: doc = globalThis.document, window: win = globalThis.window } = {}) {
    this.doc = doc; this.win = win; this.$ = id => doc.getElementById(id);
    this.root = this.$('catch-app'); this.court = this.$('court');
    this.hands = { left: null, right: null }; this.rawHands = null; this.pose = null;
    this.latestMetrics = null; this.lastSide = 'right'; this.lastInputAt = -Infinity; this.lastInputReceivedAt = -Infinity;
    this.disposed = false; this.listeners = []; this.uiAt = -Infinity; this.frame = null;
    this.cameraStarting = false; this.manualPause = false; this.cameraRequest = 0; this.timingRecoveryAfter = null;
    this.trackingVisible = true; this.bodyState = 'idle'; this.bodyMessage = '';
    this.now = () => win.performance.now();
    this.review = new CatchSkeletonReview();
    this.diagnostics = new CatchDiagnostics();
    this.reviewPlaying = false; this.reviewOffset = 0;
    this.game = new CatchGame({ activeHand: 'right', onEvent: event => this.onGameEvent(event) });
    this.preferences = loadCatchPreferences(win);
    this.motion = createCatchMotionTracker(this.preferences);
    this.feedback = new CatchFeedback();
    this.scene = new CatchScene(this.$('catch-canvas'));
    this.camera = new CatchCameraSession({ video: this.$('catch-video'), now: this.now, trackerOptions: this.preferences.tracker,
      onHands: (hands, pose, meta) => this.onCameraHands(hands, pose, meta),
      onStatus: detail => this.onCameraStatus(detail) });
    this.tracking = new CatchTrackingView({ canvas: this.$('tracking-overlay'), video: this.$('catch-video') });
    this.tracking.setVisible(true);
    this.$('catch-navigation').innerHTML = workspaceMenuMarkup({ version: doc.documentElement.dataset.pinchCatchVersion, workspace: 'catch' });
    this.menu = initWorkspaceMenu({ element: this.$('catch-navigation').firstElementChild, document: doc, window: win });
    this.reducedMotion = win.matchMedia('(prefers-reduced-motion: reduce)');
    this.mobile = win.matchMedia('(max-width: 850px)');
    this.bind(); this.resize();
    if (typeof win.ResizeObserver === 'function') { this.resizer = new win.ResizeObserver(() => this.resize()); this.resizer.observe(this.court); }
    this.$('graphics-error').hidden = this.scene.available;
    this.game.reset(this.now()); this.updateUi(this.game.getSnapshot(), this.now());
    this.animate();
  }
  listen(target, type, handler, options) { target.addEventListener(type, handler, options); this.listeners.push(() => target.removeEventListener(type, handler, options)); }
  text(id, value) { const node = this.$(id); const next = String(value ?? '—'); if (node.textContent !== next) node.textContent = next; }
  status(message) { this.text('app-status', message); }
  bind() {
    this.listen(this.$('camera-button'), 'click', () => {
      if (this.camera.running || this.cameraStarting) this.stopCamera();
      else this.startCamera();
    });
    this.listen(this.$('pause-button'), 'click', () => {
      const snapshot = this.game.getSnapshot();
      if (snapshot.phase === 'paused' && !isRecovering(snapshot)) this.resume();
      else this.pause('Resume when you’re ready.');
    });
    this.listen(this.$('resume-button'), 'click', () => this.resume());
    this.listen(this.$('reset-button'), 'click', () => this.reset());
    this.listen(this.$('copy-diagnostic-report'), 'click', () => this.copyDiagnosticReport());
    this.listen(this.$('difficulty'), 'change', event => {
      this.game.configure({ difficulty: event.target.value }); this.reset();
      this.status(`${event.target.selectedOptions[0].textContent}. A new rally is ready.`);
    });
    this.listen(this.$('show-camera'), 'change', () => this.updateCameraPreview());
    this.listen(this.$('tracking-button'), 'click', () => {
      this.trackingVisible = !this.trackingVisible;
      this.$('tracking-button').setAttribute('aria-pressed', String(this.trackingVisible));
      this.tracking.setVisible(this.trackingVisible);
      this.uiAt = -Infinity;
    });
    this.listen(this.$('settings-button'), 'click', () => this.root.dataset.panelOpen === 'true'
      ? this.closePanel() : this.showTab('play', this.$('settings-button')));
    this.listen(this.$('guide-button'), 'click', () => this.showTab('guide', this.$('guide-button')));
    this.listen(this.$('retry-body'), 'click', () => { this.$('retry-body').hidden = true; this.camera.startBody(); });
    this.listen(this.$('review-enabled'), 'change', event => {
      this.review?.setEnabled(event.target.checked === true);
      this.reviewPlaying = false; this.reviewOffset = 0; this.updateReviewUi();
    });
    this.listen(this.$('review-play'), 'click', () => {
      const clip = this.review?.snapshot().clip;
      if (!clip || !this.manualPause) return;
      this.reviewPlaying = !this.reviewPlaying;
      if (this.reviewPlaying) {
        if (this.reviewOffset >= clip.durationMs) this.reviewOffset = 0;
        this.reviewPlayStartedAt = this.now(); this.reviewPlayOffset = this.reviewOffset || 0;
      }
      this.updateReviewUi();
    });
    this.listen(this.$('review-scrub'), 'input', event => {
      this.reviewPlaying = false; this.reviewOffset = Number(event.target.value) || 0;
      this.updateReviewUi();
    });
    for (const tab of this.doc.querySelectorAll('[data-tab]')) {
      this.listen(tab, 'click', () => this.showTab(tab.dataset.tab));
      this.listen(tab, 'keydown', event => {
        if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const tabs = [...this.doc.querySelectorAll('[data-tab]')], i = tabs.indexOf(tab);
        const index = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (i + (['ArrowDown', 'ArrowRight'].includes(event.key) ? 1 : -1) + tabs.length) % tabs.length;
        this.showTab(tabs[index].dataset.tab); tabs[index].focus({ preventScroll: true });
      });
    }
    this.listen(this.$('panel-close'), 'click', () => this.closePanel());
    this.listen(this.doc, 'keydown', event => {
      if (event.key === 'Escape' && this.root.dataset.panelOpen === 'true') { event.preventDefault(); this.closePanel(); }
    });
    this.listen(this.win, 'resize', () => this.resize());
    // Browser chrome, permission prompts and passive menu hover can move focus
    // while the game is still visible. Only real page lifecycle changes stop it.
    this.listen(this.doc, 'visibilitychange', () => { if (this.doc.hidden && (this.camera.running || this.cameraStarting)) this.pause('The page was hidden. Resume when you’re ready.'); });
    this.listen(this.win, 'pagehide', () => {
      if (this.camera.running || this.cameraStarting) this.pause('The page was left. Resume to reconnect.');
      this.camera.stop({ silent: true }); this.review?.clear(); this.reviewPlaying = false;
    });
  }
  showTab(name, trigger) {
    if (trigger) this.lastPanelTrigger = trigger;
    for (const tab of this.doc.querySelectorAll('[data-tab]')) {
      const active = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(active)); tab.tabIndex = active ? 0 : -1;
      this.$(`panel-${tab.dataset.tab}`).hidden = !active;
    }
    this.$('catch-panels').scrollTop = 0;
    this.root.dataset.panelOpen = 'true';
    this.$('settings-button').setAttribute('aria-expanded', 'true');
    this.$('catch-sidebar').inert = false;
    if ((this.camera.running || this.cameraStarting) && !this.manualPause) this.pause('Settings are open. Close the panel and resume when you’re ready.');
  }
  closePanel({ focus = true } = {}) {
    this.reviewPlaying = false;
    this.root.dataset.panelOpen = 'false';
    this.$('settings-button').setAttribute('aria-expanded', 'false');
    this.$('catch-sidebar').inert = true;
    if (focus) (this.lastPanelTrigger || this.$('settings-button')).focus({ preventScroll: true });
  }
  resize() {
    const rect = this.court.getBoundingClientRect();
    const width = Math.max(1, rect.width), height = Math.max(1, rect.height);
    const dpr = Math.max(1, Math.min(2, this.win.devicePixelRatio || 1));
    const changed = !this.viewport || this.viewport.width !== width || this.viewport.height !== height || this.viewport.dpr !== dpr;
    if (changed) {
      this.viewport = { width, height, dpr };
      this.scene.resize(width, height, dpr);
      this.tracking?.resize(width, height, dpr);
    }
    if (changed) this.resetInputs();
  }
  resetInputs() {
    this.inputAfter = this.now();
    this.diagnostics?.event('input-reset', this.inputAfter);
    this.inputInterrupted = false;
    this.motion.reset(); this.hands = { left: null, right: null };
    this.rawHands = null; this.pose = null; this.latestMetrics = null; this.lastInputAt = -Infinity;
    this.lastInputReceivedAt = -Infinity;
    this.diagnosticSnapshot = null;
    this.feedback?.reset();
    this.review?.clear({ keepClip: true }); this.reviewPlaying = false;
    this.tracking?.clear();
    this.uiAt = -Infinity;
  }
  async startCamera() {
    if (this.cameraStarting || this.camera.running || this.disposed) return;
    const request = ++this.cameraRequest;
    this.closePanel({ focus: false }); this.bodyState = 'loading'; this.bodyMessage = '';
    this.manualPause = false; this.resetInputs(); this.game.resume(this.now());
    this.cameraStarting = true; this.updateCameraButton();
    const result = await this.camera.start(this.preferences?.cameraId);
    if (this.disposed || request !== this.cameraRequest) return;
    this.cameraStarting = false; this.updateCameraButton(); this.updateCameraPreview();
    if (result && !this.manualPause) this.game.resume(this.now());
  }
  stopCamera() {
    this.cameraRequest += 1; this.cameraStarting = false; this.manualPause = false;
    // Stop is a session boundary even while an exchange is active. resume()
    // alone would leave cached open-hand authority and a return countdown live.
    // End that exchange before disconnecting, retaining the session statistics.
    const now = this.now();
    this.game.pause('Camera stopped.', now); this.game.resume(now);
    this.camera.stop({ silent: true }); this.resetInputs();
    this.bodyState = 'idle'; this.bodyMessage = '';
    this.status('Camera off. Start the camera to play with your hands.');
    this.updateCameraButton(); this.updateCameraPreview();
  }
  updateCameraButton() {
    const active = this.camera.running || this.cameraStarting;
    const label = active ? this.cameraStarting ? 'Cancel start' : 'Stop camera' : 'Start camera';
    this.$('camera-button').querySelector('span').textContent = label;
  }
  updateCameraPreview() { this.$('camera-preview').hidden = !(this.camera.running && this.$('show-camera').checked); }
  onCameraStatus(detail) {
    if (this.disposed) return;
    if (detail.channel === 'body') {
      this.bodyState = detail.bodyState; this.bodyMessage = detail.message || '';
      if (detail.bodyState === 'error') this.pose = null;
      const ready = detail.bodyState === 'ready';
      this.text('body-status', ready ? 'Upper-body tracking ready. Keep shoulders and elbows in view.' : detail.message);
      this.$('retry-body').hidden = detail.bodyState !== 'error';
      return;
    }
    if (detail.message) this.status(detail.message);
    if (detail.state === 'error') { this.resetInputs(); this.game.pause(detail.message || 'Camera unavailable. Reconnect it, then start the camera again.', this.now()); }
    this.updateCameraButton(); this.updateCameraPreview();
  }
  onCameraHands(rawHands, pose, meta) {
    if (!this.camera.running || this.manualPause || this.disposed || this.doc.hidden) return;
    const now = this.now();
    const sourceTimestamp = meta.timestamp;
    if (!finite(sourceTimestamp)) {
      // Watchdog/error notifications contain no new camera observation. Keep
      // bounded closed motion; never renew delivery age or confirm a release.
      this.motion.interrupt();
      this.inputInterrupted = true;
      this.diagnostics?.interruption(meta.interruptionReason || 'untimestamped-interruption', now);
      this.diagnostics?.observe(meta, now, null, rawHands, this.game.getSnapshot(), this.motion);
      return;
    }
    if (sourceTimestamp <= (this.inputAfter ?? -Infinity)
      || meta.sessionId !== undefined && this.camera.generation !== undefined
        && meta.sessionId !== this.camera.generation || meta.stale) {
      this.diagnostics?.event('rejected-frame', now, { reason: meta.stale ? 'stale-result' : 'session-boundary' });
      return;
    }
    const current = this.game.getSnapshot();
    if (current.phase === 'paused' && current.pauseKind === 'timing') {
      // A stalled render loop must not resume unseen physics. A genuinely new
      // capture resets only this exchange; the recovery frame cannot play it.
      if (finite(this.timingRecoveryAfter) && sourceTimestamp > this.timingRecoveryAfter
        && sourceTimestamp <= now && now - sourceTimestamp <= CATCH_GAME_RULES.handFreshMs) {
        this.resetInputs(); this.game.resume(now);
        this.status('Camera caught up. Open your pinch, then pick up the ball again.');
      }
      return;
    }
    // Body work borrows the camera asynchronously. A fresh hand after Reset
    // must not display or analyze a body pose captured before that boundary.
    if (pose && pose.timestamp <= (this.inputAfter ?? -Infinity)) pose = null;
    const result = this.motion.update(rawHands, pose, now, {
      aspect: meta.width > 0 && meta.height > 0 ? meta.width / meta.height : 4 / 3, sourceTimestamp,
      heldBy: current.heldBy, heldPhase: current.phase,
    });
    if (!result.fresh) {
      this.diagnostics?.observe(meta, now, result, rawHands, current, this.motion);
      return;
    }
    this.review?.observe({ hands: rawHands, pose, capturedAt: result.timestamp, receivedAt: now, source: 'camera',
      aspect: meta.width > 0 && meta.height > 0 ? meta.width / meta.height : 4 / 3 });
    this.rawHands = rawHands; this.pose = pose; this.lastInputAt = result.timestamp; this.lastInputReceivedAt = now;
    this.inputInterrupted = false;
    const hands = {};
    for (const side of SIDES) {
      const hand = result[side];
      const contact = hand?.pendingRelease?.onsetPoint || hand?.point;
      const point = contact && boundCatchPoint(this.scene.unproject({ x: contact.x * this.scene.width, y: contact.y * this.scene.height }, 0));
      const closedPoint = hand?.pinchOnset?.point && boundCatchPoint(this.scene.unproject({
        x: hand.pinchOnset.point.x * this.scene.width, y: hand.pinchOnset.point.y * this.scene.height,
      }, 0));
      const pinchOnset = closedPoint ? { at: hand.pinchOnset.at, point: closedPoint } : null;
      let release = hand?.release;
      if (release) {
        const releasePoint = release.onsetPoint && boundCatchPoint(this.scene.unproject({
          x: release.onsetPoint.x * this.scene.width, y: release.onsetPoint.y * this.scene.height,
        }, 0));
        release = { ...release, ...(releasePoint ? { releasePoint } : {}) };
      }
      hands[side] = hand && point ? { ...hand, point, release, pinchOnset,
        observedAt: result.timestamp, receivedAt: now } : null;
    }
    this.hands = hands;
    const gameSnapshot = this.game.observe(hands, now);
    this.diagnostics?.observe(meta, now, result, rawHands, gameSnapshot, this.motion);
    const held = gameSnapshot.heldBy;
    const side = held || SIDES.find(key => hands[key]?.closed) || (hands[this.lastSide] ? this.lastSide : SIDES.find(key => hands[key]));
    if (side) { this.lastSide = side; this.latestMetrics = hands[side]?.metrics ?? null; } else this.latestMetrics = null;
    this.feedbackFor(gameSnapshot, now);
  }
  pause(reason) {
    if (this.disposed || this.manualPause) return;
    const observed = this.feedbackFor(this.game.getSnapshot(), this.now());
    const diagnostic = observed.metrics ? { metrics: structuredClone(observed.metrics),
      energy: observed.energy, held: observed.held } : null;
    this.cameraRequest += 1; this.manualPause = true; this.resetInputs();
    this.diagnosticSnapshot = diagnostic;
    this.game.pause(reason, this.now()); this.camera.pause(reason); this.cameraStarting = false;
    this.updateCameraButton(); this.uiAt = -Infinity;
  }
  resume() {
    if (this.doc.hidden || this.disposed) return;
    this.manualPause = false; this.closePanel({ focus: false }); this.resetInputs();
    this.game.resume(this.now());
    if (this.camera.running) this.camera.resume();
    else { this.startCamera(); return; }
    this.court.focus({ preventScroll: true }); this.uiAt = -Infinity;
  }
  reset() {
    this.closePanel({ focus: false });
    this.manualPause = false; this.resetInputs(); this.game.reset(this.now()); this.camera.resume();
    this.review?.clear(); this.reviewOffset = 0; this.throwSummaryReport = null;
    this.status(this.camera.running ? 'New rally. Open your pinch, then pick up the ball.' : 'Camera off. Start the camera to play with your hands.');
    this.court.focus({ preventScroll: true }); this.uiAt = -Infinity;
  }
  onGameEvent(event) {
    this.diagnostics?.event(event.type, event.at, event);
    if (!this.root) return;
    if (event.type === 'pause') this.timingRecoveryAfter = event.outcome === 'timing' ? event.at : null;
    else if (event.type === 'resume' || event.type === 'reset') this.timingRecoveryAfter = null;
    if (event.type === 'throw' || event.type === 'drop') {
      this.throwSummaryReport = event.report ? structuredClone(event.report) : null;
      this.throwSummaryUntil = event.at + 4200;
      this.review?.finish(event.report); this.reviewPlaying = false;
      this.reviewOffset = this.review?.snapshot().clip?.releaseOffsetMs || 0;
    }
    if (event.type === 'catch') this.status('Caught! Throw it back to keep the rally going.');
    else if (event.type === 'partner-catch') this.status('Orbit caught your throw. Open your hand for the return.');
    else if (event.type === 'retrieve-start') this.status('Orbit is going to collect the ball. Open your right hand for the return.');
    else if (event.type === 'retrieve-pickup') this.status('Orbit has the ball and is carrying it back.');
    else if (event.type === 'retrieve-complete') this.status('Orbit is back. Keep your right hand open for the return.');
    else if (event.type === 'drop' || event.type === 'miss' && event.outcome === 'dropped') this.status('Ball released without recent throw motion. Orbit will collect it.');
    else if (event.type === 'miss') this.status('Missed this one. A new ball will be ready in a moment.');
    if (!['tracking', 'tracking-restored'].includes(event.outcome)) this.uiAt = -Infinity;
  }
  updateReviewUi(now = this.now()) {
    if (!this.review) return;
    const state = this.review.snapshot(), clip = state.clip;
    if (this.reviewPlaying && (!this.manualPause || this.root.dataset.panelOpen !== 'true' || !clip)) this.reviewPlaying = false;
    if (this.reviewPlaying) {
      this.reviewOffset = Math.min(clip.durationMs, this.reviewPlayOffset + Math.max(0, now - this.reviewPlayStartedAt));
      if (this.reviewOffset >= clip.durationMs) this.reviewPlaying = false;
    }
    this.$('review-enabled').checked = state.enabled;
    this.$('review-stage').hidden = !clip;
    this.$('review-play').disabled = !clip || !this.manualPause;
    this.text('review-play', this.reviewPlaying ? 'Pause replay' : 'Play replay');
    this.text('review-status', !state.enabled ? 'Enable before throwing. The last skeleton stays only in this tab.'
      : clip ? 'Last throw · skeleton only. The marker shows when the release began.'
        : 'Ready to capture the skeleton around your next throw.');
    const scrub = this.$('review-scrub');
    scrub.disabled = !clip; scrub.max = String(clip?.durationMs || 0);
    this.reviewOffset = Math.max(0, Math.min(clip?.durationMs || 0, this.reviewOffset || 0));
    scrub.value = String(Math.round(this.reviewOffset));
    this.text('review-time', clip ? `${(this.reviewOffset / 1000).toFixed(2)} / ${(clip.durationMs / 1000).toFixed(2)}s` : '0.00s');
    this.text('review-release-marker', clip ? `Release at ${(clip.releaseOffsetMs / 1000).toFixed(2)}s` : 'Release —');
    const marker = this.$('review-release-marker');
    marker.hidden = !clip;
    marker.style.left = `${clip?.durationMs > 0 ? Math.max(0, Math.min(100, clip.releaseOffsetMs / clip.durationMs * 100)) : 0}%`;
    const canvas = this.$('throw-review-canvas'), context = canvas.getContext?.('2d');
    if (!context || this.root.dataset.panelOpen !== 'true') return;
    const width = 304, height = 228, dpr = Math.max(1, Math.min(2, this.win.devicePixelRatio || 1));
    if (canvas.width !== width * dpr || canvas.height !== height * dpr) { canvas.width = width * dpr; canvas.height = height * dpr; }
    drawCatchSkeletonReview(context, clip ? this.review.sampleAt(this.reviewOffset) : null, { width, height, dpr });
  }
  feedbackFor(snapshot, now) {
    this.feedback ??= new CatchFeedback();
    return this.feedback.update(snapshot, { hands: this.hands, side: 'right', now,
      inputInterrupted: this.inputInterrupted,
      active: this.camera.running && !this.manualPause && !this.doc.hidden });
  }
  diagnosticReport() {
    return JSON.stringify(this.diagnostics.report({ now: this.now(),
      camera: this.camera.diagnostics?.(), game: this.game.getSnapshot() }), null, 2);
  }
  async copyDiagnosticReport() {
    const report = this.diagnosticReport();
    const fallback = this.$('diagnostic-report');
    try {
      await this.win.navigator.clipboard.writeText(report);
      fallback.hidden = true;
      this.text('diagnostic-status', 'Diagnostic report copied. No video or skeleton data included.');
    } catch {
      fallback.value = report; fallback.hidden = false; fallback.focus(); fallback.select();
      this.text('diagnostic-status', 'Report ready below. Copy the selected text.');
    }
  }
  instruction(snapshot, feedback) {
    if (this.cameraStarting) return 'Starting your camera. Keep your hands and shoulders in view.';
    if (!this.camera.running && snapshot.phase !== 'paused') return 'Start the camera. Use your tracked hands to pick up, throw, and catch.';
    if (snapshot.phase === 'paused' && snapshot.pauseKind === 'timing') return 'Camera is catching up. A fresh exchange starts when tracking returns.';
    if (feedback?.held) {
      if (feedback.metrics?.trackingInterrupted) return 'Tracking interrupted. Keep your grip in view while fresh results arrive.';
      if (snapshot.phase === 'paused' && snapshot.pauseKind === 'tracking') return 'Keep your grip in view while tracking recovers.';
      const stage = feedback.metrics?.throwStage;
      if (feedback.metrics?.throwMode === 'assisted') {
        if (stage === 'release') return 'Open grip detected. Releasing your toss.';
        if (stage === 'swinging') return 'Movement adds strength. Open your grip to toss.';
        return 'Ready for a gentle toss. Open your grip whenever you like.';
      }
      if (stage === 'pulling-back') return 'Pull your hand back: it should look smaller in the camera.';
      if (stage === 'throwing') return 'Move your hand toward the camera, then open the grip to release.';
      if (stage === 'release') return 'Release detected. Confirming the open grip.';
      return 'Holding. Move your hand back to load the throw.';
    }
    if (snapshot.phase === 'ready') return 'Pinch the ball with your right hand to pick it up.';
    return snapshot.message;
  }
  updateUi(snapshot, now, feedback = this.feedbackFor(snapshot, now)) {
    const recovering = isRecovering(snapshot) && !feedback.held;
    const paused = snapshot.phase === 'paused' && !isRecovering(snapshot);
    this.$('pause-overlay').hidden = !paused;
    this.text('pause-reason', snapshot.pauseReason || 'Resume when you’re ready.');
    this.$('pause-button').setAttribute('aria-label', paused ? 'Resume rally' : 'Pause rally');
    this.$('pause-button').disabled = !paused && !this.camera.running && !this.cameraStarting;
    this.$('pause-button').title = paused ? 'Resume rally' : 'Pause rally';
    this.$('pause-button').querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
    const motionStage = feedback.metrics?.throwStage;
    const stageText = motionStage === 'pulling-back' ? 'PULLING BACK'
      : motionStage === 'swinging' ? 'SWINGING'
      : motionStage === 'throwing' ? 'THROWING'
      : motionStage === 'release' ? 'RELEASE' : 'HOLDING';
    this.text('phase-badge', !this.camera.running && !paused ? this.cameraStarting ? 'CONNECTING' : 'CAMERA OFF'
      : feedback.held ? stageText
        : recovering ? snapshot.pauseKind === 'timing' ? 'CAMERA CATCHING UP' : 'FINDING YOUR HAND'
          : snapshot.phase === 'outbound' ? 'RELEASE'
            : PHASE_LABELS[snapshot.phase] || 'READY');
    this.text('source-badge', this.cameraStarting ? 'Connecting' : this.manualPause ? 'Tracking paused' : this.camera.running
      ? this.bodyState === 'ready' ? 'Hands + body · on device' : 'Hand tracking · on device' : 'Camera off');
    this.text('court-instruction', this.instruction(snapshot, feedback));
    this.text('partner-status', PARTNER_LABELS[snapshot.partner?.state] || cleanLabel(snapshot.partner?.state) || 'Your catch partner');
    this.text('rally-value', snapshot.stats.streak);
    this.$('arrival-time').hidden = snapshot.phase !== 'returning' || !finite(snapshot.target?.eta);
    if (!this.$('arrival-time').hidden) this.text('arrival-time', `${Math.max(0, snapshot.target.eta).toFixed(1)}s`);
    const fresh = finite(this.lastInputReceivedAt) && now >= this.lastInputReceivedAt
      && now - this.lastInputReceivedAt <= CATCH_GAME_RULES.handPresenceMs;
    const diagnostic = this.manualPause ? this.diagnosticSnapshot : null;
    const metrics = diagnostic?.metrics || feedback.metrics;
    const energy = diagnostic ? Math.round(diagnostic.energy) : feedback.held ? Math.round(feedback.energy) : 0;
    this.text('energy-title', metrics?.throwMode === 'assisted' ? 'Next toss'
      : metrics?.throwStage === 'pulling-back' ? 'Preparation' : 'Throw power');
    this.$('throw-meter').hidden = !feedback.held;
    this.text('throw-stage', feedback.held ? stageText : 'HOLDING');
    this.$('load-meter').value = energy; this.text('load-value', `${energy}%`);
    this.text('energy-value', `${energy}%`); this.$('energy-meter').value = energy;
    this.text('energy-hint', diagnostic ? 'Last observed before pausing.' : recovering ? snapshot.pauseKind === 'timing'
      ? 'Waiting for fresh camera tracking. The exchange resets automatically.' : 'Keep your pinched hand in view. Tracking resumes automatically.'
      : feedback.held ? this.instruction(snapshot, feedback) : 'Pinch the ball with your right hand.');
    const breakdown = metrics?.energyBreakdown;
    this.text('energy-source-label', diagnostic ? 'Last observed · paused'
      : metrics?.throwMode === 'assisted' ? 'Gentle toss + movement boost'
        : metrics ? 'Stabilized hand movement' : 'Waiting for your right hand');
    const points = value => finite(value) ? `${value.toFixed(1)}` : '—';
    this.text('energy-breakdown', (feedback.held || diagnostic?.held) && breakdown
      ? metrics?.throwMode === 'assisted' ? `Gentle ${points(breakdown.base)} + movement ${points(breakdown.hand)}`
        : `Hand movement ${points(breakdown.hand ?? breakdown.total)}` : 'Hand movement —');
    this.text('metric-hand', diagnostic || feedback.held || fresh && this.hands.right ? 'Right' : '—');
    this.text('metric-extension', finite(metrics?.armExtension) ? `${Math.round(metrics.armExtension * 100)}%` : '—');
    this.text('metric-shoulder', finite(metrics?.shoulderTurn) ? `${Math.round(metrics.shoulderTurn)}°` : '—');
    this.text('metric-alignment', finite(metrics?.alignment) ? `${Math.round(metrics.alignment)}%` : '—');
    this.text('metric-quality', !metrics ? 'Waiting for hand' : cleanLabel(metrics.quality) || 'Hand-only');
    {
      const state = side => !feedback.hands[side] ? 'not in view'
        : !feedback.hands[side].known ? 'open to arm' : feedback.hands[side].closed ? 'pinched' : 'open';
      this.text('hand-status', `Left: ${state('left')} · Right: ${state('right')}`);
      for (const side of SIDES) {
        this.text(`${side}-hand-state`, cleanLabel(state(side)));
        this.$(`${side}-hand-state`).dataset.state = state(side) === 'not in view' ? 'missing' : state(side) === 'pinched' ? 'pinched' : 'open';
      }
    }
    for (const [id, key] of [['stat-throws','throws'],['stat-partner','partnerCatches'],['stat-catches','catches'],['stat-misses','misses'],['stat-best','bestStreak'],['stat-retrievals','retrievals']]) this.text(id, snapshot.stats[key]);
    const last = snapshot.lastThrow;
    this.text('last-throw-title', last ? last.throwMode === 'assisted' ? `Assisted toss · ${Math.round(last.energy)}% strength`
      : last.outcome === 'dropped' ? 'Ball dropped · no throw motion' : `Camera throw · ${Math.round(last.energy)}% power` : 'Your first throw is waiting.');
    this.text('last-energy', last ? `${Math.round(last.energy)}%` : '—');
    this.text('last-alignment', finite(last?.alignment) ? `${Math.round(last.alignment)}%` : '—');
    this.text('last-outcome', last ? `${cleanLabel(last.outcome || 'In flight')}${last.returnOutcome ? ` · return ${cleanLabel(last.returnOutcome)}` : ''}` : '—');
    this.text('last-release-angle', finite(last?.releaseAngle) ? `${Math.round(last.releaseAngle)}°` : '—');
    const brief = this.throwSummaryReport;
    this.$('throw-summary').hidden = !brief || now > this.throwSummaryUntil || paused;
    this.text('throw-summary-text', brief ? `Power ${Math.round(brief.energy || 0)}% · loft ${finite(brief.releaseAngle) ? `${Math.round(brief.releaseAngle)}°` : '—'}` : '');
    this.updateReviewUi(now);
    this.updateCameraPreview(); this.drawCameraOverlay(now);
  }
  drawTracking(now) {
    if (!this.tracking) return;
    const visualHands = Object.fromEntries(SIDES.map(side => [side, this.rawHands?.[side]
      ? { ...this.rawHands[side], pinched: this.hands[side]?.known ? this.hands[side].closed === true : undefined } : null]));
    const status = this.tracking.render({
      rawHands: visualHands,
      pose: this.camera.pose !== undefined ? this.camera.pose : this.pose,
      now, handsObservedAt: this.lastInputAt, handsReceivedAt: this.lastInputReceivedAt,
      cameraState: this.manualPause ? 'paused' : this.camera.state,
      bodyState: this.bodyState, bodyMessage: this.bodyMessage,
    });
    if (status) {
      this.text('body-mirror-state', status.label); this.text('body-mirror-detail', status.detail);
      this.$('body-mirror-card').dataset.state = status.state;
    }
  }
  drawCameraOverlay(now) {
    if (this.$('camera-preview').hidden) return;
    const canvas = this.$('camera-overlay'), context = canvas.getContext('2d'); if (!context) return;
    if (canvas.width !== 304 || canvas.height !== 228) { canvas.width = 304; canvas.height = 228; }
    context.clearRect(0, 0, 304, 228); context.lineWidth = 1.4; context.lineCap = 'round';
    const project = point => ({ x: point.x * 304, y: point.y * 228 });
    const line = (a, b) => { const x = project(a), y = project(b); context.beginPath(); context.moveTo(x.x,x.y); context.lineTo(y.x,y.y); context.stroke(); };
    if (isBodyPoseFresh(this.pose, now)) {
      context.strokeStyle = '#b7f3e19c';
      for (const [a,b] of BODY_CONNECTIONS) if (this.pose.landmarks[a]?.visible && this.pose.landmarks[b]?.visible) line(this.pose.landmarks[a], this.pose.landmarks[b]);
    }
    if (!finite(this.lastInputReceivedAt) || now < this.lastInputReceivedAt
      || now - this.lastInputReceivedAt > CATCH_GAME_RULES.handPresenceMs) return;
    for (const side of SIDES) {
      const hand = this.rawHands?.[side]; if (!hand?.landmarks) continue;
      const color = side === 'left' ? '#8fe6ce' : '#ff9c83'; context.strokeStyle = color;
      for (const [a,b] of HAND_LINKS) if (finite(hand.landmarks[a]?.x) && finite(hand.landmarks[b]?.x)) line(hand.landmarks[a], hand.landmarks[b]);
      drawHandContactFeedback(context, { ...hand, pinched: this.hands[side]?.known ? this.hands[side].closed === true : undefined }, { mapPoint: project, color, scale: .7 });
    }
  }
  animate() {
    if (this.disposed) return;
    const now = this.now();
    const snapshot = this.game.tick(now);
    const feedback = this.feedbackFor(snapshot, now);
    this.scene.render(feedback.snapshot, { hands: feedback.hands, now, reducedMotion: this.reducedMotion.matches });
    this.drawTracking(now);
    if (now - this.uiAt >= 140) { this.updateUi(snapshot, now, feedback); this.uiAt = now; }
    this.frame = this.win.requestAnimationFrame(() => this.animate());
  }
  dispose() {
    if (this.disposed) return;
    this.cameraRequest += 1;
    this.disposed = true; this.camera.dispose(); this.menu.dispose(); this.resizer?.disconnect();
    this.review?.clear(); this.reviewPlaying = false;
    this.win.cancelAnimationFrame(this.frame); this.scene.dispose(); this.tracking?.dispose(); for (const remove of this.listeners) remove();
  }
}

export let catchLabApp = null;
if (typeof document !== 'undefined' && document.getElementById('catch-app')) {
  try { catchLabApp = new CatchLabApp(); }
  catch (error) {
    const status = document.getElementById('app-status');
    if (status) status.textContent = `Catch Lab could not start: ${error?.message || 'unknown error'}. Reload the complete release.`;
  }
}
