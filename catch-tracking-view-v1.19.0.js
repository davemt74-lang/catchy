import { BodyMirrorView, describeBodyStatus } from './body-view-v1.19.0.js';
import { isBodyPoseFresh } from './body-pose-v1.19.0.js';

const SIDES = ['left', 'right'];
const finite = Number.isFinite;
const positive = value => finite(value) && value > 0;
const timestamp = value => finite(value) && value >= 0;
// Only actual accepted deliveries extend visual presence. Capture provenance
// remains unchanged, and rendering never supplies input to the game.
const HAND_DISPLAY_MS = 500;
const PAINT_INTERVAL_MS = 30; // Match the main Canvas BodySession paint cadence.

/**
 * The full-page Catch mirror uses the same skeleton and fingertip renderer as
 * Pinch Canvas. All incoming x/y coordinates are already mirrored by the shared
 * trackers. This presentation layer never changes gestures, energy or cameras.
 */
export class CatchTrackingView {
  constructor({ canvas, video } = {}) {
    this.canvas = canvas || null;
    this.width = 1; this.height = 1; this.dpr = 1;
    this.visible = true; this.disposed = false;
    this.lastNow = -Infinity; this.rejectThrough = -Infinity;
    this.handDelivery = null;
    this.lastPaint = -Infinity; this.lastPaintKey = null;
    this.paintedPresence = [false, false, false]; this.cleared = false;
    try { this.mirror = new BodyMirrorView({ canvas, video }); }
    catch { this.mirror = null; }
    this.available = !!this.mirror;
    this.mirror?.setVisible(true);
  }

  resize(width, height, dpr = globalThis.devicePixelRatio || 1) {
    if (this.disposed) return false;
    const w = positive(width) ? width : 1;
    const h = positive(height) ? height : 1;
    const ratio = finite(dpr) ? Math.max(1, Math.min(2, dpr)) : 1;
    if (w !== this.width || h !== this.height || ratio !== this.dpr) this.clear();
    this.width = w; this.height = h; this.dpr = ratio;
    if (this.canvas) {
      const pw = Math.max(1, Math.round(w * ratio)), ph = Math.max(1, Math.round(h * ratio));
      if (this.canvas.width !== pw) this.canvas.width = pw;
      if (this.canvas.height !== ph) this.canvas.height = ph;
    }
    return this.available;
  }

  setVisible(visible) {
    if (this.disposed) return;
    const next = !!visible;
    if (next === this.visible) return;
    this.visible = next;
    this.clear();
    this.mirror?.setVisible(next);
    if (this.canvas) this.canvas.hidden = !next;
  }

  clear() {
    this.rejectThrough = Math.max(this.rejectThrough, this.lastNow);
    this.lastPaint = -Infinity; this.lastPaintKey = null;
    this.paintedPresence = [false, false, false];
    if (!this.cleared) this.mirror?.clear();
    this.cleared = true;
  }

  /**
   * The stretched image-to-stage transform exactly matches CatchLabApp's input
   * mapping (normalized x * scene.width, normalized y * scene.height). There is
   * no additional camera mirroring, clipping or inference of physical depth.
   */
  render({ rawHands = null, pose = null, now, handsObservedAt = null, handsReceivedAt = handsObservedAt,
    cameraState = 'stopped', bodyState = 'idle', bodyMessage = '' } = {}) {
    const validNow = timestamp(now);
    const backward = validNow && now < this.lastNow;
    if (validNow && !backward) this.lastNow = now;
    const active = !this.disposed && this.visible
      && cameraState === 'ready' && validNow && !backward;
    const acceptedDelivery = active && timestamp(handsObservedAt) && handsObservedAt > this.rejectThrough
      && timestamp(handsReceivedAt) && handsObservedAt <= handsReceivedAt && handsReceivedAt <= now
      && handsReceivedAt - handsObservedAt <= HAND_DISPLAY_MS && now - handsReceivedAt <= HAND_DISPLAY_MS;
    if (acceptedDelivery && (!this.handDelivery || handsObservedAt > this.handDelivery.observedAt)) {
      this.handDelivery = { observedAt: handsObservedAt, receivedAt: handsReceivedAt };
    }
    const handFresh = active && handsObservedAt > this.rejectThrough && this.handDelivery?.observedAt === handsObservedAt
      && now - this.handDelivery.receivedAt <= HAND_DISPLAY_MS;
    const currentHands = Object.fromEntries(SIDES.map(side => [side,
      handFresh && Array.isArray(rawHands?.[side]?.landmarks)
        && rawHands[side].landmarks.length >= 21 ? rawHands[side] : null]));
    const bodyAvailable = !['error', 'loading', 'stopped', 'paused'].includes(bodyState);
    const currentPose = active && bodyAvailable && pose?.source === 'camera'
      && pose?.coordinates === 'mirrored_image_xy' && pose.timestamp > this.rejectThrough
      && isBodyPoseFresh(pose, now) ? pose : null;
    let state = !this.visible ? 'disabled' : cameraState === 'paused' ? 'paused'
      : cameraState === 'loading' ? 'loading' : cameraState === 'error' ? 'error'
      : cameraState !== 'ready' ? 'idle' : bodyState === 'loading' ? 'loading'
      : bodyState === 'error' ? 'error' : 'ready';
    if (!validNow || backward) state = this.visible && cameraState === 'ready' ? 'missing' : state;
    const status = describeBodyStatus({ state, pose: currentPose, source: 'camera', message: bodyMessage });
    // Keep Catch's session language free of the main canvas's practice controls.
    if (status.state === 'idle') status.detail = 'Start the camera to see your hands and body.';
    else if (status.state === 'paused') status.detail = 'Resume the rally for fresh hand and body tracking.';
    else if (status.state === 'error') status.detail = cameraState === 'error'
      ? 'Camera unavailable. Start the camera again.'
      : bodyMessage || 'Retry body tracking in Settings. Tracked hand play remains available.';
    else if (status.state === 'missing') status.detail = 'Keep your shoulders, elbows and wrists in view.';

    if (!active) {
      this.clear();
      return status;
    }
    if (!this.available) return status;
    const presence = [!!currentHands.left, !!currentHands.right, !!currentPose];
    const presenceChanged = presence.some((value, index) => value !== this.paintedPresence[index]);
    const paintKey = [currentPose, handsObservedAt, this.handDelivery?.receivedAt,
      ...SIDES.flatMap(side => { const hand = currentHands[side];
        return [hand?.landmarks, hand?.x, hand?.y, hand?.ratio, hand?.pinched, hand?.grip]; }),
      this.width, this.height, this.dpr, status.state, status.label, status.detail];
    const unchanged = this.lastPaintKey && paintKey.every((value, index) => Object.is(value, this.lastPaintKey[index]));
    // New samples can wait at most one Canvas-sized paint interval. Lifecycle
    // changes and appearing/disappearing evidence always clear/update now.
    if (unchanged || !presenceChanged && now - this.lastPaint < PAINT_INTERVAL_MS) return status;
    this.mirror.render({
      pose: currentPose, hands: currentHands, now, dpr: this.dpr,
      transform: { x: 0, y: 0, width: this.width, height: this.height,
        viewportWidth: this.width, viewportHeight: this.height },
      videoVisible: false, source: 'camera', status: { state: status.state, message: status.detail },
    });
    this.lastPaint = now; this.lastPaintKey = paintKey;
    this.paintedPresence = presence; this.cleared = false;
    return status;
  }

  dispose() {
    if (this.disposed) return;
    this.clear(); this.mirror?.dispose();
    this.disposed = true; this.available = false;
  }
}
