/** Independent canvas items. Image bytes live in ImageStore, never in undo snapshots. */
export const SCENE_VERSION = 1;
export const SHAPE_TYPES = Object.freeze(['line', 'circle', 'square']);
export const SCENE_LIMITS = Object.freeze({ items: 2000, messages: 80, messageLength: 8000, images: 12, history: 60 });
export const FRAME_SCALE_LIMITS = Object.freeze({ min: .01, max: 100 });

const finite = value => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const object = value => value && typeof value === 'object' && !Array.isArray(value);
const text = (value, limit, fallback = '') => typeof value === 'string' ? value.slice(0, limit) : fallback;
const identifier = value => typeof value === 'string' && /^[a-zA-Z0-9_.:-]{1,160}$/.test(value);
const clone = value => JSON.parse(JSON.stringify(value));
let sequence = 0;
const freshId = (prefix = 'item') => `${prefix}-${globalThis.crypto?.randomUUID?.() || `${Date.now().toString(36)}-${(++sequence).toString(36)}-${Math.random().toString(36).slice(2, 9)}`}`;
const validPoint = value => object(value) && finite(value.x) && finite(value.y) && value.x >= 0 && value.x <= 1 && value.y >= 0 && value.y <= 1;
const pointCopy = value => ({ x: value.x, y: value.y });
const stamp = value => finite(value) && value >= 0 ? value : Date.now();
const title = type => type[0].toUpperCase() + type.slice(1);
const MAX_LABEL_COUNTER = 1_000_000_000;

/** Store one canonical turn; old scenes without rotation keep their placement. */
export function normalizeRotation(value) {
  if (!finite(value)) return 0;
  const turn = Math.PI * 2;
  let angle = value % turn;
  if (angle >= Math.PI) angle -= turn;
  if (angle < -Math.PI) angle += turn;
  return angle === 0 ? 0 : angle;
}

function normalizeMessage(value) {
  if (!object(value) || !['user', 'assistant'].includes(value.role) || typeof value.text !== 'string' || !value.text.trim()) return null;
  return {
    id: identifier(value.id) ? value.id : freshId('message'), role: value.role,
    text: value.text.slice(0, SCENE_LIMITS.messageLength), createdAt: stamp(value.createdAt),
    source: value.source === 'voice' || value.input === 'voice' ? 'voice' : 'text',
  };
}

function normalizeImage(value) {
  if (!object(value) || !identifier(value.id)) return null;
  return { id: value.id, prompt: text(value.prompt, SCENE_LIMITS.messageLength), createdAt: stamp(value.createdAt) };
}

function normalizeItem(value, { legacy = false } = {}) {
  if (!object(value) || !validPoint(value.start) || !validPoint(value.end)) return null;
  const type = legacy ? 'line' : value.type;
  if (!SHAPE_TYPES.includes(type)) return null;
  const images = [];
  const imageIds = new Set();
  if (Array.isArray(value.images)) {
    for (const source of value.images.slice(-SCENE_LIMITS.images)) {
      const image = normalizeImage(source);
      if (image && !imageIds.has(image.id)) { images.push(image); imageIds.add(image.id); }
    }
  }
  return {
    id: identifier(value.id) ? value.id : freshId(type), type,
    name: text(value.name, 100, title(type)).trim() || title(type),
    start: pointCopy(value.start), end: pointCopy(value.end),
    rotation: normalizeRotation(value.rotation),
    color: typeof value.color === 'string' && /^#[a-f0-9]{6}$/i.test(value.color) ? value.color : '#253143',
    width: finite(value.width) ? clamp(value.width, .5, 64) : 3,
    visible: value.visible !== false,
    showOutline: value.showOutline === true,
    framePadding: finite(value.framePadding) ? clamp(value.framePadding, 8, 200) : 40,
    frameScale: finite(value.frameScale) && value.frameScale > 0 ? clamp(value.frameScale, FRAME_SCALE_LIMITS.min, FRAME_SCALE_LIMITS.max) : 1,
    draft: text(value.draft, SCENE_LIMITS.messageLength),
    messages: Array.isArray(value.messages) ? value.messages.slice(-SCENE_LIMITS.messages).map(normalizeMessage).filter(Boolean) : [],
    images,
    imageId: imageIds.has(value.imageId) ? value.imageId : null,
    revision: Number.isSafeInteger(value.revision) && value.revision >= 0 ? value.revision : 0,
  };
}

function freezeItem(item) {
  Object.freeze(item.start); Object.freeze(item.end);
  item.messages.forEach(Object.freeze); Object.freeze(item.messages);
  item.images.forEach(Object.freeze); Object.freeze(item.images);
  return Object.freeze(item);
}

