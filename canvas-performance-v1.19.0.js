/** Presentation and DOM geometry work; never supplies observations to recognizers. */
const TARGET_SELECTOR = '[data-gesture-click],[data-hand-target]';
const POINTER_ONLY = '.hand-cursor,.demo-handle';
const PRESENTATION_READOUT = '[data-tracking-health] [data-health],.calibration-gap,.calibration-pose,.calibration-grip,'
  + '[data-swipe-state],[data-swipe-reason],[data-swipe-energy-value],[data-swipe-energy-peak],'
  + '[data-swipe-last],[data-swipe-total],#left-status b,#right-status b,#calibration-left-state,#calibration-right-state';
const PAINT_TRANSITION = /^(background-color|color|box-shadow|outline-color|outline-offset|border-(top-|right-|bottom-|left-)?color)$/;
const PRESENTATION_CLASSES = /^(gesture-hover-(left|right)|gesture-pressed-(left|right))$/;
const counters = { handProcessingCalls: 0, handProcessingMs: 0, lastHandProcessingMs: 0, maxHandProcessingMs: 0, artworkDraws: 0, uiWrites: 0 };
const classNames = value => String(value || '').split(/\s+/).filter(name => name && !PRESENTATION_CLASSES.test(name)).sort().join(' ');
const elementOf = node => node?.nodeType === 3 ? node.parentElement : node;

export const now = () => globalThis.performance?.now?.() ?? Date.now();
export function recordHandProcessing(durationMs) {
  counters.handProcessingCalls++;
  counters.lastHandProcessingMs = Math.max(0, Number.isFinite(durationMs) ? durationMs : 0);
  counters.handProcessingMs += counters.lastHandProcessingMs;
  counters.maxHandProcessingMs = Math.max(counters.maxHandProcessingMs, counters.lastHandProcessingMs);
}
export function recordArtworkDraw() { counters.artworkDraws++; }
export function getDiagnostics() { return { ...counters }; }
export function setText(element, value) {
  const text = String(value);
  if (!element || element.textContent === text) return false;
  element.textContent = text; counters.uiWrites++; return true;
}
export function setProperty(element, name, value) {
  if (!element || element[name] === value) return false;
  element[name] = value; counters.uiWrites++; return true;
}
export function setAttribute(element, name, value) {
  const text = String(value);
  if (!element || element.getAttribute(name) === text) return false;
  element.setAttribute(name, text); counters.uiWrites++; return true;
}
export function setDataset(element, name, value) {
  const text = String(value);
  if (!element || element.dataset[name] === text) return false;
  element.dataset[name] = text; counters.uiWrites++; return true;
}
export function setStyle(element, name, value) {
  const text = String(value), custom = name.startsWith('--');
  if (!element || (custom ? element.style.getPropertyValue(name) : element.style[name]) === text) return false;
  if (custom) element.style.setProperty(name, text); else element.style[name] = text;
  counters.uiWrites++; return true;
}
export function setClass(element, name, value) {
  if (!element) return false;
  const present = !!value;
  if (element.classList.contains(name) === present) return false;
  element.classList.toggle(name, present); counters.uiWrites++; return true;
}

/** Only transient artwork belongs here. Scene edits already invalidate through WorkspaceController. */
export function artworkKey(snapshot, selection) {
  const line = snapshot?.line;
  const rotationPointer = selection?.active && selection.mode === 'rotate' && snapshot?.hands?.right?.known
    ? snapshot.hands.right : null;
  return JSON.stringify([
    line ? [line.start.x, line.start.y, line.end.x, line.end.y, snapshot.state === 'paused'] : null,
    selection?.active ? [selection.mode, rotationPointer?.x ?? null, rotationPointer?.y ?? null] : null,
  ]);
}

/**
 * Geometry is reused between layout changes. Mutation records are drained before
 * every read so a synchronous panel/disabled change cannot wait for its observer
 * callback. Live pointer and click hit tests remain the caller's responsibility.
 * Hosts without the required observers safely retain uncached reads.
 */
