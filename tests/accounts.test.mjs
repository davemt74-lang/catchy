import {test} from 'node:test';
import assert from 'node:assert/strict';
import {accountStorageKey,accountStorageAdapter} from '../account-scope.js';
import {AccountClient,AccountRequestError} from '../account-api.js';
const a='a'.repeat(32),b='b'.repeat(32);
test('browser fetch retains its required native receiver',async()=>{
  const client=new AccountClient({endpoint:'https://example.test/api/accounts.php',fetch:async function(){assert.equal(this,globalThis);return {ok:true,json:async()=>({ok:true,session:{csrf:'native',user:null}})};}});
  assert.equal((await client.refresh()).csrf,'native');
});
test('guest storage names preserve pre-account profiles',()=>assert.equal(accountStorageKey('pinch-hand-training-v1'),'pinch-hand-training-v1'));
test('different accounts and sources have distinct local stores',()=>{
  const names=[accountStorageKey('pinch-motion-examples-v2',a),accountStorageKey('pinch-motion-examples-v2',b),accountStorageKey('pinch-motion-practice-v2',a),accountStorageKey('pinch-motion-practice-v2')];
  assert.equal(new Set(names).size,4);assert.throws(()=>accountStorageKey('db','trainer'));assert.throws(()=>accountStorageKey('db','../account'));
});
test('storage adapter scopes reads, writes and removals without copying guest teaching',()=>{
  const map=new Map([['progress','guest']]),store={getItem:k=>map.get(k),setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  const one=accountStorageAdapter(store,a),two=accountStorageAdapter(store,b);one.setItem('progress','one');two.setItem('progress','two');assert.equal(one.getItem('progress'),'one');assert.equal(two.getItem('progress'),'two');assert.equal(map.get('progress'),'guest');one.removeItem('progress');assert.equal(two.getItem('progress'),'two');
});
test('account client gets CSRF before writes and sends cookies only to same origin',async()=>{
  const calls=[],session={csrf:'first',user:null};const client=new AccountClient({endpoint:'https://example.test/pinch/api/accounts.php',fetch:async(url,options)=>{calls.push({url:String(url),options});return {ok:true,json:async()=>({ok:true,session:{...session,csrf:calls.length===1?'first':'rotated'}})};}});
  await client.request('login',{email:'person@example.test',password:'secret'});assert.equal(calls.length,2);assert.equal(calls[0].options.method,'GET');assert.equal(calls[1].options.credentials,'same-origin');assert.equal(calls[1].options.headers['X-Vision-CSRF'],'first');assert.equal(client.session.csrf,'rotated');assert(!calls[1].url.includes('secret'));
});
test('writes are not automatically replayed after an uncertain network failure',async()=>{
  let writes=0;const client=new AccountClient({endpoint:'https://example.test/api/accounts.php',fetch:async()=>{writes++;throw Error('connection lost');}});client.session={csrf:'value'};await assert.rejects(client.request('create_venue',{}),AccountRequestError);assert.equal(writes,1);
});
test('server denial is retained with status and useful recovery message',async()=>{
  const client=new AccountClient({endpoint:'https://example.test/api/accounts.php',fetch:async()=>({ok:false,status:403,json:async()=>({ok:false,error:{code:'forbidden',message:'Workspace unavailable'}})})});client.session={csrf:'value'};
  await assert.rejects(client.request('update_venue',{}),error=>error.status===403&&error.code==='forbidden'&&error.message==='Workspace unavailable');
});
