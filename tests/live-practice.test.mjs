import test from 'node:test';
import assert from 'node:assert/strict';
import {LivePracticeSession,livePracticeSetup,validateLiveRoutine} from '../live-practice.js';
import {LivePracticeClient} from '../live-practice-client.js';
import {makeHandTrainingDemo,prepareHandRecognizer} from '../personal-hand-training.js';
import {makeMotionSample} from '../motion-fixtures.js';
import {prepareCustomBodyRecognizer} from '../custom-body-recognition.js';
import {Worker as NodeWorker} from 'node:worker_threads';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const handSample=(kind='pinch',variant=1)=>({...makeHandTrainingDemo({kind,variant,label:kind,profileId:'live-profile'}),source:'camera'});
const bodySample=(kind='waving',seed=1)=>makeMotionSample({kind,seed,label:kind,source:'camera',durationMs:2600,cycles:1});
const models={hand:prepareHandRecognizer([handSample(),handSample('fist',2)],{profileId:'live-profile'}),body:prepareCustomBodyRecognizer([bodySample(),bodySample('squats',2)])};
const names={hand:['pinch','fist'],body:['waving','squats']};
const options=(kind,extra={})=>({kind,model:models[kind],now:1000,...extra});
const session=(kind,extra={})=>new LivePracticeSession(options(kind,extra));
function match(s,label,at,{moving=true}={}){s.processMatch({label,start:at-1000,moving},{at,signature:[0,0]});s.processMatch({label,start:at-650,moving},{at:at+350,signature:[0,0]});}
function rest(s,at){for(const offset of [0,350,700])s.processMatch(null,{at:at+offset});}
function frameFor(kind,sample,index,at){
 const row=sample.frames[index];
 if(kind==='hand')return {timestamp:at,source:'camera',sessionId:'live-camera',imageAspect:sample.image_aspect,displayMirrored:true,extractor:sample.extractor,hands:Object.fromEntries(['left','right'].map(side=>[side,row.hands[side]?{...row.hands[side],landmarks:row.hands[side].landmarks.map(p=>({...p,x:1-p.x}))}:null]))};
 return {schema:'pinch.motion.capture-frame.v1',timestamp_ms:at,source:'camera',session_id:'live-camera',participant_count:1,participant_ref:'live-person',image_aspect:sample.image_aspect,display_mirrored:true,extractor:sample.extractor,body:{timestamp_ms:at,landmarks:row.body.landmarks},hands:{left:null,right:null}};
}
for(const kind of ['hand','body']){
 const [a,b]=names[kind];
 test(`${kind}: practice starts without observations or a test result`,()=>{const s=session(kind),v=s.snapshot();assert.equal(v.detections,0);assert.equal(v.bufferCount,0);assert.equal(v.phase,'active');assert.doesNotMatch(JSON.stringify(v),/landmarks|features|frames|participant/);});
 test(`${kind}: original frozen teaching remains unchanged`,()=>{const before=JSON.stringify(models[kind]),s=session(kind);match(s,a,1000);assert.equal(JSON.stringify(models[kind]),before);assert.equal(Object.isFrozen(s.model.training),true);});
 test(`${kind}: one tentative match is uncertain and cannot count`,()=>{const s=session(kind);s.processMatch({label:a,start:0},{at:1000});assert.equal(s.snapshot().status,'uncertain');assert.equal(s.snapshot().detections,0);});
 test(`${kind}: stable matches count once and held poses never repeat`,()=>{const s=session(kind);match(s,a,1000,{moving:false});for(let i=0;i<100;i++)match(s,a,2000+i*500,{moving:false});assert.equal(s.detections,1);assert.equal(s.status,'held');});
 test(`${kind}: unknown flicker cannot release a held static pose`,()=>{const s=session(kind);match(s,a,1000,{moving:false});rest(s,2000);match(s,a,4000,{moving:false});assert.equal(s.detections,1);});
 test(`${kind}: a dynamic rep needs a stable rest interval before repeating`,()=>{const s=session(kind);match(s,a,1000);s.processMatch(null,{at:2000});match(s,a,2200);assert.equal(s.detections,1);rest(s,4000);match(s,a,6000);assert.equal(s.detections,2);});
 test(`${kind}: ambiguous movement never counts or releases a held repetition`,()=>{const s=session(kind);match(s,a,1000);for(let i=0;i<10;i++)s.processMatch(null,{at:2000+i*500,ambiguous:true});match(s,a,8000);assert.equal(s.detections,1);assert.equal(s.events.length,1);});
 test(`${kind}: a different complete movement is observed separately`,()=>{const s=session(kind);match(s,a,1000);match(s,b,3000);assert.equal(s.detections,2);assert.equal(s.counts[a],1);assert.equal(s.counts[b],1);});
 test(`${kind}: changing tentative labels cannot accumulate stability`,()=>{const s=session(kind);for(let i=0;i<10;i++)s.processMatch({label:i%2?a:b,start:0},{at:1000+i*350});assert.equal(s.detections,0);});
 test(`${kind}: a wrong movement cannot advance the routine`,()=>{const s=session(kind,{mode:'routine',routine:[{label:a,reps:2},{label:b,reps:1}]});match(s,b,1000);assert.equal(s.stepReps,0);assert.equal(s.stepIndex,0);assert.equal(s.events[0].counted,false);assert.equal(s.events[0].expected,a);});
 test(`${kind}: requested reps advance in order and complete only the final step`,()=>{const s=session(kind,{mode:'routine',routine:[{label:a,reps:2},{label:b,reps:1}]});match(s,a,1000);assert.equal(s.stepReps,1);rest(s,2000);match(s,a,4000);assert.equal(s.stepIndex,1);assert.equal(s.stepReps,0);match(s,b,6000);assert.equal(s.phase,'complete');match(s,a,9000);assert.equal(s.detections,3);});
 test(`${kind}: adjacent identical steps cannot consume one overlapping repetition`,()=>{const s=session(kind,{mode:'routine',routine:[{label:a,reps:1},{label:a,reps:1}]});match(s,a,1000);match(s,a,3000);assert.equal(s.stepIndex,1);assert.equal(s.phase,'active');rest(s,5000);match(s,a,7000);assert.equal(s.phase,'complete');});
 test(`${kind}: pause keeps completed reps and clears unfinished evidence`,()=>{const s=session(kind,{mode:'routine',routine:[{label:a,reps:3}]});match(s,a,1000);s.buffer.push({fake:true});s.pause('tracking-gap');assert.equal(s.detections,1);assert.equal(s.stepReps,1);assert.equal(s.buffer.length,0);match(s,b,4000);assert.equal(s.detections,1);});
 test(`${kind}: explicit resume preserves progress and repeat lock`,()=>{const s=session(kind,{mode:'routine',routine:[{label:a,reps:3}]});match(s,a,1000,{moving:false});s.pause('tracking-gap');const next=session(kind,{mode:'routine',routine:s.routine,restore:s.snapshot()});match(next,a,5000,{moving:false});assert.equal(next.detections,1);assert.equal(next.stepReps,1);assert.equal(next.buffer.length,0);});
 test(`${kind}: a resumed routine rejects another model or plan`,()=>{const s=session(kind,{mode:'routine',routine:[{label:a,reps:3}]});s.pause();const old=s.snapshot();assert.throws(()=>session(kind,{mode:'routine',routine:[{label:a,reps:4}],restore:old}));assert.throws(()=>session(kind,{mode:'routine',routine:s.routine,restore:{...old,modelId:'other'}}));});
 test(`${kind}: malformed summary cannot inject unbounded counters`,()=>{const s=session(kind);s.pause();for(const bad of [{detections:501},{counts:{[a]:Infinity}},{events:Array(101).fill({})},{elapsedMs:-1},{lastLabel:'untrained'}])assert.throws(()=>session(kind,{restore:{...s.snapshot(),...bad}}));});
 test(`${kind}: elapsed limit ends an idle session`,()=>{const s=session(kind);s.tick(1801000);assert.equal(s.phase,'ended');assert.equal(s.buffer.length,0);});
 test(`${kind}: capture and wall-clock regressions cannot count`,()=>{const s=session(kind);s.tick(1000);s.tick(900);assert.equal(s.phase,'paused');assert.equal(s.detections,0);});
 test(`${kind}: live recognition refuses simulated teaching`,()=>{assert.throws(()=>livePracticeSetup(kind,{...models[kind],source:'simulated'}));});
 test(`${kind}: summary retention and detections have explicit limits`,()=>{const s=session(kind);for(let i=0;i<510;i++){match(s,i%2?a:b,1000+i*2000);}assert.equal(s.detections,500);assert.equal(s.events.length,100);assert.equal(s.phase,'ended');});
 for(const mutation of ['source','extractor','missing','ambiguous','stale','future'])test(`${kind}: ${mutation} input pauses without a detection`,()=>{
  const sample=kind==='hand'?handSample():bodySample(),s=session(kind),f=frameFor(kind,sample,0,1000);
  if(mutation==='source')f.source='replay';if(mutation==='extractor')f.extractor={...f.extractor,version:'other'};
  if(mutation==='missing'){if(kind==='hand')f.hands.right=null;else f.body.landmarks=f.body.landmarks.map(p=>({...p,visibility:0}));}
  if(mutation==='ambiguous')f.participant_count=2;
  s.observe(f,mutation==='stale'?2000:mutation==='future'?900:1000);assert.equal(s.phase,'paused');assert.equal(s.detections,0);assert.equal(s.buffer.length,0);
 });
 test(`${kind}: duplicate detector timestamps cannot add evidence or keep tracking alive`,()=>{const sample=kind==='hand'?handSample():bodySample(),s=session(kind),f=frameFor(kind,sample,0,1000);s.observe(f,1000);s.observe(f,1100);assert.equal(s.buffer.length,1);s.tick(1700);assert.equal(s.phase,'paused');});
 test(`${kind}: changing camera geometry or participant clears the observation window`,()=>{const sample=kind==='hand'?handSample():bodySample(),s=session(kind);s.observe(frameFor(kind,sample,0,1000),1000);const f=frameFor(kind,sample,1,1050);if(kind==='hand')f.imageAspect=1;else f.participant_ref='different-person';s.observe(f,1050);assert.equal(s.phase,'paused');assert.equal(s.buffer.length,0);});
 test(`${kind}: pending detector frames from before countdown completion are ignored`,()=>{const sample=kind==='hand'?handSample():bodySample(),s=session(kind,{now:1100});s.observe(frameFor(kind,sample,0,1000),1100);assert.equal(s.buffer.length,0);assert.equal(s.phase,'active');});
}
for(const invalid of [[],Array.from({length:13},()=>({label:'pinch',reps:1})),[{label:'unknown',reps:1}],[{label:'pinch',reps:0}],[{label:'pinch',reps:31}],[{label:'pinch',reps:1.5}],Array.from({length:5},()=>({label:'pinch',reps:30}))])test('routine rejects invalid or excessive targets '+JSON.stringify(invalid).slice(0,75),()=>assert.throws(()=>validateLiveRoutine(invalid,['pinch'])));
test('routine preserves explicit move order and bounded targets',()=>assert.deepEqual(validateLiveRoutine([{label:'fist',reps:'2'},{label:'pinch',reps:1}],['pinch','fist']),[{label:'fist',reps:2},{label:'pinch',reps:1}]));
test('hand practice only offers the selected trained hand channel',()=>assert.throws(()=>livePracticeSetup('hand',models.hand,'left')));

