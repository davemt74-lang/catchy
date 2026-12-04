export function practiceSummary(state, program) {
  if (!['complete', 'ended'].includes(state?.phase)) return null;
  return {
    session_id: state.sessionId,
    kind: state.kind,
    channel: state.hand,
    mode: state.mode,
    status: state.phase === 'complete' ? 'completed' : 'ended',
    started_at: state.startedAt,
    elapsed_ms: Math.round(state.elapsedMs),
    interruptions: state.interruptions,
    recognized: Object.entries(state.counts).filter(([, count]) => count > 0)
      .map(([label, detections]) => ({label, detections})),
    routine: state.routine.map(({label, reps}, index) => ({
      label, reps, counted: index < state.stepIndex ? reps : index === state.stepIndex ? state.stepReps : 0,
    })),
    ...(program?{program}:{}),
  };
}

export function suggestedTrainingRoutine(sessions, taught, channel) {
  const names = new Set(taught);
  for (const session of sessions) {
    if (session.channel !== channel) continue;
    const available = session.routine.filter(step => names.has(step.label));
    const unfinished = available.filter(step => step.counted < step.reps);
    const steps = unfinished.length ? unfinished.map(step => ({label: step.label, reps: step.reps - step.counted})) : available;
    const candidates = steps.length ? steps : session.recognized.filter(row => names.has(row.label))
      .map(row => ({label: row.label, reps: row.detections}));
    const routine = new Map();
    for (const {label, reps} of candidates) {
      if (!routine.has(label)) routine.set(label, {label, reps: Math.min(3, reps)});
      if (routine.size === 3) break;
    }
    if (routine.size) return [...routine.values()];
  }
  return [];
}

/** Retry only terminal summaries belonging to the signed-in account and editor. */
export class TrainingHistory {
  constructor({client, accountId, kind, storage}) {
    Object.assign(this, {client, accountId, kind, storage});
    this.prefix = `vision-lab-training-pending-v1:${accountId}:${kind}:`;
    this.pending = new Map();
    this.volatile = new Set();
    this.closed = false;
    try {
      for (let i = 0; i < storage.length; i++) {
        const key = storage.key(i);
        if (!key?.startsWith(this.prefix)) continue;
        try {
          const item = JSON.parse(storage.getItem(key));
          if (item?.kind === kind && key === this.prefix + item.session_id) this.pending.set(item.session_id, item);
        } catch { /* Practice can still save if one retry record cannot be read. */ }
      }
    } catch { /* Storage may be disabled. Keep unsent work in memory for this visit. */ }
  }

  enqueue(state, program) {
    if (this.closed) return;
    const summary = practiceSummary(state,program);
    if (!summary || summary.kind !== this.kind || this.pending.has(summary.session_id)) return;
    this.pending.set(summary.session_id, summary);
    try { this.storage.setItem(this.prefix + summary.session_id, JSON.stringify(summary)); }
    catch { this.volatile.add(summary.session_id); }
  }

  read(section, cursor) {
    const data = {account_id: this.accountId, kind: this.kind};
    if (cursor !== null) data[section === 'history' ? 'before' : 'offset'] = cursor;
    return this.client.request(`training_${section}`, data, 'GET');
  }

  flush() {
    this.sending ??= this.sendPending().finally(() => { this.sending = null; });
    return this.sending;
  }

  async sendPending() {
    let failure = null;
    for (const [id, summary] of this.pending) {
      if (this.closed) break;
      try {
        const data = {account_id: this.accountId, summary};
        let result;
        try { result = await this.client.request('save_training_session', data); }
        catch (error) {
          if (error.code !== 'invalid_csrf' || this.closed) throw error;
          const session = await this.client.refresh();
          if (session.user?.id !== this.accountId || this.closed) throw error;
          result = await this.client.request('save_training_session', data);
        }
        if (result.saved_session_id !== id) throw Error('The server could not confirm this save.');
        this.pending.delete(id);
        this.volatile.delete(id);
        try { this.storage.removeItem(this.prefix + id); }
        catch { /* A replay is safe if the browser could not remove its retry record. */ }
      } catch (error) {
        failure ??= error;
        if (!['invalid_training_summary', 'invalid_training_kind', 'invalid_input', 'training_session_conflict'].includes(error.code)) break;
      }
    }
    return failure;
  }

  close() { this.closed = true; }
}
