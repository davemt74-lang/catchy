import { classifyHandAttempt, validateHandRecognizer, validateHandSample, handPracticeFeatures, handPracticeDistance } from './personal-hand-training-v1.19.0.js';
import { inspectTrainingRecording } from './training-feedback-v1.19.0.js';

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length;
const finite = value => typeof value === 'number' && Number.isFinite(value);
const nearestTime = (sample, fraction) => sample.frames.reduce((best, frame) => Math.abs(frame.t_ms - fraction * sample.frames.at(-1).t_ms) < Math.abs(best - fraction * sample.frames.at(-1).t_ms) ? frame.t_ms : best, 0);

/** Describes a fresh attempt against an explicitly expected movement. Derived
 * normalized-time features locate evidence; original observed frames stay intact. */
export function analyzeHandPractice(modelInput, attemptInput, { expectedKind = 'positive', expectedLabel = '' } = {}) {
  const model = validateHandRecognizer(modelInput), attempt = validateHandSample(attemptInput);
  if (!['positive', 'negative'].includes(expectedKind) || typeof expectedLabel !== 'string' || expectedLabel.length > 80) throw new Error('Choose the movement you intend to practice.');
  if (expectedKind === 'positive' && !model.labels.includes(expectedLabel)) throw new Error('Choose a movement from the current learned examples.');
  const result = classifyHandAttempt(model, attempt), quality = inspectTrainingRecording(attempt);
  const base = { result, source: attempt.source, expectedKind, expectedLabel, referenceId: null, momentMs: null,
    title: 'Practice feedback', observation: '', adjustment: '', metric: null,
    boundary: 'Comparison with your own example, not a physical technique assessment. Practice never changes training automatically.' };
  if (quality.status !== 'clear') return { ...base, title: 'Get a clearer recording first', observation: quality.detail, adjustment: 'Keep the selected hand fully in view and record a fresh attempt.' };
  if (expectedKind === 'negative') return { ...base, title: result.accepted ? 'Another movement was recognized' : 'Other movement stayed separate',
    observation: result.accepted ? `This attempt matched ${result.label}.` : 'This attempt was not accepted as a taught movement.',
    adjustment: 'Try another natural movement to check separation. No particular pose is expected for this test.' };
  const candidates = model.training.filter(row => row.label === expectedLabel && row.hand === attempt.hand);
  if (!candidates.length) return { ...base, title: 'Teach this hand channel first', observation: `No ${attempt.hand} hand example exists for ${expectedLabel}.`, adjustment: 'Teach and review an example using the selected hand channel.' };
  let features;
  try { features = handPracticeFeatures(attempt); } catch { return { ...base, title: 'Show a clearer hand shape', observation: 'The selected hand is too small or edge-on for a dependable shape comparison.', adjustment: 'Face the palm toward the camera and try again.' }; }
  const ranked = candidates.map(row => ({ row, distance: handPracticeDistance(row.features, features) })).sort((a, b) => a.distance - b.distance || a.row.sample_id.localeCompare(b.row.sample_id));
  const reference = ranked[0].row, other = reference.features, differences = [];
  const add = (kind, strength, index, side, delta, observation, adjustment) => differences.push({ kind, strength, index, side, delta, observation, adjustment });
  for (let sideIndex = 0; sideIndex < features.sides.length; sideIndex++) {
    const side = features.sides[sideIndex], offset = sideIndex * 50;
    for (let finger = 0; finger < 4; finger++) {
      const deltas = features.frames.map((row, i) => row[offset + 42 + finger] - other.frames[i][offset + 42 + finger]);
      const index = deltas.reduce((best, value, i) => Math.abs(value) > Math.abs(deltas[best]) ? i : best, 0), delta = deltas[index], name = ['index', 'middle', 'ring', 'little'][finger];
      add('finger-gap', mean(deltas.map(Math.abs)) / .18, index, side, delta,
        `The ${side} thumb-to-${name} gap was ${delta > 0 ? 'wider' : 'narrower'} than your example near this moment.`,
        `Try bringing the ${side} thumb and ${name} finger ${delta > 0 ? 'closer together' : 'farther apart'} near the highlighted moment.`);
    }
    const travel = frames => frames.map(row => Math.hypot(row[offset + 46], row[offset + 47]));
    const a = travel(features.frames), b = travel(other.frames), index = a.indexOf(Math.max(...a)), delta = Math.max(...a) - Math.max(...b);
    add('travel', Math.abs(delta) / .35, index, side, delta,
      `The ${side} hand traveled ${delta > 0 ? 'farther' : 'less far'} in the image than your example.`,
      `Try a ${delta > 0 ? 'smaller' : 'larger'} ${side} hand movement while keeping the same shape.`);
    const turns = frames => Math.max(...frames.map(row => row[offset + 48])) - Math.min(...frames.map(row => row[offset + 48]));
    const turn = turns(features.frames) - turns(other.frames);
    const turnIndex = features.frames.reduce((best, row, i) => Math.abs(row[offset + 48] - other.frames[i][offset + 48]) > Math.abs(features.frames[best][offset + 48] - other.frames[best][offset + 48]) ? i : best, 0);
    add('turn', Math.abs(turn) / .3, turnIndex, side, turn,
      `The ${side} hand made a ${turn > 0 ? 'larger' : 'smaller'} turn in the image than your example.`,
      `Try matching the ${side} hand's visible turn near the highlighted moment.`);
  }
  const time = features.duration_ms - other.duration_ms;
  add('timing', Math.abs(time) / Math.max(350, other.duration_ms * .25), 31, null, time,
    `The attempt lasted ${(features.duration_ms / 1000).toFixed(1)} s; your example lasted ${(other.duration_ms / 1000).toFixed(1)} s.`,
    `Try a ${time > 0 ? 'shorter' : 'longer'} duration, closer to your example's ${(other.duration_ms / 1000).toFixed(1)} seconds.`);
  differences.sort((a, b) => b.strength - a.strength);
  const strongest = differences[0];
  const matched = result.accepted && result.label === expectedLabel;
  if (strongest.strength < 1) return { ...base, referenceId: reference.sample_id, title: matched ? 'Movement matched' : 'No clear adjustment from this take',
    observation: matched ? `This fresh attempt matched ${expectedLabel}.` : 'The measured differences are small; recognition may still be uncertain between similar movements.',
    adjustment: matched ? 'Repeat naturally to check consistency.' : 'Try another natural take. If confusion repeats, teach distinct examples of the two movements.' };
  return { ...base, referenceId: reference.sample_id, title: 'One adjustment to try', observation: strongest.observation, adjustment: strongest.adjustment,
    momentMs: nearestTime(attempt, strongest.index / 31), metric: { kind: strongest.kind, side: strongest.side, delta: strongest.delta,
      referenceDurationMs: other.duration_ms, attemptDurationMs: features.duration_ms } };
}

