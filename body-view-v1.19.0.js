import { BODY_CONNECTIONS } from './body-pose-v1.19.0.js';
import { drawHandContactFeedback } from './hand-contact-view-v1.19.0.js';

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15],
  [15, 16], [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];
const finitePoint = point => point && Number.isFinite(point.x) && Number.isFinite(point.y);
const insideImage = point => finitePoint(point) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
const screenPoint = (point, transform) => ({
  x: transform.x + point.x * transform.width,
  y: transform.y + point.y * transform.height,
});

/** Presentation text uses tracking evidence, never an activity or identity guess. */
export function describeBodyStatus({ state, message, pose, source = 'camera', controls } = {}) {
  const paused = state === 'paused';
  if (!state || state === 'ready') state = pose?.status || 'missing';
  if (controls?.blocked) state = controls.recovering ? 'recovering' : 'control-blocked';
  else if (pose?.bodyCount > 1 && Number.isFinite(pose.visibleBodyCount)
    && pose.visibleBodyCount < pose.bodyCount && !['error', 'loading', 'paused', 'waiting-camera'].includes(state)) state = 'uncertain';
  const count = Number.isFinite(pose?.visibleCount) ? Math.max(0, Math.min(33, Math.round(pose.visibleCount))) : 0;
  const labels = {
    idle: 'Camera off', disabled: 'Mirror off', 'waiting-camera': 'Camera off',
    loading: 'Loading body tracking', paused: 'Tracking paused',
    full: 'Full body visible', upper: 'Upper body visible', partial: 'Body partly visible',
    missing: 'Body out of view', multiple: 'Multiple bodies', error: 'Body unavailable',
    uncertain: 'Body tracking uncertain', 'control-blocked': 'Hand controls paused', recovering: 'Recovering hand controls',
  };
  const details = {
    idle: 'Start the camera or use practice mode.',
    'waiting-camera': 'Start the camera or use practice mode.',
    disabled: 'Enable Mirror view to see body tracking.',
    loading: 'Loading the local body model. Hand controls stay available.',
    paused: 'Return to this tab to continue.',
    full: `${count} / 33 visible landmarks`,
    upper: `${count} / 33 visible landmarks · lower body out of view`,
    partial: `${count} / 33 visible landmarks · keep your torso in view`,
    missing: 'Move into view with your shoulders and hips visible.',
    multiple: 'More than one body is visible. Show one person for body controls.',
    uncertain: pose?.visibleBodyCount === 1
      ? 'One body has clear visible landmarks; another pose candidate is unclear. Hand controls are available.'
      : 'Body candidates have too few visible landmarks. Improve lighting or use hands-only mode.',
    'control-blocked': controls?.reason === 'multiple-visible-bodies'
      ? 'Multiple bodies have visible landmarks. Show one clear body, or choose Use hands only.'
      : 'Body ownership is still uncertain. Show one clear body, retry body tracking, or choose Use hands only.',
    recovering: 'Keep one clear body steady. Open your hands when controls resume.',
    error: 'Open Calibration to retry body tracking.',
  };
  if (!Object.hasOwn(labels, state)) state = 'missing';
  const custom = ['error', 'loading', 'paused', 'waiting-camera'].includes(state)
    && typeof message === 'string' && message.trim() ? message.trim().slice(0, 300) : null;
  return {
    state,
    label: labels[state],
    detail: custom || details[state],
    sourceLabel: source === 'simulated' ? 'SIMULATED' : paused || state === 'paused' ? 'PAUSED' : 'ON DEVICE',
    visibleCount: count,
  };
}

/** Draws only: gestures and camera ownership remain with the application. */
export class BodyMirrorView {
  constructor({ canvas, video, statusElement } = {}) {
    if (!canvas || !video) throw new Error('BodyMirrorView needs the mirror canvas and shared camera video.');
    this.canvas = canvas;
    this.video = video;
    this.context = canvas.getContext('2d');
    if (!this.context) throw new Error('The body mirror canvas is unavailable.');
    this.statusElement = statusElement || null;
    this.document = canvas.ownerDocument || globalThis.document;
    this.visible = false;
    this.lastAnnouncement = '';
    this.lastStatus = '';
    this.setVisible(false);
  }

  setVisible(visible) {
    this.visible = !!visible;
    this.canvas.hidden = !this.visible;
    if (this.statusElement) this.statusElement.hidden = !this.visible;
    this.document?.body?.classList.toggle('body-mirror-active', this.visible);
    if (!this.visible) this.clear();
  }

  clear() {
    const context = this.context;
    context.save();
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.restore();
  }

