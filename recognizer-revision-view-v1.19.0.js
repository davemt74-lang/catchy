import { buildRecognizerDraft } from './recognizer-revision-v1.19.0.js';
import { programVersionId } from './training-program-v1.19.0.js';

function el(tag,text) {
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  return node;
}

function button(label,action,key) {
  const node=el('button',label);
  node.type='button';
  node.addEventListener('click',action);
  if(key)node.dataset[key]='';
  return node;
}

function field(label,input) {
  const node=el('label',label);
  node.append(input);
  return node;
}

export class RecognizerRevisionView {
  constructor(routines,reviewHost) {
    this.routines=routines;
    this.selected=new Set();
    this.keep=button('Keep in training memory',()=>routines.run(()=>this.keepReview()),'revisionKeep');
    this.compare=button('Compare this take',()=>routines.run(()=>this.compareReview()),'revisionCompare');
    this.keep.hidden=true;
    this.compare.hidden=true;
    reviewHost.append(this.keep,this.compare);
    window.addEventListener('pagehide',()=>this.clear(),{once:true});
  }

  clear() {
    this.review=null;
    this.fresh=null;
    this.sample=null;
    this.program=null;
    this.state=null;
    this.pending=null;
    this.selected.clear();
    this.keep.hidden=this.compare.hidden=true;
    this.cancelWorker?.();
  }

  reviewed(sample,ready) {
    this.sample=ready?sample:null;
    this.keep.hidden=!(ready&&this.review&&sample?.sample_id===this.review.id);
    this.compare.hidden=!(ready&&this.isFreshSample(sample));
    this.keep.disabled=this.compare.disabled=!!this.routines.working;
  }

  isFreshSample(sample) {
    return !!(this.fresh?.sampleId&&sample?.sample_id===this.fresh.sampleId);
  }

  recordingStarted(sampleId) {
    if(this.fresh){
      this.fresh.sampleId=sampleId;
      this.fresh.takeId=programVersionId();
      this.fresh.result=null;
    }
    this.review=null;
  }

  async openExample(program,exampleId) {
    const host=this.routines;
    host.requireIdle();
    host.teaching=null;
    this.fresh=null;
    const take=await host.request('example',{example_id:exampleId},'GET');
    if(host.closed||host.current!==program)return;
    this.review={programId:program.id,id:take.example.id};
    await host.actions.review(take);
  }

  async keepReview() {
    if(!this.review||this.sample?.sample_id!==this.review.id)return;
    const host=this.routines;
    await host.request('keep_example',{program_id:this.review.programId,example_id:this.review.id,keep:true});
    if(host.closed)return;
    this.selected.add(this.review.id);
    this.review=null;
    host.actions.finishComparison();
    host.status.textContent='Reviewed take kept in training memory.';
    await host.loadReview();
  }

  exampleActions(panel,program,item) {
    const host=this.routines;
    if(!item.reviewed_at)return;
    const select=el('input');
    select.type='checkbox';
    select.dataset.revisionExample=item.id;
    select.checked=this.selected.has(item.id);
    select.addEventListener('change',()=>select.checked?this.selected.add(item.id):this.selected.delete(item.id));
    panel.append(field('Include in draft',select),button('Forget teaching example',()=>host.run(async()=>{
      host.requireIdle();
      await host.request('keep_example',{program_id:program.id,example_id:item.id,keep:false});
      this.selected.delete(item.id);
      await host.loadReview();
    })));
  }

  render(panel,program,state) {
    if(this.program?.id!==program.id){
      this.selected.clear();
      this.fresh=null;
    }
    this.program=program;
    this.state=state;
    const host=this.routines;
    const current=state.versions.find(row=>row.id===state.active_id);
    panel.append(el('h3','Recognizer revisions'),el('p','Current published revision v'+current.revision));
    const version=el('select');
    version.dataset.revisionSelect='';
    for(const item of state.versions)version.append(new Option(item.name+' · v'+item.revision,item.id));
    version.value=state.active_id;
    const switcher=button('Make selected revision current',()=>host.run(async()=>{
      host.requireIdle();
      const {program:selected}=await host.request('choose_revision',{
        program_id:program.id,version_id:version.value,base_version_id:state.active_id,
      });
      if(host.closed)return;
      await host.refresh(null,selected.version_id);
      await host.load(selected.version_id);
    }),'revisionSwitch');
    switcher.disabled=true;
    version.addEventListener('change',()=>{switcher.disabled=version.value===state.active_id;});
    panel.append(field('Published revisions',version),switcher);
    if(state.published){
      panel.append(el('h3','Published comparison against v'+state.published.base_revision));
      this.resultRows(panel,state.published.rows);
    }
    const draft=state.draft;
    panel.append(el('p','Review a submission and keep it in training memory. Select kept takes to prepare a draft.'));
    panel.append(button(draft?'Replace draft from selected takes':'Prepare draft',()=>host.run(()=>this.prepare()),'revisionPrepare'));
    if(!draft)return;
    if(draft.base_version_id!==state.active_id){
      panel.append(el('p','This draft uses a different published revision. Prepare a new draft to compare with the current version.'));
      return;
    }
    panel.append(el('h3','Draft comparison'),el('p',draft.examples.length+' reviewed teaching takes added.'));
    const label=el('select');
    label.dataset.revisionMove='';
    for(const step of new Set(program.steps.map(step=>step.label)))label.append(new Option(step,step));
    label.append(new Option('Other movement',''));
    const reps=el('input');
    reps.type='number';reps.min='1';reps.max='30';reps.step='1';reps.value='1';
    label.addEventListener('change',()=>{reps.disabled=!label.value;});
    panel.append(field('Movement to compare',label),field('Expected reps',reps),
      button('Record fresh test take',()=>host.run(()=>this.arm(label.value||null,label.value?Number(reps.value):0,draft.id)),'revisionRecord'));
    this.resultRows(panel,draft.comparison.rows);
    const remaining=draft.comparison.remaining;
    if(remaining.length)panel.append(el('p','Fresh comparison needed for '+remaining.join(', ')+'.'));
    const publish=button('Publish tested draft',()=>host.run(async()=>{
      host.requireIdle();
      const {program:published}=await host.request('publish_draft',{program_id:program.id,draft_id:draft.id});
      if(host.closed)return;
      await host.refresh(null,published.version_id);
      await host.load(published.version_id);
    }),'revisionPublish');
    publish.disabled=remaining.length>0;
    panel.append(publish);
  }

