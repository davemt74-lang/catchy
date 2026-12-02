const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const text = value => typeof value === 'string' && value.trim() && value.length <= 128 && !/[\u0000-\u001f\u007f]/.test(value);
const valid = value => plain(value) && ['hand','body'].includes(value.kind) && ['camera','simulated'].includes(value.source)
  && text(value.label) && value.label.length <= 80 && (value.kind !== 'hand' || text(value.profileId) && ['left','right','both'].includes(value.hand));
const same = (a,b) => valid(a) && valid(b) && ['kind','source','label','profileId','hand'].every(key=>a[key]===b[key]);
const copy = value => structuredClone(value);
export const TEACHING_PROMPTS = Object.freeze([
  'Perform the movement naturally. Keep all required points in view.',
  'Repeat at a comfortable, slightly different speed. Keep the same intended movement.',
  'Try a slightly different position in view, while keeping the same movement.',
  'Repeat the variation you expect to use most often.',
  'Record one more natural take. Then test fresh attempts and other movements.',
]);

/** A saved plan contains setup only. Progress is reconstructed from distinct,
 * reviewed examples supplied by the owning editor; it never records or trains. */
export class TeachingSession {
  constructor({ storage, key = 'pinch-guided-teaching-v1' } = {}) {
    this.storage=storage;this.key=key;this.plan=null;this.error=null;
    try { this.storage=storage===undefined?globalThis.localStorage:storage;const raw=this.storage?.getItem(key);if(raw){if(raw.length>1500)throw new Error('Teaching plan is too large.');const value=JSON.parse(raw);this._validate(value);this.plan=value;} }
    catch(error){this.error=error;}
  }
  _validate(plan){if(!plain(plan)||Object.keys(plan).length!==2||!valid(plan.context)||Object.keys(plan.context).some(key=>!(plan.context.kind==='hand'?['kind','source','label','profileId','hand']:['kind','source','label']).includes(key))||!Number.isInteger(plan.target)||plan.target<3||plan.target>5)throw new Error('Choose a named movement and a goal from 3 to 5 examples.');}
  _save(){try{if(!this.storage)throw new Error('Teaching setup is available for this visit only.');this.storage.setItem(this.key,JSON.stringify(this.plan));this.error=null;}catch(error){this.error=error;}}
  start(context,target=3){const plan={context:copy(context),target:Number(target)};this._validate(plan);this.plan=plan;this._save();return copy(plan);}
  end(){this.plan=null;try{this.storage?.removeItem(this.key);this.error=null;}catch(error){this.error=error;}}
  status(context,examples=[]){
    const active=!!this.plan&&same(this.plan.context,context),target=active?this.plan.target:3,seen=new Set();
    if(active)for(const row of (Array.isArray(examples)?examples:[]).slice(0,100))if(same(row,context)&&text(row.evidence)&&row.reviewed===true)seen.add(row.evidence);
    const count=seen.size,complete=active&&count>=target;
    return {active,target,count,complete,title:!active?'Guided teaching':complete?'Examples ready to test':`Example ${Math.min(count+1,target)} of ${target}`,
      progress:active?`${count} distinct reviewed example${count===1?'':'s'} saved · goal ${target}`:'Choose a goal of 3–5 examples for this named movement.',
      hint:!active?'Record, replay and Save each take. Saved examples stay available when you end a session.':complete?'Try fresh examples and other movements. Reaching the example goal is not a recognition-accuracy result.':TEACHING_PROMPTS[Math.min(count,4)],
      persistence:this.error?'Session setup could not be saved; reviewed examples use the editor’s normal storage.':''};
  }
}

export function renderTeachingSession(root,state,{busy=false}={}){
  if(!root)return;const set=(key,value)=>{const node=root.querySelector(`[data-teaching-${key}]`);if(node&&node.textContent!==value)node.textContent=value;};
  set('title',state.title);set('progress',state.progress);set('hint',state.hint);set('storage',state.persistence);
  const start=root.querySelector('[data-teaching-start]'),stop=root.querySelector('[data-teaching-stop]'),goal=root.querySelector('[data-teaching-goal]');
  start.disabled=busy;stop.hidden=!state.active;stop.disabled=busy;goal.disabled=busy||state.active;
  if(state.active)goal.value=String(state.target);
}
