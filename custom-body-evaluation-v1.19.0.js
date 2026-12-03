import { validReliabilityEvidence } from './movement-reliability-v1.19.0.js';
import { validValidationTag } from './guided-validation-v1.19.0.js';
const KEY='pinch-custom-body-evaluations-v1';
const contract='pinch.body.custom-evaluations.v1';
const finite=v=>typeof v==='number'&&Number.isFinite(v);
const id=v=>typeof v==='string'&&v.length>0&&v.length<=128&&!/[\u0000-\u001f\u007f]/.test(v);
const label=v=>typeof v==='string'&&v.trim()&&v.length<=80&&!/[\u0000-\u001f\u007f]/.test(v);
const fields=['attemptId','modelId','source','expectedKind','expectedLabel','recognizedLabel','nearestLabel','similarity','interrupted','reason','durationMs','createdAt'];
function valid(row){return row&&typeof row==='object'&&Object.keys(row).every(k=>fields.includes(k)||k==='reliability'||k==='validation')&&(!Object.hasOwn(row,'reliability')||validReliabilityEvidence(row.reliability))&&(!Object.hasOwn(row,'validation')||validValidationTag(row.validation))&&fields.every(k=>Object.hasOwn(row,k))&&id(row.attemptId)&&id(row.modelId)&&['camera','simulated'].includes(row.source)
  &&['positive','negative'].includes(row.expectedKind)&&(row.expectedKind==='positive'?label(row.expectedLabel):row.expectedLabel===null)
  &&(row.recognizedLabel===null||label(row.recognizedLabel))&&(row.nearestLabel===null||label(row.nearestLabel))&&finite(row.similarity)&&row.similarity>=0&&row.similarity<=1
  &&typeof row.interrupted==='boolean'&&(!row.interrupted||row.recognizedLabel===null)&&typeof row.reason==='string'&&row.reason.length<=300&&finite(row.durationMs)&&row.durationMs>=0&&row.durationMs<=15000&&typeof row.createdAt==='string'&&Number.isFinite(Date.parse(row.createdAt));}
/** Result summaries only. Persisting a result has no teaching or action authority. */
export class CustomBodyEvaluation {
  constructor({storage,clock=()=>new Date().toISOString()}={}){this.storage=storage;this.clock=clock;this.rows=[];this.error=null;this.readOnly=false;
    try{this.storage=storage===undefined?globalThis.localStorage:storage;const raw=this.storage?.getItem(KEY);if(raw){if(raw.length>4500000)throw new Error('Custom result history is too large.');const data=JSON.parse(raw);if(data.contract!==contract||!Array.isArray(data.rows)||data.rows.length>200||!data.rows.every(valid))throw new Error('Custom result history is invalid. Export the current visit results before leaving.');this.rows=data.rows;}}
    catch(error){this.error=error;this.readOnly=true;}
  }
  record(input){const row={...structuredClone(input),createdAt:this.clock()};if(!valid(row))throw new Error('The custom recognition summary is invalid.');const previous=this.rows.find(v=>v.attemptId===row.attemptId&&v.modelId===row.modelId);if(previous){const a={...previous,createdAt:''},b={...row,createdAt:''};if(fields.some(k=>k!=='createdAt'&&a[k]!==b[k])||JSON.stringify(a.reliability)!==JSON.stringify(b.reliability)||JSON.stringify(a.validation)!==JSON.stringify(b.validation))throw new Error('This attempt already has a different result.');return structuredClone(previous);}
    this.rows.push(row);this.rows=this.rows.slice(-200);try{if(this.readOnly)throw new Error('Saved history could not be read; current visit results are available by Export.');if(!this.storage)throw new Error('Result storage is unavailable; export before leaving.');this.storage.setItem(KEY,JSON.stringify({contract,rows:this.rows}));this.error=null;}catch(error){this.error=error;}return structuredClone(row);
  }
  summary(model){const seen=new Set(),rows=this.rows.filter(row=>row.modelId===model?.model_id&&row.source===model?.source&&!seen.has(row.attemptId)&&seen.add(row.attemptId));
    const complete=rows.filter(r=>!r.interrupted),positive=complete.filter(r=>r.expectedKind==='positive'),negative=complete.filter(r=>r.expectedKind==='negative');
    const correct=positive.filter(r=>r.recognizedLabel===r.expectedLabel).length;
    const confusions=positive.filter(r=>r.recognizedLabel!==null&&r.recognizedLabel!==r.expectedLabel);
    return {rows:structuredClone(rows),positiveAttempts:positive.length,positiveHits:correct,missed:positive.length-correct,negativeAttempts:negative.length,falsePositives:negative.filter(r=>r.recognizedLabel!==null).length,confused:confusions.length,interrupted:rows.length-complete.length,
      suggestion:positive.length-correct>=2?'Several fresh attempts missed the intended movement. Teach a clearer natural variation, then test again with fresh takes.':null};
  }
  export(){return JSON.stringify({contract,rows:this.rows},null,2);}
}