const turn=()=>new Promise(r=>setImmediate(r));
async function clientFixture(extra={}){
 const workers=[];class Worker{constructor(url,opts){this.url=url;this.opts=opts;this.sent=[];workers.push(this);}postMessage(v){this.sent.push(v);}terminate(){this.terminated=true;}}
 const c=new LivePracticeClient({Worker,clock:()=>1000,...extra}),setup=options('hand'),p=c.start(setup);await turn();const w=workers[0];
 if(w){w.onmessage({data:{request:w.sent[0].request,state:session('hand').snapshot()}});await p;}return {c,w,workers,setup,p};
}
test('worker starts once and source data is absent from visible state',async()=>{const {c,w}=await clientFixture();assert.equal(w.opts.type,'module');assert.match(String(w.url),/live-practice-worker\.js$/);assert.equal(c.active,true);assert.doesNotMatch(JSON.stringify(c.snapshot()),/landmarks|features/);c.dispose();});
test('worker backpressure coalesces the latest observation in each time bucket',async()=>{const {c,w}=await clientFixture();for(let i=0;i<100;i++)c.observe({timestamp:i});assert.equal(w.sent.length,2);assert.equal(c.pending.frames.length,1);assert.equal(c.pending.frames[0].frame.timestamp,99);w.onmessage({data:{request:w.sent[1].request,state:c.snapshot()}});await turn();assert.equal(w.sent.length,3);assert.equal(w.sent[2].frames[0].frame.timestamp,99);c.dispose();});
test('a busy worker retains bounded time-spaced observations instead of inventing a capture gap',async()=>{const {c,w}=await clientFixture();let now=1000;c.clock=()=>now;c.observe({timestamp:now});for(let i=1;i<=20;i++){now+=50;c.observe({timestamp:now});}assert.equal(c.pending.frames.length,20);w.onmessage({data:{request:w.sent[1].request,state:c.snapshot()}});await turn();assert.equal(w.sent[2].frames.length,20);assert.equal(w.sent[2].frames[0].now,1050);assert.equal(w.sent[2].frames.at(-1).now,2000);c.dispose();});
test('an overfull observation batch pauses and excludes an in-flight late result',async()=>{const {c,w}=await clientFixture();let now=1000;c.clock=()=>now;c.observe({timestamp:now});const request=w.sent.at(-1).request,state=c.snapshot();for(let i=0;i<40;i++){now+=50;c.observe({timestamp:now});}assert.equal(c.state.phase,'paused');assert.equal(c.pending,null);assert.equal(w.terminated,true);w.onmessage({data:{request,state:{...state,detections:1,counts:{...state.counts,pinch:1}}}});await turn();assert.equal(c.state.detections,0);});
test('End fences an in-flight recognition result and terminates its worker',async()=>{const {c,w}=await clientFixture();c.observe({timestamp:1000});const request=w.sent.at(-1).request,state=c.snapshot();c.end();w.onmessage({data:{request,state:{...state,detections:1,counts:{...state.counts,pinch:1}}}});await turn();assert.equal(c.state.detections,0);assert.equal(c.state.phase,'ended');assert.equal(w.terminated,true);});
test('model changes exclude an uncommitted recognized movement',async()=>{let valid=true;const {c,w}=await clientFixture({validateCurrent:async()=>valid});valid=false;c.observe({timestamp:1000});const state=c.snapshot();w.onmessage({data:{request:w.sent.at(-1).request,state:{...state,detections:1,counts:{...state.counts,pinch:1}}}});await turn();assert.equal(c.state.detections,0);assert.equal(c.state.phase,'ended');});
test('pause during an asynchronous teaching check cannot commit a late rep',async()=>{let resolve;let checks=0;const {c,w}=await clientFixture({validateCurrent:()=>++checks===1?true:new Promise(r=>resolve=r)});c.observe({timestamp:1000});const state=c.snapshot();w.onmessage({data:{request:w.sent.at(-1).request,state:{...state,detections:1,counts:{...state.counts,pinch:1}}}});await turn();c.pause('focus-loss');resolve(true);await turn();assert.equal(c.state.detections,0);assert.equal(c.state.phase,'paused');});
test('cancel while checking teaching prevents a late worker start',async()=>{let resolve;let created=0;const c=new LivePracticeClient({Worker:class{constructor(){created++;}},validateCurrent:()=>new Promise(r=>resolve=r)});const p=c.start(options('hand'));c.pause('camera-stop');resolve(true);await p;assert.equal(created,0);assert.equal(c.active,false);});
test('worker failure preserves completed progress as a resumable summary',async()=>{const {c,w}=await clientFixture();w.onerror();assert.equal(c.state.phase,'paused');assert.equal(c.state.detections,0);assert.equal(c.resumable,true);assert.equal(w.terminated,true);});
test('practice export contains session summaries without skeletons or model features',async()=>{const {c}=await clientFixture();const report=JSON.parse(c.export());assert.equal(report.contract,'pinch.live-practice.v1');assert.doesNotMatch(JSON.stringify(report),/landmarks|features|frames|bufferCount|windowMs/);c.dispose();});
test('the first tracking timeout begins after worker readiness',async()=>{const {c}=await clientFixture();c.tick(1601);assert.equal(c.state.phase,'paused');assert.equal(c.state.detections,0);});
test('model initialization cannot make the first fresh camera observation stale',()=>{const s=session('body'),sample=bodySample();s.observe(frameFor('body',sample,0,5000),5000);assert.equal(s.phase,'active');assert.equal(s.buffer.length,1);s.tick(5601);assert.equal(s.phase,'paused');});

