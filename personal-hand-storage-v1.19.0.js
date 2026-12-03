import { validateHandSample, validateHandRecognizer, handSampleFingerprint, handTrainingId } from './personal-hand-training-v1.19.0.js';
import { validReliabilityEvidence } from './movement-reliability-v1.19.0.js';
import { validValidationTag } from './guided-validation-v1.19.0.js';

export const HAND_PROFILE_BUNDLE_VERSION = 'pinch.hand-training.profile.v1';
export const HAND_PROFILE_STORAGE_LIMITS = Object.freeze({ profiles: 20, samples: 100, evaluations: 200, backupBytes: 16 * 1024 * 1024 });
const TABLES = ['profiles', 'samples', 'models', 'evaluations'];
const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
    : JSON.stringify(value);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const validId = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,128}$/.test(value);
const validDate = value => typeof value === 'string' && Number.isFinite(Date.parse(value));
const own = (value, key) => Object.prototype.hasOwnProperty.call(value, key);

export class HandProfileStorageError extends Error {
  constructor(message, code = 'invalid-storage-data') { super(message); this.name = 'HandProfileStorageError'; this.code = code; }
}
function fail(message, code) { throw new HandProfileStorageError(message, code); }
function requireId(id) { if (!validId(id)) fail('A valid local profile or sample reference is required.', 'invalid-id'); return id; }
function requireSource(source) { if (!['camera', 'simulated'].includes(source)) fail('Choose camera examples or simulated practice examples.', 'invalid-source'); return source; }
function requireName(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > 80 || /[\u0000-\u001f\u007f]/.test(value)) fail('Use a name between 1 and 80 characters.', 'invalid-name');
  return value.trim();
}
function profileMetadata(row) {
  if (!row || !validId(row.profile_id) || row.record_id !== row.profile_id || requireName(row.name) !== row.name
    || !validDate(row.created_at) || !validDate(row.updated_at)) fail('The saved profile is invalid.', 'storage-corrupt');
  return { profile_id: row.profile_id, name: row.name, created_at: row.created_at, updated_at: row.updated_at };
}
function sampleKey(profileId, sampleId) { return `${profileId}/${sampleId}`; }
function modelKey(profileId, source) { return `${profileId}/${source}`; }
function sampleFromRow(row, profileId) {
  if (!row) return null;
  const sample = validateHandSample(row.sample);
  if (row.profile_id !== profileId || sample.profile_id !== profileId || row.source !== sample.source
    || row.sample_id !== sample.sample_id || row.record_id !== sampleKey(profileId, sample.sample_id)
    || !['recorded', 'imported', 'simulated'].includes(row.origin)
    || typeof row.original_content !== 'string' || !validDate(row.created_at) || !validDate(row.updated_at)) {
    fail('The saved hand example is invalid or belongs to another profile.', 'storage-corrupt');
  }
  return sample;
}
function sampleMetadata(row, profileId) {
  const sample = sampleFromRow(row, profileId);
  return { sample_id: sample.sample_id, profile_id: profileId, label: sample.label, control_id: sample.control_id,
    hand: sample.hand, source: sample.source, duration_ms: sample.frames.at(-1).t_ms,
    frame_count: sample.frames.length, created_at: row.created_at, updated_at: row.updated_at, origin: row.origin };
}
function sampleRow(sample, { now = new Date().toISOString(), origin = sample.source === 'simulated' ? 'simulated' : 'recorded' } = {}) {
  return { record_id: sampleKey(sample.profile_id, sample.sample_id), profile_id: sample.profile_id,
    source: sample.source, sample_id: sample.sample_id, sample: clone(sample), original_content: canonical(sample),
    created_at: now, updated_at: now, origin };
}
function evaluationData(profileId, result) {
  if (Object.hasOwn(result || {}, 'validation') && !validValidationTag(result.validation)) fail('The guided validation tag is invalid.');
  if (Object.hasOwn(result || {}, 'reliability') && !validReliabilityEvidence(result.reliability)) fail('The reliability evidence summary is invalid.');
  if (!result || typeof result !== 'object' || Array.isArray(result)) fail('A completed recognition result is required.', 'invalid-evaluation');
  let serialized;
  try { serialized = JSON.stringify(result); } catch { fail('The recognition result cannot be stored.', 'invalid-evaluation'); }
  if (serialized.length > 32768 || own(result, 'frames') || own(result, 'sample') || own(result, 'video')) fail('Evaluation stores a result summary, not training evidence or video.', 'invalid-evaluation');
  if (result.profileId !== profileId || !validId(result.modelId) || !validId(result.sampleId)
    || typeof result.accepted !== 'boolean' || !finite(result.similarity) || result.similarity < 0 || result.similarity > 1
    || result.scoreKind !== 'similarity' || result.calibrated !== false || !['left', 'right', 'both'].includes(result.hand)
    || typeof result.reason !== 'string' || result.reason.length > 300 || (result.accepted && (typeof result.label !== 'string' || !result.label.trim()))
    || (!result.accepted && result.label !== null)) fail('The recognition summary is invalid or belongs to another profile.', 'invalid-evaluation');
  requireSource(result.source);
  if (result.runnerUp !== null && result.runnerUp !== undefined && (typeof result.runnerUp !== 'object'
    || typeof result.runnerUp.label !== 'string' || !finite(result.runnerUp.similarity)
    || result.runnerUp.similarity < 0 || result.runnerUp.similarity > 1)) fail('The alternative recognition score is invalid.', 'invalid-evaluation');
  if (result.origin !== undefined && !['live-capture', 'simulated', 'imported', 'replay', 'unverified'].includes(result.origin)) fail('The evaluation origin is invalid.', 'invalid-source');
  if (result.source === 'simulated' && result.origin && !['simulated', 'imported', 'replay'].includes(result.origin)) fail('Simulated results cannot be described as live camera attempts.', 'source-isolation');
  if (result.expectedLabel !== undefined && (typeof result.expectedLabel !== 'string' || result.expectedLabel.length > 80)) fail('The expected motion label is invalid.', 'invalid-evaluation');
  if (result.evaluationId !== undefined && !validId(result.evaluationId)) fail('The evaluation reference is invalid.', 'invalid-evaluation');
  const origin = result.origin || (result.source === 'simulated' ? 'simulated' : 'unverified');
  return { ...clone(result), origin };
}

