import assert from 'node:assert/strict';
import test from 'node:test';
import { LivePracticeClient } from '../live-practice-client.js';
import { practiceSummary, suggestedTrainingRoutine, TrainingHistory } from '../training-history.js';

function state(overrides = {}) {
  return {
    sessionId: 'd823dd20-81f0-4415-b9ce-858d2ba7cd72', kind: 'hand', hand: 'right', mode: 'routine',
    phase: 'ended', startedAt: '2026-12-03T12:15:20.035Z', elapsedMs: 24903.4, interruptions: 2,
    counts: {Pinch: 4, Fist: 2, Unseen: 0}, routine: [{label:'Pinch',reps:3},{label:'Fist',reps:3},{label:'Pinch',reps:2}],
    stepIndex: 1, stepReps: 1, events: [{number: 1, at: 'fixture'}], frames: ['private'], ...overrides,
  };
}

function storage() {
  const items = new Map();
  return {
    get length() { return items.size; }, key: index => [...items.keys()][index],
    setItem: (key, value) => items.set(key, value), getItem: key => items.get(key), removeItem: key => items.delete(key),
  };
}

test('terminal summary separates detections, counted reps, and repetitions still due', () => {
  const result = practiceSummary(state());
  assert.deepEqual(result.routine.map(step => step.counted), [3,1,0]);
  assert.deepEqual(result.recognized, [{label:'Pinch',detections:4},{label:'Fist',detections:2}]);
  assert.equal(result.elapsed_ms, 24903);
  assert.equal(result.interruptions, 2);
  assert.doesNotMatch(JSON.stringify(result), /"events"|"frames"|landmarks|"model"|"profile"/);
  assert.equal(practiceSummary(state({phase:'paused'})), null);
  assert.equal(practiceSummary(state({phase:'active'})), null);
  const complete = practiceSummary(state({phase:'complete',stepIndex:3,stepReps:0}));
  assert.equal(complete.status,'completed');
  assert.deepEqual(complete.routine.map(step => step.counted),[3,3,2]);
});

test('suggestions prioritize missed targets with available teaching and match the channel', () => {
  const previous = practiceSummary(state());
  const sameNameOtherHand = {...previous,channel:'left',routine:[{label:'Pinch',reps:10,counted:0}]};
  const suggestion = suggestedTrainingRoutine([sameNameOtherHand,previous],['Pinch','Fist'],'right');
  assert.deepEqual(suggestion,[{label:'Fist',reps:2},{label:'Pinch',reps:2}]);
  assert.deepEqual(suggestedTrainingRoutine([previous],['Unknown'],'right'),[]);
  const free = {...previous,routine:[],recognized:['Fist','A','B','C'].map(label => ({label,detections:50}))};
  assert.deepEqual(suggestedTrainingRoutine([free],['Fist','A','B','C'],'right'),
    ['Fist','A','B'].map(label => ({label,reps:3})));
});

test('pending work survives a lost response and reload under its original account and editor', async () => {
  const saved = storage(), calls = [];
  let connected = false;
  const client = {request: async (action, data, method) => {
    calls.push({action,data,method});
    if (!connected) throw Error('offline');
    return {saved_session_id:data.summary?.session_id};
  }};
  const session = state();
  const outbox = new TrainingHistory({client,accountId:'alice',kind:'hand',storage:saved});
  outbox.enqueue(session);
  outbox.enqueue(session);
  assert.equal(saved.length,1);
  assert.match((await outbox.flush()).message,/offline/);
  outbox.close();
  assert.equal(saved.length,1);

  const other = new TrainingHistory({client,accountId:'bob',kind:'hand',storage:saved});
  assert.equal(other.pending.size,0);
  const body = new TrainingHistory({client,accountId:'alice',kind:'body',storage:saved});
  assert.equal(body.pending.size,0);
  const reopened = new TrainingHistory({client,accountId:'alice',kind:'hand',storage:saved});
  assert.equal(reopened.pending.size,1);
  connected = true;
  await Promise.all([reopened.flush(),reopened.flush()]);
  assert.equal(saved.length,0);
  assert.equal(calls.length,2);
  assert.deepEqual(calls[0],calls[1]);
  await reopened.read('history','12');
  await reopened.read('progress','20');
  assert.deepEqual(calls.slice(2).map(row => row.data),[
    {account_id:'alice',kind:'hand',before:'12'}, {account_id:'alice',kind:'hand',offset:'20'},
  ]);
});

test('retry refreshes CSRF only for the same account', async () => {
  let retries = 0, active = 'bob';
  const client = {
    request: async (action,{summary}) => {
      retries++;
      if (retries < 3) throw Object.assign(new Error('stale'),{code:'invalid_csrf'});
      return {saved_session_id:summary.session_id};
    },
    refresh: async () => ({user:{id:active}}),
  };
  const outbox = new TrainingHistory({client,accountId:'alice',kind:'hand',storage:storage()});
  outbox.enqueue(state());
  assert.match((await outbox.flush()).message,/stale/);
  assert.equal(retries,1);
  assert.equal(outbox.pending.size,1);
  active = 'alice';
  assert.equal(await outbox.flush(),null);
  assert.equal(retries,3);
  assert.equal(outbox.pending.size,0);
});

test('disabled browser storage still allows an in-page retry', async () => {
  const outbox = new TrainingHistory({client:{request:async (action,{summary}) => ({saved_session_id:summary.session_id})},accountId:'alice',kind:'hand'});
  outbox.enqueue(state());
  assert.equal(outbox.volatile.size,1);
  await outbox.flush();
  assert.equal(outbox.volatile.size,0);
  assert.equal(outbox.pending.size,0);
});

test('explicit End saves once, while cancellation, teaching changes and page disposal do not', () => {
  const finished = [];
  const practice = new LivePracticeClient({onFinish: final => finished.push(final)});
  practice.finish();
  practice.state = state({phase:'active'});
  practice.end('Teaching changed.');
  practice.state = state({phase:'active'});
  practice.dispose();
  practice.state = state({phase:'paused'});
  practice.finish();
  practice.finish();
  practice.dispose();
  assert.equal(finished.length,1);
  assert.equal(finished[0].phase,'ended');
  assert.equal(finished[0].interruptions,2);
});

test('worker completion saves once after validating the final observations', async () => {
  const finished = [];
  const practice = new LivePracticeClient({onFinish: final => finished.push(final)});
  const terminal = state({phase:'complete',stepIndex:3,detections:8});
  practice.inflight = 5;
  await practice.receive({request:5,state:terminal},0);
  await practice.receive({request:5,state:terminal},0);
  practice.finish();
  assert.equal(finished.length,1);
  assert.equal(finished[0].phase,'complete');
});
