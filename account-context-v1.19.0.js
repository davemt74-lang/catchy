import {AccountClient} from './account-api-v1.19.0.js';
import {accountStorageKey,accountStorageAdapter} from './account-scope-v1.19.0.js';

const browser=typeof window!=='undefined'&&typeof document!=='undefined';
const client=new AccountClient();
let context={user:null,configured:false},locked=false,uncertain=false;
if(browser){
  try{context=await client.refresh();try{localStorage.setItem('vision-lab-account-present',context.user?'1':'0');}catch{}}
  catch{try{uncertain=localStorage.getItem('vision-lab-account-present')==='1';}catch{/* Local-only sites preserve existing guest storage. */}}
}
const userId=context.user?.id||(uncertain?'0'.repeat(32):null);
export const accountContext=Object.freeze({...context,user:context.user?Object.freeze({...context.user,roles:Object.freeze([...context.user.roles])}):null});
export const localAccountKey=key=>accountStorageKey(key,userId);
export const localAccountStorage=storage=>accountStorageAdapter(storage,userId);
export function announceAccountChange(){try{localStorage.setItem('vision-lab-account-change',`${Date.now()}:${Math.random()}`);}catch{/* Server identity is still checked on focus. */}}
function lockAccount(){
  if(locked)return;locked=true;
  // Existing lifecycle listeners cancel countdowns, terminate workers and stop capture.
  window.dispatchEvent(new Event('pagehide'));
  for(const media of document.querySelectorAll('video,audio'))for(const track of media.srcObject?.getTracks?.()||[])track.stop();
  const veil=document.createElement('section');veil.setAttribute('role','alertdialog');veil.setAttribute('aria-modal','true');veil.setAttribute('aria-labelledby','account-lock-title');
  veil.style.cssText='position:fixed;inset:0;z-index:2147483647;background:#11131b;color:#f3f4fb;display:grid;place-content:center;padding:24px;gap:16px;font:16px system-ui';
  const title=document.createElement('h1');title.id='account-lock-title';title.textContent='Your account session changed';
  const text=document.createElement('p');text.textContent='Reload to continue with the current account. Your saved examples are preserved.';
  const button=document.createElement('button');button.textContent='Reload workspace';button.onclick=()=>location.reload();
  for(const child of document.body.children)child.inert=true;veil.append(title,text,button);document.body.append(veil);button.focus();
}
async function checkAccount(){
  if(locked||document.hidden)return;
  try{const next=await client.refresh();if((next.user?.id||null)!==userId||userId&&JSON.stringify(next.user.roles)!==JSON.stringify(context.user.roles))lockAccount();}
  catch{if(userId)lockAccount();}
}
if(browser&&!(uncertain&&document.documentElement.dataset.accountsVersion)){
  window.addEventListener('storage',event=>{if(event.key==='vision-lab-account-change')lockAccount();});
  window.addEventListener('focus',checkAccount);document.addEventListener('visibilitychange',checkAccount);
  const timer=setInterval(checkAccount,60000);window.addEventListener('pagehide',()=>clearInterval(timer),{once:true});
  if(uncertain&&!document.documentElement.dataset.accountsVersion)queueMicrotask(lockAccount);
}
