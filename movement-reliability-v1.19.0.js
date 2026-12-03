import { motionFingerprint } from './motion-recognition-v1.19.0.js';
import { validateHandRecognizer, handTeachingEvidence, handPracticeDistance } from './personal-hand-training-v1.19.0.js';
import { validateCustomBodyModel, customBodyEvidence, customBodyDistance } from './custom-body-recognition-v1.19.0.js';

const finite = v => typeof v === 'number' && Number.isFinite(v);
const text = v => typeof v === 'string' && v.length > 0 && v.length <= 160 && !/[\u0000-\u001f\u007f]/.test(v);
const names = v => Array.isArray(v) && v.length <= 32 && v.every(s => text(s) && s.length <= 80) && new Set(v).size === v.length;
const fields = ['version', 'evidenceKey', 'revisionKey', 'extractorKey', 'labels', 'teachingKeys'];

/** Bounded reproducibility keys only. These are duplicate fences, not biometric
 * identities or authentication signatures. No test skeleton is retained here. */
export function validReliabilityEvidence(v) {
  return !!v && typeof v === 'object' && Object.keys(v).length === fields.length && fields.every(k => Object.hasOwn(v, k))
    && v.version === 1 && [v.evidenceKey, v.revisionKey, v.extractorKey].every(text) && names(v.labels)
    && Array.isArray(v.teachingKeys) && v.teachingKeys.length <= 100 && v.teachingKeys.every(text);
}
function context(kind, input, hand) {
  if (!['hand', 'body'].includes(kind)) throw new Error('Unsupported reliability report.');
  const model = kind === 'hand' ? validateHandRecognizer(input) : validateCustomBodyModel(input);
  if (kind === 'hand' && !['left', 'right', 'both'].includes(hand)) throw new Error('Choose the hand channel for this report.');
  const training = model.training.filter(r => kind !== 'hand' || r.hand === hand);
  const { model_id, created_at, ...content } = model;
  const revisionKey = motionFingerprint(content);
  return { model, training, labels: [...new Set(training.map(r => r.label))].sort(), revisionKey,
    extractorKey: motionFingerprint(model.extractor), teachingKeys: training.map(r => r.geometry_fingerprint || r.geometry) };
}
export function reliabilityEvidence(kind, model, packet) {
  const c = context(kind, model, packet.hand);
  return { version: 1, evidenceKey: kind === 'hand' ? handTeachingEvidence(packet) : customBodyEvidence(packet, { timing: false }),
    revisionKey: c.revisionKey, extractorKey: c.extractorKey, labels: c.labels, teachingKeys: c.teachingKeys };
}
const scopeCache = new WeakMap();
/** Stable summary context for guided tests; never includes template coordinates. */
export function validationScope(kind, model, hand='right') {
  if(!model)return null;
  let cache=scopeCache.get(model);if(cache?.has(hand))return structuredClone(cache.get(hand));
  const c=context(kind,model,hand),scope={kind,modelId:model.model_id,source:model.source,profileId:model.profile_id||null,
    hand:kind==='hand'?hand:null,revisionKey:c.revisionKey,extractorKey:c.extractorKey,labels:c.labels,teachingKeys:c.teachingKeys};
  if(!cache){cache=new Map();scopeCache.set(model,cache);}cache.set(hand,scope);return structuredClone(scope);
}
function normalize(kind, row, c, hand) {
  if (!row || row.source !== c.model.source || kind === 'hand' && (row.profileId !== c.model.profile_id || row.hand !== hand
      || row.origin !== (c.model.source === 'camera' ? 'live-capture' : 'simulated'))) return null;
  const id = kind === 'hand' ? row.sampleId : row.attemptId, date = kind === 'hand' ? row.created_at : row.createdAt;
  if (!text(id) || !text(row.modelId) || !finite(row.similarity) || row.similarity < 0 || row.similarity > 1
      || !['positive', 'negative'].includes(row.expectedKind) || !Number.isFinite(Date.parse(date))
      || row.expectedKind === 'positive' && (!text(row.expectedLabel) || row.expectedLabel.length > 80)
      || kind === 'hand' && typeof row.accepted !== 'boolean') return null;
  const actual = kind === 'hand' ? row.accepted ? row.label : null : row.recognizedLabel;
  if (actual !== null && (!text(actual) || actual.length > 80)) return null;
  return { id, modelId: row.modelId, date, expected: row.expectedKind === 'positive' ? row.expectedLabel : null, actual,
    interrupted: kind === 'body' ? row.interrupted !== false : row.reason?.startsWith('interrupted') || false,
    evidence: validReliabilityEvidence(row.reliability) ? structuredClone(row.reliability) : null };
}
function unique(rows, teachingKeys = []) {
  const ids = new Set(), keys = new Set(), teaching = new Set(teachingKeys), kept = [];
  let excluded = 0;
  for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))) {
    const key = row.evidence?.evidenceKey;
    if (row.interrupted || ids.has(row.id) || key && (keys.has(key) || teaching.has(key))) { excluded++; continue; }
    ids.add(row.id); if (key) keys.add(key); kept.push(row);
  }
  return { rows: kept, excluded };
}
function outcomes(rows, labels) {
  const movements = labels.map(label => {
    const positive = rows.filter(r => r.expected === label), correct = positive.filter(r => r.actual === label).length;
    return { label, attempts: positive.length, correct, missed: positive.length - correct,
      unknown: positive.filter(r => r.actual === null).length, confused: positive.filter(r => r.actual !== null && r.actual !== label).length };
  });
  const negative = rows.filter(r => r.expected === null), pairs = new Map();
  for (const row of rows) if (row.expected !== null && labels.includes(row.expected) && row.actual !== row.expected) {
    const key = JSON.stringify([row.expected, row.actual]);
    if (!pairs.has(key)) pairs.set(key, { expected: row.expected, actual: row.actual, count: 0 });
    pairs.get(key).count++;
  }
  const unwanted = new Map();
  for (const row of negative) if (row.actual !== null) unwanted.set(row.actual, (unwanted.get(row.actual) || 0) + 1);
  return { movements, negative: { attempts: negative.length, unwanted: negative.filter(r => r.actual !== null).length,
    recognized: [...unwanted].map(([label, count]) => ({ label, count })) },
    confusions: [...pairs.values()].sort((a, b) => b.count - a.count || a.expected.localeCompare(b.expected)) };
}

