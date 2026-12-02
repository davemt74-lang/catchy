import test from 'node:test';
import assert from 'node:assert/strict';
import { RecordingCountdown, countdownSeconds, mountRecordingCountdown, COUNTDOWN_KEY } from '../recording-countdown.js';

const settle = () => new Promise(resolve => setImmediate(resolve));
function harness(options = {}) {
  let now = 0, ready = true, current = true;
  const starts = [], changes = [], canceled = [], errors = [];
  const timer = new RecordingCountdown({ clock: () => now, isCurrent: () => current,
    readiness: () => ({ ready, message: 'Show your hands.' }), onStart: request => starts.push({ ...request, now }),
    onChange: state => changes.push(state), onCancel: reason => canceled.push(reason), onError: error => errors.push(error), ...options });
  return { timer, starts, changes, canceled, errors, at(value) { now = value; timer.tick(now); },
    ready(value) { ready = value; }, current(value) { current = value; } };
}

test('delay accepts only whole seconds 1–30', () => {
  for (const value of [1, 3, 30, '7']) assert.equal(countdownSeconds(value), Number(value));
  for (const value of ['', ' ', null, undefined, false, true, 0, -1, 31, 1.5, 'abc', Infinity, NaN, [], {}])
    assert.equal(countdownSeconds(value), null);
});
for (const delay of [1, 3, 12, 30]) test(`${delay}s countdown never starts capture early and starts once`, async () => {
  const h = harness(); h.timer.request({ seconds: delay, kind: 'example', context: { profileId: 'mine' } });
  h.at(delay * 1000 - 1); await settle(); assert.equal(h.starts.length, 0); assert.equal(h.timer.snapshot().remaining, 1);
  h.at(delay * 1000); h.at(delay * 1000 + 1); h.at(delay * 1000 + 2); await settle();
  assert.equal(h.starts.length, 1); assert.equal(h.starts[0].kind, 'example'); assert.equal(h.timer.active, false);
});
test('both examples and fresh test attempts take the same countdown path', async () => {
  const h = harness();
  for (const kind of ['example', 'attempt']) {
    h.timer.request({ seconds: 1, kind }); h.at(h.starts.length ? 2000 : 1000); await settle();
  }
  assert.deepEqual(h.starts.map(r => r.kind), ['example', 'attempt']);
});
test('zero waits for valid tracking rather than recording missing frames', async () => {
  const h = harness(); h.ready(false); h.timer.request({ seconds: 3, kind: 'example' });
  h.at(3000); await settle(); assert.equal(h.starts.length, 0); assert.equal(h.timer.snapshot().phase, 'waiting');
  assert.equal(h.timer.snapshot().message, 'Show your hands.');
  h.ready(true); h.at(9000); await settle(); assert.equal(h.starts.length, 1);
});
test('missing tracking times out after 15s and late tracking cannot resurrect the request', async () => {
  const h = harness(); h.ready(false); h.timer.request({ seconds: 1 });
  h.at(15999); assert.equal(h.timer.active, true);
  h.at(16000); h.ready(true); h.at(16001); await settle();
  assert.equal(h.starts.length, 0); assert.equal(h.timer.active, false); assert.match(h.canceled[0], /Nothing was recorded/);
});
test('a suspended animation loop cannot start an expired request', async () => {
  const h = harness(); h.timer.request({ seconds: 3 }); h.at(25000); await settle();
  assert.equal(h.starts.length, 0); assert.equal(h.canceled.length, 1);
});
test('Cancel and repeated cancellation leave no start callback', async () => {
  const h = harness(); h.timer.request({ seconds: 3 }); h.at(2000);
  assert.equal(h.timer.cancel(), true); assert.equal(h.timer.cancel(), false); h.at(4000); await settle();
  assert.equal(h.starts.length, 0); assert.equal(h.canceled.length, 1);
});
test('camera/profile/session/model changes invalidate the countdown', async () => {
  const h = harness(); h.timer.request({ seconds: 3 }); h.current(false); h.at(1000); h.current(true); h.at(3000); await settle();
  assert.equal(h.starts.length, 0); assert.match(h.canceled[0], /camera or profile changed/);
});
test('cancel at the zero boundary fences an already scheduled start microtask', async () => {
  const h = harness(); h.timer.request({ seconds: 1 }); h.at(1000); h.timer.cancel(); await settle();
  assert.equal(h.starts.length, 0);
});
test('cancel during async startup cannot close or replace a newer countdown', async () => {
  let finish;
  const h = harness({ onStart: () => new Promise(resolve => { finish = resolve; }) });
  h.timer.request({ seconds: 1 }); h.at(1000); await settle(); h.timer.cancel();
  h.timer.request({ seconds: 30, kind: 'attempt' }); finish(); await settle();
  assert.equal(h.timer.snapshot().kind, 'attempt'); assert.equal(h.timer.snapshot().phase, 'counting');
});
test('start failure surfaces once and permits a new user request', async () => {
  const h = harness({ onStart: () => { throw Error('camera stopped'); } });
  h.timer.request({ seconds: 1 }); h.at(1000); await settle(); h.at(2000);
  assert.equal(h.errors.length, 1); assert.equal(h.timer.active, false);
  assert.doesNotThrow(() => h.timer.request({ seconds: 2 }));
});
test('multiple clicks cannot queue duplicate starts', async () => {
  const h = harness(); h.timer.request({ seconds: 1 });
  assert.throws(() => h.timer.request({ seconds: 1 }), /already running/);
  h.at(1000); await settle(); assert.equal(h.starts.length, 1);
});

