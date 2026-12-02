import { validateComparisonReport } from './motion-comparison-v1.19.0.js';

/** Guidance uses existing 2D report measurements. It never grades physical
 * technique, creates observations, changes recognition or writes training. */
export function guideBodyPractice(input) {
  const report = validateComparisonReport(input);
  const base = { title: 'Body practice', observation: '', adjustment: '', kind: null, side: 'attempt', timeMs: null,
    source: report.origin, boundary: 'Compare with your own recorded reference. These are 2D image measurements, not a physical technique assessment.' };
  if (report.status !== 'compared') {
    const gap = report.suggestions[0];
    return { ...base, title: 'Get a complete, clear movement first', kind: 'capture-quality', side: gap?.side || 'attempt', timeMs: gap?.start_ms ?? null,
      observation: gap?.reason || 'A complete closed, open and closed cycle was not observed.',
      adjustment: 'Keep your whole body visible. Start closed, open arms and legs, then return closed before stopping.' };
  }
  const differences = [], open = report.alignment.find(row => row.phase === 'open');
  for (const row of report.differences.joints) {
    const threshold = row.unit === 'degrees' ? 12 : row.unit === 'shoulder widths' ? .3 : .18;
    const direction = row.delta > 0 ? 'higher' : 'lower';
    differences.push({ strength: Math.abs(row.delta) / threshold, kind: row.metric, timeMs: open.attempt_ms,
      observation: `Across the open phase, ${row.label.toLowerCase()} averaged ${row.attempt.toFixed(2)} ${row.unit}; reference ${row.reference.toFixed(2)}.`,
      adjustment: row.metric.endsWith('Arm') ? `Try matching the ${row.metric.startsWith('left') ? 'left' : 'right'} wrist height in your example; it was ${direction} in this take.`
        : row.metric === 'legRatio' ? `Try ${row.delta > 0 ? 'less' : 'more'} ankle separation during the open phase, closer to your example.`
          : 'Inspect the open phase and try matching the visible limb angle in your own example.' });
  }
  for (const row of report.differences.timing) {
    if (row.phase === 'complete-cycle') continue;
    const phase = row.phase === 'returning' ? 'return' : row.phase;
    const at = report.alignment.find(value => value.phase === ({opening:'start',open:'open',returning:'return'})[row.phase]);
    differences.push({ strength: Math.abs(row.delta_ms) / Math.max(150, row.reference_ms * .25), kind: `timing-${row.phase}`, timeMs: at.attempt_ms,
      observation: `The ${phase} phase lasted ${(row.attempt_ms/1000).toFixed(2)} s; reference ${(row.reference_ms/1000).toFixed(2)} s.`,
      adjustment: `Try a ${row.delta_ms > 0 ? 'shorter' : 'longer'} ${phase} phase, closer to your example's timing.` });
  }
  const arms = report.differences.arm_timing;
  if (arms) differences.push({ strength: Math.abs(arms.delta_ms) / 150, kind: 'arm-arrival', timeMs: open.attempt_ms,
    observation: `The right-minus-left arm arrival difference was ${Math.round(arms.attempt_ms)} ms; reference ${Math.round(arms.reference_ms)} ms.`,
    adjustment: 'Try matching the relative timing of your two arms in the reference.' });
  differences.sort((a,b)=>b.strength-a.strength);
  if (differences[0].strength < 1) return { ...base, title: 'Movement close to your reference', observation: 'The measured differences stayed within the practice cue thresholds.', adjustment: 'Repeat naturally to check consistency. This does not certify camera accuracy or physical form.' };
  const first = differences[0];
  return { ...base, title: 'One adjustment to try', observation: first.observation, adjustment: first.adjustment, kind: first.kind, timeMs: first.timeMs };
}

const key = report => `${report.origin}/${report.algorithm}/${report.reference.evidence_fingerprint}/${report.selected.reference_cycle}`;
/** Bounded, tab-local result summaries. Replaying, importing, changing the
 * selected attempt cycle or pressing Compare again cannot add fresh attempts. */
export class BodyPracticeSession {
  constructor() { this.rows = []; this.seen = new Set(); }
  record(input, { loadedFrom, attemptOrigin } = {}) {
    const report = validateComparisonReport(input), origin = report.origin === 'camera' ? 'live-capture' : 'simulated';
    if (loadedFrom !== origin || attemptOrigin !== origin) return false;
    const scope = key(report), attempt = report.attempt.evidence_fingerprint;
    const identity=scope+'/'+attempt;
    if(this.seen.has(identity)||this.seen.size>=100)return false;
    this.seen.add(identity);
    const timing = report.differences.timing.find(row=>row.phase==='complete-cycle');
    this.rows.push({ scope, attempt, status: report.status, timingErrorMs: timing ? Math.abs(timing.delta_ms) : null,
      cue: guideBodyPractice(report).kind });
    this.rows = this.rows.slice(-100); return true;
  }
  progress(input) {
    const report = validateComparisonReport(input), rows = this.rows.filter(row=>row.scope===key(report)).slice(-20);
    const complete = rows.filter(row=>row.status==='compared'), mean = group => Math.round(group.reduce((sum,row)=>sum+row.timingErrorMs,0)/group.length);
    const last = complete.slice(-3), previous = complete.slice(-6,-3);
    const repeated = new Map(); for(const row of rows.slice(-5))if(row.cue)repeated.set(row.cue,(repeated.get(row.cue)||0)+1);
    const common = [...repeated].sort((a,b)=>b[1]-a[1])[0];
    return { count: rows.length, complete: complete.length,
      text: complete.length >= 6 ? `Cycle timing difference from this reference: recent 3 average ${mean(last)} ms; previous 3 average ${mean(previous)} ms.`
        : `${rows.length} fresh ${report.origin==='simulated'?'simulated':'camera'} attempt${rows.length===1?'':'s'} this session; ${complete.length} complete comparisons. Six complete attempts enable a timing trend.`,
      suggestion: common?.[1] >= 3 ? 'The same difference has repeated. If this is your natural movement, teach another clear reference in Motion Capture, then practice against it.' : null };
  }
  clear(input) { const scope=key(validateComparisonReport(input));this.rows=this.rows.filter(row=>row.scope!==scope); }
}
