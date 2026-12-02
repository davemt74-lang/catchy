/** Private evaluation summaries. Skeleton attempts never become training data. */
export const EVALUATION_CONTRACT = 'pinch.motion.evaluation.v1';
export const EVALUATION_STORAGE_KEY = 'pinch-motion-evaluations-v1';
const copy = value => JSON.parse(JSON.stringify(value));
const uuid = () => globalThis.crypto.randomUUID();
const allowedExpected = new Set(['positive', 'standing', 'walking', 'waving', 'squats', 'partial', 'held-open']);
const finite = value => typeof value === 'number' && Number.isFinite(value);
const modelReference = model => model?.modelId || model?.model_id || model?.id;

export class EvaluationLedger {
  constructor({ storage = globalThis.localStorage, clock = () => new Date().toISOString(), id = uuid } = {}) {
    this.storage = storage; this.clock = clock; this.id = id; this.error = null; this.runs = []; this.current = null;
    try {
      const raw = storage?.getItem(EVALUATION_STORAGE_KEY);
      if (raw) {
        if (raw.length > 2_000_000) throw new Error('Evaluation record exceeds the size limit.');
        const parsed = JSON.parse(raw);
        if (parsed?.contract !== EVALUATION_CONTRACT || !Array.isArray(parsed.runs) || parsed.runs.length > 40) throw new Error('Stored evaluation record is not supported.');
        for (const run of parsed.runs) {
          if (typeof run.run_id !== 'string' || typeof run.model_id !== 'string' || !Array.isArray(run.attempts) || run.attempts.length > 200
            || !['camera','simulated'].includes(run.source) || !run.attempts.every(validAttempt)) throw new Error('Stored evaluation record is malformed.');
        }
        this.runs = parsed.runs;
      }
    } catch (error) { this.error = error; }
  }
  _persist() {
    if (!this.storage) { this.error = new Error('Evaluation storage is unavailable. Export results before leaving.'); return false; }
    try {
      const text = JSON.stringify({contract:EVALUATION_CONTRACT,runs:this.runs});
      if (text.length > 2_000_000) throw new Error('Evaluation history is full. Export results before beginning another run.');
      this.storage.setItem(EVALUATION_STORAGE_KEY,text); this.error = null; return true;
    } catch (error) { this.error = error; return false; }
  }
  begin(model,{source = 'camera',device = '',browser = ''} = {}) {
    const modelId = modelReference(model);
    if (!modelId || !['camera','simulated'].includes(source)) throw new Error('A frozen model and explicit source are required.');
    const run = {run_id:this.id(),model_id:modelId,started_at:this.clock(),source,
      evidence:source === 'camera' ? 'physical-camera-attempts' : 'simulated-functional-checks',
      device:String(device).slice(0,120),browser:String(browser).slice(0,500),
      model:copy(model),attempts:[]};
    this.runs.push(run); if (this.runs.length > 40) this.runs.shift(); this.current = run;
    this._persist(); return copy(run);
  }
  record({attemptId,expected,expectedReps = 0,count = 0,accepted = false,score = null,state = 'unknown',reason = '',durationMs = 0,source,interrupted = false}) {
    if (!this.current) throw new Error('Freeze a recognizer before evaluating.');
    if (source !== this.current.source) throw new Error('Evaluation source does not match this frozen run.');
    const attempt = {attempt_id:attemptId,expected,expected_reps:expectedReps,count,accepted,
      score,state,reason:String(reason).slice(0,300),duration_ms:Math.round(durationMs),source,interrupted,
      completed_at:this.clock()};
    if (!validAttempt(attempt)) throw new Error('Evaluation attempt is malformed.');
    const existing = this.current.attempts.find(item=>item.attempt_id===attemptId);
    if (existing) {
      if (JSON.stringify({...existing,completed_at:''}) !== JSON.stringify({...attempt,completed_at:''})) throw new Error('This attempt ID already has a different result.');
      return copy(existing);
    }
    if (this.current.attempts.length >= 200) throw new Error('This evaluation run is full. Export it and prepare a new run.');
    this.current.attempts.push(attempt); this._persist(); return copy(attempt);
  }
  summary(run = this.current) {
    const attempts = run?.attempts || [], valid = attempts.filter(a=>!a.interrupted);
    const positives = valid.filter(a=>a.expected==='positive'), negatives = valid.filter(a=>a.expected!=='positive');
    return {positiveAttempts:positives.length,positiveHits:positives.filter(a=>a.accepted).length,
      negativeAttempts:negatives.length,falsePositives:negatives.filter(a=>a.accepted).length,
      interrupted:attempts.length-valid.length,exactSets:positives.filter(a=>a.expected_reps===10 && a.count===10).length,
      source:run?.source || null,runId:run?.run_id || null,modelId:run?.model_id || null,
      negativeCategories:[...new Set(negatives.map(a=>a.expected))]};
  }
  export() { return JSON.stringify({contract:EVALUATION_CONTRACT,exported_at:this.clock(),runs:this.runs},null,2); }
}

function validAttempt(a) {
  return a && typeof a.attempt_id === 'string' && a.attempt_id.length>0 && a.attempt_id.length<=128
    && allowedExpected.has(a.expected) && Number.isInteger(a.expected_reps) && a.expected_reps>=0 && a.expected_reps<=100
    && Number.isInteger(a.count) && a.count>=0 && a.count<=1000 && typeof a.accepted==='boolean'
    && (a.score===null || finite(a.score) && a.score>=0 && a.score<=1)
    && ['recognized','unknown','rejected'].includes(a.state) && typeof a.reason==='string'
    && finite(a.duration_ms) && a.duration_ms>=0 && a.duration_ms<=120000
    && ['camera','simulated'].includes(a.source) && typeof a.interrupted==='boolean'
    && typeof a.completed_at==='string';
}