class Target {
  constructor() { this.events = new Map(); this.hidden = false; this.value = ''; this.textContent = ''; }
  addEventListener(type, fn) { if (!this.events.has(type)) this.events.set(type, new Set()); this.events.get(type).add(fn); }
  removeEventListener(type, fn) { this.events.get(type)?.delete(fn); }
  dispatch(type, detail = {}) { for (const fn of [...this.events.get(type) || []]) fn({ target: this, ...detail }); }
}
function ui(saved = null, blocked = false) {
  const inputs = [new Target(), new Target()], ids = new Map();
  for (const id of ['recording-countdown', 'countdown-title', 'countdown-value', 'countdown-detail', 'cancel-countdown']) ids.set(id, new Target());
  const doc = Object.assign(new Target(), { querySelectorAll: () => inputs, getElementById: id => ids.get(id) });
  const storage = new Map(saved === null ? [] : [[COUNTDOWN_KEY, saved]]);
  const win = Object.assign(new Target(), { localStorage: { getItem: key => { if (blocked) throw Error('blocked'); return storage.get(key) ?? null; },
    setItem: (key, value) => { if (blocked) throw Error('blocked'); storage.set(key, value); } } });
  const errors = [], starts = []; let now = 0;
  const control = mountRecordingCountdown({ document: doc, window: win, clock: () => now,
    onStart: request => starts.push(request), onError: error => errors.push(error) });
  return { inputs, ids, doc, win, control, errors, starts, storage, at(value) { now = value; control.timer.tick(now); } };
}
test('default and saved delays sync between Record and Try it controls', () => {
  const a = ui(); assert.equal(a.control.seconds, 3); assert.equal(a.inputs[1].value, '3');
  a.inputs[0].value = '12'; a.inputs[0].dispatch('change');
  assert.equal(a.control.seconds, 12); assert.equal(a.inputs[1].value, '12'); assert.equal(a.storage.get(COUNTDOWN_KEY), '12');
  assert.equal(ui(a.storage.get(COUNTDOWN_KEY)).control.seconds, 12);
});
test('invalid setting does not replace the saved delay', () => {
  const h = ui('7'); h.inputs[0].value = '0'; h.inputs[0].dispatch('change');
  assert.equal(h.control.seconds, 7); assert.equal(h.inputs[0].value, '7'); assert.equal(h.errors.length, 1);
  for (const value of ['junk', '0', '31', '2.5']) assert.equal(ui(value).control.seconds, 3);
});
test('storage denial keeps a working visit-only timer and reports persistence failure', () => {
  const h = ui(null, true); assert.equal(h.control.seconds, 3);
  h.inputs[0].value = '5'; h.inputs[0].dispatch('change'); assert.equal(h.control.seconds, 5); assert.match(h.errors[0].message, /could not save/);
});
test('countdown locks settings, shows whole seconds and offers a working Cancel button', async () => {
  const h = ui(); h.control.timer.request({ seconds: 3, kind: 'example' });
  assert.equal(h.inputs[0].disabled, true); assert.equal(h.ids.get('countdown-value').textContent, '3');
  h.inputs[0].value = '12'; h.inputs[0].dispatch('change'); assert.equal(h.control.seconds, 3);
  h.at(1050); assert.equal(h.ids.get('countdown-value').textContent, '2');
  h.ids.get('cancel-countdown').dispatch('click'); h.at(4000); await settle();
  assert.equal(h.starts.length, 0); assert.equal(h.ids.get('recording-countdown').hidden, true); assert.equal(h.inputs[0].disabled, false);
});
for (const event of ['blur', 'pagehide', 'visibilitychange']) test(`${event} cancels before frames can be captured`, async () => {
  const h = ui(); h.control.timer.request({ seconds: 3 });
  if (event === 'visibilitychange') { h.doc.hidden = true; h.doc.dispatch(event); } else h.win.dispatch(event);
  h.at(4000); await settle(); assert.equal(h.starts.length, 0); assert.equal(h.control.timer.active, false);
});
test('another tab updates future delay without altering the countdown already requested', async () => {
  const h = ui(); h.control.timer.request({ seconds: 3 }); h.win.dispatch('storage', { key: COUNTDOWN_KEY, newValue: '9' });
  assert.equal(h.control.seconds, 9); assert.equal(h.control.timer.snapshot().seconds, 3);
  h.at(3000); await settle(); assert.equal(h.starts.length, 1); assert.equal(h.inputs[0].value, '9');
});
test('dispose removes lifecycle and preference listeners and cancels pending work', async () => {
  const h = ui(); h.control.timer.request({ seconds: 3 }); h.control.dispose(); h.at(4000); await settle();
  assert.equal(h.starts.length, 0); assert.equal(h.win.events.get('blur').size, 0);
  assert.equal(h.doc.events.get('visibilitychange').size, 0); assert.equal(h.inputs[0].events.get('change').size, 0);
});