// Real feature extraction and unchanged DTW metrics, using fresh camera-shaped input.
for(const kind of ['hand','body'])test(`${kind}: the continuous window classifies fresh synthetic camera geometry`,()=>{
 const sample=kind==='hand'?handSample('pinch',99):bodySample('waving',99),s=session(kind),duration=sample.frames.at(-1).t_ms;
 // Complete movement, then hold its endpoint while the second stable window is checked.
 for(let at=0;at<=duration+4000;at+=50){const index=Math.min(sample.frames.length-1,Math.floor(at/duration*(sample.frames.length-1)));s.observe(frameFor(kind,sample,index,1000+at),1000+at);}
 assert.equal(s.phase,'active');assert.ok(s.detections>=1,JSON.stringify({kind,status:s.status,label:s.label,detail:s.detail}));assert.ok(s.counts[names[kind][0]]>=1);assert.equal(s.detections,1);
});
for(const kind of ['hand','body'])for(const preroll of [0,75,175,450,900])test(`${kind}: complete movement survives ${preroll} ms of pre-roll and irregular camera cadence`,()=>{
 const sample=kind==='hand'?handSample('pinch',99):bodySample('waving',99),idle=kind==='hand'?handSample('open',99):bodySample('standing',99),s=session(kind),duration=sample.frames.at(-1).t_ms;
 let n=0;for(let at=0;at<=preroll+duration+3000;at+=[50,51,48,60][n++%4]){const active=at>=preroll,input=active?sample:idle,index=active?Math.min(sample.frames.length-1,Math.floor((at-preroll)/duration*(sample.frames.length-1))):0;s.observe(frameFor(kind,input,index,1000+at),1000+at);}
 assert.equal(s.phase,'active');assert.equal(s.detections,1,JSON.stringify({kind,preroll,status:s.status,label:s.label,detail:s.detail}));assert.equal(s.counts[names[kind][0]],1);
});
for(const kind of ['hand','body'])test(`${kind}: real continuous geometry rejects a wrong routine move then finishes the requested sequence`,()=>{
 const [a,b]=names[kind],s=session(kind,{mode:'routine',routine:[{label:a,reps:1},{label:b,reps:1}]});let at=1000;
 for(const [phase,label]of [b,a,b].entries()){
  const sample=kind==='hand'?handSample(label,99+phase):bodySample(label,99+phase),duration=sample.frames.at(-1).t_ms,start=at;
  for(;at-start<duration+6000;at+=50){const index=Math.min(sample.frames.length-1,Math.floor((at-start)/duration*(sample.frames.length-1)));s.observe(frameFor(kind,sample,index,at),at);if(s.detections===phase+1){at+=50;break;}}
  assert.equal(s.detections,phase+1,JSON.stringify({kind,phase,label,status:s.status,detail:s.detail}));
  if(phase===0){assert.equal(s.stepIndex,0);assert.equal(s.stepReps,0);}if(phase===1)assert.equal(s.stepIndex,1);
 }
 assert.equal(s.phase,'complete');assert.equal(s.stepIndex,2);assert.equal(s.events.filter(e=>e.counted).length,2);
});
for(const offset of [10,30,45,70,120])test(`body routine transitions tolerate fractional cadence and ${offset} ms camera phase offset`,()=>{
 const sample=(kind,seed)=>makeMotionSample({kind,seed,label:kind==='waving'?'Wave':'Squat',source:'camera',durationMs:2600,cycles:1});
 const model=prepareCustomBodyRecognizer([sample('waving',10),sample('waving',11),sample('squats',30),sample('squats',31)]),s=new LivePracticeSession({kind:'body',model,mode:'routine',routine:[{label:'Wave',reps:1},{label:'Squat',reps:1}],now:1000});let at=1000,n=0;
 for(const [phase,kind]of ['squats','waving','squats'].entries()){
  const p=sample(kind,99),start=at-offset;let end=null;
  for(;at-start<10000;at+=[50.4,49.2,51.5,48.8][n++%4]){const index=Math.min(p.frames.length-1,Math.floor((at-start)/2600*(p.frames.length-1)));s.observe(frameFor('body',p,index,at),at);if(s.detections===phase+1){end??=at;if(at-end>=75){at+=50;break;}}}
  assert.equal(s.detections,phase+1,JSON.stringify({offset,phase,status:s.status,counts:s.counts}));
 }
 assert.equal(s.phase,'complete');assert.equal(s.stepIndex,2);
});
test('deferred batch observations preserve a continuous body movement across a long worker computation',()=>{
 const sample=bodySample('waving',99),s=session('body'),rows=sample.frames;
 for(let offset=0;offset<rows.length;offset+=16){const chunk=rows.slice(offset,offset+16);for(let i=0;i<chunk.length;i++){const at=1000+chunk[i].t_ms;s.observe(frameFor('body',sample,offset+i,at),at,i<chunk.length-1);}}
 for(let at=3650;at<=4500;at+=50)s.observe(frameFor('body',sample,rows.length-1,at),at);
 assert.equal(s.phase,'active');assert.equal(s.counts.waving,1);assert.equal(s.interruptions,0);
});
test('the actual recognition worker handles 100 templates and bounded observation batches',{timeout:30000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'live-worker-test-')),wrapper=join(dir,'worker.mjs'),workerURL=new URL('../live-practice-worker.js',import.meta.url).href;
 await writeFile(wrapper,`import {parentPort} from 'node:worker_threads';globalThis.self={postMessage:data=>parentPort.postMessage(data)};await import(${JSON.stringify(workerURL)});parentPort.on('message',data=>self.onmessage({data}));`);
 class Worker{constructor(){this.inner=new NodeWorker(pathToFileURL(wrapper));this.inner.on('message',data=>this.onmessage?.({data}));this.inner.on('error',e=>this.onerror?.(e));}postMessage(v){this.inner.postMessage(v);}terminate(){return this.inner.terminate();}}
 const model=prepareCustomBodyRecognizer(Array.from({length:100},(_,i)=>bodySample('waving',i+1))),input=bodySample('waving',999);let now=1000;
 const c=new LivePracticeClient({Worker,clock:()=>now});const idle=async()=>{const until=performance.now()+15000;while(c.inflight&&performance.now()<until)await new Promise(r=>setTimeout(r,2));assert.equal(c.inflight,null);assert.equal(c.state.phase,'active',c.state.reason);};
 try{
  await c.start({kind:'body',model});
  const timeline=Array.from({length:85},(_,i)=>Math.min(input.frames.length-1,i));
  for(let start=0;start<timeline.length;start+=16){for(let i=start;i<Math.min(start+16,timeline.length);i++){now=1000+i*50;c.observe(frameFor('body',input,timeline[i],now));}await idle();}
  assert.equal(c.state.detections,1);assert.equal(c.state.counts.waving,1);assert.equal(c.state.interruptions,0);assert.ok(c.state.bufferCount<=340);
 }finally{c.dispose();await rm(dir,{recursive:true,force:true});}
});
for(const kind of ['hand','body'])for(const name of kind==='hand'?['pinch','wave']:['waving','squats'])for(const pauseMs of [600,1000])test(`${kind}: two ${name} reps with ${pauseMs} ms observed reset complete a routine`,()=>{
 const make=seed=>kind==='hand'?handSample(name,seed):bodySample(name,seed),sample=make(99),model=kind==='hand'?prepareHandRecognizer([make(1),make(2)],{profileId:'live-profile'}):prepareCustomBodyRecognizer([make(1),make(2)]),s=new LivePracticeSession({kind,model,mode:'routine',routine:[{label:name,reps:2}],now:1000});let at=1000;
 const duration=sample.frames.at(-1).t_ms;
 for(let rep=0;rep<2;rep++){const start=at;for(;at-start<duration+5000;at+=50){const index=Math.min(sample.frames.length-1,Math.floor((at-start)/duration*(sample.frames.length-1)));s.observe(frameFor(kind,sample,index,at),at);if(rep===0&&at-start>=duration+pauseMs){at+=50;break;}if(rep===1&&s.phase==='complete')break;}}
 assert.equal(s.phase,'complete',JSON.stringify({kind,name,pauseMs,status:s.status,counts:s.counts}));assert.equal(s.counts[name],2);assert.equal(s.stepIndex,1);
});
for(const movement of ['carry','rotate'])test(`a held static fist cannot become another rep through ${movement}`,()=>{
 const make=seed=>handSample('fist',seed),sample=make(99),model=prepareHandRecognizer([make(1),make(2)],{profileId:'live-profile'}),s=new LivePracticeSession({kind:'hand',model,now:1000});
 for(let t=0;t<=7000;t+=50){const frame=frameFor('hand',sample,Math.min(sample.frames.length-1,Math.floor(t/50)),1000+t),amount=Math.min(1,Math.max(0,(t-2500)/2000)),points=frame.hands.right.landmarks,wrist=points[0],angle=amount*.6;
  frame.hands.right.landmarks=points.map(p=>{if(movement==='carry')return {...p,x:p.x+amount*.12};const x=(p.x-wrist.x)*frame.imageAspect,y=p.y-wrist.y;return {...p,x:wrist.x+(x*Math.cos(angle)-y*Math.sin(angle))/frame.imageAspect,y:wrist.y+x*Math.sin(angle)+y*Math.cos(angle)};});
  s.observe(frame,1000+t);
 }
 assert.equal(s.phase,'active');assert.equal(s.counts.fist,1);assert.equal(s.detections,1);
});
for(const resetMs of [600,1000])test(`a fresh static fist episode counts after ${resetMs} ms of an open-hand reset`,()=>{
 const fist=handSample('fist',99),open=handSample('open',99),model=prepareHandRecognizer([handSample('fist',1),handSample('fist',2)],{profileId:'live-profile'}),s=new LivePracticeSession({kind:'hand',model,mode:'routine',routine:[{label:'fist',reps:2}],now:1000});let at=1000;
 for(const [sample,length]of [[fist,2300],[open,resetMs],[fist,5000]]){const start=at;for(;at-start<length;at+=50){s.observe(frameFor('hand',sample,Math.min(sample.frames.length-1,Math.floor((at-start)/50)),at),at);if(s.phase==='complete')break;}if(s.phase==='complete')break;}
 assert.equal(s.phase,'complete',JSON.stringify(s.snapshot()));assert.equal(s.counts.fist,2);
});