/** Reports isolate the current frozen revision. Older rows remain readable but
 * need new evidence metadata to qualify for a revision comparison. */
export function buildReliabilityReport({ kind, model, rows = [], hand = 'right' }) {
  if (!['hand', 'body'].includes(kind)) throw new Error('Unsupported reliability report.');
  if (!model) return null;
  const c = context(kind, model, hand), normalized = rows.slice(0, 200).map(r => normalize(kind, r, c, hand)).filter(Boolean);
  const current = unique(normalized.filter(r => r.modelId === model.model_id), c.teachingKeys);
  const revisions = new Map();
  for (const row of normalized) if (row.modelId !== model.model_id && !row.interrupted && row.evidence
      && row.evidence.revisionKey !== c.revisionKey && row.evidence.extractorKey === c.extractorKey) {
    if (!revisions.has(row.modelId)) revisions.set(row.modelId, { modelId: row.modelId, date: row.date, rows: [] });
    const group = revisions.get(row.modelId); group.rows.push(row); if (row.date > group.date) group.date = row.date;
  }
  return { kind, modelId: model.model_id, source: model.source, profileId: model.profile_id || null, hand: kind === 'hand' ? hand : null,
    labels: c.labels, revisionKey: c.revisionKey, extractorKey: c.extractorKey, teachingKeys: c.teachingKeys,
    ...outcomes(current.rows, c.labels), excluded: current.excluded, unverified: current.rows.filter(r => !r.evidence).length,
    currentRows: current.rows, revisions: [...revisions.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}

export function compareReliabilityRevisions(report, baselineId) {
  const baseline = report?.revisions.find(r => r.modelId === baselineId);
  if (!baseline) return null;
  const meta = baseline.rows[0].evidence, labels = report.labels.filter(label => meta.labels.includes(label));
  const training = new Set([...report.teachingKeys, ...baseline.rows.flatMap(r => r.evidence.teachingKeys)]);
  const oldKeys = new Set(baseline.rows.map(r => r.evidence.evidenceKey));
  const currentKeys = new Set(report.currentRows.filter(r => r.evidence).map(r => r.evidence.evidenceKey));
  const overlaps = new Set([...oldKeys].filter(k => currentKeys.has(k)));
  const baselineIds = new Set(baseline.rows.map(r => r.id));
  const overlappingIds = new Set(report.currentRows.filter(r => baselineIds.has(r.id)).map(r => r.id));
  const eligible = (r, revision) => r.evidence?.revisionKey === revision && r.evidence.extractorKey === report.extractorKey
    && !training.has(r.evidence.evidenceKey) && !overlaps.has(r.evidence.evidenceKey) && !overlappingIds.has(r.id)
    && (r.expected === null || labels.includes(r.expected));
  const before = unique(baseline.rows.filter(r => eligible(r, meta.revisionKey)));
  const after = unique(report.currentRows.filter(r => eligible(r, report.revisionKey) && r.date > baseline.date));
  const oldResult = outcomes(before.rows, labels), newResult = outcomes(after.rows, labels);
  const enough = labels.length > 0 && oldResult.movements.every(r => r.attempts >= 3) && newResult.movements.every(r => r.attempts >= 3)
    && oldResult.negative.attempts >= 3 && newResult.negative.attempts >= 3;
  return { baselineId, currentId: report.modelId, labels, before: oldResult, after: newResult, enough,
    excluded: baseline.rows.length + report.currentRows.length - before.rows.length - after.rows.length,
    message: !labels.length ? 'No shared movement names. Test the same names in both revisions to compare.' : enough
      ? 'Separate observed test groups. Counts describe these takes; they do not establish general camera accuracy.'
      : 'More evidence needed: at least 3 fresh positive takes per shared movement and 3 other-movement takes in each revision.',
    boundary: 'Overlapping, reused teaching, legacy and interrupted evidence is excluded. Current tests must follow the baseline. Tuning requires a new test group.' };
}

const conflictCache = new WeakMap();
/** A bounded shortlist avoids quadratic DTW work on the editor paint loop.
 * Findings are possible conflicts, never permission to alter saved examples. */
export function teachingConflicts(kind, input, hand = 'right') {
  let cache = conflictCache.get(input); if (cache?.has(hand)) return structuredClone(cache.get(hand));
  const c = context(kind, input, hand), candidates = [];
  const coarse = (a, b) => { let sum = 0, count = 0; for (let i = 0; i < 32; i += 4) for (let j = 0; j < a.frames[i].length; j++) { sum += Math.abs(a.frames[i][j] - b.frames[i][j]); count++; } return sum / count; };
  for (let i = 0; i < c.training.length; i++) for (let j = i + 1; j < c.training.length; j++) {
    const a = c.training[i], b = c.training[j]; if (a.label !== b.label) candidates.push({ a, b, distance: coarse(a.features, b.features) });
  }
  candidates.sort((a, b) => a.distance - b.distance || a.a.sample_id.localeCompare(b.a.sample_id) || a.b.sample_id.localeCompare(b.b.sample_id));
  const threshold = kind === 'hand' ? c.model.threshold : c.model.settings.threshold, margin = kind === 'hand' ? c.model.margin : c.model.settings.margin;
  const checked = candidates.slice(0, 24), findings = [];
  for (const { a, b } of checked) {
    const distance = kind === 'hand' ? handPracticeDistance(a.features, b.features) : customBodyDistance(a.features, b.features);
    const similarity = Math.exp(-(kind === 'hand' ? 3.2 : 4.5) * distance);
    if (similarity >= threshold - margin) findings.push({ first: { id: a.sample_id, label: a.label }, second: { id: b.sample_id, label: b.label }, similarity });
  }
  findings.sort((a, b) => b.similarity - a.similarity);
  const result = { checked: checked.length, possiblePairs: candidates.length, findings: findings.slice(0, 8),
    boundary: 'A similarity shortlist can miss conflicts. Review both original examples before deciding to teach a clearer distinction. Nothing is changed automatically.' };
  if (!cache) { cache = new Map(); conflictCache.set(input, cache); } cache.set(hand, result); return structuredClone(result);
}

const node = (tag, value) => { const n = document.createElement(tag); if (value !== undefined) n.textContent = value; return n; };
function table(title, headers, rows) {
  const t = node('table'), caption = node('caption', title), head = node('thead'), h = node('tr'), body = node('tbody');
  for (const value of headers) { const th = node('th', value); th.scope = 'col'; h.append(th); } head.append(h);
  for (const row of rows) { const tr = node('tr'); row.forEach((value, i) => { const cell = node(i ? 'td' : 'th', value); if (!i) cell.scope = 'row'; tr.append(cell); }); body.append(tr); }
  t.append(caption, head, body); return t;
}
export function setReliabilityBusy(host, busy) { if (host) for (const control of host.querySelectorAll('button,select')) control.disabled = busy; }
export function renderReliabilityReport(host, report, conflicts, { onReview, onTeach, onExport, busy = false } = {}) {
  const selected = host.dataset.baseline; host.replaceChildren();
  host.append(node('h3', 'Movement reliability'));
  if (!report) { host.append(node('p', 'Teach a named movement, then record fresh tests to build this report.')); return; }
  host.append(node('p', `${report.source === 'camera' ? 'Camera' : 'Simulation · software only'}${report.hand ? ' · ' + report.hand + ' hand channel' : ''} · current teaching revision only.`));
  const data = table('Results by intended movement', ['Movement', 'Correct / tests', 'Unknown', 'Wrong name'], report.movements.map(r => [r.label, `${r.correct} / ${r.attempts}`, r.unknown, r.confused])); data.dataset.reliabilityResults = ''; host.append(data);
  host.append(node('p', `Misses include unknown and wrong-name results. Unwanted matches: ${report.negative.unwanted} / ${report.negative.attempts} other-movement tests. ${report.excluded} interrupted, duplicate or reused teaching results excluded.`));
  if (report.negative.recognized.length) host.append(node('p', 'Unwanted names: ' + report.negative.recognized.map(r => `${r.label} (${r.count})`).join(', ')));
  if (report.confusions.length) host.append(table('Confusion review', ['Intended', 'Recognized', 'Tests'], report.confusions.map(r => [r.expected, r.actual || 'Unknown / rejected', r.count])));
  else host.append(node('p', 'No missed or confused names in the current results. Untested movements still need fresh tests.'));
  host.append(node('h4', 'Compare teaching revisions'));
  const comparisonHost = node('div'); comparisonHost.dataset.reliabilityComparison = '';
  const choice = node('select'); choice.setAttribute('aria-label', 'Earlier teaching revision'); choice.dataset.reliabilityBaseline = '';
  choice.append(new Option('Choose an earlier tested revision', ''));
  for (const r of report.revisions) choice.append(new Option(`${new Date(r.date).toLocaleString()} · ${r.rows.length} results · ${r.modelId.slice(-8)}`, r.modelId));
  if (report.revisions.some(r => r.modelId === selected)) choice.value = selected;
  const compare = () => { host.dataset.baseline = choice.value; comparisonHost.replaceChildren(); const c = compareReliabilityRevisions(report, choice.value);
    comparisonHost.append(node('p', c?.message || 'Earlier revisions need fresh test results recorded with this release. Existing history remains available.'));
    if (c) { comparisonHost.append(table('Separate fresh groups · correct / tests', ['Movement', 'Earlier', 'Current'], c.labels.map((label, i) => [label, `${c.before.movements[i].correct} / ${c.before.movements[i].attempts}`, `${c.after.movements[i].correct} / ${c.after.movements[i].attempts}`])));
      comparisonHost.append(node('p', `Unwanted / other-movement tests: earlier ${c.before.negative.unwanted} / ${c.before.negative.attempts}; current ${c.after.negative.unwanted} / ${c.after.negative.attempts}. ${c.excluded} results excluded from comparison.`), node('p', c.boundary)); }
  }; choice.addEventListener('change', compare); host.append(choice, comparisonHost); compare();
  host.append(node('p', `${report.unverified} current legacy result(s) lack duplicate-evidence keys and cannot qualify for revision comparison. Similarity is not a calibrated accuracy percentage.`));
  const details = node('details'); details.dataset.reliabilityConflicts = ''; details.append(node('summary', `Review possible teaching conflicts (${conflicts.findings.length})`));
  details.append(node('p', `${conflicts.checked} closest cross-name pairs checked of ${conflicts.possiblePairs}. ${conflicts.boundary}`));
  for (const finding of conflicts.findings) {
    const item = node('div'); item.className = 'reliability-conflict'; item.append(node('p', `${finding.first.label} and ${finding.second.label}: ${Math.round(finding.similarity * 100)}/100 example similarity. These names may be hard to separate.`));
    for (const sample of [finding.first, finding.second]) {
      const review = node('button', `Replay ${sample.label}`); review.type = 'button'; review.dataset.reliabilityReview = sample.id; review.addEventListener('click', () => onReview?.(sample.id));
      const teach = node('button', `Teach clearer ${sample.label}`); teach.type = 'button'; teach.dataset.reliabilityTeach = sample.label; teach.addEventListener('click', () => onTeach?.(sample.label)); item.append(review, teach);
    } details.append(item);
  }
  host.append(details);
  const save = node('button', 'Export reliability report'); save.type = 'button'; save.dataset.reliabilityExport = ''; save.addEventListener('click', () => onExport?.({ contract: 'pinch.movement-reliability.v1',
    kind: report.kind, source: report.source, profileId: report.profileId, hand: report.hand, modelId: report.modelId, movements: report.movements, negative: report.negative, confusions: report.confusions,
    excluded: report.excluded, comparison: compareReliabilityRevisions(report, choice.value), conflicts, boundary: 'Observed result summaries only. No physical webcam accuracy or action readiness is certified.' })); host.append(save);
  setReliabilityBusy(host, busy);
}
