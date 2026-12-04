import { AccountClient } from './account-api-v1.19.0.js';
import { accountContext } from './account-context-v1.19.0.js';
import { BODY_CONNECTIONS } from './body-pose-v1.19.0.js';
import { MOTION_HAND_CONNECTIONS, motionDisplayPoint, motionDisplayTransform } from './motion-view-v1.19.0.js';
import { contributionClip, programDraft, programVersionId } from './training-program-v1.19.0.js';
import { RecognizerRevisionView } from './recognizer-revision-view-v1.19.0.js';

const originName = {workout:'Workout',teaching:'Train the robot'};
const submissionDate = take => new Date(take.created_at*1000).toLocaleDateString();

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function control(label, action, key) {
  const button = el('button',label);
  button.type = 'button';
  button.addEventListener('click', action);
  if (key) button.dataset[key] = '';
  return button;
}

function field(name, input) {
  const label = el('label',name);
  label.append(input);
  return label;
}

function preview(kind, clip) {
  const panel = el('div');
  const canvas = el('canvas');
  canvas.width = 260;
  canvas.height = 156;
  canvas.setAttribute('aria-label',clip.label+' motion preview');
  const input = el('input');
  input.type = 'range';
  input.min = '0';
  input.max = String(clip.frames.length-1);
  input.step = '1';
  input.value = '0';
  const geometry = motionDisplayTransform({width:canvas.width,height:canvas.height,imageAspect:clip.aspect});
  const context = canvas.getContext('2d');
  const hand = kind === 'hand';
  const edges = hand ? MOTION_HAND_CONNECTIONS : BODY_CONNECTIONS;
  const channels = hand && clip.frames[0].points.length===42 ? [0,21] : [0];
  function draw() {
    const frame = clip.frames[Number(input.value)];
    input.setAttribute('aria-valuetext', (frame.t/1000).toFixed(2)+' seconds');
    if (!context) return;
    context.fillStyle = '#1c293e';
    context.fillRect(0,0,canvas.width,canvas.height);
    context.strokeStyle = '#84dec4';
    context.lineWidth = 2;
    const points = frame.points.map(p => p && motionDisplayPoint({x:p[0], y:p[1]},geometry));
    for (const shift of channels) for (const [i,j] of edges) {
      const a=points[i+shift],b=points[j+shift];
      if (!a || !b) continue;
      context.beginPath();context.moveTo(a.x,a.y);context.lineTo(b.x,b.y);context.stroke();
    }
  }
  input.addEventListener('input',draw);
  panel.append(canvas,field('Review motion frames',input));
  draw();
  return panel;
}

