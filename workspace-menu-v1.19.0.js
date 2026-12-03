import {accountContext} from './account-context-v1.19.0.js';
/** Shared navigation only. The owning editor controls capture and review. */
const menuDestinations = Object.freeze([
  { key: 'canvas', label: 'Pinch Canvas', entry: 'launch', icon: '<path d="m3 10 9-7 9 7v10H3Z"/><path d="M9 20v-7h6v7"/>' },
  { key: 'motion', label: 'Motion capture', entry: 'motion', icon: '<circle cx="12" cy="4" r="2"/><path d="M5 9h14M12 6v8m0 0-5 7m5-7 5 7"/>' },
  { key: 'hands', label: 'Hand training', entry: 'hand-training', icon: '<path d="M8 12V6a2 2 0 0 1 4 0v5-7a2 2 0 0 1 4 0v7-5a2 2 0 0 1 4 0v8c0 5-3 8-7 8-3 0-5-2-7-5l-3-5a2 2 0 0 1 3-2l3 3"/>' },
  { key: 'compare', label: 'Compare movements', entry: 'compare', icon: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M12 4v16M6 9l3 3-3 3m12-6-3 3 3 3"/>' },
  { key: 'catch', label: 'Catch Lab', entry: 'catch', icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18"/>' },
  { key: 'accounts', label: 'Accounts & venues', entry: 'accounts', icon: '<circle cx="12" cy="8" r="4"/><path d="M4 22v-2a8 8 0 0 1 16 0v2"/>' },
]);
const menuSvg = paths => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const menuMark = menuSvg('<path d="m6 18 12-12"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/>');

export function workspaceMenuMarkup({ version, workspace = 'canvas' } = {}) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !menuDestinations.some(item => item.key === workspace)) throw new Error('A current workspace and release are required for navigation.');
  const isCanvas = workspace === 'canvas';
  const brand = isCanvas
    ? `<span class="brand-heading">pinch<span class="brand-light">canvas</span></span><span class="brand-subtitle">The whole page is yours. · v${version}</span>`
    : '<strong>VP3 <span>Vision Lab</span></strong>'+(accountContext.user?'<small class="workspace-account-identity" data-workspace-account-identity></small>':'');
  return `<div class="workspace-menu" data-workspace-menu="${workspace}">
    <button id="workspace-menu-trigger" class="workspace-menu-trigger ${isCanvas ? 'brand' : 'vision-brand'}" type="button" aria-expanded="false" aria-controls="workspace-menu-panel" aria-label="${isCanvas ? 'Pinch Canvas' : 'VP3 Vision Lab'} navigation" title="Switch workspace">
      <span class="${isCanvas ? 'brand-mark' : 'vision-brand-mark'}">${menuMark}</span><span class="workspace-menu-name">${brand}</span><span class="workspace-menu-chevron">${menuSvg('<path d="m7 10 5 5 5-5"/>')}</span>
    </button>
    <nav id="workspace-menu-panel" class="workspace-menu-panel" aria-label="Workspace navigation" hidden>
      ${menuDestinations.map((item, index) => `${index === 1 ? '<p class="workspace-menu-section">VP3 Vision Lab</p>' : ''}<a id="workspace-link-${item.key}" class="workspace-menu-link" data-workspace-link="${item.key}" href="./${item.entry}-v${version}.html"${item.key === workspace ? ' aria-current="page"' : ''}>${menuSvg(item.icon)}<span>${item.label}</span>${item.key === 'canvas' ? '<small>Home</small>' : ''}${item.key === workspace ? `<span class="workspace-menu-current">${menuSvg('<path d="m6 12 4 4 8-8"/>')}<span class="workspace-menu-sr-only">Current page</span></span>` : ''}</a>`).join('')}
    </nav>
  </div>`;
}