/**
 * Named local profiles are organization within this browser, not authenticated
 * accounts or a security boundary. Reviewed examples, model snapshots and test
 * summaries have separate stores. No camera/video or remote service is owned here.
 */
export class PersonalHandStore {
  constructor({ indexedDB = globalThis.indexedDB, name = 'pinch-hand-training-v1',
    maxProfiles = HAND_PROFILE_STORAGE_LIMITS.profiles, maxSamples = HAND_PROFILE_STORAGE_LIMITS.samples,
    maxEvaluations = HAND_PROFILE_STORAGE_LIMITS.evaluations } = {}) {
    if (typeof name !== 'string' || !name || name.length > 100 || ['pinch-motion-examples-v2', 'pinch-motion-practice-v2'].includes(name)) fail('Use a dedicated hand-training database.', 'invalid-database');
    for (const [value, max] of [[maxProfiles, HAND_PROFILE_STORAGE_LIMITS.profiles], [maxSamples, HAND_PROFILE_STORAGE_LIMITS.samples], [maxEvaluations, HAND_PROFILE_STORAGE_LIMITS.evaluations]]) {
      if (!Number.isInteger(value) || value < 1 || value > max) fail('The hand-training storage limit is invalid.', 'invalid-storage-limit');
    }
    this.factory = indexedDB; this.name = name; this.maxProfiles = maxProfiles; this.maxSamples = maxSamples; this.maxEvaluations = maxEvaluations;
    this.db = null; this.opening = null; this.persistent = false; this.error = null; this.generation = 0; this.transactions = new Set();
  }
  async ready() {
    if (this.db) return this;
    if (this.opening) return this.opening;
    if (!this.factory) fail('Persistent browser storage is unavailable. Nothing has been saved.', 'storage-unavailable');
    const generation = this.generation;
    const pending = new Promise((resolve, reject) => {
      let request, settled = false;
      const failure = error => { if (settled) return; settled = true; this.persistent = false; this.error = error; reject(error); };
      try { request = this.factory.open(this.name, 1); } catch (error) { failure(error); return; }
      request.onupgradeneeded = () => {
        for (const table of TABLES) if (!request.result.objectStoreNames.contains(table)) request.result.createObjectStore(table, { keyPath: 'record_id' });
      };
      request.onerror = () => failure(request.error || new Error('Personal hand storage could not open.'));
      request.onblocked = () => failure(new Error('Personal hand storage is open in another version. Close that page and retry.'));
      request.onsuccess = () => {
        if (settled || generation !== this.generation) { request.result.close(); failure(new Error('Personal hand storage opening was cancelled.')); return; }
        settled = true; this.db = request.result; this.persistent = true; this.error = null;
        this.db.onversionchange = () => { this.close(); this.error = new Error('Personal hand storage changed in another page. Retry the operation.'); };
        resolve(this);
      };
    });
    this.opening = pending;
    try { return await pending; } finally { if (this.opening === pending) this.opening = null; }
  }
  async _transaction(tables, mode, operation) {
    const generation = this.generation;
    await this.ready();
    if (generation !== this.generation || !this.db) fail('Personal hand storage operation was cancelled.', 'storage-cancelled');
    return new Promise((resolve, reject) => {
      let transaction, result, failure;
      const abort = error => { failure ||= error; try { transaction?.abort(); } catch { /* Transaction is already ending. */ } };
      try {
        transaction = this.db.transaction([...new Set(tables)], mode); this.transactions.add(transaction);
        transaction.oncomplete = () => { this.transactions.delete(transaction); resolve(clone(result)); };
        transaction.onerror = transaction.onabort = () => {
          this.transactions.delete(transaction); const error = failure || transaction.error || new Error('Personal hand storage transaction failed.');
          this.error = error; reject(error);
        };
        const request = (pending, success) => {
          pending.onerror = () => abort(pending.error || new Error('Personal hand storage request failed.'));
          pending.onsuccess = () => { try { success(pending.result); } catch (error) { abort(error); } };
        };
        operation(transaction, value => { result = value; }, abort, request);
      } catch (error) { if (transaction) { abort(error); this.transactions.delete(transaction); } reject(error); }
    });
  }
  async _profile(profileId, tables, mode, operation) {
    requireId(profileId);
    return this._transaction(['profiles', ...tables], mode, (transaction, done, abort, request) => {
      request(transaction.objectStore('profiles').get(profileId), row => {
        if (!row) fail('Choose an existing local training profile.', 'profile-not-found');
        profileMetadata(row); operation(row, transaction, done, abort, request);
      });
    });
  }
  async listProfiles() {
    return this._transaction(['profiles'], 'readonly', (transaction, done, _abort, request) => {
      request(transaction.objectStore('profiles').getAll(), rows => done(rows.map(profileMetadata).sort((a, b) => a.name.localeCompare(b.name) || a.profile_id.localeCompare(b.profile_id))));
    });
  }
  async getProfile(profileId) { return this._profile(profileId, [], 'readonly', (row, _transaction, done) => done(profileMetadata(row))); }
  async createProfile(name) {
    name = requireName(name);
    return this._transaction(['profiles'], 'readwrite', (transaction, done, _abort, request) => {
      const table = transaction.objectStore('profiles');
      request(table.getAll(), rows => {
        if (rows.length >= this.maxProfiles) fail(`This browser has reached ${this.maxProfiles} training profiles. Export or delete a profile first.`, 'storage-quota');
        if (rows.some(row => row.name.toLocaleLowerCase() === name.toLocaleLowerCase())) fail('A profile with this name already exists. Choose it or use another name.', 'profile-name-exists');
        const now = new Date().toISOString(), id = handTrainingId('profile');
        const row = { record_id: id, profile_id: id, name, created_at: now, updated_at: now };
        request(table.add(row), () => done(profileMetadata(row)));
      });
    });
  }
  async renameProfile(profileId, name) {
    name = requireName(name);
    return this._profile(profileId, [], 'readwrite', (row, transaction, done, _abort, request) => {
      const table = transaction.objectStore('profiles');
      request(table.getAll(), rows => {
        if (rows.some(other => other.profile_id !== profileId && other.name.toLocaleLowerCase() === name.toLocaleLowerCase())) fail('A profile with this name already exists.', 'profile-name-exists');
        row.name = name; row.updated_at = new Date().toISOString(); request(table.put(row), () => done(profileMetadata(row)));
      });
    });
  }
  async deleteProfile(profileId) {
    return this._profile(profileId, TABLES, 'readwrite', (_profile, transaction, done, _abort, request) => {
      for (const tableName of ['samples', 'models', 'evaluations']) {
        const table = transaction.objectStore(tableName);
        request(table.getAll(), rows => { for (const row of rows) if (row.profile_id === profileId) request(table.delete(row.record_id), () => {}); });
      }
      request(transaction.objectStore('profiles').delete(profileId), () => done(true));
    });
  }
  async listSamples(profileId, { source = 'camera' } = {}) {
    requireSource(source);
    return this._profile(profileId, ['samples'], 'readonly', (_profile, transaction, done, _abort, request) => {
      request(transaction.objectStore('samples').getAll(), rows => done(rows.filter(row => row.profile_id === profileId && row.source === source)
        .map(row => sampleMetadata(row, profileId)).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.sample_id.localeCompare(b.sample_id))));
    });
  }
  async getSample(profileId, id) {
    requireId(id);
    return this._profile(profileId, ['samples'], 'readonly', (_profile, transaction, done, _abort, request) => {
      request(transaction.objectStore('samples').get(sampleKey(profileId, id)), row => done(sampleFromRow(row, profileId)));
    });
  }
  async saveSample(profileId, sample, { reviewed = false } = {}) {
    requireId(profileId);
    if (reviewed !== true) fail('Replay the captured skeleton and press Save separately.', 'review-required');
    sample = validateHandSample(sample);
    if (sample.profile_id !== profileId) fail('This example belongs to another local profile.', 'profile-mismatch');
    const content = canonical(sample);
    return this._profile(profileId, ['samples', 'models'], 'readwrite', (_profile, transaction, done, _abort, request) => {
      const table = transaction.objectStore('samples');
      request(table.get(sampleKey(profileId, sample.sample_id)), previous => {
        if (previous) {
          sampleFromRow(previous, profileId);
          if (previous.original_content !== content && canonical(previous.sample) !== content) fail('This sample reference already contains different evidence.', 'sample-id-conflict');
          done({ saved: true, duplicate: true, persistent: true, sample_id: sample.sample_id }); return;
        }
        request(table.getAll(), rows => {
          if (rows.filter(row => row.profile_id === profileId).length >= this.maxSamples) fail(`This profile has reached ${this.maxSamples} hand examples. Export or delete examples first.`, 'storage-quota');
          request(table.add(sampleRow(sample)), () => {});
          request(transaction.objectStore('models').delete(modelKey(profileId, sample.source)), () => done({ saved: true, duplicate: false, persistent: true, sample_id: sample.sample_id }));
        });
      });
    });
  }
  async relabelSample(profileId, id, label) {
    requireId(id); label = requireName(label);
    return this._profile(profileId, ['samples', 'models'], 'readwrite', (_profile, transaction, done, _abort, request) => {
      const table = transaction.objectStore('samples');
      request(table.get(sampleKey(profileId, id)), row => {
        if (!row) fail('The saved hand example no longer exists.', 'sample-not-found');
        sampleFromRow(row, profileId); row.sample = validateHandSample({ ...row.sample, label }); row.updated_at = new Date().toISOString();
        request(table.put(row), () => {});
        request(transaction.objectStore('models').delete(modelKey(profileId, row.source)), () => done(sampleMetadata(row, profileId)));
      });
    });
  }
  async deleteSample(profileId, id) {
    requireId(id);
    return this._profile(profileId, ['samples', 'models'], 'readwrite', (_profile, transaction, done, _abort, request) => {
      const table = transaction.objectStore('samples');
      request(table.get(sampleKey(profileId, id)), row => {
        if (!row) { done(false); return; }
        sampleFromRow(row, profileId); request(table.delete(row.record_id), () => {});
        request(transaction.objectStore('models').delete(modelKey(profileId, row.source)), () => done(true));
      });
    });
  }
  async saveModel(profileId, value) {
    requireId(profileId);
    const model = validateHandRecognizer(value);
    if (model.profile_id !== profileId) fail('The recognizer belongs to another local profile.', 'profile-mismatch');
    requireSource(model.source);
    return this._profile(profileId, ['samples', 'models'], 'readwrite', (_profile, transaction, done, _abort, request) => {
      const table = transaction.objectStore('samples'); let remaining = model.training.length;
      if (!remaining) fail('Prepare the recognizer from saved reviewed examples.', 'training-required');
      for (const trained of model.training) request(table.get(sampleKey(profileId, trained.sample_id)), row => {
        const sample = sampleFromRow(row, profileId);
        if (!sample || sample.source !== model.source || sample.label !== trained.label || sample.hand !== trained.hand
          || sample.control_id !== trained.control_id || handSampleFingerprint(sample) !== trained.fingerprint) {
          fail('The saved examples changed. Prepare a new recognizer from this profile.', 'training-changed');
        }
        if (--remaining === 0) request(transaction.objectStore('models').put({ record_id: modelKey(profileId, model.source), profile_id: profileId, source: model.source, model }), () => done(clone(model)));
      });
    });
  }
  async getModel(profileId, source = 'camera') {
    requireSource(source);
    return this._profile(profileId, ['models'], 'readonly', (_profile, transaction, done, _abort, request) => {
      request(transaction.objectStore('models').get(modelKey(profileId, source)), row => {
        if (!row) { done(null); return; }
        const model = validateHandRecognizer(row.model);
        if (row.profile_id !== profileId || model.profile_id !== profileId || row.source !== source || model.source !== source) fail('The saved recognizer belongs to another profile or source.', 'storage-corrupt');
        done(model);
      });
    });
  }
  async saveEvaluation(profileId, value) {
    requireId(profileId); const result = evaluationData(profileId, value);
    const key = `${profileId}/${result.modelId}/${result.sampleId}`, content = canonical(result);
    return this._profile(profileId, ['models', 'evaluations'], 'readwrite', (_profile, transaction, done, _abort, request) => {
      const table = transaction.objectStore('evaluations');
      request(table.get(key), previous => {
        if (previous) {
          if (previous.content !== content) fail('This attempt already has a different evaluation result.', 'evaluation-id-conflict');
          done({ saved: true, duplicate: true, persistent: true, evaluation_id: previous.evaluation_id }); return;
        }
        request(transaction.objectStore('models').get(modelKey(profileId, result.source)), row => {
          if (!row || row.model.model_id !== result.modelId) fail('The frozen recognizer is no longer active. Prepare it and record a new attempt.', 'model-changed');
          const model = validateHandRecognizer(row.model);
          if (model.profile_id !== profileId || model.source !== result.source) fail('The evaluation belongs to another profile or source.', 'profile-mismatch');
          if (model.training.some(sample => sample.sample_id === result.sampleId)) fail('A training example cannot be stored as a fresh evaluation.', 'training-reused');
          request(table.getAll(), rows => {
            if (rows.filter(item => item.profile_id === profileId).length >= this.maxEvaluations) fail(`This profile has reached ${this.maxEvaluations} evaluation summaries. Export or delete the profile to make space.`, 'storage-quota');
            const id = result.evaluationId || handTrainingId('evaluation');
            request(table.add({ record_id: key, profile_id: profileId, source: result.source, evaluation_id: id,
              created_at: new Date().toISOString(), result, content }), () => done({ saved: true, duplicate: false, persistent: true, evaluation_id: id }));
          });
        });
      });
    });
  }
  async listEvaluations(profileId, { source = 'camera' } = {}) {
    requireSource(source);
    return this._profile(profileId, ['evaluations'], 'readonly', (_profile, transaction, done, _abort, request) => {
      request(transaction.objectStore('evaluations').getAll(), rows => done(rows.filter(row => row.profile_id === profileId && row.source === source).map(row => {
        const result = evaluationData(profileId, row.result);
        if (result.source !== source || canonical(result) !== row.content || !validId(row.evaluation_id) || !validDate(row.created_at)) fail('The stored evaluation summary is invalid.', 'storage-corrupt');
        return { ...result, evaluation_id: row.evaluation_id, created_at: row.created_at };
      }).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.evaluation_id.localeCompare(b.evaluation_id))));
    });
  }
  async exportProfile(profileId) {
    return this._profile(profileId, ['samples'], 'readonly', (profile, transaction, done, _abort, request) => {
      request(transaction.objectStore('samples').getAll(), rows => {
        const bundle = { contract: HAND_PROFILE_BUNDLE_VERSION, exported_at: new Date().toISOString(), profile: profileMetadata(profile),
          samples: rows.filter(row => row.profile_id === profileId).map(row => sampleFromRow(row, profileId)) };
        if (JSON.stringify(bundle).length > HAND_PROFILE_STORAGE_LIMITS.backupBytes) fail('This training backup is too large to export as one file.', 'backup-too-large');
        done(bundle);
      });
    });
  }
  async importProfile(value, { name } = {}) {
    let bundle;
    try {
      const text = typeof value === 'string' ? value : JSON.stringify(value);
      if (typeof text !== 'string' || text.length > HAND_PROFILE_STORAGE_LIMITS.backupBytes) fail('The training backup exceeds the allowed size.', 'backup-too-large');
      bundle = JSON.parse(text);
    } catch (error) { if (error instanceof HandProfileStorageError) throw error; fail('Choose a valid hand-training JSON backup.', 'invalid-json'); }
    if (!bundle || bundle.contract !== HAND_PROFILE_BUNDLE_VERSION) fail('This hand-training backup version is unsupported.', 'unsupported-version');
    if (Object.keys(bundle).some(key => !['contract', 'exported_at', 'profile', 'samples'].includes(key)) || !validDate(bundle.exported_at)
      || !bundle.profile || !validId(bundle.profile.profile_id) || !Array.isArray(bundle.samples) || bundle.samples.length > this.maxSamples) fail('The hand-training backup is invalid.', 'invalid-backup');
    const originalId = bundle.profile.profile_id, importedName = requireName(name ?? `${requireName(bundle.profile.name).slice(0, 69)} (imported)`);
    const samples = bundle.samples.map(validateHandSample);
    if (samples.some(sample => sample.profile_id !== originalId) || new Set(samples.map(sample => sample.sample_id)).size !== samples.length) fail('The backup mixes profiles or repeats sample references.', 'invalid-backup');
    // A backup restores reviewed examples only. Models must be prepared again;
    // imported evidence never manufactures a new live evaluation or camera event.
    return this._transaction(['profiles', 'samples'], 'readwrite', (transaction, done, _abort, request) => {
      const profiles = transaction.objectStore('profiles');
      request(profiles.getAll(), rows => {
        if (rows.length >= this.maxProfiles) fail('Delete or export a profile before importing another.', 'storage-quota');
        if (rows.some(row => row.name.toLocaleLowerCase() === importedName.toLocaleLowerCase())) fail('A profile with this name already exists. Enter a different import name.', 'profile-name-exists');
        const id = handTrainingId('profile'), now = new Date().toISOString();
        const profile = { record_id: id, profile_id: id, name: importedName, created_at: now, updated_at: now };
        request(profiles.add(profile), () => {});
        for (const original of samples) {
          const sample = validateHandSample({ ...original, profile_id: id });
          request(transaction.objectStore('samples').add(sampleRow(sample, { now, origin: 'imported' })), () => {});
        }
        done({ ...profileMetadata(profile), imported_samples: samples.length });
      });
    });
  }
  close() {
    this.generation += 1;
    for (const transaction of this.transactions) { try { transaction.abort(); } catch { /* Already completed. */ } }
    this.transactions.clear(); this.db?.close(); this.db = null; this.opening = null; this.persistent = false;
  }
}