export class TrainingProgramView {
  constructor(host, kind, actions) {
    this.kind = kind;
    this.actions = actions;
    this.account = accountContext.user;
    this.client = new AccountClient();
    this.client.session = accountContext;
    this.programs = [];
    this.details = el('details');
    this.details.className = 'live-practice live-history training-programs';
    this.details.dataset.trainingPrograms = '';
    this.status = el('p');
    this.status.setAttribute('role','status');
    this.list = el('select');
    this.list.dataset.programList = '';
    this.list.addEventListener('change', () => this.renderControls());
    this.loadButton = control('Load routine',() => this.run(()=>this.load()),'programLoad');
    this.refreshButton = control('Refresh routines',() => this.run(()=>this.refresh()));
    this.clearButton = control('Use local teaching',() => this.run(()=>this.useLocal()));
    this.more = control('More routines',() => this.run(()=>this.refresh(this.next)));
    this.name = el('input');
    this.name.maxLength = 80;
    this.name.dataset.programName = '';
    this.saveButton = control('Save routine',() => this.run(()=>this.publish()),'programSave');
    this.reviseButton = control('Edit a new revision',() => this.run(()=>this.revise()));
    this.capture = el('input');
    this.capture.type = 'checkbox';
    this.capture.dataset.programCapture = '';
    this.captureField = field('Capture motion examples for review',this.capture);
    this.teachMove = el('select');
    this.teachMove.dataset.programTeachMove = '';
    this.teachField = field('Movement to contribute',this.teachMove);
    this.teachButton = control('Train the robot',()=>this.run(()=>this.teach()),'programTeach');
    this.manage = el('section');
    this.contributions = el('section');
    this.own = el('details');
    this.own.dataset.programSubmissions = '';
    this.ownRows = el('div');
    this.own.append(el('summary','Your submitted takes'),this.ownRows);
    this.own.addEventListener('toggle',()=>{
      if(this.own.open)this.run(()=>this.loadOwn());
    });
    this.reviewStatus = el('p');
    this.reviewStatus.setAttribute('role','status');
    this.sendTeaching = control('Submit reviewed take',()=>this.run(()=>this.sendReviewedTeaching()),'programSubmitTeaching');
    this.sendTeaching.hidden = true;
    actions.reviewHost.append(this.sendTeaching,this.reviewStatus);
    this.revisions = new RecognizerRevisionView(this,actions.reviewHost);
    this.details.append(el('summary','Saved routines'),this.status,field('Your routines and assignments',this.list),
      this.loadButton,this.refreshButton,this.clearButton,this.more,field('Routine name',this.name),this.saveButton,this.reviseButton,
      this.captureField,this.teachField,this.teachButton,this.contributions,this.own,this.manage);
    host.before(this.details);
    this.details.addEventListener('toggle', () => {
      if (this.details.open && !this.loadedList && !this.working) this.run(()=>this.refresh());
    });
    window.addEventListener('pagehide',()=>{
      this.closed=true;this.current=null;this.teaching=null;this.teachingSample=null;
      this.contributions.replaceChildren();this.ownRows.replaceChildren();this.manage.replaceChildren();
    },{once:true});
    this.refreshOptions();
    this.renderControls();
  }

  request(action, data = {}, method = 'POST') {
    if (this.closed) throw Error('Reload to continue with your current account.');
    return this.client.request('program_'+action,{account_id:this.account.id,...data},method);
  }

  async run(task) {
    if (this.closed || this.working) return;
    this.working=true;
    this.renderControls();
    try { await task(); }
    catch (error) {
      if (!this.closed) {
        this.status.textContent=error.message;
        this.reviewStatus.textContent=error.message;
      }
    }
    finally {
      this.working=false;
      if (!this.closed) this.renderControls();
    }
  }

  selected() { return this.programs.find(r=>r.version_id===this.list.value); }

  async refresh(offset = null, select = this.list.value) {
    const response=await this.request('list',{kind:this.kind,...(offset===null?{}:{offset})},'GET');
    if (this.closed) return;
    this.programs=offset===null?response.programs:this.programs.concat(response.programs);
    this.next=response.next_offset;
    this.loadedList=true;
    this.refreshOptions(select);
    this.renderControls();
  }

  refreshOptions(select) {
    this.list.replaceChildren(new Option('Choose a routine',''));
    for (const r of this.programs) this.list.append(new Option(r.name+' · v'+r.revision+(r.owner?'':' · Assigned'),r.version_id));
    this.list.value=this.programs.some(r=>r.version_id===select)?select:'';
  }

  setContext(model, channel, locked) {
    this.model=model;
    this.channel=channel;
    if (this.locked===locked) return;
    this.locked=locked;
    this.renderControls();
  }

  renderControls() {
    const selected=this.selected();
    const busy=this.working||this.locked;
    this.loadButton.disabled=busy||!selected;
    this.refreshButton.disabled=!!busy;
    this.reviseButton.hidden=!this.current?.owner;
    this.reviseButton.disabled=!!busy;
    this.list.disabled=!!busy;
    this.name.disabled=!!busy;
    this.saveButton.disabled=!!busy||!!this.current;
    this.clearButton.hidden=!this.current&&!this.editing;
    this.clearButton.disabled=!!busy;
    this.more.hidden=!this.next;
    this.more.disabled=!!busy;
    this.captureField.hidden=!this.current;
    this.capture.disabled=!!busy;
    this.teachField.hidden=!this.current;
    this.teachMove.disabled=!!busy;
    this.teachButton.hidden=!this.current;
    this.teachButton.disabled=!!busy;
    this.sendTeaching.disabled=this.working;
    this.revisions.keep.disabled=this.revisions.compare.disabled=!!this.working;
  }