  updateStatus(input = {}) {
    const status = describeBodyStatus(input);
    const key = `${status.state}|${status.label}|${status.detail}|${status.sourceLabel}`;
    if (key === this.lastStatus) return status;
    this.lastStatus = key;
    if (this.statusElement) {
      this.statusElement.dataset.state = status.state;
      this.statusElement.dataset.source = input.source === 'simulated' ? 'simulated' : 'camera';
      this.statusElement.dataset.visibleCount = String(status.visibleCount);
    }
    for (const node of this.document?.querySelectorAll('[data-body-state]') || []) node.textContent = status.label;
    for (const node of this.document?.querySelectorAll('[data-body-detail]') || []) node.textContent = status.detail;
    for (const node of this.document?.querySelectorAll('[data-body-source]') || []) node.textContent = status.sourceLabel;
    const announcement = `${input.source === 'simulated' ? 'Simulated body: ' : ''}${status.label}`;
    if (announcement !== this.lastAnnouncement) {
      this.lastAnnouncement = announcement;
      const live = this.document?.getElementById('body-announcement');
      if (live) live.textContent = this.visible ? announcement : '';
    }
    return status;
  }

  render({ pose = null, hands = {}, transform, videoVisible = true, opacity = .35,
    source = 'camera', now = globalThis.performance?.now?.() || 0, status = null, controls = null,
    dpr = globalThis.devicePixelRatio || 1 } = {}) {
    if (!this.visible || !transform) return;
    const width = transform.viewportWidth, height = transform.viewportHeight;
    if (![width, height, transform.width, transform.height, transform.x, transform.y].every(Number.isFinite)
      || width <= 0 || height <= 0 || transform.width <= 0 || transform.height <= 0) return;
    const ratio = Number.isFinite(dpr) ? Math.max(1, Math.min(dpr, 2)) : 1;
    const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
    }
    const context = this.context;
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, width, height);
    const alpha = Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity > 1 ? opacity / 100 : opacity)) : .35;
    if (source === 'camera' && videoVisible && this.video.readyState >= 2
      && this.video.videoWidth > 0 && this.video.videoHeight > 0) {
      context.save();
      context.globalAlpha = alpha;
      context.translate(transform.x + transform.width, transform.y);
      context.scale(-1, 1);
      try { context.drawImage(this.video, 0, 0, transform.width, transform.height); }
      catch { /* A camera may stop between the ready-state check and this draw. */ }
      context.restore();
    }

    const stale = source !== 'simulated' && pose && Number.isFinite(pose.timestamp)
      && Number.isFinite(now) && now - pose.timestamp > 700;
    const currentPose = stale ? null : pose;
    const points = currentPose?.landmarks || [];
    context.save();
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.strokeStyle = '#41677d';
    context.lineWidth = 2.5;
    for (const pair of BODY_CONNECTIONS) {
      const [from, to] = pair;
      const a = points[from], b = points[to];
      if (!a?.visible || !b?.visible || !insideImage(a) || !insideImage(b)) continue;
      const side = from >= 17 && from <= 22 ? (from % 2 ? 'left' : 'right')
        : to >= 17 && to <= 22 ? (to % 2 ? 'left' : 'right') : null;
      if (side && hands?.[side]?.landmarks?.length >= 21) continue;
      const start = screenPoint(a, transform), end = screenPoint(b, transform);
      context.beginPath(); context.moveTo(start.x, start.y); context.lineTo(end.x, end.y); context.stroke();
    }
    for (let index = 0; index < points.length; index += 1) {
      const point = points[index];
      if (!point?.visible || !insideImage(point)) continue;
      const side = index >= 17 && index <= 22 ? (index % 2 ? 'left' : 'right') : null;
      if (side && hands?.[side]?.landmarks?.length >= 21) continue;
      const p = screenPoint(point, transform);
      context.beginPath(); context.arc(p.x, p.y, index < 11 ? 2.6 : 4, 0, Math.PI * 2);
      context.fillStyle = '#f8fafc'; context.fill(); context.lineWidth = 1.8; context.strokeStyle = '#41677d'; context.stroke();
    }
    for (const side of ['left', 'right']) {
      const hand = hands?.[side];
      if (!hand) continue;
      const landmarks = Array.isArray(hand.landmarks) ? hand.landmarks : [];
      const handColor = side === 'left' ? '#087f72' : '#bb5238';
      context.strokeStyle = handColor;
      context.fillStyle = handColor;
      context.lineWidth = 2.2;
      for (const [from, to] of HAND_CONNECTIONS) {
        if (!insideImage(landmarks[from]) || !insideImage(landmarks[to])) continue;
        const a = screenPoint(landmarks[from], transform), b = screenPoint(landmarks[to], transform);
        context.beginPath(); context.moveTo(a.x, a.y); context.lineTo(b.x, b.y); context.stroke();
      }
      for (let index = 0; index < landmarks.length; index += 1) {
        const point = landmarks[index];
        if (!insideImage(point)) continue;
        const p = screenPoint(point, transform);
        context.beginPath(); context.arc(p.x, p.y, [4, 8].includes(index) ? 3.8 : 2.2, 0, Math.PI * 2); context.fill();
      }
      drawHandContactFeedback(context, hand, {
        mapPoint: point => screenPoint(point, transform), color: handColor,
      });
    }
    context.restore();
    const nextStatus = status && typeof status === 'object' ? { ...status } : {};
    if (stale && (!nextStatus.state || nextStatus.state === 'ready')) nextStatus.state = 'missing';
    this.updateStatus({ ...nextStatus, pose: currentPose, source, controls });
  }

  dispose() {
    this.setVisible(false);
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
