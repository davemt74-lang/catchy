import { validateMotionSample, validateMotionLabel, validMotionId, MotionContractError } from './motion-contract-v1.19.0.js';

const clone = value => structuredClone(value);
const canonical = value => Array.isArray(value) ? `[${value.map(canonical).join(',')}]`
  : value && typeof value === 'object' ? `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
    : JSON.stringify(value);
const metadata = row => ({ sample_id: row.sample_id, label: row.sample.label, source: row.sample.source,
  duration_ms: row.sample.frames.at(-1).t_ms, frame_count: row.sample.frames.length,
  created_at: row.created_at, updated_at: row.updated_at, participant_ref: row.sample.participant_ref });

/** Private browser-profile IndexedDB. No account identity, server or silent memory fallback. */
export class MotionStore {
  constructor({ indexedDB = globalThis.indexedDB, name, allowSimulated = false, limit = 100 } = {}) {
    this.factory = indexedDB; this.allowSimulated = allowSimulated;
    this.name = name || (allowSimulated ? 'pinch-motion-practice-v2' : 'pinch-motion-examples-v2');
    if (allowSimulated && this.name === 'pinch-motion-examples-v2') throw new MotionContractError('Practice examples require a separate database.', 'source-isolation');
    this.limit = Math.max(5, Math.min(100, limit)); this.db = null; this.opening = null;
    this.persistent = false; this.error = null; this.generation = 0;
  }
  async ready() {
    if (this.db) return this;
    if (this.opening) return this.opening;
    if (!this.factory) throw new MotionContractError('Persistent browser storage is unavailable. Export the reviewed sample; it has not been saved.', 'storage-unavailable');
    const generation = this.generation;
    const pending = new Promise((resolve, reject) => {
      let request, settled = false;
      const fail = error => {
        if (settled) return; settled = true; this.persistent = false; this.error = error;
        reject(error);
      };
      try { request = this.factory.open(this.name, 1); } catch (error) { fail(error); return; }
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('examples')) request.result.createObjectStore('examples', { keyPath: 'sample_id' });
      };
      request.onerror = () => fail(request.error || new Error('Motion storage could not open.'));
      request.onblocked = () => fail(new Error('Motion storage is open in another version. Close the other page and retry.'));
      request.onsuccess = () => {
        if (settled || generation !== this.generation) { request.result.close(); fail(new Error('Motion storage opening was cancelled.')); return; }
        settled = true; this.db = request.result; this.persistent = true; this.error = null;
        this.db.onversionchange = () => { this.close(); this.error = new Error('Motion storage changed in another page. Retry the operation.'); };
        resolve(this);
      };
    });
    this.opening = pending;
    try { return await pending; } finally { if (this.opening === pending) this.opening = null; }
  }
  async _transaction(mode, operation) {
    await this.ready();
    return new Promise((resolve, reject) => {
      let transaction, result, failure;
      const rejectOnce = error => { failure ||= error; try { transaction?.abort(); } catch { /* Already complete. */ } };
      try {
        transaction = this.db.transaction('examples', mode);
        transaction.oncomplete = () => resolve(clone(result));
        transaction.onerror = transaction.onabort = () => { const error = failure || transaction.error || new Error('Motion storage transaction failed.'); this.error = error; reject(error); };
        operation(transaction.objectStore('examples'), value => { result = value; }, rejectOnce);
      } catch (error) { reject(error); }
    });
  }
  async save(sample, { reviewed = false } = {}) {
    if (reviewed !== true) throw new MotionContractError('Review the skeleton and press Save explicitly.', 'review-required');
    const validated = validateMotionSample(sample);
    if (validated.source !== (this.allowSimulated ? 'simulated' : 'camera')) throw new MotionContractError('Camera and simulated examples belong to separate stores.', 'source-isolation');
    const content = canonical(validated);
    return this._transaction('readwrite', (store, done, fail) => {
      const get = store.get(validated.sample_id);
      get.onerror = () => fail(get.error);
      get.onsuccess = () => {
        const existing = get.result;
        if (existing) {
          if (existing.original_content !== content && canonical(existing.sample) !== content) { fail(new MotionContractError('This sample ID already holds different evidence. Use a new recording; relabel through its explicit control.', 'sample-id-conflict')); return; }
          done({ saved: true, duplicate: true, persistent: true, sample_id: validated.sample_id }); return;
        }
        const count = store.count(); count.onerror = () => fail(count.error);
        count.onsuccess = () => {
          if (count.result >= this.limit) { fail(new MotionContractError(`This browser has reached ${this.limit} saved examples. Delete or export an example before saving another.`, 'storage-quota')); return; }
          const now = new Date().toISOString();
          const put = store.add({ sample_id: validated.sample_id, sample: validated, original_content: content, created_at: now, updated_at: now });
          put.onerror = () => fail(put.error);
          put.onsuccess = () => done({ saved: true, duplicate: false, persistent: true, sample_id: validated.sample_id });
        };
      };
    });
  }
  async list() {
    return this._transaction('readonly', (store, done, fail) => {
      const request = store.getAll(); request.onerror = () => fail(request.error);
      request.onsuccess = () => {
        try { done(request.result.map(row => { validateMotionSample(row.sample); return metadata(row); }).sort((a,b) => b.created_at.localeCompare(a.created_at) || a.sample_id.localeCompare(b.sample_id))); }
        catch (error) { fail(error); }
      };
    });
  }
  async get(id) {
    if (!validMotionId(id)) throw new MotionContractError('Invalid sample identifier.');
    return this._transaction('readonly', (store, done, fail) => {
      const request = store.get(id); request.onerror = () => fail(request.error);
      request.onsuccess = () => { try { done(request.result ? validateMotionSample(request.result.sample) : null); } catch (error) { fail(error); } };
    });
  }
  async relabel(id, label) {
    if (!validMotionId(id)) throw new MotionContractError('Invalid sample identifier.');
    validateMotionLabel(label);
    return this._transaction('readwrite', (store, done, fail) => {
      const request = store.get(id); request.onerror = () => fail(request.error);
      request.onsuccess = () => {
        const row = request.result;
        if (!row) { fail(new MotionContractError('The saved example no longer exists.', 'not-found')); return; }
        try { row.sample = validateMotionSample({ ...row.sample, label }); row.updated_at = new Date().toISOString(); }
        catch (error) { fail(error); return; }
        const put = store.put(row); put.onerror = () => fail(put.error); put.onsuccess = () => done(metadata(row));
      };
    });
  }
  async delete(id) {
    if (!validMotionId(id)) throw new MotionContractError('Invalid sample identifier.');
    return this._transaction('readwrite', (store, done, fail) => {
      const request = store.delete(id); request.onerror = () => fail(request.error); request.onsuccess = () => done(true);
    });
  }
  close() { this.generation += 1; this.db?.close(); this.db = null; this.opening = null; this.persistent = false; }
}