  requireIdle() {
    if (this.locked) throw Error('Finish the current capture or workout first.');
  }

  async load(id = this.list.value) {
    this.requireIdle();
    const {program}=await this.request('load',{version_id:id},'GET');
    if (this.closed) return;
    const validated=programDraft(this.kind,program.channel,program.model,program.steps);
    await this.actions.prepare(program.channel);
    if (this.closed) return;
    this.revisions.clear();
    this.current={...program,...validated};
    this.editing=null;
    this.teaching=null;
    this.reviewLabel=this.reviewContributor='';
    this.saveButton.textContent='Save routine';
    this.name.value=program.name;
    this.capture.checked=false;
    this.teachMove.replaceChildren(...[...new Set(program.steps.map(step=>step.label))].map(name=>new Option(name,name)));
    this.actions.apply(program.steps);
    this.status.textContent=program.name+' · v'+program.revision+' loaded. Start the camera when ready.';
    this.manage.replaceChildren();
    if (program.owner) await this.loadReview();
    else this.manage.append(control('Remove this assignment',()=>this.run(async()=>{
      this.requireIdle();
      await this.request('unassign',{assignment_id:program.assignment_id});
      this.useLocal();
      await this.refresh();
    })));
  }

  useLocal() {
    this.requireIdle();
    this.revisions.clear();
    this.current=null;
    this.editing=null;
    this.teaching=null;
    this.saveButton.textContent='Save routine';
    this.manage.replaceChildren();
    this.actions.update();
    this.status.textContent='Using local teaching.';
  }

  revise() {
    this.requireIdle();
    const program=this.current;
    if(!program?.owner)return;
    this.useLocal();
    this.editing=program;
    this.actions.apply(program.steps);
    this.name.value=program.name;
    this.saveButton.textContent='Publish revision';
    this.status.textContent='Edit the name, movements or rep targets, then publish the plan.';
  }

  async publish() {
    this.requireIdle();
    if (this.current) return;
    const name=this.name.value.trim();
    if (!name) throw Error('Name this routine.');
    const options=this.actions.options();
    if (options.mode!=='routine') throw Error('Choose Guided routine and set the movements and reps.');
    const draft=programDraft(this.kind,this.editing?this.editing.channel:this.channel,this.editing?.model||this.model,options.routine);
    const input={...draft,name,...(this.editing?{program_id:this.editing.id,base_version_id:this.editing.version_id}:{})};
    const key=JSON.stringify(input);
    if (this.pending?.key!==key) this.pending={key,version:programVersionId()};
    const {program}=await this.request('save',{...input,version_id:this.pending.version});
    this.pending=null;
    this.editing=null;
    if (this.closed) return;
    this.saveButton.textContent='Save routine';
    await this.refresh(null,program.version_id);
    await this.load(program.version_id);
  }

  async authorize(version) {
    const {version_id}=await this.request('access',{version_id:version},'GET');
    return !this.closed&&this.current?.version_id===version_id;
  }

