/** DOM-only controls for the standalone scene editor. Geometry, AI and storage live elsewhere. */
const $ = id => document.getElementById(id);
const TYPES = new Set(['line', 'circle', 'square', 'select']);
const PANELS = ['layers', 'item-chat', 'ai-connection'];
const text = value => typeof value === 'string' ? value : '';
const title = value => { const v = text(value); return v ? v[0].toUpperCase() + v.slice(1) : 'Item'; };
const safeId = value => Array.from(String(value)).map(c => /[A-Za-z0-9_-]/.test(c) ? c : `_${c.codePointAt(0).toString(16)}_`).join('');
const itemName = item => text(item?.name || item?.label) || `${title(item?.type)} layer`;
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `#i-${name}`);
  svg.append(use);
  return svg;
}
function button(id, label, className, iconName) {
  const element = document.createElement('button');
  element.type = 'button'; element.id = id; element.className = className;
  element.dataset.handTarget = ''; element.setAttribute('aria-label', label); element.title = label;
  if (iconName) element.append(icon(iconName));
  return element;
}

export class WorkspaceUI {
  constructor({ onAction = () => {}, onPanelChange = () => {} } = {}) {
    this.onAction = onAction;
    this.onPanelChange = onPanelChange;
    this.state = { items: [], selectedId: null, tool: 'line', editingId: null };
    this.statuses = new Map(); this.drafts = new Map(); this.voice = { id: null, active: false, message: '' };
    this.panel = null; this.chatId = null; this.lastPanel = null; this.opener = null;
    this.layerLimit = 40; this.layerKey = ''; this.messageKey = ''; this.chatRenderId = null;
    this.connection = { status: 'unknown', message: 'Connect AI to enable replies and image generation.' };
    this.abort = new AbortController();
    this._loadConfig();
    this._bind();
    this.render(this.state);
  }

  _listen(target, type, handler, options = {}) {
    target?.addEventListener(type, handler, { ...options, signal: this.abort.signal });
  }
  _emit(type, details = {}) { this.onAction({ type, ...details }); }
  _item(id = this.state.selectedId) { return this.state.items.find(item => item.id === id) || null; }
  _loadConfig() {
    try { const saved = localStorage.getItem('pinch-canvas-ai-endpoint'); if (saved && saved.length <= 2048) $('ai-endpoint').value = saved; } catch { /* Connection can still be used for this session. */ }
    try { const saved = sessionStorage.getItem('pinch-canvas-ai-access'); if (saved && saved.length <= 512) $('ai-access-token').value = saved; } catch { /* Secret remains only in the active field. */ }
  }
  getConfig() { return { endpoint: $('ai-endpoint').value.trim() || './api/assistant.php', token: $('ai-access-token').value.trim() }; }
  _saveConfig() {
    const config = this.getConfig();
    try { localStorage.setItem('pinch-canvas-ai-endpoint', config.endpoint); } catch { /* Nonessential preference. */ }
    try { if (config.token) sessionStorage.setItem('pinch-canvas-ai-access', config.token); else sessionStorage.removeItem('pinch-canvas-ai-access'); } catch { /* Use current field without claiming persistence. */ }
    return config;
  }

