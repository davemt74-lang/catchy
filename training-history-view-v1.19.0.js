import { AccountClient } from './account-api-v1.19.0.js';
import { accountContext } from './account-context-v1.19.0.js';
import { TrainingHistory, suggestedTrainingRoutine } from './training-history-v1.19.0.js';

function element(tag, text) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  return node;
}

function button(label, action) {
  const node = element('button', label);
  node.type = 'button';
  node.addEventListener('click', action);
  return node;
}

const channels = {left: 'Left hand', right: 'Right hand', both: 'Both hands'};
const date = new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'});

function sessionRow(session, share) {
  const type = session.mode === 'free' ? 'Free practice' : session.status === 'completed' ? 'Completed routine' : 'Ended routine';
  const channel = session.channel ? ` · ${channels[session.channel]}` : '';
  const row = element('details');
  row.append(element('summary', `${date.format(new Date(session.started_at))} · ${type}${channel}`));
  if(session.program)row.append(element('p',session.program.name+' · v'+session.program.revision));
  const seconds = Math.floor(session.elapsed_ms / 1000);
  row.append(element('p', `${Math.floor(seconds / 60)} min ${seconds % 60} sec · ${session.detections} detections · ${session.interruptions} pauses`));
  if (session.routine.length) {
    const steps = element('ol');
    for (const step of session.routine) steps.append(element('li', `${step.label} · ${step.counted}/${step.reps} reps`));
    row.append(steps);
  }
  if (session.recognized.length) row.append(element('p', 'Recognized movements · '+session.recognized.map(item => `${item.label} (${item.detections})`).join(', ')));
  if(share&&session.status==='completed'&&session.program?.assignment_id){
    const status=element('p');status.setAttribute('role','status');
    const action=button(session.shared?'Stop sharing this result':'Share result with trainer',async()=>{
      action.disabled=true;
      try{const result=await share(session);session.shared=result.shared;action.textContent=session.shared?'Stop sharing this result':'Share result with trainer';status.textContent=session.shared?'Workout result shared with your trainer.':'Workout result is private.';}
      catch(error){status.textContent=error.message;}
      finally{action.disabled=false;}
    });
    row.append(action,status);
  }
  return row;
}

function movementRow(movement) {
  const channel = movement.channel ? ` · ${channels[movement.channel]}` : '';
  const reps = movement.target_reps ? ` · ${movement.counted_reps}/${movement.target_reps} routine reps` : '';
  return element('p', `${movement.label}${channel} · ${movement.detections} detections in ${movement.sessions} session${movement.sessions === 1 ? '' : 's'}${reps}`);
}

export class TrainingHistoryView {
  constructor(host, kind, onRoutine, share) {
    if (!accountContext.user) return;
    const client = new AccountClient();
    client.session = accountContext;
    let storage;
    try { storage = window.localStorage; } catch { /* Retry remains available for this visit. */ }
    this.history = new TrainingHistory({client, kind, accountId: accountContext.user.id, storage});
    this.details = element('details');
    this.details.className = 'live-practice live-history';
    this.details.dataset.trainingHistory = '';
    this.heading = element('summary', 'Training history');
    this.details.append(this.heading);
    this.syncStatus = element('p');
    this.syncStatus.setAttribute('role', 'status');
    this.retry = button('Retry saving', () => this.sync());
    this.retry.hidden = true;
    this.reload = button('Refresh history', () => this.refresh());
    this.details.append(this.syncStatus, this.retry, this.reload);
    this.sections = {
      history: this.addSection('Saved sessions', 'Load more sessions', 'sessions', 'next_before', session=>sessionRow(session,share)),
      progress: this.addSection('Movement progress', 'Load more movements', 'movements', 'next_offset', movementRow),
    };
    this.suggestion = element('p');
    this.use = button('Use suggested routine', () => {
      if (!this.locked && this.routine?.length) onRoutine(this.routine);
    });
    this.use.hidden = true;
    this.details.append(this.suggestion, this.use);
    host.after(this.details);
    this.details.addEventListener('toggle', () => { if (this.details.open) this.refresh(); });
    this.online = () => this.sync();
    window.addEventListener('online', this.online);
    window.addEventListener('pagehide', () => {
      this.history.close();
      window.removeEventListener('online', this.online);
    }, {once: true});
    queueMicrotask(this.online);
  }

  addSection(title, moreLabel, list, next, render) {
    const host = element('section');
    const status = element('p');
    status.setAttribute('role', 'status');
    const rows = element('div');
    rows.dataset[list] = '';
    const name = list === 'sessions' ? 'history' : 'progress';
    const section = {list, next, render, rows, status, data: [], cursor: null};
    section.more = button(moreLabel, () => this.load(name, section.cursor));
    section.more.hidden = true;
    host.append(element('h3', title), status, rows, section.more);
    this.details.append(host);
    return section;
  }

  refresh() {
    if (this.history.closed) return;
    this.revision = (this.revision || 0) + 1;
    this.load('history');
    this.load('progress');
  }

  async load(name, cursor = null) {
    const section = this.sections[name];
    const revision = this.revision;
    section.more.disabled = true;
    section.status.textContent = 'Loading…';
    try {
      const result = await this.history.read(name, cursor);
      if (this.history.closed || revision !== this.revision) return;
      const entries = result[section.list];
      section.data = cursor === null ? entries : section.data.concat(entries);
      section.cursor = result[section.next];
      if (cursor === null) section.rows.replaceChildren();
      section.rows.append(...entries.map(section.render));
      section.status.textContent = section.data.length ? '' : name === 'history' ? 'Complete a routine or end practice to save your first session.' : 'Movement progress appears after a saved session.';
      section.more.hidden = !section.cursor;
      if (name === 'history') this.renderSuggestion();
    } catch (error) {
      if (!this.history.closed && revision === this.revision) section.status.textContent = error.message;
    } finally {
      if (revision === this.revision) section.more.disabled = false;
    }
  }

  save(state, program) {
    this.history?.enqueue(state,program);
    this.sync();
  }

  async sync() {
    if (!this.history || this.history.closed || !this.history.pending.size || this.syncing) return;
    this.syncing = true;
    this.retry.hidden = true;
    this.heading.textContent = 'Training history · Saving…';
    this.syncStatus.textContent = 'Saving training session…';
    const error = await this.history.flush();
    this.syncing = false;
    if (this.history.closed) return;
    this.retry.hidden = !error;
    this.heading.textContent = error ? 'Training history · Save pending' : 'Training history · Saved';
    this.syncStatus.textContent = error ? (this.history.volatile.size ? `${error.message} Keep this page open to retry.` : `${error.message} Pending summaries will retry when you reconnect or reopen this editor.`) : 'Training session saved to your account.';
    if (this.details.open) this.refresh();
    if (!error && this.history.pending.size) this.sync();
  }

  setRoutineContext(key, labels, channel, locked) {
    if (!this.history || (this.key === key && this.locked === locked)) return;
    Object.assign(this, {key, labels, channel, locked});
    this.renderSuggestion();
  }

  renderSuggestion() {
    this.routine = suggestedTrainingRoutine(this.sections.history.data, this.labels || [], this.channel);
    this.use.hidden = !this.routine.length;
    this.use.disabled = this.locked;
    this.suggestion.textContent = this.routine.length ? 'Suggested next routine · '+this.routine.map(step => `${step.label} × ${step.reps}`).join(', ') : '';
  }
}
