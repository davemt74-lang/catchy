/** Private comparison snapshots. This module never writes to training or evaluation stores. */
import { validateMotionSample, validateMotionLabel, validMotionId, MotionContractError } from './motion-contract-v1.19.0.js';
import { compareMovements, validateComparisonReport } from './motion-comparison-v1.19.0.js';

export const COMPARISON_BUNDLE_VERSION = 'pinch.motion.comparison-bundle.v1';
export const COMPARISON_STORAGE_LIMITS = Object.freeze({ maxBundleBytes: 27 * 1024 * 1024, maxStoredBytes: 96 * 1024 * 1024, maxRecords: 50 });
const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}` : JSON.stringify(value);
const fail = (message, code = 'invalid-comparison-bundle') => { throw new MotionContractError(message, code); };
const plain = value => !!value && typeof value === 'object' && !Array.isArray(value)
  && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const bytes = text => new TextEncoder().encode(text).length;
const exact = (value, fields) => plain(value) && Object.keys(value).length === fields.length && fields.every(key => Object.hasOwn(value, key));
const forbiddenNames = new Set(['pinch-motion-examples-v2','pinch-motion-practice-v2','pinch-motion-video-v1','pinch-motion-video-practice-v1']);

/** Validates exact source evidence and recomputes the report. Fingerprints are
 * reproducibility references, not proof of identity or cryptographic signatures. */
export function validateComparisonBundle(value) {
  if (value?.contract !== COMPARISON_BUNDLE_VERSION) fail('Unsupported movement comparison bundle version.', 'unsupported-version');
  if (!exact(value, ['contract','comparison_id','attempt_origin','reference','attempt','report'])) fail('A comparison bundle has missing or unsupported fields.');
  if (!validMotionId(value.comparison_id)) fail('The comparison bundle needs a valid UUID.');
  const reference = validateMotionSample(value.reference), attempt = validateMotionSample(value.attempt);
  if (!(attempt.source === 'simulated' ? value.attempt_origin === 'simulated' : ['live-capture','imported'].includes(value.attempt_origin))) fail('Attempt acquisition provenance must match its source.', 'source-isolation');
  const report = validateComparisonReport(value.report);
  if (report.comparison_id !== value.comparison_id) fail('The report must use the bundle comparison ID.', 'comparison-binding');
  const expected = compareMovements(reference, attempt, {
    referenceCycle: report.selected.reference_cycle,
    attemptCycle: report.selected.attempt_cycle,
    comparisonId: report.comparison_id,
    createdAt: report.created_at,
  });
  if (canonical(expected) !== canonical(report)) fail('The comparison report does not match the original reference and attempt.', 'comparison-binding');
  const result = { contract: COMPARISON_BUNDLE_VERSION, comparison_id: value.comparison_id, attempt_origin: value.attempt_origin, reference, attempt, report };
  if (bytes(JSON.stringify(result)) > COMPARISON_STORAGE_LIMITS.maxBundleBytes) fail('The comparison bundle exceeds its size limit.', 'too-large');
  return result;
}

export function createComparisonBundle({ reference, attempt, report, attemptOrigin = attempt?.source === 'simulated' ? 'simulated' : 'imported' } = {}) {
  return validateComparisonBundle({ contract: COMPARISON_BUNDLE_VERSION, comparison_id: report?.comparison_id, attempt_origin: attemptOrigin, reference, attempt, report });
}

export function exportComparisonBundle(bundle) {
  return JSON.stringify(validateComparisonBundle(bundle), null, 2);
}

export function importComparisonBundle(text) {
  // Pretty-printed exports may be larger than their compact source. Check both
  // the input envelope and the canonical payload before exposing any evidence.
  if (typeof text !== 'string' || bytes(text) > COMPARISON_STORAGE_LIMITS.maxBundleBytes * 3) fail('The comparison backup is too large or is not text.', 'too-large');
  let value; try { value = JSON.parse(text); } catch { fail('The comparison backup is not valid JSON.', 'invalid-json'); }
  return validateComparisonBundle(value);
}

const metadata = row => ({ comparison_id: row.comparison_id, label: row.bundle.reference.label,
  attempt_label: row.bundle.attempt.label, origin: row.bundle.report.origin, attempt_origin: row.bundle.attempt_origin, status: row.bundle.report.status,
  reference_id: row.bundle.reference.sample_id, attempt_id: row.bundle.attempt.sample_id,
  created_at: row.created_at, comparison_created_at: row.bundle.report.created_at, bytes: row.bytes });
function validateSummary(row, origin) {
  if (!exact(row, ['comparison_id','label','attempt_label','origin','attempt_origin','status','reference_id','attempt_id','created_at','comparison_created_at','bytes'])
    || !validMotionId(row.comparison_id) || !validMotionId(row.reference_id) || !validMotionId(row.attempt_id) || row.reference_id === row.attempt_id
    || row.origin !== origin || !['compared','insufficient-evidence','incomplete-motion'].includes(row.status)
    || !(origin === 'simulated' ? row.attempt_origin === 'simulated' : ['live-capture','imported'].includes(row.attempt_origin))
    || !Number.isInteger(row.bytes) || row.bytes < 1 || row.bytes > COMPARISON_STORAGE_LIMITS.maxBundleBytes
    || ![row.created_at,row.comparison_created_at].every(value => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value)))) fail('Saved comparison summary is inconsistent.', 'storage-corrupt');
  validateMotionLabel(row.label); validateMotionLabel(row.attempt_label); return clone(row);
}

/** One atomic record contains both original skeletons and the exact comparison.
 * Video bytes are intentionally outside this bundle. Camera and simulated
 * evidence use separate databases, including when a host chooses a name. */
export class ComparisonStore {
  constructor({ indexedDB = globalThis.indexedDB, name, allowSimulated = false,
    limit = COMPARISON_STORAGE_LIMITS.maxRecords, maxStoredBytes = COMPARISON_STORAGE_LIMITS.maxStoredBytes } = {}) {
    if (typeof allowSimulated !== 'boolean') fail('Comparison source mode must be explicit.', 'source-isolation');
    this.factory = indexedDB; this.allowSimulated = allowSimulated;
    this.name = name || (allowSimulated ? 'pinch-motion-comparisons-practice-v1' : 'pinch-motion-comparisons-v1');
    if (typeof this.name !== 'string' || !this.name.trim() || this.name.length > 128 || forbiddenNames.has(this.name)
      || allowSimulated && this.name === 'pinch-motion-comparisons-v1'
      || !allowSimulated && this.name === 'pinch-motion-comparisons-practice-v1') fail('Comparison records require a separate source-specific database.', 'source-isolation');
    // A host-supplied test/project namespace cannot accidentally merge camera
    // and practice records by giving both instances the same base name.
    if (name && !['pinch-motion-comparisons-v1','pinch-motion-comparisons-practice-v1'].includes(name)) this.name = `${name}:${allowSimulated ? 'simulated' : 'camera'}`;
    if (!Number.isInteger(limit) || limit < 1 || limit > COMPARISON_STORAGE_LIMITS.maxRecords
      || !Number.isInteger(maxStoredBytes) || maxStoredBytes < 1 || maxStoredBytes > COMPARISON_STORAGE_LIMITS.maxStoredBytes) fail('Comparison storage limits must be bounded positive integers.', 'invalid-storage-limit');
    this.limit = limit; this.maxStoredBytes = maxStoredBytes;
    this.db = null; this.opening = null; this.generation = 0; this.persistent = false; this.error = null; this.transactions = new Set();
  }

  async ready() {
    if (this.db) return this;
    if (this.opening) return this.opening;
    if (!this.factory) fail('Persistent comparison storage is unavailable. Export this comparison; it has not been saved.', 'storage-unavailable');
    const generation = this.generation;
    const pending = new Promise((resolve, reject) => {
      let request, settled = false;
      const failed = error => { if (settled) return; settled = true; this.persistent = false; this.error = error; reject(error); };
      try { request = this.factory.open(this.name, 1); } catch (error) { failed(error); return; }
      request.onupgradeneeded = () => { for (const name of ['comparisons','summaries']) if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath: 'comparison_id' }); };
      request.onerror = () => failed(request.error || new Error('Comparison storage could not open.'));
      request.onblocked = () => failed(new Error('Comparison storage is open in another version. Close the other page and retry.'));
      request.onsuccess = () => {
        if (settled || generation !== this.generation) { request.result.close(); failed(new Error('Comparison storage opening was cancelled.')); return; }
        settled = true; this.db = request.result; this.persistent = true; this.error = null;
        this.db.onversionchange = () => { this.close(); this.error = new Error('Comparison storage changed in another page. Retry the operation.'); };
        resolve(this);
      };
    });
    this.opening = pending;
    try { return await pending; } finally { if (this.opening === pending) this.opening = null; }
  }

  async _transaction(mode, operation) {
    const generation = this.generation;
    await this.ready();
    if (generation !== this.generation || !this.db) fail('Comparison storage operation was cancelled.', 'storage-cancelled');
    return new Promise((resolve, reject) => {
      let transaction, result, failure, settled = false;
      const failed = error => { failure ||= error; try { transaction?.abort(); } catch { /* Already complete. */ } };
      try {
        transaction = this.db.transaction(['comparisons','summaries'], mode);
        this.transactions.add(transaction);
        transaction.oncomplete = () => { this.transactions.delete(transaction); if (settled) return; settled = true; resolve(clone(result)); };
        transaction.onerror = transaction.onabort = () => { this.transactions.delete(transaction); if (settled) return; settled = true; this.error = failure || transaction.error || new Error('Comparison storage transaction failed.'); reject(this.error); };
        operation(transaction.objectStore('comparisons'), transaction.objectStore('summaries'), value => { result = value; }, failed);
      } catch (error) { settled = true; this.transactions.delete(transaction); try { transaction?.abort(); } catch {} reject(error); }
    });
  }

  async save(bundle, { reviewed = false } = {}) {
    if (reviewed !== true) fail('Review and accept the attempt, then press Save comparison explicitly.', 'review-required');
    const validated = validateComparisonBundle(bundle);
    if (validated.report.origin !== (this.allowSimulated ? 'simulated' : 'camera')) fail('Camera and simulated comparisons belong in separate stores.', 'source-isolation');
    const content = canonical(validated), size = bytes(JSON.stringify(validated));
    return this._transaction('readwrite', (store, summaries, done, failed) => {
      const request = store.get(validated.comparison_id);
      request.onerror = () => failed(request.error);
      request.onsuccess = () => {
        if (request.result) {
          if (request.result.content !== content) { failed(new MotionContractError('This comparison ID already holds different evidence.', 'comparison-id-conflict')); return; }
          const summary = summaries.get(validated.comparison_id); summary.onerror = () => failed(summary.error);
          summary.onsuccess = () => {
            if (canonical(summary.result) !== canonical(metadata(request.result))) { failed(new MotionContractError('Saved comparison summary is inconsistent.', 'storage-corrupt')); return; }
            done({ saved: true, duplicate: true, persistent: true, comparison_id: validated.comparison_id });
          }; return;
        }
        const all = summaries.getAll(); all.onerror = () => failed(all.error);
        all.onsuccess = () => {
          try { all.result.forEach(row => validateSummary(row, this.allowSimulated ? 'simulated' : 'camera')); } catch (error) { failed(error); return; }
          if (all.result.length >= this.limit || all.result.reduce((sum, row) => sum + row.bytes, 0) + size > this.maxStoredBytes) {
            failed(new MotionContractError('Comparison storage limit reached. Export or delete a saved comparison first.', 'storage-quota')); return;
          }
          const row = { comparison_id: validated.comparison_id, bundle: validated, content, bytes: size, created_at: new Date().toISOString() };
          const put = store.add(row), summary = summaries.add(metadata(row));
          put.onerror = () => failed(put.error);
          summary.onerror = () => failed(summary.error);
          put.onsuccess = () => done({ saved: true, duplicate: false, persistent: true, comparison_id: validated.comparison_id });
        };
      };
    });
  }

  async list() {
    // Listing reads only atomic bounded summaries. Full source recomputation is
    // performed by get/import/save, so a large history cannot stall live UI by
    // analyzing every original recording merely to show its title.
    return this._transaction('readonly', (_store, summaries, done, failed) => {
      const request = summaries.getAll(); request.onerror = () => failed(request.error);
      request.onsuccess = () => {
        try { done(request.result.map(row => validateSummary(row, this.allowSimulated ? 'simulated' : 'camera')).sort((a, b) => b.created_at.localeCompare(a.created_at) || a.comparison_id.localeCompare(b.comparison_id))); }
        catch (error) { failed(error); }
      };
    });
  }

  _validateRow(row) {
    const bundle = validateComparisonBundle(row.bundle);
    if (bundle.comparison_id !== row.comparison_id || canonical(bundle) !== row.content || bytes(JSON.stringify(bundle)) !== row.bytes
      || bundle.report.origin !== (this.allowSimulated ? 'simulated' : 'camera')) fail('Saved comparison evidence is inconsistent.', 'storage-corrupt');
    return bundle;
  }

  async get(id) {
    if (!validMotionId(id)) fail('Invalid comparison identifier.');
    const row = await this._transaction('readonly', (store, summaries, done, failed) => {
      const request = store.get(id); request.onerror = () => failed(request.error);
      request.onsuccess = () => {
        const summary = summaries.get(id); summary.onerror = () => failed(summary.error);
        summary.onsuccess = () => {
          try {
            if (!request.result && !summary.result) { done(null); return; }
            if (!request.result || !summary.result || canonical(metadata(request.result)) !== canonical(validateSummary(summary.result, this.allowSimulated ? 'simulated' : 'camera'))) fail('Saved comparison and summary are incomplete.', 'storage-corrupt');
            done(request.result);
          } catch (error) { failed(error); }
        };
      };
    });
    // Recompute outside the live IDB transaction so opening a long recording
    // does not hold a database lock while calculating its motion features.
    return row ? this._validateRow(row) : null;
  }

  async delete(id) {
    if (!validMotionId(id)) fail('Invalid comparison identifier.');
    return this._transaction('readwrite', (store, summaries, done, failed) => {
      const request = store.delete(id), summary = summaries.delete(id);
      request.onerror = () => failed(request.error); summary.onerror = () => failed(summary.error); request.onsuccess = () => done(true);
    });
  }

  close() { this.generation++; for (const transaction of this.transactions) { try { transaction.abort(); } catch {} }
    this.transactions.clear(); this.db?.close(); this.db = null; this.opening = null; this.persistent = false; }
}