  _bind() {
    for (const element of document.querySelectorAll('[data-shape-tool]')) this._listen(element, 'click', () => {
      const tool = element.dataset.shapeTool;
      if (!TYPES.has(tool)) return;
      this.closePanels({ restoreFocus: false }); this._emit('tool', { tool });
    });
    this._listen($('layers-button'), 'click', event => {
      if (this.panel === 'layers') this.closePanels();
      else this._showPanel('layers', event.currentTarget);
    });
    for (const name of PANELS) this._listen($(`${name}-close`), 'click', () => this.closePanels());
    this._listen($('layers-more'), 'click', () => { this.layerLimit += 40; this.layerKey = ''; this._renderLayers(); this.onPanelChange({ open: true, panel: this.panel, reason: 'targets' }); });
    this._listen($('item-edit'), 'click', () => { const item = this._item(); if (item) this._emit('edit', { id: item.id }); });
    this._listen($('item-chat'), 'click', event => { if (this.state.selectedId) this.openChat(this.state.selectedId, { opener: event.currentTarget }); });
    this._listen($('item-mic'), 'click', event => { if (this.state.selectedId) this._startVoice(this.state.selectedId, event.currentTarget); });
    this._listen($('item-chat-mic'), 'click', () => { if (this.chatId) this._emit('mic', { id: this.chatId }); });
    this._listen($('item-chat-form'), 'submit', event => {
      event.preventDefault();
      if (!this.chatId || this.statuses.get(this.chatId)?.busy) return;
      const prompt = this.getPrompt(this.chatId).trim();
      if (prompt) this._emit('send', { id: this.chatId, prompt });
    });
    this._listen($('item-generate'), 'click', () => {
      if (!this.chatId || this.statuses.get(this.chatId)?.busy) return;
      const item = this._item(this.chatId);
      const prompt = this.getPrompt(this.chatId).trim() || [...(item?.messages || [])].reverse().find(message => message.role === 'user')?.text || '';
      if (prompt.trim()) this._emit('generate', { id: this.chatId, prompt: prompt.trim() });
    });
    this._listen($('item-undo-image'), 'click', () => { if (this.chatId) this._emit('undo-image', { id: this.chatId }); });
    this._listen($('item-cancel-request'), 'click', () => { if (this.chatId) this._emit('cancel', { id: this.chatId }); });
    this._listen($('item-prompt'), 'input', event => {
      if (!this.chatId) return;
      const value = event.target.value.slice(0, 4000);
      this.drafts.set(this.chatId, value); this._emit('draft', { id: this.chatId, value }); this._updateChatActions();
    });
    this._listen($('item-prompt'), 'keydown', event => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) { event.preventDefault(); $('item-chat-form').requestSubmit(); }
    });
    for (const id of ['layers-ai-settings', 'item-chat-ai-settings']) this._listen($(id), 'click', event => this.openConnection(event.currentTarget));
    this._listen($('ai-connection-form'), 'submit', event => {
      event.preventDefault();
      const config = this._saveConfig();
      this.setConnection({ status: 'checking', message: 'Checking your AI connection…' });
      this._emit('check-connection', { config });
    });
    this._listen($('ai-connection-back'), 'click', () => {
      if (this.lastPanel === 'item-chat' && this._item(this.chatId)) this._showPanel('item-chat');
      else if (this.lastPanel === 'layers') this._showPanel('layers');
      else this.closePanels();
    });
    for (const id of ['layers-scroll', 'item-chat-scroll']) this._listen($(id), 'scroll', () => {
      if (this.panel) this.onPanelChange({ open: true, panel: this.panel, reason: 'scroll' });
    }, { passive: true });
    this._listen(document, 'keydown', event => {
      if (!this.panel || event.key !== 'Escape') return;
      event.preventDefault(); event.stopImmediatePropagation();
      if (this.transformActive) this._emit('cancel-transform');
      else this.closePanels();
    }, { capture: true });
  }

  _showPanel(name, opener = null, focus = true) {
    if (!PANELS.includes(name)) return;
    const wasOpen = this.panel;
    if (!wasOpen && opener instanceof HTMLElement) this.opener = opener;
    else if (!wasOpen && document.activeElement instanceof HTMLElement) this.opener = document.activeElement;
    this.panel = name;
    for (const candidate of PANELS) $(`${candidate}-panel`).hidden = candidate !== name;
    $('layers-button').setAttribute('aria-expanded', String(name === 'layers'));
    document.body.classList.add('workspace-panel-open');
    if (wasOpen !== name) this.onPanelChange({ open: true, panel: name, reason: 'open' });
    if (focus) requestAnimationFrame(() => { if (this.panel === name) $(`${name}-close`).focus({ preventScroll: true }); });
  }
  openLayers({ focus = false, opener = null } = {}) { this._showPanel('layers', opener, focus); }
  openChat(id, { focus = true, opener = null } = {}) {
    if (!this._item(id)) return;
    this.chatId = id;
    this._emit('select', { id });
    this._renderChat();
    this._showPanel('item-chat', opener, false);
    if (focus) requestAnimationFrame(() => { if (this.panel === 'item-chat' && this.chatId === id) $('item-prompt').focus({ preventScroll: true }); });
  }
  _startVoice(id, opener) {
    this.openChat(id, { focus: false, opener });
    this._emit('mic', { id });
  }
  openConnection(opener = null) {
    if (this.panel !== 'ai-connection') this.lastPanel = this.panel;
    $('ai-connection-back').textContent = this.lastPanel === 'item-chat' ? 'Back to item' : this.lastPanel === 'layers' ? 'Back to layers' : 'Back to canvas';
    this._showPanel('ai-connection', opener);
  }
  closePanels({ restoreFocus = true } = {}) {
    const oldPanel = this.panel;
    this.panel = null;
    for (const name of PANELS) $(`${name}-panel`).hidden = true;
    $('layers-button').setAttribute('aria-expanded', 'false');
    document.body.classList.remove('workspace-panel-open');
    if (oldPanel) this.onPanelChange({ open: false, panel: oldPanel, reason: 'close' });
    if (oldPanel && restoreFocus) {
      const target = this.opener?.isConnected && !this.opener.closest('[hidden],[inert]') ? this.opener : $('layers-button');
      target.focus({ preventScroll: true });
    }
    this.opener = null;
  }
  isOpen() { return this.panel !== null; }
  getPrompt(id) {
    if (id === this.chatId && this.panel === 'item-chat') return $('item-prompt').value;
    return this.drafts.get(id) ?? text(this._item(id)?.draft);
  }
  setDraft(id, value) {
    const draft = text(value).slice(0, 4000);
    this.drafts.set(id, draft);
    if (this.chatId === id) $('item-prompt').value = draft;
    if (!draft && this.voice.id === id && !this.voice.active) {
      this.voice.message = '';
      this._updateVoiceButtons();
    }
    this._updateChatActions();
  }
  setItemStatus(id, status = {}) {
    this.statuses.set(id, { ...this.statuses.get(id), ...status });
    if (id === this.chatId) this._renderStatus();
    this._updateChatActions();
  }
  setVoice(id, active, message = '') {
    if (typeof active === 'object' && active) {
      message = active.message || '';
      active = ['listening', 'transcribing'].includes(active.state);
    }
    this.voice = { id, active: Boolean(active), message: text(message) };
    this._updateVoiceButtons(); this._updateChatActions();
  }
  setConnection(value = {}) {
    this.connection = { ...this.connection, ...value };
    if (value.config) {
      if (typeof value.config.endpoint === 'string') $('ai-endpoint').value = value.config.endpoint;
      if (typeof value.config.token === 'string') $('ai-access-token').value = value.config.token;
    }
    const status = this.connection.status || 'unknown';
    $('ai-connection-status').dataset.state = status;
    $('ai-connection-status').textContent = text(this.connection.message) || (status === 'ready' ? 'Connected. Voice, chat, and images are ready.' : 'Connect AI to enable replies and image generation.');
    $('ai-test-connection').disabled = status === 'checking';
    $('ai-test-connection').textContent = status === 'checking' ? 'Checking connection…' : 'Save & check connection';
    for (const id of ['layers-ai-settings', 'item-chat-ai-settings']) $(id).textContent = status === 'ready' ? 'AI connected' : 'AI connection';
  }

  render(next = {}) {
    this.state = { ...this.state, ...next };
    if (!Array.isArray(this.state.items)) this.state.items = [];
    if (this.chatId && !this._item(this.chatId)) {
      this.chatId = null; this.chatRenderId = null;
      if (this.panel === 'item-chat') this.closePanels();
    }
    for (const element of document.querySelectorAll('[data-shape-tool]')) element.setAttribute('aria-pressed', String(element.dataset.shapeTool === this.state.tool));
    const selected = this._item();
    $('selected-item-toolbar').hidden = !selected;
    if (selected) {
      $('selected-item-name').textContent = itemName(selected);
      $('selected-item-name').title = itemName(selected);
      $('item-edit').setAttribute('aria-pressed', String(this.state.editingId === selected.id));
      $('item-edit').setAttribute('aria-label', `${this.state.editingId === selected.id ? 'Finish resizing' : 'Resize'} ${itemName(selected)}`);
      $('item-mic').setAttribute('aria-label', `Speak to ${itemName(selected)}`);
      $('item-chat').setAttribute('aria-label', `Chat with ${itemName(selected)}`);
      if (next.selectionBounds) this.positionSelection(next.selectionBounds);
    }
    const ids = new Set(this.state.items.map(item => item.id));
    for (const id of this.drafts.keys()) if (!ids.has(id)) this.drafts.delete(id);
    for (const item of this.state.items) {
      if (item.id !== this.chatId || document.activeElement !== $('item-prompt')) this.drafts.set(item.id, text(item.draft));
    }
    this._renderLayers(); this._renderChat(); this._updateVoiceButtons();
  }
  setTransformState({ active = false, mode = 'resize' } = {}) {
    this.transformActive = active;
    document.body.dataset.layerGesture = active ? mode : '';
    $('selected-item-toolbar').dataset.gesture = active ? mode : '';
  }
  positionSelection(bounds) {
    if (!bounds || !Number.isFinite(bounds.x) || !Number.isFinite(bounds.y)) return;
    const toolbar = $('selected-item-toolbar');
    const width = toolbar.offsetWidth || 270, height = toolbar.offsetHeight || 54;
    const left = Math.min(innerWidth - width - 12, Math.max(12, bounds.x));
    const preferredTop = bounds.y - height - 12;
    const top = Math.min(innerHeight - height - 145, Math.max(76, preferredTop));
    let position = { x: Math.max(12, left), y: Math.max(70, top) };
    toolbar.style.visibility = '';

    const visibleRect = element => {
      if (!element || element.hidden) return null;
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0 ? rect : null;
    };
    const tray = visibleRect($('demo-tray'));
    const feedback = visibleRect($('swipe-monitor'));
    if (tray || feedback) {
      // Keep layer controls clear of live feedback and practice controls. On
      // short screens Layers remains available when no toolbar position fits.
      const obstacles = [tray, feedback,
        ...['hand-status', 'camera-preview'].map(id => visibleRect($(id))),
        visibleRect(document.querySelector('.topbar')),
        visibleRect(document.querySelector('.bottom-area')),
      ].filter(Boolean);
      const margin = 12, gap = 10;
      const maxX = innerWidth - width - margin, maxY = innerHeight - height - margin;
      const clampX = value => Math.max(margin, Math.min(maxX, value));
      const clampY = value => Math.max(margin, Math.min(maxY, value));
      const xs = new Set([clampX(position.x), margin, maxX]);
      const ys = new Set([clampY(position.y), clampY(bounds.y + gap), margin, maxY]);
      for (const rect of obstacles) {
        xs.add(clampX(rect.left - width - gap)); xs.add(clampX(rect.right + gap));
        ys.add(clampY(rect.top - height - gap)); ys.add(clampY(rect.bottom + gap));
      }
      let nearest = null, distance = Infinity;
      if (maxX >= margin && maxY >= margin) {
        for (const x of xs) for (const y of ys) {
          if (obstacles.some(rect => x < rect.right + gap && x + width > rect.left - gap
            && y < rect.bottom + gap && y + height > rect.top - gap)) continue;
          const score = (x - position.x) ** 2 + (y - position.y) ** 2;
          if (score < distance) { nearest = { x, y }; distance = score; }
        }
      }
      // An expanded tray can occupy all available space on a short screen.
      // Visibility removes the toolbar from focus/accessibility as well as
      // painting, and the next layout restores it when a free position returns.
      if (!nearest) { toolbar.style.visibility = 'hidden'; return; }
      position = nearest;
    }
    toolbar.style.left = `${position.x}px`; toolbar.style.top = `${position.y}px`;
  }

  _renderLayers() {
    const items = this.state.items;
    $('layers-count').textContent = String(items.length);
    $('layers-empty').hidden = items.length > 0;
    $('layers-more').hidden = items.length <= this.layerLimit;
    const key = JSON.stringify([this.state.selectedId, this.layerLimit, items.map(item => [item.id, item.type, itemName(item), item.visible, item.imageId])]);
    if (key === this.layerKey) return;
    this.layerKey = key;
    const fragment = document.createDocumentFragment();
    const displayItems = [...items].reverse().slice(0, this.layerLimit);
    for (const item of displayItems) {
      const row = document.createElement('div');
      const sid = safeId(item.id), name = itemName(item), index = items.indexOf(item);
      row.className = `layer-row${item.id === this.state.selectedId ? ' is-selected' : ''}${item.visible === false ? ' is-hidden' : ''}`;
      row.dataset.itemId = item.id;
      const main = document.createElement('div'); main.className = 'layer-row-main';
      const select = button(`layer-select-${sid}`, `Select ${name}`, 'layer-select');
      select.setAttribute('aria-pressed', String(item.id === this.state.selectedId));
      const kind = document.createElement('span'); kind.className = 'layer-kind'; kind.append(icon(TYPES.has(item.type) ? item.type : 'line'));
      const identity = document.createElement('span'); identity.className = 'layer-identity';
      const label = document.createElement('span'); label.className = 'layer-name'; label.textContent = name;
      const detail = document.createElement('span'); detail.className = 'layer-detail'; detail.textContent = item.imageId ? 'Image + editable shape' : `${title(item.type)} · ${item.visible === false ? 'hidden' : 'shape layer'}`;
      identity.append(label, detail); select.append(kind, identity); select.onclick = () => this._emit('select', { id: item.id });
      const mic = button(`layer-mic-${sid}`, `Speak to ${name}`, 'item-mic-button', 'mic'); mic.dataset.voiceItem = item.id; mic.onclick = () => this._startVoice(item.id, mic);
      const chat = button(`layer-chat-${sid}`, `Chat with ${name}`, 'item-chat-button'); chat.setAttribute('aria-controls', 'item-chat-panel');
      const face = document.createElement('span'); face.className = 'small-chat-face'; face.append(icon('chat')); chat.append(face); chat.onclick = () => this.openChat(item.id, { opener: chat });
      main.append(select, mic, chat);
      const actions = document.createElement('div'); actions.className = 'layer-row-actions';
      const visibility = button(`layer-visible-${sid}`, `${item.visible === false ? 'Show' : 'Hide'} ${name}`, 'layer-control', item.visible === false ? 'eye-off' : 'eye');
      visibility.setAttribute('aria-pressed', String(item.visible !== false)); visibility.onclick = () => this._emit('visibility', { id: item.id });
      const up = button(`layer-up-${sid}`, `Move ${name} forward`, 'layer-control'); up.textContent = 'Forward'; up.disabled = index === items.length - 1; up.onclick = () => this._emit('move-layer', { id: item.id, value: 1 });
      const down = button(`layer-down-${sid}`, `Move ${name} backward`, 'layer-control'); down.textContent = 'Back'; down.disabled = index === 0; down.onclick = () => this._emit('move-layer', { id: item.id, value: -1 });
      const remove = button(`layer-delete-${sid}`, `Delete ${name}`, 'layer-control delete', 'trash'); remove.onclick = () => this._emit('delete', { id: item.id });
      actions.append(visibility, up, down, remove); row.append(main, actions); fragment.append(row);
    }
    $('layers-list').replaceChildren(fragment);
    if (this.panel === 'layers') this.onPanelChange({ open: true, panel: 'layers', reason: 'targets' });
    this._updateVoiceButtons();
  }

  _renderChat() {
    const item = this._item(this.chatId);
    if (!item) return;
    const changedItem = this.chatRenderId !== item.id;
    this.chatRenderId = item.id;
    $('item-chat-title').textContent = itemName(item);
    $('item-chat-kind').textContent = `${title(item.type)} layer${item.imageId ? ' · image attached' : ''}`;
    const draft = this.drafts.get(item.id) ?? text(item.draft);
    if (changedItem || document.activeElement !== $('item-prompt')) $('item-prompt').value = draft;
    const messages = Array.isArray(item.messages) ? item.messages : [];
    $('item-chat-empty').hidden = messages.length > 0;
    const key = JSON.stringify([item.id, messages]);
    if (key !== this.messageKey) {
      this.messageKey = key;
      const scroll = $('item-chat-scroll'), nearBottom = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 90;
      const fragment = document.createDocumentFragment();
      for (const message of messages) {
        const role = ['user', 'assistant', 'system'].includes(message.role) ? message.role : 'system';
        const entry = document.createElement('article'); entry.className = 'item-message'; entry.dataset.role = role;
        const label = document.createElement('p'); label.className = 'item-message-label'; label.textContent = role === 'user' ? (message.source === 'voice' ? 'You · voice' : 'You') : role === 'assistant' ? 'Assistant' : 'Item update';
        const body = document.createElement('p'); body.textContent = text(message.text || message.content);
        entry.append(label, body); fragment.append(entry);
      }
      $('item-messages').replaceChildren(fragment);
      if (changedItem || nearBottom) requestAnimationFrame(() => { if (this.chatId === item.id) scroll.scrollTop = scroll.scrollHeight; });
    }
    this._renderStatus(); this._updateChatActions();
  }
  _renderStatus() {
    const status = this.statuses.get(this.chatId) || {};
    const element = $('item-chat-status');
    element.hidden = !(status.message || status.error || status.busy);
    element.dataset.error = String(Boolean(status.error)); element.dataset.busy = String(Boolean(status.busy));
    const error = typeof status.error === 'string' ? status.error : '';
    element.textContent = error || text(status.message) || (status.busy ? 'Working on this item…' : '');
  }
  _updateChatActions() {
    const item = this._item(this.chatId);
    const busy = Boolean(this.statuses.get(this.chatId)?.busy);
    const hasPrompt = Boolean(this.chatId && this.getPrompt(this.chatId).trim());
    const hasHistoryPrompt = item?.messages?.some(message => message.role === 'user' && text(message.text).trim());
    $('item-chat-send').disabled = !item || busy || !hasPrompt;
    $('item-generate').disabled = !item || busy || (!hasPrompt && !hasHistoryPrompt);
    $('item-generate').querySelector('span').textContent = busy ? 'Working…' : item?.imageId ? 'Update image' : 'Generate image';
    const images = item?.images || [];
    $('item-undo-image').disabled = !item || busy || !item.imageId;
    $('item-undo-image').textContent = item?.imageId && images.findIndex(image => image.id === item.imageId) <= 0 ? 'Original shape' : 'Previous image';
    $('item-undo-image').hidden = busy;
    $('item-cancel-request').hidden = !busy;
    $('item-conversation-note').hidden = busy;
  }
  _updateVoiceButtons() {
    for (const element of document.querySelectorAll('[data-voice-item]')) element.setAttribute('aria-pressed', String(this.voice.active && element.dataset.voiceItem === this.voice.id));
    const selectedActive = this.voice.active && this.voice.id === this.state.selectedId;
    $('item-mic').setAttribute('aria-pressed', String(selectedActive));
    const active = this.voice.active && this.voice.id === this.chatId;
    $('item-chat-mic').setAttribute('aria-pressed', String(active));
    $('item-chat-mic').setAttribute('aria-label', active ? 'Stop voice instruction' : 'Start voice instruction');
    $('item-chat-mic').title = active ? 'Stop voice instruction' : 'Start voice instruction';
    const voiceText = this.voice.id === this.chatId ? this.voice.message || (active ? 'Listening… click the microphone to stop.' : '') : '';
    $('item-voice-status').textContent = voiceText;
    $('item-voice-status').hidden = !voiceText;
  }
  destroy() { this.closePanels({ restoreFocus: false }); this.abort.abort(); }
}
