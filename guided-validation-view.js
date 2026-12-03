const node=(tag,value,className)=>{const element=document.createElement(tag);if(value!==undefined)element.textContent=value;if(className)element.className=className;return element;};
const text=(element,value)=>{if(element.textContent!==value)element.textContent=value;};
const button=(label,action)=>{const b=node('button',label);b.type='button';b.addEventListener('click',action);return b;};
/** Stable controls survive live UI refreshes and held pointer presses. */
export class GuidedValidationView {
  constructor(host,actions={}){
    this.host=host;this.actions=actions;this.scope=null;this.scopeKey='';this.summaryKey='';
    host.classList.add('guided-validation');host.append(node('h3','Guided validation'));
    host.append(node('p','Choose movements, then test fresh takes and other movements. Each recording uses your saved countdown.','validation-intro'));
    this.scopeText=node('p',undefined,'validation-meta');host.append(this.scopeText);
    this.form=node('div');this.form.dataset.validationSetup='';
    this.names=node('fieldset');this.names.append(node('legend','Movements to test'));this.choices=node('div');this.names.append(this.choices);this.form.append(this.names);
    const number=(labelName,name)=>{const label=node('label',labelName),input=node('input');input.type='number';input.min='1';input.max='10';input.step='1';input.value='3';input.inputMode='numeric';input.dataset.validationCount=name;label.append(input);this.form.append(label);return input;};
    this.takes=number('Fresh takes per movement','positive');this.negatives=number('Other-movement tests','negative');
    this.start=button('Start validation session',()=>actions.start?.({labels:this.selected(),takes:this.takes.value,negatives:this.negatives.value}));this.start.dataset.validationStart='';this.form.append(this.start);host.append(this.form);
    this.progress=node('strong');this.progress.dataset.validationProgress='';this.prompt=node('p');this.prompt.dataset.validationPrompt='';this.feedback=node('p');this.feedback.dataset.validationFeedback='';this.feedback.setAttribute('role','status');this.feedback.setAttribute('aria-live','polite');
    host.append(this.progress,this.prompt,this.feedback);
    const controls=node('div',undefined,'buttons');this.camera=button('Start camera',()=>actions.camera?.());this.camera.dataset.validationCamera='';this.next=button('Record next test',()=>actions.record?.());this.next.dataset.validationRecord='';this.end=button('End session',()=>actions.end?.());this.end.dataset.validationEnd='';controls.append(this.camera,this.next,this.end);host.append(controls);
    this.results=node('div');this.results.dataset.validationResults='';host.append(this.results);
    this.retest=button('Start fresh retest',()=>actions.retest?.());this.retest.dataset.validationRetest='';this.export=button('Export session results',()=>actions.export?.());this.export.dataset.validationExport='';host.append(this.retest,this.export);
    this.persistence=node('p',undefined,'validation-meta');this.persistence.dataset.validationPersistence='';this.boundary=node('p','Results describe these recorded tests. Tests never teach automatically or trigger actions.','validation-meta');host.append(this.persistence,this.boundary);
  }
  selected(){return [...this.choices.querySelectorAll('input:checked')].map(input=>input.value);}
  render(state,scope,{busy=false,canRecord=false,canEnd=false,cameraRunning=false}={}){
    this.scope=scope;const key=JSON.stringify([scope?.modelId,scope?.profileId,scope?.source,scope?.hand,state.sessionId]);
    if(key!==this.scopeKey){this.scopeKey=key;this.choices.replaceChildren();const selected=state.labels?.filter(name=>scope?.labels.includes(name))||[];
      for(const name of scope?.labels||[]){const label=node('label',undefined,'validation-choice'),input=node('input');input.type='checkbox';input.value=name;input.checked=!selected.length||selected.includes(name);label.append(input,node('span',name));this.choices.append(label);}
      if(state.takes)this.takes.value=String(state.takes);if(state.negatives)this.negatives.value=String(state.negatives);
    }
    text(this.scopeText,scope?`${scope.source==='camera'?'Camera':'Simulation · software only'}${scope.hand?' · '+scope.hand+' hand channel':''} · this frozen teaching revision.`:'Teach a named movement first. Starting or restoring a session keeps the camera off.');
    const active=state.phase==='active';
    this.form.hidden=active;for(const control of this.form.querySelectorAll('input,button'))control.disabled=busy||!scope?.labels.length;
    text(this.start,state.phase==='empty'?'Start validation session':'Start new session');
    text(this.progress,state.phase==='empty'?'No session started.':`${state.completed} / ${state.total} valid tests completed${state.phase==='complete'?' · Session complete':state.phase==='ended'?' · Session ended':''}`);
    const next=state.next;let prompt='';if(next){prompt=next.expected===null?`Other-movement test ${next.round} of ${state.negatives}: perform a movement that is not one of your taught names.`:`Test ${next.index+1} of ${state.total}: ${next.expected} · take ${next.round} of ${state.takes}. Perform one natural take.`;}
    else if(state.phase==='complete')prompt='Review the recorded outcomes below. Teach a clearer example where needed, then run a new test group.';
    else if(state.phase==='ended')prompt='Saved teaching and recorded results remain available. Start a fresh session when ready.';
    text(this.prompt,prompt);text(this.feedback,state.feedback||'');
    this.next.hidden=!active;this.next.disabled=busy||!canRecord;this.end.hidden=['empty','ended'].includes(state.phase);this.end.disabled=!canEnd;
    this.camera.hidden=!scope||scope.source!=='camera'||cameraRunning;this.camera.disabled=busy;
    this.retest.hidden=!state.completed||active;this.retest.disabled=busy||!scope?.labels.length;this.export.hidden=state.phase==='empty';this.export.disabled=busy;
    text(this.persistence,state.persistence||'Session progress is saved as summaries. Reloading never restarts the camera.');
    const summaryKey=JSON.stringify([state.movements,state.negative,state.issues]);
    if(summaryKey!==this.summaryKey){this.summaryKey=summaryKey;this.results.replaceChildren();
      if(state.movements.length){const table=node('table');table.append(node('caption','This session · results by movement'));const head=node('thead'),headers=node('tr');for(const name of ['Movement','Matches','Misses']){const th=node('th',name);th.scope='col';headers.append(th);}head.append(headers);const body=node('tbody');
        for(const row of state.movements){const tr=node('tr'),name=node('th',row.label);name.scope='row';tr.append(name,node('td',`${row.correct} / ${row.attempts}`),node('td',row.missed));body.append(tr);}
        table.append(head,body);this.results.append(table);
        for(const row of state.movements)if(row.attempts){this.results.append(node('p',`${row.label}: ${row.unknown} unknown, ${row.confused} wrong-name result(s).`));if(row.missed){const teach=button(`Teach clearer ${row.label}`,()=>this.actions.teach?.(row.label));teach.dataset.validationTeach=row.label;teach.disabled=busy;this.results.append(teach);}}
        this.results.append(node('p',`Unwanted matches: ${state.negative.unwanted} / ${state.negative.attempts} other-movement tests.`));
        if(state.issues.length)this.results.append(node('p',`${state.issues.length} recent excluded take(s). Excluded takes repeat the same step.`));
      }
    }
    for(const b of this.results.querySelectorAll('button'))b.disabled=busy;
  }
}