function freezeScene(scene) {
  scene.items.forEach(item => { if (!Object.isFrozen(item)) freezeItem(item); });
  Object.freeze(scene.items); Object.freeze(scene.counters);
  return Object.freeze(scene);
}

/** Legacy arrays migrate without changing their endpoints, color, width, or order. */
export function normalizeScene(value) {
  const legacy = Array.isArray(value);
  const source = legacy ? value : Array.isArray(value?.items) ? value.items : [];
  const counters = { line: 0, circle: 0, square: 0 };
  for (const type of SHAPE_TYPES) {
    const supplied = value?.counters?.[type];
    if (Number.isSafeInteger(supplied) && supplied >= 0 && supplied <= MAX_LABEL_COUNTER) counters[type] = supplied;
  }
  const items = [], ids = new Set(), names = new Set();
  for (const candidate of source.slice(-SCENE_LIMITS.items)) {
    const item = normalizeItem(candidate, { legacy });
    if (!item) continue;
    if (ids.has(item.id)) item.id = freshId(item.type);
    ids.add(item.id);
    const match = new RegExp(`^${title(item.type)} (\\d+)$`).exec(item.name);
    const labelNumber = match ? Number(match[1]) : 0;
    if (Number.isSafeInteger(labelNumber) && labelNumber <= MAX_LABEL_COUNTER) counters[item.type] = Math.max(counters[item.type], labelNumber);
    if (legacy || item.name === title(item.type) || names.has(item.name)) {
      do { item.name = `${title(item.type)} ${++counters[item.type]}`; } while (names.has(item.name));
    }
    names.add(item.name); items.push(item);
  }
  return {
    version: SCENE_VERSION, items, counters,
    selectedId: !legacy && ids.has(value?.selectedId) ? value.selectedId : null,
  };
}

export function createItem(type, points = {}, style = {}) {
  return normalizeItem({ ...points, ...style, type, id: style.id || points.id || freshId(type) });
}

function dimensions(width, height) {
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) throw new TypeError('Canvas dimensions must be positive numbers.');
}

function rotatePoint(point, cx, cy, angle) {
  if (!angle) return pointCopy(point);
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const x = point.x - cx, y = point.y - cy;
  return { x: cx + x * cos - y * sin, y: cy + x * sin + y * cos };
}

function localPoint(point, g, width, height) {
  return rotatePoint({ x: point.x * width, y: point.y * height }, g.cx, g.cy, -g.rotation);
}

function rotateContext(ctx, g) {
  if (!g.rotation) return;
  ctx.translate(g.cx, g.cy); ctx.rotate(g.rotation); ctx.translate(-g.cx, -g.cy);
}

/** Pixel-space bounds stay circular/square even on a wide or tall viewport. */
export function geometry(item, width, height) {
  dimensions(width, height);
  const start = { x: item.start.x * width, y: item.start.y * height };
  const end = { x: item.end.x * width, y: item.end.y * height };
  const cx = (start.x + end.x) / 2, cy = (start.y + end.y) / 2;
  let left, top, sizeX, sizeY, radius = 0;
  if (item.type === 'circle') {
    radius = Math.hypot(end.x - start.x, end.y - start.y) / 2;
    sizeX = sizeY = radius * 2; left = cx - radius; top = cy - radius;
  } else if (item.type === 'square') {
    sizeX = sizeY = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y));
    left = cx - sizeX / 2; top = cy - sizeY / 2;
  } else {
    const frameScale = finite(item.frameScale) && item.frameScale > 0 ? clamp(item.frameScale, FRAME_SCALE_LIMITS.min, FRAME_SCALE_LIMITS.max) : 1;
    const padding = (finite(item.framePadding) ? item.framePadding : 40) * frameScale;
    left = Math.min(start.x, end.x) - padding; top = Math.min(start.y, end.y) - padding;
    sizeX = Math.abs(end.x - start.x) + padding * 2;
    sizeY = Math.abs(end.y - start.y) + padding * 2;
  }
  const right = left + sizeX, bottom = top + sizeY;
  const rotation = normalizeRotation(item.rotation);
  const corners = [{ x: left, y: top }, { x: right, y: top }, { x: right, y: bottom }, { x: left, y: bottom }]
    .map(point => rotatePoint(point, cx, cy, rotation));
  const worldLeft = Math.min(...corners.map(point => point.x)), worldTop = Math.min(...corners.map(point => point.y));
  const worldRight = Math.max(...corners.map(point => point.x)), worldBottom = Math.max(...corners.map(point => point.y));
  const worldBounds = { left: worldLeft, top: worldTop, right: worldRight, bottom: worldBottom, width: worldRight - worldLeft, height: worldBottom - worldTop };
  return { type: item.type, start, end, cx, cy, radius, left, top, width: sizeX, height: sizeY, right, bottom, rotation, corners, worldBounds };
}

