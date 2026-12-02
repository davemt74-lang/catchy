import { SceneStore, geometry, hitTest, drawItem, translateItem, FRAME_SCALE_LIMITS, SCENE_LIMITS } from './scene-model.js?v=1.19.0';
import { ImageStore, imageBlob, loadScene, saveScene } from './scene-storage.js?v=1.19.0';
import { WorkspaceUI } from './workspace-ui.js?v=1.19.0';
import { ItemAIClient, ItemVoiceInput } from './item-ai.js?v=1.19.0';
import { createDemoArtwork, createDemoItems, findDemoSet } from './demo-scene.js?v=1.19.0';

const clone = value => JSON.parse(JSON.stringify(value));
const requestId = () => globalThis.crypto?.randomUUID?.() || `request-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const validTools = new Set(['line', 'circle', 'square', 'select']);
const transformPreview = (item, draft) => {
  if (!item || !draft || !['start', 'end'].every(key => ['x', 'y'].every(axis =>
    Number.isFinite(draft[key]?.[axis]) && draft[key][axis] >= 0 && draft[key][axis] <= 1))) return null;
  if (!Number.isFinite(draft.rotation ?? 0)) return null;
  const frameScale = draft.frameScale ?? item.frameScale ?? 1;
  if (!Number.isFinite(frameScale) || frameScale < FRAME_SCALE_LIMITS.min || frameScale > FRAME_SCALE_LIMITS.max) return null;
  // Conversation and image metadata remain attached to the stored item. Only
  // geometry changes per frame, keeping long conversations out of this loop.
  return { ...item, start: { ...draft.start }, end: { ...draft.end }, rotation: draft.rotation || 0, frameScale };
};

/** Coordinates scene data, item conversations and asynchronous image results. */
export class WorkspaceController {
  constructor({ onChange = () => {}, onPanelChange = () => {}, onInteractionChange = () => {}, getInputMode = () => 'mouse', notify = () => {} } = {}) {
    this.onChange = onChange;
    this.onInteractionChange = onInteractionChange;
    this.getInputMode = getInputMode;
    this.notify = notify;
    this.tool = 'line';
    this.editingId = null;
    this.moving = null;
    this.transforming = null;
    this.images = new Map();
    this.imageLoads = new Map();
    this.imageFailures = new Set();
    this.jobs = new Map();
    this.voiceSources = new Set();
    this.voiceItem = null;
    this.disposed = false;
    this.demoJob = null;
    this.storageWorks = true;
    this.imageStore = new ImageStore();
    const loaded = loadScene();
    this.storageWorks = !loaded.error;
    this.store = new SceneStore(loaded.scene, { onChange: event => this.changed(event) });
    this.ui = new WorkspaceUI({
      onAction: action => { this.act(action).catch(error => this.notify(error?.message || 'That action could not finish.')); },
      onPanelChange: state => {
        if ((!state.open || state.panel !== 'item-chat') && this.voiceItem) this.voice?.cancel();
        onPanelChange(state);
      },
    });
    this.client = new ItemAIClient();
    try { this.client.configure(this.ui.getConfig?.() || {}); }
    catch (error) { this.ui.setConnection({ status: 'error', message: error.message }); }
    this.voice = new ItemVoiceInput({
      client: this.client,
      onState: event => {
        this.voiceItem = event.active ? event.itemId : null;
        this.ui.setVoice(event.itemId, event.active, event.message || '');
      },
      onTranscript: ({ itemId, text }) => {
        const item = this.item(itemId);
        if (!item || !text?.trim() || this.disposed) return;
        const draft = [item.draft?.trim(), text.trim()].filter(Boolean).join('\n').slice(0, 4000);
        this.voiceSources.add(itemId);
        this.store.update(itemId, { draft }, { recordHistory: false });
        this.ui.setDraft(itemId, draft);
        this.ui.setItemStatus(itemId, { busy: false, message: 'Voice added. Edit the words, send a message, or generate the image.' });
        this.notify(`Voice added to ${item.name}.`);
      },
      onError: (error, context) => {
        this.voiceItem = null;
        this.ui.setItemStatus(context?.itemId, { busy: false, error: error?.message || 'The microphone could not start. You can type instead.' });
      },
    });
    this.renderUI();
    this.loadImages();
    if (loaded.migrated) this.persist();
  }

  item(id) { return this.store.items.find(item => item.id === id) || null; }
  get isOpen() { return this.ui.isOpen(); }
  get canDraw() { return this.tool !== 'select' || !!this.editingId; }

  changed() {
    if (this.transforming && !this.transformIsCurrent()) this.cancelTransform();
    if (this.editingId && !this.item(this.editingId)) this.editingId = null;
    for (const [id, job] of this.jobs) {
      if (!this.item(id)) { job.controller.abort(); this.jobs.delete(id); }
    }
    if (this.voiceItem && !this.item(this.voiceItem)) this.voice?.cancel();
    this.persist();
    this.renderUI();
    this.loadImages();
    this.onChange(this);
  }

  persist() {
    const result = saveScene(this.store.toJSON());
    this.storageWorks = result.ok && this.imageStore.persistent !== false;
    return result;
  }

  renderUI() {
    this.ui?.render({ items: this.store.items, selectedId: this.store.selectedId, tool: this.tool, editingId: this.editingId });
    this.positionSelection();
  }

  positionSelection() {
    const item = this.transforming?.draft || this.moving?.draft || this.store.selected;
    if (!item) return;
    const bounds = geometry(item, innerWidth, innerHeight);
    this.ui?.positionSelection({ x: bounds.worldBounds?.left ?? bounds.left, y: bounds.worldBounds?.top ?? bounds.top });
  }

  interactionChanged() {
    this.moving = null;
    this.cancelTransform();
    this.onInteractionChange(this);
    this.renderUI();
    this.onChange(this);
  }

  enterHandMode() {
    // Mouse bounds editing and a selected hand transform have different input
    // owners. Re-arm the selected-layer gesture when switching to hand input.
    this.editingId = null;
    this.interactionChanged();
  }

  /** Add four local samples, preserving all existing layers and one-step Undo. */
  addDemoContent({ width = globalThis.innerWidth, height = globalThis.innerHeight } = {}) {
    if (this.disposed) return Promise.resolve({ ok: false, reused: false, added: 0, selectedId: null, persistent: false, error: 'The workspace is not active.' });
    if (this.demoJob) return this.demoJob.promise;
    const job = {};
    this.demoJob = job;
    job.promise = this._addDemoContent(width, height, job).finally(() => {
      if (this.demoJob === job) this.demoJob = null;
    });
    return job.promise;
  }

  async _addDemoContent(width, height, job) {
    let imageId = null;
    let storageAttempted = false;
    const current = () => !this.disposed && this.demoJob === job;
    const cancelled = () => ({ ok: false, reused: false, added: 0, selectedId: null, persistent: false, error: 'Adding demo layers was cancelled.' });
    try {
      const existing = findDemoSet(this.store.items);
      if (existing) {
        await this.loadImage(existing.imageId);
        if (!current()) return cancelled();
        // A set removed or changed during decoding is checked again before use.
        const intact = findDemoSet(this.store.items);
        if (intact?.selectedId === existing.selectedId && this.images.has(intact.imageId)) {
          this.tool = 'select'; this.editingId = null;
          this.store.select(intact.selectedId);
          this.ui.closePanels(); this.interactionChanged();
          return { ok: true, reused: true, added: 0, selectedId: intact.selectedId,
            persistent: this.storageWorks && this.imageStore.persistent !== false };
        }
      }
      if (this.store.items.length + 4 > SCENE_LIMITS.items) throw new Error('Demo layers need four available layer slots. Remove some layers before adding the samples.');
      const setId = requestId();
      imageId = `demo-image-${requestId()}`;
      const createdAt = Date.now();
      // Validate dimensions before drawing pixels or storing image bytes.
      createDemoItems({ width, height, imageId, setId, existingItems: this.store.items, createdAt });
      const blob = await imageBlob(createDemoArtwork());
      const decoded = await decodeImage(blob);
      if (!current()) return cancelled();
      storageAttempted = true;
      const saved = await this.imageStore.put(imageId, blob);
      if (!current()) return cancelled();

      // Resolve names against the latest scene; user edits made during async
      // image preparation stay intact. Attach image metadata in the same batch.
      const entries = createDemoItems({ width, height, imageId, setId, existingItems: this.store.items, createdAt });
      this.images.set(imageId, decoded);
      const added = this.store.addBatch(entries);
      if (!added) throw new Error('The canvas changed before the samples were ready. Make room for four layers and try again.');
      this.tool = 'select'; this.editingId = null;
      this.ui.closePanels(); this.interactionChanged();
      this.storageWorks = this.storageWorks && saved.persistent !== false;
      this.notify(this.storageWorks
        ? 'Four demo layers added. Resize or rotate the selected image.'
        : 'Demo layers are ready for this session. Download your canvas to keep a copy.');
      this.onChange(this);
      return { ok: true, reused: false, added: added.length, selectedId: this.store.selectedId, persistent: this.storageWorks };
    } catch (error) {
      if (!current()) return cancelled();
      const message = error?.message || 'The demo layers could not be added.';
      this.notify(message);
      return { ok: false, reused: false, added: 0, selectedId: null, persistent: false, error: message };
    } finally {
      // Keep bytes referenced by the scene or Undo/Redo. Cancelled/failed work
      // owns no layer and must not leave a decoded image or stored blob behind.
      if (imageId && !this.store.referencedImageIds().includes(imageId)) {
        this.images.delete(imageId);
        if (storageAttempted) {
          try { await this.imageStore.delete(imageId); } catch { /* The scene remains unchanged even if storage cleanup fails. */ }
        }
      }
    }
  }

  async act(action) {
    if (this.disposed || !action) return;
    if (action.type === 'cancel-transform') { this.interactionChanged(); return; }
    const item = this.item(action.id || this.store.selectedId);
    if (action.type === 'tool' && validTools.has(action.tool)) {
      this.tool = action.tool;
      this.editingId = null;
      if (action.tool !== 'select') this.store.select(null);
      this.ui.closePanels();
      this.interactionChanged();
      return;
    }
    if (action.type === 'select' && item) {
      if (this.voiceItem && this.voiceItem !== item.id) this.voice.cancel();
      this.editingId = null;
      this.store.select(item.id);
      this.interactionChanged();
      return;
    }
    if (action.type === 'edit' && item) {
      this.store.select(item.id);
      const handsActive = ['camera', 'demo'].includes(this.getInputMode?.());
      this.editingId = handsActive ? null : this.editingId === item.id ? null : item.id;
      this.tool = 'select';
      this.ui.closePanels();
      this.interactionChanged();
      this.notify(handsActive
        ? `Resize ${item.name}: pinch both hands inside its frame. Open left to rotate; open right to drop.`
        : this.editingId ? `Resize ${item.name}: drag new bounds with a mouse or touch.` : 'Resize finished.');
      return;
    }
    if (action.type === 'visibility' && item) {
      this.onInteractionChange(this);
      this.store.setVisible(item.id, !item.visible);
      return;
    }
    if (action.type === 'move-layer' && item) {
      this.onInteractionChange(this);
      this.store.reorder(item.id, this.store.items.findIndex(entry => entry.id === item.id) + Number(action.value || 0));
      return;
    }
    if (action.type === 'delete' && item) {
      this.cancelJob(item.id);
      this.onInteractionChange(this);
      this.store.remove(item.id);
      return;
    }
    if (action.type === 'draft' && item) {
      this.store.update(item.id, { draft: String(action.value ?? '').slice(0, 4000) }, { recordHistory: false });
      return;
    }
    if (action.type === 'send' && item) return this.send(item.id);
    if (action.type === 'generate' && item) return this.generate(item.id);
    if (action.type === 'mic' && item) {
      this.ui.openChat(item.id, { focus: false });
      if (this.voiceItem === item.id) return this.voice.stop();
      if (this.voiceItem) this.voice.cancel();
      this.configureClient();
      return this.voice.start({ itemId: item.id, requestId: requestId() });
    }
    if (action.type === 'undo-image' && item) {
      this.cancelJob(item.id);
      const index = item.images.findIndex(image => image.id === item.imageId);
      this.store.restoreImage(item.id, index > 0 ? item.images[index - 1].id : null);
      return;
    }
    if (action.type === 'cancel' && item) { this.cancelJob(item.id); return; }
    if (action.type === 'config') { this.configureClient(action.config); return; }
    if (action.type === 'check-connection') return this.checkConnection(action.config);
  }

  configureClient(config) { this.client.configure(config || this.ui.getConfig?.() || {}); }

  async checkConnection(config) {
    this.ui.setConnection({ status: 'checking', message: 'Checking the AI connection…' });
    try {
      this.configureClient(config);
      const status = await this.client.status();
      const ready = status.configured !== false && status.ready !== false;
      this.ui.setConnection({ status: ready ? 'ready' : 'unconfigured', message: status.message || (ready ? 'Connected. Chat, voice transcription and image generation are ready.' : 'Set up the AI gateway on your hosting account to generate images.') });
    } catch (error) {
      this.ui.setConnection({ status: 'error', message: error.message || 'The AI gateway could not be reached.' });
    }
  }

  currentPrompt(item) {
    return item.draft?.trim() || [...item.messages].reverse().find(message => message.role === 'user')?.text || '';
  }

  submitDraft(item) {
    const prompt = item.draft?.trim();
    if (prompt) {
      this.store.appendMessage(item.id, { role: 'user', text: prompt, source: this.voiceSources.has(item.id) ? 'voice' : 'text', input: this.voiceSources.has(item.id) ? 'voice' : 'text' });
      this.store.update(item.id, { draft: '' }, { recordHistory: false });
      this.ui.setDraft(item.id, '');
      this.voiceSources.delete(item.id);
    }
    return prompt;
  }

  async send(id) {
    if (this.jobs.has(id)) return;
    let item = this.item(id);
    if (!item?.draft?.trim()) return;
    const prompt = this.submitDraft(item);
    item = clone(this.item(id));
    const controller = new AbortController();
    const req = requestId();
    const job = { controller, requestId: req, kind: 'chat' };
    this.jobs.set(id, job);
    this.ui.setItemStatus(id, { busy: true, message: 'Discussing this item…', error: '' });
    try {
      this.configureClient();
      const result = await this.client.chat({ itemId: id, requestId: req, prompt, messages: item.messages, shape: this.shapePayload(item) }, { signal: controller.signal });
      if (this.disposed || this.jobs.get(id) !== job || !this.item(id)) return;
      this.store.appendMessage(id, { role: 'assistant', text: result.text, source: 'text' });
      this.ui.setItemStatus(id, { busy: false, message: 'Reply saved to this item. Generate when the description is ready.', error: '' });
    } catch (error) {
      if (this.jobs.get(id) === job && this.item(id)) this.ui.setItemStatus(id, { busy: false, error: error.name === 'AbortError' ? 'Request cancelled. Your message is saved.' : `${error.message} Your message is saved with this item.` });
    } finally {
      if (this.jobs.get(id) === job) this.jobs.delete(id);
    }
  }

  shapePayload(item) {
    const bounds = geometry(item, innerWidth, innerHeight);
    return { type: item.type, label: item.name, width: Math.round(bounds.width), height: Math.round(bounds.height) };
  }

  reference(item) {
    const w = innerWidth, h = innerHeight;
    const bounds = geometry(item, w, h);
    const padding = item.type === 'line' ? 56 : 20;
    const spanX = Math.max(80, bounds.width) + padding * 2;
    const spanY = Math.max(80, bounds.height) + padding * 2;
    const output = document.createElement('canvas');
    output.width = 1024; output.height = 1024;
    const context = output.getContext('2d');
    context.fillStyle = '#ffffff'; context.fillRect(0, 0, 1024, 1024);
    const scale = Math.min(960 / spanX, 960 / spanY);
    context.translate(512, 512);
    context.scale(scale, scale);
    context.translate(-bounds.cx, -bounds.cy);
    // Generate in the layer's local frame. Its current rotation is applied when
    // the resulting artwork is drawn, so orientation is never baked in twice.
    drawItem(context, { ...item, rotation: 0, visible: true, imageId: null }, w, h);
    return output.toDataURL('image/png');
  }

  async generate(id) {
    if (this.jobs.has(id)) return;
    let item = this.item(id);
    if (!item) return;
    const prompt = this.currentPrompt(item);
    if (!prompt) { this.ui.setItemStatus(id, { busy: false, error: 'Describe this item by typing or using its microphone first.' }); return; }
    this.submitDraft(item);
    item = clone(this.item(id));
    const ticket = this.store.beginGeneration(id);
    if (!ticket) return;
    const controller = new AbortController();
    const job = { controller, ticket, kind: 'image' };
    this.jobs.set(id, job);
    this.ui.setItemStatus(id, { busy: true, message: item.imageId ? 'Updating this item’s image…' : 'Generating this item’s image…', error: '' });
    try {
      this.configureClient();
      const currentBlob = item.imageId ? await this.imageStore.get(item.imageId) : null;
      const currentImage = currentBlob ? await blobToDataURL(currentBlob) : undefined;
      const result = await this.client.generate({ itemId: id, requestId: ticket.requestId, prompt, messages: item.messages, shape: this.shapePayload(item), referenceImage: this.reference(item), currentImage }, { signal: controller.signal });
      if (this.disposed || this.jobs.get(id) !== job || !this.item(id)) return;
      const blob = await imageBlob(result.image.dataUrl);
      const decoded = await decodeImage(blob);
      if (this.disposed || this.jobs.get(id) !== job || !this.store.generationIsCurrent(ticket)) return;
      const imageId = `image-${requestId()}`;
      const saved = await this.imageStore.put(imageId, blob);
      this.images.set(imageId, decoded);
      const applied = this.store.completeGeneration(ticket, { id: imageId, prompt: result.prompt || prompt, createdAt: Date.now() });
      if (!applied) {
        this.images.delete(imageId);
        await this.imageStore.delete(imageId);
        if (this.jobs.get(id) === job && this.item(id)) this.ui.setItemStatus(id, { busy: false, message: 'The item changed while the image was being made. Generate again for the current shape.' });
        return;
      }
      this.storageWorks = this.storageWorks && saved.persistent;
      this.ui.setItemStatus(id, { busy: false, error: '', message: this.storageWorks ? 'Image saved to this item. You can refine it or return to the previous image.' : 'Image ready for this session. Download your canvas to keep a copy.' });
      this.notify(`Image ready in ${this.item(id)?.name || item.name}.`);
      this.onChange(this);
    } catch (error) {
      this.store.cancelGeneration(ticket);
      if (this.jobs.get(id) === job && this.item(id)) this.ui.setItemStatus(id, { busy: false, error: error.name === 'AbortError' ? 'Generation cancelled. Your earlier image and instructions are kept.' : error.message || 'The image could not be generated. Your previous image is kept.' });
    } finally {
      if (this.jobs.get(id) === job) this.jobs.delete(id);
    }
  }

  cancelJob(id) {
    const job = this.jobs.get(id);
    if (job) {
      job.controller.abort();
      if (job.ticket) this.store.cancelGeneration(job.ticket);
      this.jobs.delete(id);
      this.ui.setItemStatus(id, { busy: false, message: 'Request cancelled. Existing work is kept.' });
    }
  }

  async loadImage(id) {
    if (!id || this.images.has(id) || this.imageFailures.has(id)) return;
    if (this.imageLoads.has(id)) return this.imageLoads.get(id);
    const loading = (async () => {
      try {
        const blob = await this.imageStore.get(id);
        if (!blob) throw new Error('The saved image is unavailable in this browser. Its shape and instructions are kept.');
        const image = await decodeImage(blob);
        if (this.disposed) return;
        this.images.set(id, image);
        this.onChange(this);
      } catch (error) {
        this.imageFailures.add(id);
        for (const item of this.store.items) if (item.imageId === id && !this.jobs.has(item.id)) this.ui.setItemStatus(item.id, { error: error?.message || 'The saved image could not be read. The original shape is still available.' });
      } finally { this.imageLoads.delete(id); }
    })();
    this.imageLoads.set(id, loading);
    return loading;
  }

  async prepareExport() {
    const items = this.store.items.filter(item => item.visible && item.imageId);
    await Promise.all(items.map(item => this.loadImage(item.imageId)));
    if (items.some(item => !this.images.has(item.imageId))) throw new Error('A saved image could not be loaded. Open its item conversation to restore or regenerate it before exporting.');
  }

  loadImages() {
    for (const item of this.store.items) if (item.imageId) this.loadImage(item.imageId);
  }

  draftStyle({ color, width }) {
    const item = this.item(this.editingId);
    return item ? { type: item.type, color: item.color, width: item.width, rotation: item.rotation || 0,
      framePadding: item.framePadding, frameScale: item.frameScale, editingId: item.id }
      : { type: this.tool === 'select' ? 'line' : this.tool, color, width, editingId: null };
  }

  commit(draft) {
    if (Math.hypot((draft.end.x - draft.start.x) * innerWidth, (draft.end.y - draft.start.y) * innerHeight) < 4) {
      this.notify('Move farther apart to give the shape some size.'); return false;
    }
    const item = this.item(draft.editingId);
    if (draft.editingId && !item) return false;
    if (item) {
      this.cancelJob(item.id);
      this.store.update(item.id, { start: draft.start, end: draft.end });
      this.editingId = null;
      this.interactionChanged();
      return true;
    }
    if (this.store.items.length >= 2000) { this.notify('This canvas has 2,000 items. Download it before starting a new canvas.'); return false; }
    return !!this.store.add(draft.type || this.tool, draft);
  }

  hit(point) {
    return [...this.store.items].reverse().find(item => item.visible && hitTest(item, point, innerWidth, innerHeight)) || null;
  }

  /** Pick up an empty selection without moving geometry or replacing a selection. */
  selectOnHover(point) {
    if (this.disposed || this.tool !== 'select' || this.store.selectedId != null
      || this.editingId || this.moving || this.transforming) return false;
    const item = this.hit(point);
    return item ? this.store.select(item.id) : false;
  }

  beginMove(point) {
    const item = this.hit(point);
    this.store.select(item?.id || null);
    this.moving = item ? { id: item.id, origin: point, initial: clone(item), draft: clone(item) } : null;
    return !!item;
  }

  move(point) {
    if (!this.moving) return;
    this.moving.draft = translateItem(this.moving.initial, { x: point.x - this.moving.origin.x, y: point.y - this.moving.origin.y });
    this.onChange(this);
  }

  endMove(point) {
    if (!this.moving) return;
    this.move(point);
    const { id, draft } = this.moving;
    this.moving = null;
    this.cancelJob(id);
    this.store.update(id, { start: draft.start, end: draft.end });
  }

  cancelMove() { this.moving = null; this.onChange(this); }

  /** A complete hand grab is one pending draft and one undoable store update. */
  beginTransform({ itemId, draft, mode = 'resize' }) {
    const item = this.item(itemId);
    if (this.disposed || !item?.visible || item.id !== this.store.selectedId || this.editingId) return false;
    const preview = transformPreview(item, draft || item);
    if (!preview) return false;
    this.cancelJob(item.id);
    this.moving = null;
    this.transforming = { id: item.id, revision: item.revision, draft: preview, mode };
    this.ui?.setTransformState?.({ active: true, mode });
    this.onChange(this);
    return true;
  }

  transformIsCurrent() {
    const pending = this.transforming, item = pending && this.item(pending.id);
    return !!(item?.visible && item.id === this.store.selectedId && item.revision === pending.revision && !this.editingId && !this.disposed);
  }

  updateTransform({ itemId, draft, mode = 'resize' }) {
    if (!this.transformIsCurrent() || this.transforming.id !== itemId || !draft) return false;
    const preview = transformPreview(this.item(itemId), draft);
    if (!preview) return false;
    this.transforming.draft = preview;
    this.transforming.mode = mode;
    this.ui?.setTransformState?.({ active: true, mode });
    this.onChange(this);
    return true;
  }

  endTransform(event) {
    if (!this.updateTransform(event)) { this.cancelTransform(); return false; }
    const { id, draft } = this.transforming;
    this.transforming = null;
    this.ui?.setTransformState?.({ active: false });
    this.store.update(id, { start: draft.start, end: draft.end, rotation: draft.rotation || 0, frameScale: draft.frameScale });
    this.onChange(this);
    return true;
  }

  cancelTransform() {
    if (!this.transforming) return false;
    this.transforming = null;
    this.ui?.setTransformState?.({ active: false });
    this.onChange(this);
    return true;
  }

  draw(context, w, h, { selection = true } = {}) {
    for (const item of this.store.items) {
      const current = this.transforming?.id === item.id ? this.transforming.draft
        : this.moving?.id === item.id ? this.moving.draft : item;
      drawItem(context, current, w, h, { image: this.images.get(current.imageId), selected: selection && current.id === this.store.selectedId });
    }
    if (selection) this.positionSelection();
  }

  drawDraft(context, draft, w, h, alpha = 1) {
    context.save(); context.globalAlpha = alpha;
    drawItem(context, { ...draft, visible: true }, w, h);
    context.restore();
  }

  undo() { this.demoJob = null; if (this.cancelTransform()) { this.interactionChanged(); return; } for (const id of this.jobs.keys()) this.cancelJob(id); this.editingId = null; this.store.undo(); this.interactionChanged(); }
  redo() { this.demoJob = null; if (this.cancelTransform()) { this.interactionChanged(); return; } for (const id of this.jobs.keys()) this.cancelJob(id); this.editingId = null; this.store.redo(); this.interactionChanged(); }
  clear() { this.demoJob = null; for (const id of this.jobs.keys()) this.cancelJob(id); this.voice.cancel(); this.editingId = null; this.store.clear(); this.interactionChanged(); }
  openLayers() { this.ui.openLayers({ focus: false }); }
  closePanels() { this.ui.closePanels(); }
  pauseVoice() { this.voice.cancel(); }
  dispose() { this.disposed = true; this.demoJob = null; this.cancelTransform(); this.cancelMove(); this.voice.cancel(); for (const id of this.jobs.keys()) this.cancelJob(id); }
  resume() {
    if (!this.disposed) return false;
    this.disposed = false;
    this.renderUI(); this.loadImages(); this.onChange(this);
    return true;
  }
}

function blobToDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob);
  });
}

async function decodeImage(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('The returned image could not be opened. Your previous image is kept.'));
      image.src = url;
    });
    return image;
  } finally { URL.revokeObjectURL(url); }
}