/** Summaries stay scoped to the same frozen model, source, hand and intention.
 * Older models, imported/replayed evidence and duplicate attempts never inflate progress. */
export function handPracticeProgress(evaluations, modelInput, { hand = 'right', expectedLabel = '' } = {}) {
  if (!modelInput) return { count: 0, matched: 0, trend: 'Teach a movement to begin.', suggestion: null };
  const model = validateHandRecognizer(modelInput), seen = new Set();
  const rows = (Array.isArray(evaluations) ? evaluations : []).filter(row => {
    if (!row || row.profileId !== model.profile_id || row.modelId !== model.model_id || row.source !== model.source || row.hand !== hand
      || row.expectedKind !== 'positive' || row.expectedLabel !== expectedLabel || !finite(row.similarity) || row.similarity < 0 || row.similarity > 1
      || typeof row.accepted !== 'boolean' || !['live-capture', 'simulated'].includes(row.origin)
      || row.origin !== (model.source === 'camera' ? 'live-capture' : 'simulated') || typeof row.sampleId !== 'string' || seen.has(row.sampleId)) return false;
    seen.add(row.sampleId); return true;
  }).sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 20);
  const match = row => row.accepted && row.label === expectedLabel, matched = rows.filter(match).length;
  const recent = rows.slice(0, 3).filter(match).length, previous = rows.slice(3, 6).filter(match).length;
  const confusion = new Map();
  for (const row of rows) if (!match(row) && model.labels.includes(row.predictedLabel) && row.predictedLabel !== expectedLabel)
    confusion.set(row.predictedLabel, (confusion.get(row.predictedLabel) || 0) + 1);
  const frequent = [...confusion].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  const failures = rows.length - matched;
  return { count: rows.length, matched, trend: rows.length >= 6 ? `Last 3 attempts: ${recent} matched. Previous 3: ${previous} matched.` : rows.length ? `${matched} of ${rows.length} fresh attempts matched ${expectedLabel}. Try ${Math.max(0, 6 - rows.length)} more to compare two groups of three.` : 'Record a fresh attempt to begin progress for this movement and hand.',
    suggestion: rows.length >= 3 && failures >= 2 ? { label: expectedLabel, confusedWith: frequent?.[1] >= 2 ? frequent[0] : null,
      detail: frequent?.[1] >= 2 ? `Several attempts resembled ${frequent[0]}. Teach a clearly distinct example of ${expectedLabel}, then test again.` : `Several attempts did not match ${expectedLabel}. Teach another clear, natural example, then test again.` } : null };
}

/** Fresh-test outcomes, separated from similarity and teaching progress. */
export function handPracticeValidation(evaluations,modelInput,{hand='right'}={}){
  if(!modelInput)return {positive:0,correct:0,missed:0,negative:0,unwanted:0,confused:0};
  const model=validateHandRecognizer(modelInput),seen=new Set();
  const rows=(Array.isArray(evaluations)?evaluations:[]).filter(row=>{
    if(!row||row.profileId!==model.profile_id||row.modelId!==model.model_id||row.source!==model.source||row.hand!==hand||!['positive','negative'].includes(row.expectedKind)||row.origin!==(model.source==='camera'?'live-capture':'simulated')||typeof row.accepted!=='boolean'||!finite(row.similarity)||row.similarity<0||row.similarity>1||typeof row.sampleId!=='string'||seen.has(row.sampleId))return false;
    seen.add(row.sampleId);return true;
  });
  const positive=rows.filter(r=>r.expectedKind==='positive'&&model.labels.includes(r.expectedLabel)),negative=rows.filter(r=>r.expectedKind==='negative');
  const correct=positive.filter(r=>r.accepted&&r.label===r.expectedLabel).length;
  return {positive:positive.length,correct,missed:positive.length-correct,negative:negative.length,unwanted:negative.filter(r=>r.accepted).length,confused:positive.filter(r=>r.accepted&&r.label!==r.expectedLabel).length};
}
