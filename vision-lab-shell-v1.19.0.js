import { workspaceMenuMarkup, initWorkspaceMenu } from './workspace-menu-v1.19.0.js';

/** Shared presentation shell. It has no camera, recorder or training authority. */
const icons = {
  panels: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>',
  settings: '<path d="m9 3-.7 2.2-2 .8-2.1-.5-1.5 2.6L4.3 10l-.1 2-1.4 1.6 1.5 2.6 2.1-.5 1.8 1.1L9 19h3l.8-2.2 1.8-1.1 2.1.5 1.5-2.6-1.4-1.6-.1-2 1.6-1.9-1.5-2.6-2.1.5-2-.8L12 3Z"/><circle cx="10.5" cy="11" r="3"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.6 9a2.5 2.5 0 0 1 4.8.8c0 1.7-2.4 2-2.4 3.7M12 17h.01"/>',
  canvas: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="m8 16 8-8"/><circle cx="8" cy="16" r="1.5"/><circle cx="16" cy="8" r="1.5"/>',
};
const svg = name => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name] || icons.panels}</svg>`;
const WORKSPACES = Object.freeze({motion: {label: 'Motion capture', entry: 'motion'}, hands: {label: 'Hand training', entry: 'hand-training'}, compare: {label: 'Compare movements', entry: 'compare'}});

export function visionWorkspaceUrls(version) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('A current Vision Lab release is required.');
  return Object.fromEntries(Object.entries(WORKSPACES).map(([key, value]) => [key, `./${value.entry}-v${version}.html`]));
}

/** One scroll region per inspector. Changing tabs never starts or stops capture. */
export function initVisionLabShell({workspace = 'motion', initial = 'capture', document: doc = globalThis.document, window: win = globalThis.window} = {}) {
  if (!doc?.querySelectorAll || !win) return {select: () => false, active: initial, setSidebarOpen: () => {}, dispose: () => {}};
  const root = doc.querySelector('.vision-shell');
  if (!root) throw new Error('The Vision Lab editor shell is missing.');
  const tabs = [...root.querySelectorAll('[data-vision-tab]')];
  const panels = [...root.querySelectorAll('[data-vision-panel]')];
  if (!tabs.length || tabs.some(tab => !panels.some(panel => panel.dataset.visionPanel === tab.dataset.visionTab))) throw new Error('Every editor tab needs its matching panel.');
  const names = tabs.map(tab => tab.dataset.visionTab);
  if (new Set(names).size !== names.length || new Set(panels.map(panel => panel.dataset.visionPanel)).size !== panels.length) throw new Error('Editor tabs and panels must be unique.');
  const cleanup = [];
  const listen = (target, type, listener) => {target?.addEventListener(type, listener); cleanup.push(() => target?.removeEventListener(type, listener));};
  const media = win.matchMedia?.('(max-width: 900px)');
  let active = names.includes(initial) ? initial : names[0];
  let sidebarOpen = !media?.matches;
  let disposed = false;
  const version = doc.documentElement.dataset.pinchMotionVersion || doc.documentElement.dataset.pinchHandVersion || doc.documentElement.dataset.pinchHandTrainingVersion || doc.documentElement.dataset.pinchCompareVersion || doc.documentElement.dataset.pinchVersion;
  const urls = visionWorkspaceUrls(version);
  const emit = (name, detail) => {if (typeof win.CustomEvent === 'function') doc.dispatchEvent(new win.CustomEvent(name, {detail}));};
  const header = root.querySelector('[data-vision-header]');
  if (header) {
    header.innerHTML = `<button class="vision-icon-button vision-sidebar-toggle" type="button" data-vision-sidebar-toggle aria-label="Toggle settings sidebar" title="Toggle settings sidebar">${svg('panels')}</button>${workspaceMenuMarkup({version, workspace})}<span class="vision-header-divider" aria-hidden="true"></span><label class="vision-workspace-switch"><span class="sr-only">Vision Lab workspace</span><select aria-label="Vision Lab workspace" data-vision-workspace-select>${Object.entries(WORKSPACES).map(([key,value]) => `<option value="${key}"${key === workspace ? ' selected' : ''}>${value.label}</option>`).join('')}</select></label><nav class="vision-header-actions" aria-label="Editor navigation"><a class="vision-canvas-link" href="./launch-v${version}.html" title="Open Pinch Canvas">${svg('canvas')}<span>Pinch Canvas</span></a><a class="vision-icon-button" href="./docs/motion-quickstart-v${version}.md" target="_blank" rel="noopener" aria-label="Vision Lab guide" title="Vision Lab guide">${svg('help')}</a><button class="vision-icon-button" type="button" data-vision-settings aria-label="Open workspace settings" title="Workspace settings">${svg('settings')}</button></nav>`;
    const menu = initWorkspaceMenu({element:header.querySelector('[data-workspace-menu]'),document:doc,window:win});
    cleanup.push(() => menu.dispose());
    listen(header.querySelector('[data-vision-workspace-select]'), 'change', event => {
      const destination = urls[event.target.value];
      if (destination && event.target.value !== workspace) win.location.assign(destination);
    });
  }
  const toggles = [...root.querySelectorAll('[data-vision-sidebar-toggle]')];
  const sidebar = root.querySelector('.vision-sidebar-content');
  if (sidebar && !sidebar.id) sidebar.id = `vision-${workspace}-inspector`;
  function setSidebarOpen(value, {restoreFocus = false} = {}) {
    if (disposed) return;
    sidebarOpen = !!value;
    root.dataset.sidebarOpen = String(sidebarOpen);
    if (sidebar) {
      sidebar.inert = !sidebarOpen;
      sidebar.setAttribute('aria-hidden', String(!sidebarOpen));
    }
    const main = root.querySelector('.vision-main');
    if (main) main.inert = !!media?.matches && sidebarOpen;
    for (const toggle of toggles) {
      toggle.setAttribute('aria-expanded', String(sidebarOpen));
      if (sidebar) toggle.setAttribute('aria-controls', sidebar.id);
    }
    if (restoreFocus) tabs.find(tab => tab.dataset.visionTab === active)?.focus({preventScroll:true});
    emit('visionlab:layout', {workspace, sidebarOpen});
  }
  function select(name, {focus = false, open = true} = {}) {
    if (disposed || !names.includes(name)) return false;
    const changed = active !== name;
    active = name;
    for (const tab of tabs) {
      const selected = tab.dataset.visionTab === name;
      const panel = panels.find(item => item.dataset.visionPanel === tab.dataset.visionTab);
      if (!tab.id) tab.id = `vision-${workspace}-${tab.dataset.visionTab}-tab`;
      if (!panel.id) panel.id = `vision-${workspace}-${tab.dataset.visionTab}-panel`;
      tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', panel.id);
      tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
      panel.setAttribute('role', 'tabpanel'); panel.setAttribute('aria-labelledby', tab.id); panel.hidden = !selected;
    }
    if (changed && sidebar) sidebar.scrollTop = 0;
    if (open) setSidebarOpen(true);
    if (focus) tabs.find(tab => tab.dataset.visionTab === name)?.focus({preventScroll:true});
    emit('visionlab:tabchange', {workspace, tab: name});
    return true;
  }
  for (const tab of tabs) {
    listen(tab, 'click', () => select(tab.dataset.visionTab));
    listen(tab, 'keydown', event => {
      let index = names.indexOf(tab.dataset.visionTab);
      if (event.key === 'ArrowDown' || event.key === 'ArrowRight') index = (index + 1) % names.length;
      else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') index = (index + names.length - 1) % names.length;
      else if (event.key === 'Home') index = 0;
      else if (event.key === 'End') index = names.length - 1;
      else return;
      event.preventDefault(); select(names[index], {focus:true});
    });
  }
  for (const toggle of toggles) listen(toggle, 'click', () => setSidebarOpen(!sidebarOpen));
  listen(root.querySelector('[data-vision-settings]'), 'click', () => select(names.includes('settings') ? 'settings' : names.at(-1)));
  listen(doc, 'keydown', event => {
    if (event.key === 'Escape' && sidebarOpen && media?.matches) {event.preventDefault();setSidebarOpen(false,{restoreFocus:true});}
  });
  const resize = () => {setSidebarOpen(!media?.matches);emit('visionlab:layout',{workspace,sidebarOpen});};
  if (media?.addEventListener) listen(media, 'change', resize);
  select(active, {open:false});setSidebarOpen(sidebarOpen);
  return {select, get active() {return active;}, setSidebarOpen, dispose() {disposed=true;for (const remove of cleanup) remove();}};
}
