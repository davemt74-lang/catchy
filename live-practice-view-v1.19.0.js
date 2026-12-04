import { TrainingHistoryView } from './training-history-view-v1.19.0.js';
import { TrainingProgramView } from './training-program-view-v1.19.0.js';
import { accountContext } from './account-context-v1.19.0.js';
import { contributionClip } from './training-program-v1.19.0.js';

const node=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
const text=(e,value)=>{value=String(value);if(e.textContent!==value)e.textContent=value;};
const button=(label,handler,key)=>{const e=node('button',label);e.type='button';e.dataset['live'+key]='';e.addEventListener('click',handler);return e;};
export function livePracticeCue(state){
  if(!state||!['active','paused','complete'].includes(state.phase))return null;
  const step=state.routine[state.stepIndex];
  return {status:state.phase==='paused'?'waiting':state.status==='recognized'||state.status==='complete'?'clear':'waiting',title:state.phase==='complete'?'Routine complete':state.phase==='paused'?'Practice paused':step?`${step.label} · ${state.stepReps} / ${step.reps} reps`:state.label||'Live practice',detail:state.detail,facts:[step?`Move ${state.stepIndex+1} / ${state.routine.length}`:`${state.detections} detections`,state.label?'Observed: '+state.label:'Camera practice'],hints:[]};
}
export class LivePracticeView {
  constructor(host,actions={},kind) {
    this.host=host;this.actions=actions;host.classList.add('live-practice');
    host.append(node('h3','Live practice & guided routine'));
    this.note=node('p');host.append(this.note);
    this.setup=node('div');const modeLabel=node('label','Practice mode');this.mode=node('select');this.mode.dataset.liveMode='';for(const [value,label]of[['free','Free practice'],['routine','Guided routine']]){const o=node('option',label);o.value=value;this.mode.append(o);}modeLabel.append(this.mode);this.setup.append(modeLabel);
    this.steps=node('div');this.steps.dataset.liveSteps='';this.setup.append(this.steps);
    this.add=button('Add movement',()=>this.addStep(), 'Add');this.setup.append(this.add);
    this.mode.addEventListener('change',()=>this.renderMode());host.append(this.setup);
    this.prompt=node('strong');this.prompt.dataset.livePrompt='';this.feedback=node('p');this.feedback.dataset.liveFeedback='';this.feedback.setAttribute('role','status');this.feedback.setAttribute('aria-live','polite');host.append(this.prompt,this.feedback);
    const controls=node('div');controls.className='button-row';this.camera=button('Start camera',()=>actions.camera?.(),'Camera');this.start=button('Start practice',()=>actions.start?.(this.options()),'Start');this.resume=button('Resume practice',()=>actions.resume?.(),'Resume');this.stop=button('End practice',()=>actions.stop?.(),'Stop');controls.append(this.camera,this.start,this.resume,this.stop);host.append(controls);
    this.results=node('div');this.results.dataset.liveResults='';host.append(this.results);
    const teachLabel=node('label','Movement to teach more clearly');this.teachName=node('select');this.teachName.dataset.liveTeachName='';teachLabel.append(this.teachName);this.teach=button('Teach clearer',()=>actions.teach?.(this.teachName.value),'Teach');host.append(teachLabel,this.teach);
    this.export=button('Export practice summary',()=>actions.export?.(),'Export');host.append(this.export);
    this.program=accountContext.user&&actions.program?new TrainingProgramView(host,kind,{
      ...actions.program,options:()=>this.options(),apply:steps=>{actions.program.update();this.useRoutine(steps);},
    }):null;
    this.history=new TrainingHistoryView(host,kind,routine=>this.useRoutine(routine),this.program&& (session=>this.program.share(session)));
    const boundary=node('p',this.history.history?'Completed routines and ended practice save to Training history.':'Sign in to save sessions to Training history, or export your summary.');
    boundary.className='live-meta';host.append(boundary);this.renderMode();
  }
  save(state,{program,examples=[]}={}){
    this.history.save(state,program);
    const active=this.program?.current;
    if(!active||!program||program.version_id!==active.version_id)return;
    const clips=[];
    for(const sample of examples){try{clips.push(contributionClip(active,sample,'workout'));}catch{/* Incomplete tracking is excluded from contribution. */}}
    this.program.finish(active,clips);
  }
  useRoutine(routine) {
    this.mode.value='routine';this.steps.replaceChildren();
    for(const step of routine)this.addStep(step.label,step.reps);
    this.renderMode();this.mode.focus();
  }
  renderMode(){const routine=this.mode.value==='routine';this.steps.hidden=!routine;this.add.hidden=!routine;}
  addStep(label=this.labels?.[0]||'',reps=3) {
    if(this.steps.children.length>=12)return;
    const row=node('div');row.className='live-step';const nameLabel=node('label','Movement'),select=node('select');select.dataset.liveMovement='';for(const label of this.labels||[]){const option=node('option',label);option.value=label;select.append(option);}select.value=label;nameLabel.append(select);
    const repLabel=node('label','Reps'),input=node('input');input.type='number';input.min='1';input.max='30';input.step='1';input.value=String(reps);input.inputMode='numeric';input.dataset.liveReps='';repLabel.append(input);
    const remove=button('Remove',()=>row.remove(),'Remove');row.append(nameLabel,repLabel,remove);this.steps.append(row);
  }
  options(){return {mode:this.mode.value,routine:this.mode.value==='routine'?[...this.steps.children].map(row=>({label:row.querySelector('select').value,reps:Number(row.querySelector('input').value)})):[]};}
  render(state,{key='',labels=[],channel=null,busy=false,cameraRunning=false,canStart=false,countdown=false,error='',localModel=null}={}) {
    if(key!==this.key){const old=this.options().routine;this.key=key;this.labels=labels;this.steps.replaceChildren();for(const step of old.filter(s=>labels.includes(s.label)))this.addStep(step.label,step.reps);if(!this.steps.children.length&&labels.length)this.addStep(labels[0]);this.teachName.replaceChildren();for(const label of labels){const option=node('option',label);option.value=label;this.teachName.append(option);}}
    const active=state?.phase==='active',paused=state?.phase==='paused',locked=active||countdown||busy;
    const program=this.program?.current;
    this.program?.setContext(localModel,channel,locked||paused);
    this.history.setRoutineContext(key,labels,channel,locked||paused);
    text(this.note,labels.length?'Perform one full taught movement, then relax or change pose before repeating. The coach advances only on the requested movement.':'Teach and save camera examples first. Live practice uses named movements.');
    this.setup.hidden=active||paused||countdown;for(const e of this.setup.querySelectorAll('select,input,button'))e.disabled=!!program||locked||!labels.length;
    this.add.disabled=!!program||locked||!labels.length||this.steps.children.length>=12;
    const step=state?.routine[state.stepIndex];const prompt=state?.phase==='complete'?'Routine complete':step?`Move ${state.stepIndex+1} of ${state.routine.length}: ${step.label} · ${state.stepReps} / ${step.reps} reps`:state?`${state.detections} observed movement${state.detections===1?'':'s'} · ${state.phase==='active'?'Live practice':state.phase}`:'Ready for a fresh practice session';
    text(this.prompt,prompt);text(this.feedback,error||state?.detail||'Start the camera, then choose Start practice. Your saved countdown runs first.');
    this.camera.hidden=cameraRunning;this.camera.disabled=locked;this.start.hidden=active||paused||countdown;this.start.disabled=locked||!canStart;this.resume.hidden=!paused||countdown;this.resume.disabled=locked||!canStart;this.stop.hidden=!active&&!paused&&!countdown;this.stop.disabled=busy&&!active;
    this.export.hidden=!state;this.export.disabled=busy;this.teach.disabled=locked||!labels.length;this.teachName.disabled=locked||!labels.length;
    const summary=JSON.stringify([state?.counts,state?.routine,state?.stepIndex,state?.stepReps,state?.interruptions]);
    if(summary!==this.summary){this.summary=summary;this.results.replaceChildren();if(state){for(const [label,count]of Object.entries(state.counts))this.results.append(node('p',`${label}: ${count} detection(s)`));if(state.routine.length)for(const [i,row]of state.routine.entries())this.results.append(node('p',`${i+1}. ${row.label}: ${i<state.stepIndex?row.reps:i===state.stepIndex?state.stepReps:0} / ${row.reps} reps`));this.results.append(node('p',`${state.interruptions} practice pause(s). These observations are not accuracy scores.`));}}
  }
}
