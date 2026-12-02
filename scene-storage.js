import { normalizeScene } from './scene-model.js?v=1.19.0';

export const SCENE_STORAGE_KEY = 'pinch-canvas-scene-v1';
export const LEGACY_STORAGE_KEY = 'pinch-canvas-v1';
const MAX_METADATA_BYTES = 12 * 1024 * 1024;
const MAX_IMAGE_BYTES = 24 * 1024 * 1024;
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(id);
const browserStorage = () => globalThis.localStorage;

/** Read new metadata first. Leave the previous version's drawing untouched. */
export function loadScene(storage) {
  let target;
  try { target = storage ?? browserStorage(); } catch (error) { return { scene: normalizeScene([]), migrated: false, error }; }
  if (!target) return { scene: normalizeScene([]), migrated: false, error: new Error('Browser storage is unavailable.') };
  let firstError = null;
  try {
    const raw = target.getItem(SCENE_STORAGE_KEY);
    if (raw !== null) {
      if (raw.length > MAX_METADATA_BYTES) throw new Error('Saved canvas exceeds the metadata size limit.');
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.items)) throw new Error('Saved canvas metadata is invalid.');
      return { scene: normalizeScene(parsed), migrated: false, error: null };
    }
  } catch (error) { firstError = error; }
  try {
    const raw = target.getItem(LEGACY_STORAGE_KEY);
    if (raw && raw.length > MAX_METADATA_BYTES) throw new Error('Saved drawing exceeds the metadata size limit.');
    const parsed = JSON.parse(raw || '[]');
    if (!Array.isArray(parsed)) throw new Error('Saved drawing is invalid.');
    return { scene: normalizeScene(parsed), migrated: Boolean(raw), error: firstError };
  } catch (error) { return { scene: normalizeScene([]), migrated: false, error: firstError || error }; }
}

export function saveScene(scene, storage) {
  try {
    const target = storage ?? browserStorage();
    if (!target) throw new Error('Browser storage is unavailable.');
    const data = JSON.stringify(normalizeScene(typeof scene?.toJSON === 'function' ? scene.toJSON() : scene));
    if (data.length > MAX_METADATA_BYTES) throw new Error('Canvas metadata is too large to save.');
    target.setItem(SCENE_STORAGE_KEY, data);
    return { ok: true, error: null };
  } catch (error) { return { ok: false, error }; }
}

function requestResult(request) {
  return new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error || new Error('Image storage request failed.')); });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('Image storage transaction failed.'));
    transaction.onabort = () => reject(transaction.error || new Error('Image storage transaction was aborted.'));
  });
}

export async function imageBlob(value) {
  let blob;
  if (typeof Blob !== 'undefined' && value instanceof Blob) blob = value;
  else if (typeof value === 'string' && /^data:image\/(?:png|jpeg|webp);base64,/i.test(value)) {
    if (value.length > Math.ceil(MAX_IMAGE_BYTES / 3) * 4 + 64) throw new RangeError('Image exceeds 24 MB.');
    const index = value.indexOf(','), binary = atob(value.slice(index + 1));
    const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
    blob = new Blob([bytes], { type: value.slice(5, value.indexOf(';')) });
  } else throw new TypeError('A PNG, JPEG, or WebP image blob is required.');
  if (!/^image\/(?:png|jpeg|webp)$/i.test(blob.type)) throw new TypeError('Unsupported image format.');
  if (!blob.size || blob.size > MAX_IMAGE_BYTES) throw new RangeError('Image must be between 1 byte and 24 MB.');
  return blob;
}

/** IndexedDB keeps image data out of localStorage and of every undo snapshot. */
export class ImageStore {
  constructor({ indexedDB = globalThis.indexedDB, name = 'pinch-canvas-images-v1' } = {}) {
    this._factory = indexedDB; this._name = name; this._db = null; this._opening = null; this._memory = new Map();
    this.persistent = Boolean(indexedDB); this.error = null;
  }
  async ready() {
    if (this._db) return this;
    if (this._opening) return this._opening;
    if (!this._factory || !this.persistent) return this;
    this._opening = new Promise(resolve => {
      let request;
      try { request = this._factory.open(this._name, 1); }
      catch (error) { this.error = error; this.persistent = false; resolve(this); return; }
      let settled = false;
      const fallback = error => { if (settled) return; settled = true; this.error = error; this.persistent = false; resolve(this); };
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains('images')) request.result.createObjectStore('images');
      };
      request.onsuccess = () => {
        if (settled) { request.result.close(); return; }
        settled = true; this._db = request.result;
        this._db.onversionchange = () => { this._db?.close(); this._db = null; this.persistent = false; this.error = new Error('Image storage changed in another tab.'); };
        resolve(this);
      };
      request.onerror = () => fallback(request.error || new Error('Image storage could not open.'));
      request.onblocked = () => fallback(new Error('Image storage is busy in another tab.'));
    });
    return this._opening;
  }
  async put(id, value) {
    if (!validId(id)) throw new TypeError('Image identifier is invalid.');
    const blob = await imageBlob(value);
    this._memory.set(id, blob);
    await this.ready();
    if (this._db && this.persistent) {
      try {
        const transaction = this._db.transaction('images', 'readwrite'), done = transactionDone(transaction);
        transaction.objectStore('images').put(blob, id); await done;
      } catch (error) { this.error = error; this.persistent = false; }
    }
    return { id, persistent: this.persistent };
  }
  async get(id) {
    if (!validId(id)) return null;
    if (this._memory.has(id)) return this._memory.get(id);
    await this.ready();
    if (!this._db) return null;
    try {
      const transaction = this._db.transaction('images', 'readonly');
      const value = await requestResult(transaction.objectStore('images').get(id));
      if (value instanceof Blob && /^image\/(?:png|jpeg|webp)$/i.test(value.type) && value.size <= MAX_IMAGE_BYTES) {
        this._memory.set(id, value); return value;
      }
    } catch (error) { this.error = error; this.persistent = false; }
    return null;
  }
  async delete(id) {
    if (!validId(id)) return false;
    this._memory.delete(id); await this.ready();
    if (this._db) {
      try {
        const transaction = this._db.transaction('images', 'readwrite'), done = transactionDone(transaction);
        transaction.objectStore('images').delete(id); await done;
      } catch (error) { this.error = error; this.persistent = false; return false; }
    }
    return true;
  }
  close() { this._db?.close(); this._db = null; this._opening = null; this._memory.clear(); }
}