export function initWorkspaceMenu({ element, document: doc = globalThis.document, window: win = globalThis.window } = {}) {
  if (!element || !doc || !win) return { close() {}, dispose() {} };
  const trigger = element.querySelector('#workspace-menu-trigger');
  const panel = element.querySelector('#workspace-menu-panel');
  const identity=element.querySelector('[data-workspace-account-identity]');
  if(identity&&accountContext.user){identity.textContent=accountContext.user.name;identity.title=`Signed in as ${accountContext.user.name}`;trigger.setAttribute('aria-description',identity.title);}
  const links = [...panel.querySelectorAll('[data-workspace-link]')];
  const cleanup = [];
  let open = false, pinned = false, closeTimer = null, disposed = false;
  const listen = (target, type, handler, options) => { target.addEventListener(type, handler, options); cleanup.push(() => target.removeEventListener(type, handler, options)); };
  const cancelClose = () => { if (closeTimer !== null) clearTimeout(closeTimer); closeTimer = null; };
  const focus = target => target?.focus({ preventScroll: true });
  function setOpen(value, restoreFocus = false) {
    cancelClose();
    if (disposed) return;
    const changed = open !== !!value;
    open = !!value;
    if (!open) pinned = false;
    panel.hidden = !open;
    trigger.setAttribute('aria-expanded', String(open));
    if (restoreFocus) focus(trigger);
    if (changed && typeof win.CustomEvent === 'function') doc.dispatchEvent(new win.CustomEvent('workspacemenu:change', { detail: { open, workspace: element.dataset.workspaceMenu } }));
  }
  listen(element, 'pointerenter', event => { if (event.pointerType !== 'touch') setOpen(true); });
  listen(element, 'pointerleave', event => {
    if (event.pointerType === 'touch') return;
    cancelClose();
    closeTimer = setTimeout(() => { closeTimer = null; if (!pinned && !element.contains(doc.activeElement)) setOpen(false); }, 180);
  });
  listen(trigger, 'click', () => {
    // The first click after hover keeps the menu available instead of hiding it.
    if (open && !pinned) { pinned = true; cancelClose(); }
    else { const next = !open; setOpen(next); pinned = next; }
  });
  listen(element, 'focusin', cancelClose);
  listen(element, 'focusout', event => {
    if (event.relatedTarget && !element.contains(event.relatedTarget)) setOpen(false);
    else if (!event.relatedTarget) { cancelClose(); closeTimer = setTimeout(() => { closeTimer = null; if (!element.contains(doc.activeElement)) setOpen(false); }, 0); }
  });
  listen(doc, 'pointerdown', event => {
    if (!open || element.contains(event.target)) return;
    setOpen(false);
    // A dismissing click on the drawing surface must not start a new drawing.
    if (element.dataset.workspaceMenu === 'canvas' && event.target.closest?.('#workspace')) { event.preventDefault(); event.stopPropagation(); }
  }, true);
  listen(doc, 'keydown', event => {
    const inside = element.contains(event.target);
    if (open && event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); setOpen(false, true); return; }
    if (!inside) return;
    if (['ArrowDown', 'ArrowUp'].includes(event.key) || open && ['Home', 'End'].includes(event.key)) {
      event.preventDefault(); event.stopImmediatePropagation();
      const index = links.indexOf(doc.activeElement);
      setOpen(true); pinned = true;
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? links.length - 1
        : event.key === 'ArrowDown' ? (index + 1) % links.length : index < 0 ? links.length - 1 : (index + links.length - 1) % links.length;
      focus(links[next]);
    } else if (open) {
      // Keep native Tab/Enter/Space behavior without firing editor shortcuts.
      event.stopImmediatePropagation();
    }
  }, true);
  for (const link of links) listen(link, 'click', event => {
    const current = link.getAttribute('aria-current') === 'page';
    const ordinary = !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey && (!event.button || event.button === 0);
    if (current && ordinary) event.preventDefault();
    setOpen(false, current && ordinary);
  });
  listen(win, 'blur', () => setOpen(false));
  return { close: () => setOpen(false), dispose() { setOpen(false); disposed = true; cancelClose(); for (const remove of cleanup) remove(); } };
}