  resultRows(panel,rows) {
    for(const row of rows){
      const result=el('div');
      result.dataset.pairedResult='';
      result.append(el('strong',(row.label??'Other movement')+' · '+row.takes+' take'+(row.takes===1?'':'s')+' · '+row.expected+' expected reps'));
      for(const [label,key] of [['Published','current'],['Draft','candidate']]){
        result.append(el('p',label+' · '+row[key+'_missed']+' missed · '+row[key+'_extra']+' extra · '+row[key+'_wrong']+' wrong movement'));
      }
      panel.append(result);
    }
  }

  async prepare() {
    const host=this.routines,program=this.program,state=this.state;
    host.requireIdle();
    if(program.version_id!==state.active_id)throw Error('Load the current published routine before preparing a draft.');
    if(!this.selected.size)throw Error('Select a kept teaching take.');
    const items=[];
    for(const exampleId of this.selected){
      items.push(await host.request('example',{example_id:exampleId},'GET'));
      if(host.closed||host.current!==program)return;
    }
    const built=buildRecognizerDraft(program,items);
    const key=JSON.stringify([state.active_id,state.draft?.id,built.examples,built.model.model_id]);
    if(this.pending?.key!==key)this.pending={key,id:programVersionId()};
    await host.request('prepare_draft',{
      program_id:program.id,base_version_id:state.active_id,draft_id:this.pending.id,
      replace_draft_id:state.draft?.id??null,examples:built.examples,model:built.model,
    });
    if(host.closed)return;
    this.pending=null;
    this.selected.clear();
    this.fresh=null;
    host.status.textContent='Draft ready for comparison.';
    await host.loadReview();
  }

  async arm(label,expected,draftId) {
    const host=this.routines;
    host.requireIdle();
    if(!Number.isInteger(expected)||expected<0||expected>30||label&&expected===0)throw Error('Enter 1–30 expected reps.');
    host.teaching=null;
    this.review=null;
    await host.actions.prepareComparison(label??'Other movement',this.program.channel);
    if(host.closed)return;
    this.fresh={program:this.program,draftId,label,expected,sampleId:null};
  }

  async compareReview() {
    const host=this.routines,take=this.fresh,sample=this.sample;
    if(!this.isFreshSample(sample)||!take)return;
    if(sample.label!==(take.label??'Other movement'))throw Error('Record a fresh take with the selected test movement name.');
    const {model}=await host.request('draft_model',{program_id:take.program.id,draft_id:take.draftId},'GET');
    if(host.closed||this.fresh!==take)return;
    take.result??=await this.compareInWorker(take.program,model,sample,take.label);
    if(host.closed||this.fresh!==take)return;
    await host.request('pair_take',{program_id:take.program.id,draft_id:take.draftId,take_id:take.takeId,
      label:take.label,expected:take.expected,...take.result});
    if(host.closed)return;
    this.fresh=null;
    host.actions.finishComparison();
    host.status.textContent='Fresh take compared against both recognizers.';
    await host.loadReview();
  }

  compareInWorker(program,model,sample,label) {
    return new Promise((resolve,reject)=>{
      const worker=new Worker(new URL('./recognizer-revision-worker-v1.19.0.js',import.meta.url),{type:'module'});
      const finish=(error,result)=>{
        clearTimeout(timer);
        worker.terminate();
        this.cancelWorker=null;
        if(error)reject(Error(error));
        else resolve(result);
      };
      const timer=setTimeout(()=>finish('Comparison took too long. Retry with a shorter recording.'),45000);
      this.cancelWorker=()=>finish('Comparison closed.');
      worker.onmessage=({data})=>finish(data.error,data.result);
      worker.onerror=()=>finish('The comparison worker could not start.');
      worker.postMessage({program,model,sample,label});
    });
  }
}