function traceLocal(ctx, g, mask) {
  if (g.type === 'circle') ctx.arc(g.cx, g.cy, g.radius, 0, Math.PI * 2);
  else if (g.type === 'square' || mask) ctx.rect(g.left, g.top, g.width, g.height);
  else { ctx.moveTo(g.start.x, g.start.y); ctx.lineTo(g.end.x, g.end.y); }
}

/** Add the rotated item to the caller's path without changing its coordinate system. */
export function traceItem(ctx, item, width, height, { mask = false } = {}) {
  const g = geometry(item, width, height);
  if (g.rotation) {
    // Canvas paths retain the transform applied when each segment is created.
    // Restoring here leaves subsequent caller paths and raster draws untouched.
    ctx.save(); rotateContext(ctx, g); traceLocal(ctx, g, mask); ctx.restore();
  } else traceLocal(ctx, g, mask);
  return g;
}

/** The entire visible dashed frame is a grab zone, including empty space around a line. */
export function selectionContains(item, point, width, height, tolerance = 5) {
  if (!item || item.visible === false || !validPoint(point)) return false;
  const g = geometry(item, width, height), p = localPoint(point, g, width, height);
  const padding = finite(tolerance) ? Math.max(0, tolerance) : 5;
  return p.x >= g.left - padding && p.x <= g.right + padding && p.y >= g.top - padding && p.y <= g.bottom + padding;
}

export function hitTest(item, point, width, height, tolerance = 12) {
  if (!item || item.visible === false || !validPoint(point)) return false;
  const g = geometry(item, width, height), { x, y } = localPoint(point, g, width, height);
  const padding = finite(tolerance) ? Math.max(0, tolerance) : 12;
  if (item.type === 'circle') return Math.hypot(x - g.cx, y - g.cy) <= g.radius + padding;
  if (item.type === 'square' || item.imageId) return x >= g.left - padding && x <= g.right + padding && y >= g.top - padding && y <= g.bottom + padding;
  const dx = g.end.x - g.start.x, dy = g.end.y - g.start.y;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? clamp(((x - g.start.x) * dx + (y - g.start.y) * dy) / lengthSquared, 0, 1) : 0;
  return Math.hypot(x - (g.start.x + t * dx), y - (g.start.y + t * dy)) <= Math.max(padding, item.width / 2);
}

/** Move both endpoints together; preserve size while keeping endpoints in the canvas. */
export function translateItem(item, delta) {
  const x = finite(delta?.x) ? clamp(delta.x, -Math.min(item.start.x, item.end.x), 1 - Math.max(item.start.x, item.end.x)) : 0;
  const y = finite(delta?.y) ? clamp(delta.y, -Math.min(item.start.y, item.end.y), 1 - Math.max(item.start.y, item.end.y)) : 0;
  return { ...item, start: { x: item.start.x + x, y: item.start.y + y }, end: { x: item.end.x + x, y: item.end.y + y } };
}

/** Rotate the item and its artwork without changing its size, center, or endpoints. */
export function rotateItem(item, delta) {
  return { ...item, rotation: normalizeRotation(normalizeRotation(item.rotation) + normalizeRotation(delta)) };
}

export function drawItem(ctx, item, width, height, { image = null, selected = false, opacity = 1 } = {}) {
  if (!item || item.visible === false) return;
  const g = geometry(item, width, height);
  ctx.save();
  rotateContext(ctx, g);
  ctx.globalAlpha *= finite(opacity) ? clamp(opacity, 0, 1) : 1;
  const imageWidth = image?.naturalWidth || image?.videoWidth || image?.width;
  const imageHeight = image?.naturalHeight || image?.videoHeight || image?.height;
  const hasImage = image && imageWidth > 0 && imageHeight > 0 && g.width > 0 && g.height > 0;
  if (hasImage) {
    ctx.save(); ctx.beginPath(); traceLocal(ctx, g, true); ctx.clip();
    const scale = Math.max(g.width / imageWidth, g.height / imageHeight);
    const dw = imageWidth * scale, dh = imageHeight * scale;
    ctx.drawImage(image, g.cx - dw / 2, g.cy - dh / 2, dw, dh);
    ctx.restore();
  }
  if (!hasImage || item.showOutline) {
    ctx.beginPath(); traceLocal(ctx, g, false);
    ctx.strokeStyle = item.color; ctx.lineWidth = item.width; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke();
  }
  if (selected) {
    ctx.strokeStyle = '#695cf5'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
    ctx.strokeRect(g.left - 5, g.top - 5, g.width + 10, g.height + 10);
    ctx.setLineDash([]);
  }
  ctx.restore();
  return g;
}

