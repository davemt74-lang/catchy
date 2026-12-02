import { bodyFeatures, JumpingJackCounter } from './motion-recognition-v1.19.0.js';

const finite = value => typeof value === 'number' && Number.isFinite(value);
const channels = hand => hand === 'both' ? ['left', 'right'] : ['left', 'right'].includes(hand) ? [hand] : [];
const handPoints = value => Array.isArray(value?.landmarks) && value.landmarks.length === 21
  && value.landmarks.every(point => point && finite(point.x) && finite(point.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1);
const state = (status, title, detail, facts = [], hints = []) => ({ status, title, detail, facts, hints });
const span = ms => `${(Math.max(0, ms) / 1000).toFixed(1)} s`;

/** Readiness describes observed tracking, not identity or gesture accuracy. */
export function trainingReadiness({ mode, source = 'camera', running = false, active = true,
  frame, now = 0, hand = 'right', lighting, profileReady = true } = {}) {
  if (mode === 'hand' && !profileReady) return state('waiting', 'Choose your profile', 'Choose or create a profile in Teach before recording.');
  if (source === 'simulated') return state('practice', 'Practice ready', 'Simulated practice checks the software flow. It cannot assess your camera.');
  if (!running) return state('waiting', 'Start the camera', mode === 'hand' ? 'Then show the hand you want to teach.' : 'Then stand where your whole body fits in the preview.');
  if (!active) return state('waiting', 'Tracking paused', 'Return to this page before starting a recording.');
  if (mode !== 'hand' && frame?.source === 'camera' && frame.participant_count > 1)
    return state('waiting', 'One person at a time', 'Keep other people out of the camera view before recording.');
  const timestamp = mode === 'hand' ? frame?.timestamp : frame?.body?.timestamp_ms;
  if (frame?.source !== 'camera' || !finite(now) || !finite(timestamp) || timestamp > now || now - timestamp > 600)
    return state('waiting', 'Waiting for fresh tracking', mode === 'hand' ? `Show ${hand === 'both' ? 'both hands' : `your ${hand} hand`} fully in the preview.` : 'Show one person, including head, hands, hips and feet.');
  if (mode === 'hand') {
    const selected = channels(hand), missing = selected.filter(side => !handPoints(frame.hands?.[side]));
    if (!selected.length) return state('waiting', 'Choose a hand', 'Select Left hand, Right hand or Both hands.');
    if (missing.length) return state('waiting', `Show ${missing.join(' and ')} ${missing.length === 1 ? 'hand' : 'hands'}`, 'Keep the whole hand, including fingertips, inside the preview.');
    const hint = ['dark', 'dim'].includes(lighting) ? ' Lighting looks dim; more light may make tracking steadier.' : '';
    return state('ready', 'Ready to record', `All 21 points are tracked on ${hand === 'both' ? 'both selected hands' : `your ${hand} hand`}.${hint}`);
  }
  if (frame.participant_count > 1) return state('waiting', 'One person at a time', 'Keep other people out of the camera view before recording.');
  if (frame.participant_count !== 1 || !frame.participant_ref) return state('waiting', 'Finding one steady body track', 'Stay in view for a moment, with shoulders and hips visible.');
  const features = bodyFeatures(frame);
  if (!features.valid) {
    if (features.reason === 'body-too-small-or-sideways') return state('waiting', 'Face the camera', 'Keep shoulders and hips facing the camera, with enough room for your whole body.');
    if (features.reason === 'head-reference-not-visible') return state('waiting', 'Keep your head in view', 'Step back until your head, hands and feet all fit in the preview.');
    return state('waiting', 'Keep your whole body in view', 'Show head, shoulders, hands, hips, knees and feet clearly. Step back if needed.');
  }
  return state('ready', 'Ready to record', 'One clear body track is visible. Use the countdown to get into position.');
}

/** Assess the original recorded skeleton only. No model, storage or camera is
 * changed, and no missing frames or lighting measurements are invented. */
export function inspectTrainingRecording(sample, { requireCompleteCycle = false } = {}) {
  const mode = sample?.topology === 'pose33' ? 'body' : sample?.topology === 'hand21' ? 'hand' : null;
  if (!mode || !['camera', 'simulated'].includes(sample?.source) || sample.coordinates !== 'camera_image_normalized'
    || !finite(sample.image_aspect) || sample.image_aspect < .25 || sample.image_aspect > 4
    || !Array.isArray(sample.frames) || sample.frames.length < 2 || sample.frames.length > 600)
    return { ...state('unavailable', 'Quality unavailable', 'This recording does not contain a supported sequence of observed frames.'), metrics: null };
  const selected = mode === 'hand' ? channels(sample.hand) : [];
  if (mode === 'hand' && !selected.length) return { ...state('unavailable', 'Quality unavailable', 'The recorded hand channel is missing.'), metrics: null };
  let first = null, previous = null, last = null, usable = 0, unique = 0, timingIssues = 0, longestGap = 0;
  const bounds = new Map(), counter = mode === 'body' && requireCompleteCycle ? new JumpingJackCounter() : null;
  for (const frame of sample.frames) {
    const at = frame?.t_ms;
    if (!finite(at) || at < 0 || previous !== null && at <= previous) { timingIssues++; continue; }
    if (previous !== null) longestGap = Math.max(longestGap, at - previous);
    first ??= at; last = at; previous = at; unique++;
    const valid = mode === 'hand' ? selected.every(side => handPoints(frame.hands?.[side]))
      : bodyFeatures(frame, { imageAspect: sample.image_aspect }).valid;
    if (valid) usable++;
    if (mode === 'hand' && valid) for (const side of selected) frame.hands[side].landmarks.forEach((point, index) => {
      const key = `${side}:${index}`, box = bounds.get(key) || [point.x, point.x, point.y, point.y];
      box[0] = Math.min(box[0], point.x); box[1] = Math.max(box[1], point.x); box[2] = Math.min(box[2], point.y); box[3] = Math.max(box[3], point.y); bounds.set(key, box);
    });
    if (counter) counter.update(frame, { source: sample.source, participantRef: sample.participant_ref || 'review-track', participantCount: 1, imageAspect: sample.image_aspect });
  }
  const durationMs = first === null ? 0 : last - first, fps = durationMs > 0 ? (unique - 1) * 1000 / durationMs : 0;
  const completeCycles = counter ? counter.snapshot().count : null;
  const steady = mode === 'hand' && bounds.size > 0 && [...bounds.values()].every(b => Math.hypot(b[1] - b[0], b[3] - b[2]) < .008);
  const hints = [], notes = [];
  if (timingIssues) hints.push(`${timingIssues} repeated or out-of-order frame time${timingIssues === 1 ? '' : 's'}. Retry with uninterrupted tracking.`);
  if (durationMs < (mode === 'hand' ? 1000 : 2000)) hints.push(`Record at least ${mode === 'hand' ? 'one' : 'two'} seconds before stopping.`);
  if (usable < unique * .9 || unique < 2) hints.push(`Required ${mode === 'hand' ? 'hand points' : 'body points'} were clear in ${usable} of ${unique} observed frames. Keep them fully in view.`);
  if (longestGap > 250) hints.push(`The longest pause between frames was ${Math.round(longestGap)} ms. Keep this page active and try again with steadier tracking.`);
  if (fps < 10) hints.push('Fewer than 10 frames per second were captured. Try a slower movement with a clear camera view.');
  if (counter && completeCycles === 0) hints.push('No complete jumping jack was observed. Start closed, open arms and legs fully, then return closed before stopping.');
  if (steady) notes.push('A steady hand pose was recorded. You can save it if this is the pose you want to teach.');
  if (sample.source === 'simulated') notes.push('Simulated example: these checks do not verify camera performance.');
  const facts = [`${unique} observed frames`, span(durationMs), `${fps.toFixed(1)} frames/s`, `Longest pause ${Math.round(longestGap)} ms`];
  if (completeCycles !== null) facts.push(`${completeCycles} complete ${completeCycles === 1 ? 'cycle' : 'cycles'}`);
  const metrics = { source: sample.source, sampleId: sample.sample_id, frameCount: unique, usableFrames: usable,
    timingIssues, durationMs, framesPerSecond: fps, longestGapMs: longestGap, completeCycles, steady };
  return { ...state(hints.length ? 'retry' : 'clear', hints.length ? 'Needs another try' : 'Clear capture',
    hints[0] || notes[0] || 'The recorded points stayed clear, with continuous frame timing. Replay the example before saving.', facts, hints.length ? [...hints.slice(1), ...notes] : notes.slice(1)), metrics };
}

export function trainingLiveFeedback({ readiness, countdown, recording = false, snapshot = {}, issue, reviewing = false } = {}) {
  if (countdown && ['counting', 'waiting', 'starting'].includes(countdown.phase)) return state(countdown.phase === 'waiting' ? 'waiting' : 'countdown',
    countdown.phase === 'waiting' ? readiness?.title || 'Waiting for tracking' : 'Get into position',
    countdown.phase === 'waiting' ? readiness?.detail || countdown.message : `Recording starts in ${countdown.remaining} seconds. Nothing is recording yet.`);
  if (recording) return state(readiness?.status === 'ready' ? 'recording' : 'warning',
    readiness?.status === 'ready' ? 'Recording · tracking clear' : 'Recording · check tracking',
    readiness?.status === 'ready' ? 'Perform one clear movement, then Stop. Only observed frames are kept.' : readiness?.detail || 'Keep the required points in view.',
    [`${snapshot.frameCount || 0} captured frames`, span(snapshot.durationMs || 0)]);
  if (reviewing) return state('review', 'Review your recording', 'Open Examples for capture feedback, replay, Retry or Save.');
  if (issue) return state('retry', 'Recording interrupted', `${interruptionAdvice(issue)} Nothing was saved. Start a fresh recording when ready.`);
  return readiness || state('waiting', 'Start the camera', 'Show the required points before recording.');
}

export function interruptionAdvice(reason) {
  const code = String(reason || '').toLowerCase();
  if (/tracking|joints|hand-missing/.test(code)) return 'Tracking was lost. Keep the required hands or body fully in view.';
  if (/participant|ambiguous/.test(code)) return 'The body track changed. Keep just one person steadily in view.';
  if (/short|duration|frames|at least (one|two)/.test(code)) return 'The recording was too short or had too few usable frames.';
  if (/focus|hidden|leave|closed/.test(code)) return 'The page was left or paused during capture.';
  if (/camera|video/.test(code)) return 'The camera or recording stopped before the capture finished.';
  return 'The capture could not finish with a continuous track.';
}

/** Presentation only: the host still owns recording, review, Retry and Save. */
export class TrainingFeedbackView {
  constructor({ document: doc = globalThis.document } = {}) { this.document = doc; }
  render(slot, value) {
    const nodes = this.document.querySelectorAll(`[data-training-feedback="${slot}"]`);
    const text = (node, value) => { if (node && node.textContent !== value) node.textContent = value; };
    for (const node of nodes) {
      node.hidden = !value; if (!value) continue;
      node.dataset.state = value.status; text(node.querySelector('[data-feedback-title]'), value.title); text(node.querySelector('[data-feedback-detail]'), value.detail);
      for (const [key, values] of [['facts', value.facts || []], ['hints', value.hints || []]]) {
        const host = node.querySelector(`[data-feedback-${key}]`); if (!host) continue;
        const signature = JSON.stringify(values); if (host.dataset.content === signature) continue;
        host.dataset.content = signature; host.replaceChildren();
        for (const value of values) { const item = this.document.createElement(key === 'facts' ? 'span' : 'li'); item.textContent = value; host.append(item); }
        host.hidden = !values.length;
      }
    }
    if (slot === 'live') {
      const cue = this.document.getElementById('training-cue');
      if (cue) { cue.dataset.state = value?.status || 'waiting'; text(cue.querySelector('strong'), value?.title || ''); text(cue.querySelector('span'), value?.facts?.length ? value.facts.join(' · ') : ''); }
    }
  }
}
