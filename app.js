// No static imports: this entry must recover legacy HTML before app code runs.
// It deliberately supports both classic scripts and cached type="module" tags.
(function bootstrapPinchCanvas() {
  'use strict';
  const VERSION = '1.19.0';
  const APP_MODULE_URL = './canvas-app.js?v=1.19.0';
  const REQUIRED_IDS = ['drawing-canvas', 'actions-button', 'actions-panel', 'menu-undo', 'gesture-test', 'menu-redo', 'left-menu-content', 'right-menu-content', 'menu-left-tab', 'menu-right-tab', 'calibration-button', 'settings-panel', 'settings-scroll', 'calibration-pinchSensitivity', 'calibration-test', 'tool-line', 'tool-circle', 'tool-square', 'layers-panel', 'item-chat-panel', 'item-prompt', 'ai-connection-panel', 'swipe-monitor', 'swipe-announcement', 'demo-swipe-controls', 'demo-swipe-hand', 'demo-swipe-result', 'demo-three-left', 'demo-three-right', 'calibration-three-left', 'calibration-three-right', 'reset-swipe-counts', 'swipe-energy-left', 'swipe-energy-right', 'demo-grip-controls', 'demo-grip-left', 'demo-grip-right', 'calibration-left-grip', 'calibration-right-grip', 'demo-signal-hand', 'demo-fist', 'demo-finger-wave', 'demo-fist-cw', 'demo-fist-ccw', 'demo-signal-result', 'signal-announcement', 'body-mirror-button', 'body-mirror-canvas', 'body-monitor', 'body-enabled-setting', 'body-video-setting', 'body-fit-setting', 'body-opacity-setting', 'body-visibility-setting', 'body-retry', 'body-recovery-actions', 'body-hands-only', 'body-recovery-retry', 'demo-body-toggle', 'demo-body-upper', 'calibration-swipeActionEnergy', 'calibration-swipeActionEnergy-value', 'calibration-swipeActionEnergy-hint', 'calibration-swipeGraceMs', 'calibration-swipeGraceMs-value', 'calibration-swipeGraceMs-hint', 'calibration-reachMargin', 'calibration-reachMargin-value', 'calibration-reachMargin-hint', 'low-light-assist-setting', 'tracking-quality-status'];
  const root = document.documentElement;
  let status = document.getElementById('startup-status');
  root.setAttribute('data-pinch-startup-version', VERSION);

  function releaseParts(value) {
    if (typeof value !== 'string' || value.length > 64 || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value)) return null;
    const parts = value.split('.').map(Number);
    return parts.every(Number.isSafeInteger) ? parts : null;
  }

  function recoveryVersion() {
    const pageVersion = root.getAttribute('data-pinch-version');
    const page = releaseParts(pageVersion), startup = releaseParts(VERSION);
    if (page) {
      for (let index = 0; index < startup.length; index += 1) {
        if (page[index] > startup[index]) return pageVersion;
        if (page[index] < startup[index]) break;
      }
    }
    return VERSION;
  }

  function recoveryURL(fresh = false) {
    const current = new URL(window.location.href);
    const version = recoveryVersion();
    // A new pathname also bypasses caches that ignore query parameters. Never
    // use a URL's arbitrary build parameter to select the release to load.
    const recovery = new URL('launch-v' + version + '.html', current.href);
    recovery.search = current.search;
    recovery.hash = current.hash;
    recovery.searchParams.set('build', version);
    if (fresh) recovery.searchParams.set('refresh', String(Date.now()));
    return recovery;
  }

  function reloadRelease() {
    const current = new URL(window.location.href);
    if (current.protocol === 'file:') window.location.reload();
    else window.location.replace(recoveryURL(true).href);
  }

  function ensureStatus() {
    if (!status) {
      status = document.createElement('section');
      status.id = 'startup-status';
      (document.body || root).appendChild(status);
    }
    status.hidden = false;
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    // Remain readable even when the site's CSS is stale or missing.
    Object.assign(status.style, {
      position: 'fixed', zIndex: '1000', top: '50%', left: '50%', bottom: 'auto',
      transform: 'translate(-50%, -50%)', width: 'min(440px, calc(100vw - 32px))',
      maxHeight: 'calc(100dvh - 32px)', overflow: 'auto', boxSizing: 'border-box',
      padding: '24px', border: '1px solid #d9e1eb', borderRadius: '16px',
      background: '#ffffff', color: '#253143',
      fontFamily: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      fontSize: '16px', lineHeight: '1.5', textAlign: 'left',
      boxShadow: '0 16px 60px rgba(20, 34, 54, .16)',
    });
    return status;
  }

  function showLoading(message) {
    root.setAttribute('data-app-state', 'loading');
    const card = ensureStatus();
    card.replaceChildren();
    const label = document.createElement('p');
    label.style.margin = '0';
    label.textContent = message;
    card.appendChild(label);
  }

  function showFailure(title, guidance, error) {
    root.setAttribute('data-app-state', 'error');
    const card = ensureStatus();
    card.setAttribute('role', 'alert');
    card.replaceChildren();
    const heading = document.createElement('h2');
    heading.textContent = title;
    Object.assign(heading.style, { margin: '0 0 12px', fontSize: '20px', lineHeight: '1.3' });
    const explanation = document.createElement('p');
    explanation.textContent = guidance;
    explanation.style.margin = '0 0 18px';
    const reload = document.createElement('button');
    reload.type = 'button';
    reload.textContent = 'Reload current release';
    Object.assign(reload.style, {
      minHeight: '44px', padding: '10px 20px', borderRadius: '10px',
      border: '1px solid #253143', background: '#253143', color: '#ffffff',
      font: 'inherit', cursor: 'pointer',
    });
    reload.addEventListener('click', reloadRelease);
    const details = document.createElement('details');
    details.style.marginTop = '18px';
    const summary = document.createElement('summary');
    summary.textContent = 'Technical details';
    summary.style.cursor = 'pointer';
    const technical = document.createElement('pre');
    const errorText = error && typeof error.stack === 'string'
      ? error.stack : error && typeof error.message === 'string' ? error.message : String(error);
    technical.textContent = 'Page version: ' + (root.getAttribute('data-pinch-version') || 'unversioned legacy HTML')
      + '\nStartup version: ' + VERSION + '\n\n' + errorText;
    Object.assign(technical.style, {
      whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', fontSize: '13px',
      lineHeight: '1.5', margin: '12px 0 0',
    });
    details.appendChild(summary);
    details.appendChild(technical);
    card.appendChild(heading);
    card.appendChild(explanation);
    card.appendChild(reload);
    card.appendChild(details);
  }

  function startupFailure(error) {
    showFailure(
      'Pinch Canvas could not start',
      'Reload the current release to request its page and startup files again. If it still cannot start, the technical details below show the actual error and loaded versions. Your saved canvas and settings have not been cleared.',
      error,
    );
  }

  try {
    showLoading('Starting Pinch Canvas…');
    const current = new URL(window.location.href);
    if (current.protocol === 'file:') {
      showFailure(
        'Open Pinch Canvas through a web server',
        'This app cannot start by double-clicking index.html. Use HTTPS hosting, or run python3 -m http.server 8000 in the extracted folder and open http://localhost:8000/.',
        'Local file URLs cannot load this application’s JavaScript modules. Serve index.html and its companion files from the same HTTPS or localhost folder.',
      );
      return;
    }

    const markupVersion = root.getAttribute('data-pinch-version');
    const missing = REQUIRED_IDS.filter(function (id) { return !document.getElementById(id); });
    if (markupVersion !== VERSION || missing.length) {
      const recovery = recoveryURL();
      // Both pathname and release must match before this counts as an attempted
      // recovery. An old index.html?build=... must still reach the new pathname.
      if (current.pathname !== recovery.pathname || current.searchParams.get('build') !== recovery.searchParams.get('build')) {
        showLoading('Opening the current Pinch Canvas release…');
        window.location.replace(recovery.href);
        return;
      }
      const explanation = 'The page and startup file must belong to the same release'
        + (missing.length ? '. Missing page elements: ' + missing.join(', ') : '') + '.';
      showFailure(
        'The application files do not match',
        'The page and startup file are still out of sync after opening the release page. Reload the current release, or check the loaded versions in Technical details. An older deployment is not required. Your saved canvas and settings have not been cleared.',
        explanation,
      );
      return;
    }

    import(APP_MODULE_URL).then(function () {
      root.setAttribute('data-app-state', 'ready');
      if (status) status.hidden = true;
      window.dispatchEvent(new CustomEvent('pinchcanvas:ready', { detail: { version: VERSION } }));
    }).catch(startupFailure);
  } catch (error) {
    startupFailure(error);
  }
})();
