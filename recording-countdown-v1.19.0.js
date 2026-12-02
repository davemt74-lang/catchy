export const COUNTDOWN_KEY = 'pinch-recording-countdown-seconds-v1';
export const DEFAULT_COUNTDOWN_SECONDS = 3;
export function countdownSeconds(value) {
  if (value === '' || value === null || !['string', 'number'].includes(typeof value)) return null;
  const seconds = Number(value);
  return Number.isInteger(seconds) && seconds >= 1 && seconds <= 30 ? seconds : null;
}

/** A user request owns one countdown and at most one start. No frames are
 * recorded here. The camera recorder starts only after the delay and readiness
 * check, and must still validate its own fresh frame at that boundary. */
export class RecordingCountdown {
  constructor({ clock = () => performance.now(), isCurrent = () => true,
    readiness = () => ({ ready: true }), onStart = () => {}, onChange = () => {},
    onCancel = () => {}, onError = () => {}, waitMs = 15000 } = {}) {
    Object.assign(this, { clock, isCurrent, readiness, onStart, onChange, onCancel, onError, waitMs });
    this.state = null; this.generation = 0;
  }
  get active() { return !!this.state; }
  get pending() { return !!this.state && this.state.phase !== 'starting'; }
  snapshot(now = this.clock()) {
    return this.state ? { ...this.state, remaining: Math.max(0, Math.ceil((this.state.deadline - now) / 1000)) }
      : { phase: 'idle', remaining: 0 };
  }
  request({ seconds, kind, context } = {}) {
    if (this.active) throw new Error('A recording countdown is already running.');
    if (countdownSeconds(seconds) === null) throw new Error('Set the countdown to a whole number from 1 to 30 seconds.');
    this.generation++;
    this.state = { phase: 'counting', kind, context, seconds: Number(seconds),
      deadline: this.clock() + Number(seconds) * 1000, message: 'Get into position. Nothing is recording yet.' };
    this.onChange(this.snapshot());
  }
  tick(now = this.clock()) {
    if (!this.pending) return;
    if (!this.isCurrent(this.state.context)) { this.cancel('The camera or profile changed. Start again when ready.'); return; }
    if (now < this.state.deadline) { this.onChange(this.snapshot(now)); return; }
    if (now - this.state.deadline >= this.waitMs) {
      this.cancel('Tracking was not ready. Nothing was recorded. Adjust your position and start again.'); return;
    }
    const ready = this.readiness(this.state.context);
    if (!ready.ready) {
      this.state.phase = 'waiting'; this.state.message = ready.message || 'Waiting for clear tracking. Nothing is recording yet.';
      this.onChange(this.snapshot(now)); return;
    }
    this.state.phase = 'starting'; this.state.message = 'Starting recording…';
    const request = this.state, generation = this.generation;
    this.onChange(this.snapshot(now));
    Promise.resolve().then(() => {
      if (generation !== this.generation) return;
      if (!this.isCurrent(request.context)) throw new Error('The camera or profile changed. Start again when ready.');
      return this.onStart(request);
    }).then(() => {
      if (generation !== this.generation) return;
      this.state = null; this.onChange(this.snapshot());
    }, error => {
      if (generation !== this.generation) return;
      this.state = null; this.onChange(this.snapshot()); this.onError(error);
    });
  }
  cancel(reason = 'Countdown canceled. Nothing was recorded.') {
    if (!this.active) return false;
    this.generation++; this.state = null; this.onChange(this.snapshot()); this.onCancel(reason); return true;
  }
}

/** Both editors share the same saved delay. Browser camera permission remains
 * a browser operation; pressing Record is the explicit recording request. */
export function mountRecordingCountdown({ document: doc = document, window: win = window, ...options } = {}) {
  const inputs = [...doc.querySelectorAll('[data-recording-delay-input]')];
  const panel = doc.getElementById('recording-countdown');
  let seconds = DEFAULT_COUNTDOWN_SECONDS, lastPaint = '';
  try { seconds = countdownSeconds(win.localStorage.getItem(COUNTDOWN_KEY)) ?? seconds; } catch { /* Session default. */ }
  const syncInputs = () => { for (const input of inputs) { input.value = String(seconds); input.disabled = timer.active; } };
  const timer = new RecordingCountdown({ ...options, onChange: state => {
    panel.hidden = state.phase === 'idle' || state.phase === 'starting';
    const paint = `${state.phase}:${state.remaining}:${state.message}`;
    if (paint !== lastPaint) {
      lastPaint = paint;
      doc.getElementById('countdown-title').textContent = state.phase === 'waiting' ? 'Waiting for tracking' : 'Recording starts in';
      doc.getElementById('countdown-value').textContent = state.phase === 'waiting' ? '…' : String(state.remaining);
      doc.getElementById('countdown-detail').textContent = state.message || '';
      syncInputs(); options.onChange?.(state);
    }
  } });
  const change = event => {
    const next = countdownSeconds(event.target.value);
    if (timer.active) { syncInputs(); return; }
    if (next === null) { syncInputs(); options.onError?.(new Error('Set the countdown to a whole number from 1 to 30 seconds.')); return; }
    seconds = next; syncInputs();
    try { win.localStorage.setItem(COUNTDOWN_KEY, String(seconds)); }
    catch { options.onError?.(new Error('Countdown changed for this visit; the browser could not save it.')); }
  };
  const cancel = () => timer.cancel();
  const away = () => timer.cancel('Countdown canceled while the page was away. Nothing was recorded.');
  const visibility = () => { if (doc.hidden) away(); };
  const storage = event => {
    if (event.key === COUNTDOWN_KEY) { seconds = countdownSeconds(event.newValue) ?? DEFAULT_COUNTDOWN_SECONDS; syncInputs(); }
  };
  for (const input of inputs) input.addEventListener('change', change);
  doc.getElementById('cancel-countdown').addEventListener('click', cancel);
  win.addEventListener('blur', away); win.addEventListener('pagehide', away);
  doc.addEventListener('visibilitychange', visibility); win.addEventListener('storage', storage);
  syncInputs();
  return { timer, get seconds() { return seconds; }, dispose() {
    timer.cancel('Page closed. Nothing was recorded.');
    for (const input of inputs) input.removeEventListener('change', change);
    doc.getElementById('cancel-countdown').removeEventListener('click', cancel);
    win.removeEventListener('blur', away); win.removeEventListener('pagehide', away);
    doc.removeEventListener('visibilitychange', visibility); win.removeEventListener('storage', storage);
  } };
}
