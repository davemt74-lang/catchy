import test from 'node:test';
import assert from 'node:assert/strict';
import { trainingReadiness, inspectTrainingRecording, trainingLiveFeedback, interruptionAdvice, TrainingFeedbackView } from '../training-feedback.js';
import { makeMotionSample, syntheticBody } from '../motion-fixtures.js';
import { makeHandTrainingDemo } from '../personal-hand-training.js';
import { readFileSync } from 'node:fs';

const handSample = (options = {}) => makeHandTrainingDemo({ variant: 4, ...options });
const bodySample = (options = {}) => makeMotionSample({ cycles: 2, ...options });
const handFrame = (hand = 'right') => ({ source: 'camera', timestamp: 1000, hands: handSample({ hand }).frames[0].hands });
const bodyFrame = () => ({ schema: 'pinch.motion.capture-frame.v1', source: 'camera', timestamp_ms: 1000,
  body: { timestamp_ms: 1000, landmarks: syntheticBody(0) }, participant_count: 1, participant_ref: 'person-one', image_aspect: 4 / 3 });
const ready = (mode, frame, extra = {}) => trainingReadiness({ mode, frame, running: true, active: true, now: 1100, ...extra });

test('regular and published module copies contain the same behavior', () => {
  for (const name of ['training-feedback', 'motion-app', 'hand-training-app', 'compare-app']) {
    const regular = readFileSync(new URL(`../${name}.js`, import.meta.url), 'utf8');
    const published = readFileSync(new URL(`../${name}-v1.19.0.js`, import.meta.url), 'utf8');
    assert.equal(published, regular.replace(/(from\s*['"]\.\/[^'"]+?)(\.js['"])/g, '$1-v1.19.0$2'));
  }
});

test('coach requires a selected hand profile before recording', () => {
  assert.equal(ready('hand', handFrame(), { profileReady: false }).title, 'Choose your profile');
});
test('camera off and focus loss have direct recovery instructions', () => {
  assert.equal(trainingReadiness({ mode: 'body' }).title, 'Start the camera');
  assert.equal(ready('hand', handFrame(), { active: false }).title, 'Tracking paused');
});
for (const mode of ['hand', 'body']) for (const kind of ['stale', 'future', 'replay']) test(`${mode} cannot report ${kind} frames as ready`, () => {
  const frame = mode === 'hand' ? handFrame() : bodyFrame();
  if (kind === 'replay') frame.source = 'replay';
  const now = kind === 'stale' ? 1601 : kind === 'future' ? 999 : 1100;
  assert.equal(ready(mode, frame, { now }).status, 'waiting');
});
for (const hand of ['left', 'right', 'both']) test(`readiness checks the selected ${hand} channel`, () => {
  const frame = handFrame(hand);
  assert.equal(ready('hand', frame, { hand }).status, 'ready');
  frame.hands[hand === 'left' ? 'left' : 'right'] = null;
  assert.match(ready('hand', frame, { hand }).title, /Show (left|right)/);
});
test('a cropped or incomplete hand explains what to show', () => {
  const frame = handFrame(); frame.hands.right.landmarks[8].x = 1.1;
  assert.match(ready('hand', frame).detail, /fingertips/);
  frame.hands.right.landmarks.pop(); assert.equal(ready('hand', frame).status, 'waiting');
});
test('lighting advice uses a measured lighting flag and does not invent one', () => {
  assert.match(ready('hand', handFrame(), { lighting: 'dim' }).detail, /Lighting looks dim/);
  assert.equal(ready('hand', handFrame(), { lighting: 'dark' }).status, 'ready');
  assert.doesNotMatch(ready('hand', handFrame()).detail, /light/i);
});
test('body readiness handles multiple people even when no owned pose is emitted', () => {
  const frame = bodyFrame(); frame.body = null; frame.participant_count = 2;
  assert.equal(ready('body', frame).title, 'One person at a time');
});
test('body readiness distinguishes acquisition, head crop and side-on pose', () => {
  const frame = bodyFrame(); frame.participant_ref = null;
  assert.match(ready('body', frame).title, /steady body track/);
  frame.participant_ref = 'person-one';
  for (const i of [0, 7, 8]) frame.body.landmarks[i].visibility = 0;
  assert.match(ready('body', frame).title, /head in view/);
  frame.body.landmarks = syntheticBody(0);
  frame.body.landmarks[11].x = frame.body.landmarks[12].x;
  assert.equal(ready('body', frame).title, 'Face the camera');
});
test('practice readiness makes no camera performance claim', () => {
  const result = trainingReadiness({ mode: 'hand', source: 'simulated' });
  assert.equal(result.status, 'practice'); assert.match(result.detail, /cannot assess your camera/);
});
test('clear examples have measured frame rate, timing and complete body cycles', () => {
  const sample = bodySample({ durationMs: 6000 }), result = inspectTrainingRecording(sample, { requireCompleteCycle: true });
  assert.equal(result.status, 'clear'); assert.equal(result.metrics.completeCycles, 2);
  assert.equal(result.metrics.frameCount, sample.frames.length); assert.equal(result.metrics.usableFrames, sample.frames.length);
  assert.ok(Math.abs(result.metrics.framesPerSecond - 20) < .1); assert.ok(result.metrics.longestGapMs <= 50.01);
});
test('body teaching explains the missing full movement', () => {
  for (const kind of ['standing', 'partial', 'held-open']) {
    const sample = bodySample({ kind, partialAmplitude: .4 }), result = inspectTrainingRecording(sample, { requireCompleteCycle: true });
    assert.equal(result.status, 'retry', kind); assert.match(result.detail, /No complete jumping jack/);
  }
});
test('comparison and negative attempts are not required to perform jumping jacks', () => {
  assert.equal(inspectTrainingRecording(bodySample({ kind: 'standing' })).status, 'clear');
});
test('steady hand poses remain useful examples rather than being rejected for stillness', () => {
  const sample = handSample(); for (const frame of sample.frames) frame.hands = structuredClone(sample.frames[0].hands);
  const result = inspectTrainingRecording(sample);
  assert.equal(result.status, 'clear'); assert.equal(result.metrics.steady, true); assert.match(result.detail, /steady hand pose/);
});
test('missing selected hand points produces concrete coverage feedback', () => {
  const sample = handSample({ hand: 'both' }); for (const frame of sample.frames.slice(0, 10)) frame.hands.left = null;
  const result = inspectTrainingRecording(sample);
  assert.equal(result.status, 'retry'); assert.equal(result.metrics.usableFrames, 31); assert.match(result.detail, /31 of 41/);
});
test('body visibility is assessed from the original observations', () => {
  const sample = bodySample(); for (const frame of sample.frames) frame.body.landmarks[27].visibility = .1;
  const result = inspectTrainingRecording(sample);
  assert.equal(result.status, 'retry'); assert.equal(result.metrics.usableFrames, 0);
});
test('a long gap is visible without inventing frames to fill it', () => {
  const sample = handSample(); sample.frames = sample.frames.filter((_, i) => i < 10 || i > 18);
  const result = inspectTrainingRecording(sample);
  assert.equal(result.status, 'retry'); assert.equal(result.metrics.frameCount, 32); assert.equal(result.metrics.longestGapMs, 440);
  assert.match(result.detail, /pause between frames/);
});
test('sparse timing, short captures and duplicate timestamps are explained', () => {
  const sparse = handSample(); for (const frame of sparse.frames) frame.t_ms *= 4;
  assert.match(inspectTrainingRecording(sparse).detail, /Fewer than 10/);
  const short = handSample(); short.frames = short.frames.slice(0, 10);
  assert.match(inspectTrainingRecording(short).detail, /at least one second/);
  const repeated = handSample(); repeated.frames[5].t_ms = repeated.frames[4].t_ms;
  assert.match(inspectTrainingRecording(repeated).detail, /repeated or out-of-order/);
});
for (const sample of [null, {}, { topology: 'unknown' }, { ...handSample(), source: 'replay' }, { ...handSample(), image_aspect: NaN }, { ...handSample(), coordinates: 'world' }, { ...handSample(), frames: Array(601).fill(null) }])
  test('unsupported evidence never gets a clear grade', () => assert.equal(inspectTrainingRecording(sample).status, 'unavailable'));
