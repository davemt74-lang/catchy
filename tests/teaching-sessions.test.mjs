import test from 'node:test';
import assert from 'node:assert/strict';
import { TeachingSession } from '../teaching-session.js';
import { handPracticeValidation } from '../hand-practice.js';
import { makeHandTrainingDemo,prepareHandRecognizer,handTeachingEvidence } from '../personal-hand-training.js';
const storage=()=>{const data=new Map();return {getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k),data};};
const body={kind:'body',source:'camera',label:'My wave'},hand={kind:'hand',source:'camera',profileId:'profile-one',hand:'right',label:'My pinch'};
const examples=(context,count)=>Array.from({length:count},(_,i)=>({...context,reviewed:true,evidence:`evidence-${i}`}));
for(const context of [body,hand])for(const target of [3,4,5])test(`${context.kind} guides ${target} distinct reviewed examples`,()=>{
  const session=new TeachingSession({storage:storage()});session.start(context,target);assert.equal(session.status(context,examples(context,target-1)).complete,false);assert.equal(session.status(context,examples(context,target)).complete,true);assert.match(session.status(context,[]).title,/Example 1/);
});
for(const target of [0,1,2,6,99,NaN,3.5])test(`invalid teaching goal ${target} cannot start`,()=>assert.throws(()=>new TeachingSession({storage:storage()}).start(body,target)));
test('teaching progress excludes duplicate, unsaved and other-label evidence',()=>{const s=new TeachingSession({storage:storage()});s.start(body);const rows=[...examples(body,1),...examples(body,1),{...body,reviewed:false,evidence:'not-saved'},{...body,label:'Other',reviewed:true,evidence:'other'}];assert.equal(s.status(body,rows).count,1);});
for(const [key,value] of [['source','simulated'],['profileId','different'],['hand','left'],['label','Other']])test(`hand sessions isolate ${key}`,()=>{const s=new TeachingSession({storage:storage()});s.start(hand);assert.equal(s.status({...hand,[key]:value},examples(hand,5)).active,false);});
test('body and hand plans remain distinct',()=>{const s=new TeachingSession({storage:storage()});s.start(body);assert.equal(s.status(hand).active,false);});
test('only setup is persisted; progress is rebuilt after reopening',()=>{const st=storage(),s=new TeachingSession({storage:st});s.start(hand,4);s.status(hand,examples(hand,2));const restored=new TeachingSession({storage:st});assert.deepEqual(restored.plan,s.plan);assert.equal(restored.status(hand,examples(hand,2)).count,2);assert.doesNotMatch([...st.data.values()][0],/evidence|frames|landmarks/);});
test('ending a session preserves the supplied reviewed examples',()=>{const s=new TeachingSession({storage:storage()}),rows=examples(body,3),before=JSON.stringify(rows);s.start(body);s.end();assert.equal(s.status(body,rows).active,false);assert.equal(JSON.stringify(rows),before);});
test('a failed setup save keeps the current session usable and reports the limit',()=>{const s=new TeachingSession({storage:{getItem:()=>null,setItem:()=>{throw Error('blocked');}}});s.start(body);assert.equal(s.status(body,examples(body,3)).complete,true);assert.match(s.status(body).persistence,/could not be saved/);});
for(const value of ['',null,{},'bad',Array(3000).fill('x').join('')])test(`malformed plan ${String(value).slice(0,12)} cannot fabricate progress`,()=>{const st=storage();st.setItem('pinch-guided-teaching-v1',typeof value==='string'?value:JSON.stringify(value));assert.equal(new TeachingSession({storage:st}).status(body).active,false);});
test('teaching setup cannot persist skeletons or arbitrary payload fields',()=>{const s=new TeachingSession({storage:storage()});assert.throws(()=>s.start({...body,frames:[1,2,3]}));assert.throws(()=>s.start({...body,label:'bad\nlabel'}));});
test('the example goal does not claim recognition accuracy',()=>{const s=new TeachingSession({storage:storage()});s.start(body);assert.match(s.status(body,examples(body,3)).hint,/not a recognition-accuracy result/);});
test('hand validation separates correct, missed, wrong movement and negative matches',()=>{
  const a=makeHandTrainingDemo({variant:1}),model=prepareHandRecognizer([a],{profileId:a.profile_id});
  const row=(sampleId,extra={})=>({profileId:model.profile_id,modelId:model.model_id,source:'simulated',hand:'right',expectedKind:'positive',expectedLabel:'Pinch',sampleId,similarity:.9,accepted:true,label:'Pinch',origin:'simulated',...extra});
  const results=[row('1'),row('2',{accepted:false,label:null}),row('3',{label:'Wrong'}),row('4',{expectedKind:'negative',expectedLabel:'',label:'Pinch'}),row('4',{expectedKind:'negative',expectedLabel:'',label:'Pinch'}),row('5',{origin:'replay'})];
  assert.deepEqual(handPracticeValidation(results,model),{positive:3,correct:1,missed:2,negative:1,unwanted:1,confused:1});
});

test('retimed hand copies remain one piece of teaching evidence',()=>{const a=makeHandTrainingDemo({variant:4}),b=structuredClone(a);b.frames.forEach(f=>f.t_ms*=1.1);assert.equal(handTeachingEvidence(a),handTeachingEvidence(b));});
