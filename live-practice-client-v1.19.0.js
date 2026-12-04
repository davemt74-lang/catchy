/** One worker/request and at most 32 time-coalesced pending observations. */
export class LivePracticeClient {
  constructor({onChange=()=>{},onFinish=()=>{},isCurrent=()=>true,validateStart=async()=>true,validateCurrent=async()=>true,Worker=globalThis.Worker,clock=()=>performance.now()}={}) {
    Object.assign(this,{onChange,onFinish,isCurrent,validateStart,validateCurrent,Worker,clock});this.state=null;this.worker=null;this.generation=0;this.serial=0;this.inflight=null;this.pending=null;this.lastTick=0;this.options=null;this.starting=false;this.examples=[];
  }
  get active(){return this.starting||this.state?.phase==='active';}
  get resumable(){return this.state?.phase==='paused';}
  snapshot(){return this.state?structuredClone(this.state):null;}
  emit(){this.onChange(this.snapshot());}
  kill(){++this.generation;clearTimeout(this.timeout);this.worker?.terminate();this.worker=null;this.inflight=null;this.pending=null;this.starting=false;this.resolveStart?.();this.resolveStart=null;}
  async start(options,{resume=false}={}) {
    if(this.active)throw Error('Practice is already running.');
    const restore=resume&&this.resumable?this.snapshot():null;
    this.kill();this.options=structuredClone(options);this.state=restore;this.error='';this.starting=true;
    if(!restore)this.examples=[];
    const generation=this.generation;
    let valid=false,problem;try{valid=(!options.program||await this.validateStart())&&await this.validateCurrent();}catch(error){problem=error;}
    if(generation!==this.generation)return;
    if(!valid||!this.isCurrent()){this.starting=false;throw problem||Error('Teaching or camera context changed. Refresh the saved examples before starting practice.');}
    if(!this.Worker){this.starting=false;throw Error('Live practice needs browser worker support.');}
    try{this.worker=new this.Worker(new URL('./live-practice-worker-v1.19.0.js',import.meta.url),{type:'module'});}catch(error){this.starting=false;throw error;}
    this.worker.onmessage=event=>this.receive(event.data,generation);
    this.worker.onerror=()=>{if(generation!==this.generation)return;this.pause('Recognition worker could not load. Start a fresh practice session.');};
    const promise=new Promise(resolve=>{this.resolveStart=resolve;});
    this.send({type:'start',options:{...this.options,restore,captured:this.examples.length},now:this.clock()});this.emit();await promise;
  }
  send(message) {
    if(!this.worker||this.inflight)return;
    const request=++this.serial,generation=this.generation;this.inflight=request;
    clearTimeout(this.timeout);this.timeout=setTimeout(()=>{if(generation===this.generation)this.pause('Recognition took too long. Resume when the browser is ready.');},10000);
    this.worker.postMessage({...message,request});
  }
  async receive(message,generation) {
    if(generation!==this.generation||message.request!==this.inflight)return;
    if(message.error){this.pause(message.error);return;}
    const state=message.state;
    if(!this.isCurrent()){this.end('Teaching or practice context changed. Start a new session.');return;}
    if(state.detections>(state.sessionId===this.state?.sessionId?this.state.detections:0)){
      let valid=false;try{valid=await this.validateCurrent();}catch{/* Keep the last verified summary. */}
      if(generation!==this.generation)return;
      if(!valid){this.end('Saved teaching changed or could not be checked. This unfinished match was excluded. Start a new session.');return;}
    }
    if(this.starting){this.readyAt=this.clock();this.lastObservationAt=null;}
    if(this.options?.captureExamples&&message.examples?.length)this.examples.push(...message.examples);
    clearTimeout(this.timeout);this.inflight=null;this.state=state;this.starting=false;this.resolveStart?.();this.resolveStart=null;this.emit();
    if(state.phase!=='active') {
      this.kill();
      if(state.phase==='complete'||state.phase==='ended')this.emitFinish();
      return;
    }
    const next=this.pending;this.pending=null;if(next)this.send(next);
  }
  observe(frame) {
    if(!this.active||!this.worker||this.starting)return;
    const row={frame,now:this.clock()};
    this.lastObservationAt=row.now;
    if(!this.inflight){this.send({type:'frames',frames:[row]});return;}
    this.pending??={type:'frames',frames:[],bucketAt:-Infinity};
    const rows=this.pending.frames;
    if(rows.length&&row.now-this.pending.bucketAt<45){rows[rows.length-1]=row;return;}
    if(rows.length>=32){this.pause('Recognition fell behind the live camera. The unfinished movement was excluded. Resume when the browser is ready.');return;}
    rows.push(row);this.pending.bucketAt=row.now;
  }
  tick(now=this.clock()) {
    if(!this.active)return;
    if(!this.isCurrent()){this.end('Teaching or practice context changed. Start a new session.');return;}
    if(!this.starting&&now-(this.lastObservationAt??this.readyAt)>600){this.pause('tracking-gap');return;}
    if(this.inflight||now-this.lastTick<200)return;this.lastTick=now;this.send({type:'tick',now});
  }
  pause(reason='Practice paused.') {
    const had=this.active;this.kill();
    if(this.state&&had){this.state={...this.state,phase:'paused',status:'paused',label:null,bufferCount:0,interruptions:this.state.interruptions+1,reason:String(reason).slice(0,160),detail:'Practice paused: '+String(reason).replaceAll('-', ' ')+'. Completed reps are kept. Resume after your countdown; the unfinished movement was discarded.'};}
    else if(!this.state)this.error=String(reason).slice(0,300);
    this.emit();
  }
  end(reason='Practice ended.') {
    this.kill();if(this.state)this.state={...this.state,phase:'ended',status:'ended',label:null,bufferCount:0,reason:String(reason).slice(0,160),detail:reason};this.emit();
  }
  finish() {
    if(!['active','paused'].includes(this.state?.phase))return;
    this.end();
    this.emitFinish();
  }
  emitFinish() {
    const examples=this.examples;this.examples=[];
    this.onFinish(this.snapshot(),{program:this.options?.program,examples});
  }
  export(){if(!this.state)throw Error('Start a practice session first.');const {bufferCount,windowMs,...summary}=this.snapshot();return JSON.stringify(summary,null,2);}
  dispose(){this.examples=[];this.end('Page closed.');}
}