  finish(program, clips) {
    if (this.closed || !program) return;
    this.capture.checked=false;
    if (!clips.length) return;
    if (!this.contributions.children.length) this.contributions.append(el('h3','Review workout examples'),
      el('p','Share the motion landmarks for one take or the whole workout. The routine owner can review them for future training.'));
    const group=el('section');
    const pending=new Map();
    const submitAll=control('Submit all workout takes',()=>this.run(async()=>{
      this.requireIdle();
      for(const [clip,row] of pending)await submit(clip,row);
      if(!this.closed)this.status.textContent='All selected workout takes submitted.';
      if(this.own.open)await this.loadOwn();
    }),'programSubmitWorkout');
    const update=()=>{
      submitAll.hidden=!pending.size;
      submitAll.textContent='Submit all '+pending.size+(pending.size===1?' workout take':' workout takes');
    };
    const submit=async(clip,row)=>{
      await this.send(program,clip);
      if(this.closed)return;
      pending.delete(clip);
      update();
      row.open=false;
      row.replaceChildren(el('summary',clip.label+' · Submitted'),control('Withdraw submission',()=>this.run(async()=>{
        await this.request('remove_example',{example_id:clip.id});
        row.remove();
        if(this.own.open)await this.loadOwn();
      })));
    };
    group.append(submitAll);
    for (const clip of clips) {
      const row=el('details');
      pending.set(clip,row);
      row.append(el('summary',clip.label+' · '+(clip.frames.at(-1).t/1000).toFixed(1)+' s'));
      row.addEventListener('toggle',()=>{
        if (row.open && row.children.length===1) row.append(preview(this.kind,clip),
          control('Submit this take',()=>this.run(async()=>{
            this.requireIdle();
            await submit(clip,row);
            if(this.own.open)await this.loadOwn();
          }), 'programSubmitTake'),
          control('Discard take',()=>this.run(()=>{
            pending.delete(clip);
            update();
            row.remove();
          })));
      });
      group.append(row);
    }
    update();
    this.contributions.append(group);
  }

  async send(program, clip) {
    await this.request('contribute',{version_id:program.version_id,example:clip,consent:true});
    if (!this.closed) this.status.textContent='Motion example submitted for routine review.';
  }

  async teach() {
    this.requireIdle();
    const label=this.teachMove.value;
    if (!this.current || !label) return;
    this.revisions.fresh=null;
    await this.actions.teach(label,this.current.channel);
    this.teaching={program:this.current,label,count:0};
    this.reviewStatus.textContent='Record and replay one clear '+label+' take at a time. Submitting sends its landmarks to the routine owner for training.';
  }

  reviewed(sample, ready) {
    const matches=!!this.teaching&&sample?.source==='camera'&&sample.label===this.teaching.label;
    this.teachingSample=matches&&ready?sample:null;
    this.sendTeaching.hidden=!this.teachingSample;
    this.revisions.reviewed(sample,ready);
  }

  async sendReviewedTeaching() {
    const sample=this.teachingSample, target=this.teaching;
    if (!sample || !target) return;
    const stableId=this.teachingClip?.sample===sample?this.teachingClip.clip.id:undefined;
    const clip=contributionClip(target.program,sample,'teaching',stableId);
    this.teachingClip={sample,clip};
    await this.send(target.program,clip);
    if (this.closed) return;
    this.sendTeaching.hidden=true;
    this.teachingSample=null;
    target.count++;
    this.actions.finishTeaching();
    const message=target.count>=3?'Three takes submitted. Record another take or return to your routine.':target.count+' of 3 takes submitted. Record another '+target.label+'.';
    this.reviewStatus.textContent=message;this.actions.teachingStatus(message);
    if(this.own.open)await this.loadOwn();
  }

  async loadOwn(offset='0') {
    const {examples,next_offset:next}=await this.request('submissions',{kind:this.kind,offset},'GET');
    if(this.closed)return;
    this.ownRows.replaceChildren(el('p','Withdrawing removes the shared take. Published recognizers may retain derived training data.'));
    if(!examples.length)this.ownRows.append(el('p','No takes submitted.'));
    for(const item of examples){
      const row=el('p',[item.label,item.routine+' v'+item.revision,originName[item.origin],submissionDate(item)].join(' · ')+' ');
      const withdraw=control('Withdraw submission',()=>this.run(async()=>{
        await this.request('remove_example',{example_id:item.id});
        await this.loadOwn(offset==='0'||examples.length>1?offset:'0');
        if(this.current?.owner)await this.loadReview();
      }),'programWithdraw');
      row.append(withdraw);
      this.ownRows.append(row);
    }
    this.ownRows.append(control('Refresh submitted takes',()=>this.run(()=>this.loadOwn())));
    if(offset!=='0')this.ownRows.append(control('Latest submissions',()=>this.run(()=>this.loadOwn())));
    if(next)this.ownRows.append(control('Older submissions',()=>this.run(()=>this.loadOwn(next))));
  }