export class SceneStore {
  constructor(initial = [], { onChange } = {}) {
    this._scene = freezeScene(normalizeScene(initial));
    this._history = []; this._redo = []; this._pending = new Map();
    this.onChange = typeof onChange === 'function' ? onChange : null;
  }
  get items() { return this._scene.items; }
  get selectedId() { return this._scene.selectedId; }
  get selected() { return this.items.find(item => item.id === this.selectedId) || null; }
  get canUndo() { return this._history.length > 0; }
  get canRedo() { return this._redo.length > 0; }
  get(id) { return this.items.find(item => item.id === id) || null; }
  toJSON() { return clone(this._scene); }
  _emit(type) { this.onChange?.({ type, store: this }); }
  _replace(items, selectedId = this.selectedId, { recordHistory = true, type = 'change', counters = this._scene.counters } = {}) {
    if (recordHistory) {
      this._history.push(this._scene);
      if (this._history.length > SCENE_LIMITS.history) this._history.shift();
      this._redo = [];
    }
    this._scene = freezeScene({ version: SCENE_VERSION, items, selectedId, counters: { ...counters } });
    this._emit(type);
  }
  select(id) {
    const next = id === null ? null : this.get(id)?.id;
    if (next === undefined || next === this.selectedId) return false;
    this._replace([...this.items], next, { recordHistory: false, type: 'selection' }); return true;
  }
  add(type, points = {}) {
    if (this.items.length >= SCENE_LIMITS.items || !SHAPE_TYPES.includes(type)) return null;
    const counters = { ...this._scene.counters };
    let name = text(points.name, 100).trim();
    if (!name || this.items.some(item => item.name === name)) {
      do { name = `${title(type)} ${++counters[type]}`; } while (this.items.some(item => item.name === name));
    }
    const item = createItem(type, { ...points, name });
    if (!item) return null;
    if (this.get(item.id)) item.id = freshId(type);
    this._replace([...this.items, item], item.id, { type: 'add', counters }); return this.get(item.id);
  }
  /** Append a fully validated batch as one edit; rejected batches change nothing. */
  addBatch(entries, { selectedId } = {}) {
    if (!Array.isArray(entries) || !entries.length || this.items.length + entries.length > SCENE_LIMITS.items) return null;
    const counters = { ...this._scene.counters };
    const ids = new Set(this.items.map(item => item.id));
    const names = new Set(this.items.map(item => item.name));
    const additions = [];
    for (const entry of entries) {
      if (!object(entry) || !SHAPE_TYPES.includes(entry.type)
        || (entry.id !== undefined && !identifier(entry.id))) return null;
      if (entry.name !== undefined && (typeof entry.name !== 'string'
        || !entry.name.trim() || entry.name.length > 100)) return null;
      let name = entry.name?.trim();
      if (name && names.has(name)) return null;
      if (!name) {
        do {
          if (counters[entry.type] >= MAX_LABEL_COUNTER) return null;
          name = `${title(entry.type)} ${++counters[entry.type]}`;
        } while (names.has(name));
      }
      const item = createItem(entry.type, { ...entry, name });
      if (!item || ids.has(item.id)) return null;
      if (entry.imageId != null && item.imageId !== entry.imageId) return null;
      const label = new RegExp(`^${title(entry.type)} (\\d+)$`).exec(name);
      const count = label ? Number(label[1]) : 0;
      if (Number.isSafeInteger(count) && count <= MAX_LABEL_COUNTER) counters[entry.type] = Math.max(counters[entry.type], count);
      ids.add(item.id); names.add(item.name); additions.push(item);
    }
    const nextSelection = selectedId === undefined ? additions.at(-1).id : selectedId;
    if (nextSelection !== null && !ids.has(nextSelection)) return null;
    this._replace([...this.items, ...additions], nextSelection, { type: 'add-batch', counters });
    return additions.map(item => this.get(item.id));
  }
  update(id, patch, { recordHistory = true } = {}) {
    const current = this.get(id);
    if (!current || !object(patch)) return null;
    const item = normalizeItem({ ...current, ...patch, id: current.id, revision: current.revision });
    if (!item) return null;
    const geometryChanged = ['type', 'color', 'width', 'framePadding', 'frameScale', 'rotation'].some(key => item[key] !== current[key])
      || ['start', 'end'].some(key => item[key].x !== current[key].x || item[key].y !== current[key].y);
    if (geometryChanged) { item.revision += 1; this._pending.delete(id); }
    if (JSON.stringify(item) === JSON.stringify(current)) return current;
    this._replace(this.items.map(candidate => candidate.id === id ? item : candidate), this.selectedId, { recordHistory, type: 'update' });
    return this.get(id);
  }
  move(id, delta, options) { const item = this.get(id); return item ? this.update(id, translateItem(item, delta), options) : null; }
  setVisible(id, visible) { return this.update(id, { visible: Boolean(visible) }); }
  remove(id) {
    if (!this.get(id)) return false;
    this._pending.delete(id);
    const items = this.items.filter(item => item.id !== id);
    this._replace(items, this.selectedId === id ? items.at(-1)?.id || null : this.selectedId, { type: 'remove' }); return true;
  }
  reorder(id, index) {
    const from = this.items.findIndex(item => item.id === id);
    if (from < 0 || !Number.isInteger(index)) return false;
    const to = clamp(index, 0, this.items.length - 1);
    if (from === to) return false;
    const items = [...this.items]; const [item] = items.splice(from, 1); items.splice(to, 0, item);
    this._replace(items, this.selectedId, { type: 'reorder' }); return true;
  }
  clear() {
    if (!this.items.length) return false;
    this._pending.clear(); this._replace([], null, { type: 'clear' }); return true;
  }
  _restoreItems(items) {
    // Conversations are attached to surviving items, independent of drawing undo.
    // A deleted item restores the conversation captured in its deletion snapshot.
    const current = new Map(this.items.map(item => [item.id, item]));
    return items.map(item => current.has(item.id)
      ? { ...item, messages: current.get(item.id).messages, draft: current.get(item.id).draft }
      : item);
  }
  undo() {
    if (!this.canUndo) return false;
    this._pending.clear(); this._redo.push(this._scene);
    const previous = this._history.pop();
    const counters = Object.fromEntries(SHAPE_TYPES.map(type => [type, Math.max(this._scene.counters[type], previous.counters[type])]));
    this._scene = freezeScene({ ...previous, items: this._restoreItems(previous.items), counters }); this._emit('undo'); return true;
  }
  redo() {
    if (!this.canRedo) return false;
    this._pending.clear(); this._history.push(this._scene);
    const next = this._redo.pop();
    const counters = Object.fromEntries(SHAPE_TYPES.map(type => [type, Math.max(this._scene.counters[type], next.counters[type])]));
    this._scene = freezeScene({ ...next, items: this._restoreItems(next.items), counters }); this._emit('redo'); return true;
  }
  appendMessage(id, value, { recordHistory = false } = {}) {
    const item = this.get(id), message = normalizeMessage(value);
    if (!item || !message) return null;
    this.update(id, { messages: [...item.messages, message].slice(-SCENE_LIMITS.messages) }, { recordHistory });
    return message;
  }
  beginGeneration(id) {
    const item = this.get(id);
    if (!item) return null;
    const ticket = Object.freeze({ itemId: id, requestId: freshId('request'), revision: item.revision });
    this._pending.set(id, ticket); return ticket;
  }
  generationIsCurrent(ticket) {
    if (!ticket) return false;
    const current = this._pending.get(ticket.itemId), item = this.get(ticket.itemId);
    return Boolean(current && item && current.requestId === ticket.requestId && item.revision === current.revision);
  }
  cancelGeneration(ticketOrId) {
    const id = typeof ticketOrId === 'string' ? ticketOrId : ticketOrId?.itemId;
    if (!id) return false;
    if (typeof ticketOrId !== 'string' && this._pending.get(id)?.requestId !== ticketOrId.requestId) return false;
    return this._pending.delete(id);
  }
  completeGeneration(ticket, value) {
    const image = normalizeImage(value);
    if (!image || !this.generationIsCurrent(ticket)) return false;
    const item = this.get(ticket.itemId);
    this._pending.delete(item.id);
    const images = [...item.images.filter(entry => entry.id !== image.id), image].slice(-SCENE_LIMITS.images);
    this.update(item.id, { images, imageId: image.id }); return true;
  }
  restoreImage(id, imageId) {
    const item = this.get(id);
    if (!item || (imageId !== null && !item.images.some(image => image.id === imageId))) return false;
    this._pending.delete(id); this.update(id, { imageId }); return true;
  }
  /** Include undo/redo image references when deciding which cached bytes may be removed. */
  referencedImageIds() {
    return [...new Set([this._scene, ...this._history, ...this._redo].flatMap(scene => scene.items.flatMap(item => item.images.map(image => image.id))))];
  }
}