test('quality inspection does not mutate recordings, metadata or models', () => {
  for (const sample of [handSample(), bodySample()]) {
    const before = structuredClone(sample); inspectTrainingRecording(sample, { requireCompleteCycle: true }); assert.deepEqual(sample, before);
  }
});
test('simulated reviews retain an explicit verification boundary', () => {
  const result = inspectTrainingRecording(handSample());
  assert.ok([result.detail, ...result.hints].some(text => /do not verify camera/.test(text)));
});
test('live feedback shows countdown, recording counts, weak tracking and interrupted capture separately', () => {
  const readiness = ready('hand', handFrame());
  assert.equal(trainingLiveFeedback({ readiness, countdown: { phase: 'counting', remaining: 3 } }).status, 'countdown');
  assert.match(trainingLiveFeedback({ readiness, recording: true, snapshot: { frameCount: 20, durationMs: 1500 } }).facts.join(' '), /20 captured frames.*1.5 s/);
  assert.equal(trainingLiveFeedback({ readiness: { status: 'waiting', detail: 'Show right hand' }, recording: true }).status, 'warning');
  assert.match(trainingLiveFeedback({ issue: 'tracking-gap' }).detail, /Nothing was saved/);
  assert.equal(trainingLiveFeedback({ readiness, reviewing: true }).status, 'review');
});
for (const reason of ['tracking-gap', 'participant-changed', 'too-short', 'Record at least one second', 'focus-loss', 'camera-stop', 'unknown'])
  test(`interruption ${reason} has a readable recovery`, () => assert.ok(interruptionAdvice(reason).length > 20));

test('feedback rendering uses text and does not repeat unchanged status announcements', () => {
  class Element {
    constructor() { this.dataset = {}; this._text = ''; this.writes = 0; this.children = []; }
    set textContent(text) { this._text = text; this.writes++; } get textContent() { return this._text; }
    replaceChildren() { this.children = []; } append(node) { this.children.push(node); }
  }
  const title = new Element(), detail = new Element(), facts = new Element(), hints = new Element(), card = new Element();
  const map = { '[data-feedback-title]': title, '[data-feedback-detail]': detail, '[data-feedback-facts]': facts, '[data-feedback-hints]': hints };
  card.querySelector = selector => map[selector];
  const view = new TrainingFeedbackView({ document: { querySelectorAll: () => [card], getElementById: () => null, createElement: () => new Element() } });
  const value = { status: 'ready', title: '<img src=x>', detail: 'Ready', facts: ['1 frame'], hints: [] };
  view.render('live', value); view.render('live', value);
  assert.equal(title.textContent, '<img src=x>'); assert.equal(title.writes, 1); assert.equal(facts.children.length, 1);
  view.render('review', null); assert.equal(card.hidden, true);
});