  async loadReview(offset = '0', resultsOffset = '0') {
    const program=this.current;
    if (!program?.owner) return;
    const [data,state]=await Promise.all([
      this.request('review',{program_id:program.id,offset,results_offset:resultsOffset,
        ...(this.reviewLabel?{label:this.reviewLabel}:{}),...(this.reviewContributor?{contributor_id:this.reviewContributor}:{})},'GET'),
      this.request('revisions',{program_id:program.id},'GET'),
    ]);
    if (this.closed || this.current!==program) return;
    this.manage.replaceChildren();
    this.manage.append(control('Refresh activity',()=>this.run(()=>this.loadReview())));
    if (this.account.roles.includes('trainer')) {
      const clients=el('select');
      for (const person of data.customers) clients.append(new Option(person.name,person.id));
      const assign=control('Assign this revision',()=>this.run(async()=>{
        await this.request('assign',{version_id:program.version_id,customer_id:clients.value});
        await this.loadReview();
      }), 'programAssign');
      assign.disabled=!clients.options.length;
      this.manage.append(el('h3','Assignments'),field('Connected customer',clients),assign);
      if (!clients.options.length) this.manage.append(el('p','Connect with a customer from Accounts & venues to assign a routine.'));
      for (const a of data.assignments) {
        const row=el('p',a.name+' · v'+a.revision+' ');
        row.append(control('Remove assignment',()=>this.run(async()=>{
          await this.request('unassign',{assignment_id:a.id});
          await this.loadReview();
        })));
        this.manage.append(row);
      }
    }
    const revisionPanel=el('section');
    this.revisions.render(revisionPanel,program,state);
    this.manage.append(el('h3','Submitted motion examples'));
    const labels=el('select'),contributors=el('select');
    labels.dataset.programFilterMovement='';
    contributors.dataset.programFilterContributor='';
    labels.append(new Option('All exercises',''),...data.labels.map(label=>new Option(label,label)));
    contributors.append(new Option('All contributors',''),...data.contributors.map(person=>new Option(person.name,person.id)));
    labels.value=this.reviewLabel;contributors.value=this.reviewContributor;
    for(const [select,key] of [[labels,'reviewLabel'],[contributors,'reviewContributor']]){
      select.addEventListener('change',()=>this.run(async()=>{
        this[key]=select.value;
        await this.loadReview('0',resultsOffset);
      }));
    }
    this.manage.append(field('Exercise',labels),field('Contributor',contributors));
    if(!data.examples.length)this.manage.append(el('p','No submissions match this view.'));
    for (const item of data.examples) {
      const row=el('div');
      row.dataset.programExample=item.id;
      row.append(el('p',[item.label,item.name,originName[item.origin],submissionDate(item),'v'+item.revision,
        ...(item.reviewed_at?['Kept in training memory']:[])].join(' · ')),
        control('Review in editor',()=>this.run(()=>this.revisions.openExample(program,item.id)),'programReviewTake'));
      this.revisions.exampleActions(row,program,item);
      this.manage.append(row);
    }
    if(offset!=='0')this.manage.append(control('Latest examples',()=>this.run(()=>this.loadReview('0',resultsOffset))));
    if(data.next_examples)this.manage.append(control('Older examples',()=>this.run(()=>this.loadReview(data.next_examples,resultsOffset))));
    this.manage.append(revisionPanel);
    this.manage.append(el('h3','Shared workout results'));
    for (const {name,summary} of data.results) this.manage.append(el('p',name+' · v'+summary.program.revision+' · '+
      summary.routine.map(step=>step.label+' '+step.counted+'/'+step.reps).join(', ')));
    if(resultsOffset!=='0')this.manage.append(control('Latest results',()=>this.run(()=>this.loadReview(offset))));
    if(data.next_results)this.manage.append(control('Older results',()=>this.run(()=>this.loadReview(offset,data.next_results))));
  }

  share(session) {
    return this.request(session.shared?'unshare_result':'share_result',{session_id:session.session_id,assignment_id:session.program.assignment_id});
  }
}