export class TargetGeometryCache {
  constructor({ readTargets, document = globalThis.document, window = globalThis.window,
    MutationObserver = globalThis.MutationObserver, ResizeObserver = globalThis.ResizeObserver } = {}) {
    this.readTargets = readTargets;
    this.document = document; this.window = window;
    this.targets = []; this.dirty = true; this.observed = new Set(); this.motion = new Map();
    this.listeners = []; this.disposed = false;
    this.stats = { reads: 0, rebuilds: 0, cacheHits: 0, invalidations: 0, lastReason: 'initial', targetCount: 0 };
    this.enabled = !!(MutationObserver && ResizeObserver && document?.documentElement && document.addEventListener && window?.addEventListener);
    if (!this.enabled) return;
    this.mutations = new MutationObserver(records => this.onMutations(records));
    this.mutations.observe(document.documentElement, { subtree: true, childList: true, characterData: true,
      attributes: true, attributeOldValue: true,
      attributeFilter: ['class', 'style', 'hidden', 'inert', 'disabled', 'open', 'id', 'data-gesture-click', 'data-hand-target'] });
    this.sizes = new ResizeObserver(() => this.invalidate('resize-observer'));
    for (const event of ['scroll', 'load', 'toggle']) this.listen(document, event, () => this.invalidate(event), true);
    for (const event of ['resize', 'orientationchange', 'pageshow']) this.listen(window, event, () => this.invalidate(event));
    this.listen(document, 'visibilitychange', () => { this.motion.clear(); this.invalidate('visibility'); });
    for (const event of ['transitionrun', 'animationstart']) this.listen(document, event, event => this.motionChanged(event, true), true);
    for (const event of ['transitionend', 'transitioncancel', 'animationend', 'animationcancel']) this.listen(document, event, event => this.motionChanged(event, false), true);
    if (document.fonts?.addEventListener) {
      this.listen(document.fonts, 'loadingdone', () => this.invalidate('fonts'));
      this.listen(document.fonts, 'loadingerror', () => this.invalidate('fonts'));
    }
    document.fonts?.ready?.then(() => { if (!this.disposed) this.invalidate('fonts-ready'); });
    this.observeLayout();
  }
  listen(host, event, callback, capture = false) {
    host.addEventListener(event, callback, capture);
    this.listeners.push(() => host.removeEventListener(event, callback, capture));
  }
  invalidate(reason = 'layout') {
    if (this.disposed) return;
    if (!this.dirty) this.stats.invalidations++;
    this.dirty = true; this.stats.lastReason = reason;
  }
  onMutations(records = []) {
    for (const record of records) {
      const element = elementOf(record.target);
      // Pointer decoration is fixed-position, non-interactive, and cannot move
      // any target. Hover outlines likewise change no target geometry.
      if (element?.closest?.(POINTER_ONLY)) continue;
      const readout = element?.closest?.(PRESENTATION_READOUT);
      const textOnly = record.type === 'characterData' || record.type === 'childList'
        && [...(record.addedNodes || []), ...(record.removedNodes || [])].every(node => node.nodeType === 3);
      // Readout dimensions are observed separately. Numeric updates and tone
      // classes do not scan every button unless they actually change layout.
      if (readout && (textOnly || record.type === 'attributes' && record.attributeName === 'class')) continue;
      if (record.type === 'attributes' && record.attributeName === 'class'
        && classNames(record.oldValue) === classNames(element?.getAttribute?.('class'))) continue;
      if (record.type === 'attributes' && record.attributeName === 'style'
        && element?.matches?.('[data-swipe-energy-fill]')) continue;
      this.invalidate(record.type === 'attributes' ? `attribute:${record.attributeName}` : record.type);
      return;
    }
  }
  motionChanged(event, active) {
    if (event.target?.closest?.(POINTER_ONLY) || event.target?.matches?.('[data-swipe-energy-fill]')
      || event.type.startsWith('transition') && PAINT_TRANSITION.test(event.propertyName || '')
      || event.animationName === 'workspace-spin' && event.target?.id === 'item-chat-status') return;
    const key = `${event.type.startsWith('transition') ? 'transition' : 'animation'}:${event.propertyName || event.animationName || ''}`;
    let motions = this.motion.get(event.target);
    if (active) {
      if (!motions) this.motion.set(event.target, motions = new Set());
      motions.add(key);
    } else if (motions) {
      motions.delete(key); if (!motions.size) this.motion.delete(event.target);
    }
    this.invalidate(active ? 'layout-motion-start' : 'layout-motion-end');
  }
  observeLayout() {
    if (!this.sizes) return;
    const next = new Set([this.document.documentElement]);
    for (const element of [...this.document.querySelectorAll(TARGET_SELECTOR), ...this.document.querySelectorAll(PRESENTATION_READOUT)]) {
      for (let node = element; node; node = node.parentElement) next.add(node);
    }
    for (const node of this.observed) if (!next.has(node)) this.sizes.unobserve(node);
    for (const node of next) if (!this.observed.has(node)) this.sizes.observe(node);
    this.observed = next;
  }
  get() {
    this.stats.reads++;
    if (this.mutations) this.onMutations(this.mutations.takeRecords());
    for (const [element] of this.motion) if (element?.isConnected === false) this.motion.delete(element);
    if (!this.enabled || this.dirty || this.motion.size) {
      this.targets = this.readTargets();
      this.stats.rebuilds++; this.stats.targetCount = this.targets.length;
      this.dirty = false; this.observeLayout();
    } else this.stats.cacheHits++;
    return this.targets;
  }
  getDiagnostics() { return { ...this.stats, enabled: this.enabled, layoutMoving: this.motion.size > 0 }; }
  dispose() {
    this.disposed = true; this.mutations?.disconnect(); this.sizes?.disconnect();
    for (const stop of this.listeners) stop();
    this.listeners.length = 0; this.observed.clear(); this.motion.clear();
  }
}
