import assert from 'node:assert/strict';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
const playwright=await import(pathToFileURL(join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')));
const base='http://127.0.0.1:18765/pinch',publicRoot='/tmp/vision-lab-browser/public/pinch',out=process.env.ACCOUNTS_BROWSER_RESULTS||'/tmp/accounts-browser-results',reports=[];
const password='A secure password 123!',nextPassword='A different password 456!',ownerEmail='owner-browser@example.test';
await mkdir(out,{recursive:true});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function ready(page){await page.waitForFunction(()=>!document.querySelector('#account-status')?.textContent.includes('Loading accounts'));}
async function nav(page,section){await page.locator(`[data-section="${section}"]`).click();await page.waitForFunction(()=>document.querySelector('#account-status')?.textContent!=='Working…');}
async function form(page,id,data){for(const [name,value]of Object.entries(data)){const field=page.locator(`#${id} [name="${name}"]`);if(typeof value==='boolean')await field.setChecked(value);else await field.fill(value);}await page.locator(`#${id} button[type="submit"]`).click();await page.waitForFunction(()=>document.querySelector('#account-status')?.textContent!=='Working…');const error=page.locator('#account-status.error');if(await error.count())throw Error(id+': '+await error.textContent());}
async function api(page,action,data={},method='GET'){
  return page.evaluate(async({action,data,method})=>{const session=await(await fetch('./api/accounts.php?action=session',{cache:'no-store'})).json();const url=new URL('./api/accounts.php',location);url.searchParams.set('action',action);if(method==='GET')for(const [k,v]of Object.entries(data))url.searchParams.set(k,String(v));const response=await fetch(url,{method,headers:method==='POST'?{'Content-Type':'application/json','X-Vision-CSRF':session.session.csrf}:{},...(method==='POST'?{body:JSON.stringify(data)}:{})});return {status:response.status,body:await response.json()};},{action,data,method});
}
async function emailToken(email,kind){
  for(let attempt=0;attempt<30;attempt++){
    const names=await readdir('/tmp/vision-lab-browser/mail');
    for(const name of names.reverse()){const text=await readFile(join('/tmp/vision-lab-browser/mail',name),'utf8');if(text.includes(email)){const m=text.match(new RegExp(`#${kind}=([a-f0-9]{64})`));if(m)return m[1];}}
    await sleep(100);
  }throw Error('Expected local PHP email was not captured.');
}
async function register(page,email,trainer=false){
  await page.goto(base+'/accounts-v1.31.0.html');await ready(page);
  await form(page,'register-form',{name:trainer?'Test trainer':'Test customer',email,password,confirm_password:password,trainer});
  await page.locator('#profile-form').waitFor();const token=await emailToken(email,'verify');await page.goto(base+'/accounts-v1.31.0.html#verify='+token);await ready(page);await page.locator('#verify-email').click();await page.getByText('Email verified.',{exact:true}).waitFor();
}
async function login(page,email,pass=password){await page.goto(base+'/accounts-v1.31.0.html');await ready(page);await form(page,'login-form',{email,password:pass});await page.locator('#profile-form').waitFor();}
let installed=false;
for(const [engine,viewport]of [['chromium',{width:1440,height:1000}],['chromium',{width:390,height:844}],['webkit',{width:1440,height:1000}],['webkit',{width:390,height:844}]]){
  const tag=engine+'-'+viewport.width,browser=await playwright[engine].launch({headless:true}),contexts=[],checks=[],errors=[];let primary;
  const check=(condition,label)=>{assert(condition,label);checks.push(label);};
  const newPage=async()=>{const context=await browser.newContext({viewport});contexts.push(context);const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));return page;};
  try{
    console.log('Accounts: '+tag);const admin=primary=await newPage();
    if(!installed){
      await admin.goto(base+'/install.php');await admin.getByRole('heading',{name:'Create your admin account'}).waitFor();
      const code=String(await readFile('/tmp/vision-lab-browser/vision-lab-setup-'+createHash('sha256').update(publicRoot).digest('hex').slice(0,12)+'/setup-code.txt','utf8')).trim();
      check(!(await admin.content()).includes(code),'installer does not reveal the hosting-owner code');
      await admin.locator('[name="setup_key"]').fill('incorrect-code');await admin.locator('[name="name"]').fill('Owner');await admin.locator('[name="email"]').fill(ownerEmail);await admin.locator('[name="password"]').fill(password);await admin.locator('[name="confirm_password"]').fill(password);await admin.locator('[name="base_url"]').fill(base);await admin.locator('[name="mail_from"]').fill('accounts@example.test');await admin.getByRole('button',{name:'Create admin account'}).click();
      await admin.getByRole('alert').waitFor();check((await admin.getByRole('alert').textContent()).includes('Copy the setup code'),'incorrect setup code rejected');
      await admin.locator('[name="setup_key"]').fill(code);await admin.locator('[name="password"]').fill(password);await admin.locator('[name="confirm_password"]').fill(password);await admin.getByRole('button',{name:'Create admin account'}).click();await admin.locator('#profile-form').waitFor();installed=true;
      check((await api(admin,'session')).body.session.user.roles.includes('admin'),'first-run form creates authenticated administrator');
    }else await login(admin,ownerEmail);
    const locked=await admin.context().newPage();await locked.goto(base+'/install.php');await locked.getByRole('heading',{name:'Accounts are ready'}).waitFor();check(await locked.locator('form').count()===0,'installer remains locked after first admin');await locked.close();
    const customer=await newPage(),trainer=await newPage(),customerEmail=`customer-${tag}@example.test`,trainerEmail=`trainer-${tag}@example.test`;
    const editor=await customer.context().newPage();await editor.goto(base+'/hand-training-v1.31.0.html');await editor.waitForFunction(()=>document.querySelector('#app-status')?.textContent&&!document.querySelector('#app-status').textContent.startsWith('Loading'));
    await editor.evaluate(async()=>{const {handTrainingEditor:e}=await import('./hand-training-app-v1.31.0.js');await e.store.ready();await e.store.createProfile('Existing guest teaching');});
    await register(customer,customerEmail);await editor.locator('#account-lock-title').waitFor();check(true,'another tab locks the editor on account change');await editor.reload();await editor.waitForFunction(()=>document.querySelector('#app-status')?.textContent&&!document.querySelector('#app-status').textContent.startsWith('Loading'));
    let profiles=await editor.evaluate(async()=>{const {handTrainingEditor:e}=await import('./hand-training-app-v1.31.0.js');await e.store.ready();return e.store.listProfiles();});check(!profiles.some(p=>p.name==='Existing guest teaching'),'signed-in account does not inherit guest teaching');
    check(await editor.locator('[data-workspace-account-identity]').textContent()==='Test customer','editor header identifies the active account');
    await editor.evaluate(async()=>{const {handTrainingEditor:e}=await import('./hand-training-app-v1.31.0.js');await e.store.createProfile('Customer private teaching');});
    await register(trainer,trainerEmail,true);check((await api(trainer,'session')).body.session.user.roles.includes('trainer'),'trainer registration enables trainer tools');
    const denied=await api(customer,'admin_users');check(denied.status===403,'customer cannot read admin account listings');
    const cookies=await customer.context().cookies();check(cookies.some(c=>c.name.startsWith('vl_account_')&&c.httpOnly&&c.sameSite==='Lax'&&c.path==='/pinch/'),'account cookie is HttpOnly, SameSite=Lax and installation scoped');
    const badRequests=await customer.evaluate(async()=>{const target='./api/accounts.php?action=profile';const noCsrf=await fetch(target,{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});const wrongType=await fetch(target,{method:'POST',headers:{'Content-Type':'text/plain'},body:'{}'});return [noCsrf.status,wrongType.status];});check(badRequests[0]===403&&badRequests[1]===415,'real HTTP wrapper rejects missing CSRF and non-JSON writes');
    await nav(admin,'venues');await form(admin,'venue-create',{name:'Phoenix '+tag,city:'Phoenix',timezone:'America/Phoenix'});await admin.locator('#venue-invite').waitFor();
    const venues=(await api(admin,'dashboard')).body.venues,venue=venues.find(v=>v.name==='Phoenix '+tag);check(!!venue,'venue creation persists to real SQLite database');check((await api(customer,'venue',{venue_id:venue.id})).status===403,'uninvited account cannot open venue');
    await form(admin,'venue-invite',{email:customerEmail});await admin.locator('#invite-url').waitFor();const link=await admin.locator('#invite-url').inputValue();await customer.goto(link);await ready(customer);check(!customer.url().includes('#invite='),'invitation token removed from address bar');await customer.locator('#accept-invite').click();await customer.getByText('Invitation accepted.',{exact:true}).waitFor();
    await customer.locator('[data-open-venue]').click();await customer.locator('#venue-detail').getByRole('heading',{name:'Phoenix '+tag,exact:true}).waitFor();check(await customer.locator('#venue-invite').count()===0,'venue member view omits management controls');check((await api(customer,'update_venue',{venue_id:venue.id,name:'Unauthorized',city:'Phoenix',timezone:'UTC'},'POST')).status===403,'server rejects member venue edits');
    check((await api(customer,'venue',{venue_id:venue.id})).body.members.every(m=>!Object.hasOwn(m,'email')),'member roster excludes other members’ email addresses');
    await nav(trainer,'connections');await form(trainer,'customer-invite',{email:customerEmail});await trainer.locator('#invite-url').waitFor();const connectionLink=await trainer.locator('#invite-url').inputValue();await customer.goto(connectionLink);await ready(customer);await customer.locator('#accept-invite').click();await customer.getByText('Invitation accepted.',{exact:true}).waitFor();check(await customer.locator('[data-disconnect]').count()===1,'customer accepts trainer relationship through UI');
    const oldContext=await customer.context().newPage();await oldContext.goto(base+'/accounts-v1.31.0.html');await ready(oldContext);
    await nav(customer,'profile');await form(customer,'password-form',{current_password:password,password:nextPassword,confirm_password:nextPassword});await customer.getByText('Password updated. Other sessions have been signed out.',{exact:true}).waitFor();check(true,'change-password UI updates authenticated account');
    await customer.locator('#logout').click();await customer.locator('#login-form').waitFor();await editor.locator('#account-lock-title').waitFor();await editor.reload();await editor.waitForFunction(()=>document.querySelector('#app-status')?.textContent&&!document.querySelector('#app-status').textContent.startsWith('Loading'));
    profiles=await editor.evaluate(async()=>{const {handTrainingEditor:e}=await import('./hand-training-app-v1.31.0.js');await e.store.ready();return e.store.listProfiles();});check(profiles.some(p=>p.name==='Existing guest teaching')&&!profiles.some(p=>p.name==='Customer private teaching'),'sign-out restores guest teaching without exposing account teaching');
    await form(customer,'forgot-form',{email:customerEmail});await customer.getByText('If that account is available, a password reset email has been requested.',{exact:true}).waitFor();const reset=await emailToken(customerEmail,'reset');await customer.goto(base+'/accounts-v1.31.0.html#reset='+reset);await ready(customer);await form(customer,'reset-form',{password,confirm_password:password});await customer.getByText('Password updated. Sign in with your new password.',{exact:true}).waitFor();await login(customer,customerEmail);
    check(true,'email transport and reset form recover account');await editor.reload();await editor.waitForFunction(()=>document.querySelector('#app-status')?.textContent&&!document.querySelector('#app-status').textContent.startsWith('Loading'));
    profiles=await editor.evaluate(async()=>{const {handTrainingEditor:e}=await import('./hand-training-app-v1.31.0.js');await e.store.ready();return e.store.listProfiles();});check(profiles.some(p=>p.name==='Customer private teaching'),'same-account teaching restores after recovery');
    await nav(admin,'admin');await form(admin,'admin-search',{q:customerEmail});await admin.locator('[data-edit-user]').waitFor();check(await admin.locator('[data-edit-user]').count()===1,'admin search scopes and renders account result');
    for(const page of [admin,customer,trainer]){const size=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,width:innerWidth,height:document.documentElement.scrollHeight,viewport:innerHeight}));check(size.scroll<=size.width+1&&size.height<=size.viewport+1,'account layout fits '+viewport.width+'px viewport');}
    await admin.locator('[data-edit-user]').click();await form(admin,'admin-user-form',{trainer:true,active:true,current_password:password});await admin.getByText('Account access updated.',{exact:true}).waitFor();check((await api(customer,'session')).body.session.user===null,'admin access changes revoke the target session');
    check(errors.length===0,'no browser JavaScript errors');await admin.screenshot({path:join(out,tag+'.png'),fullPage:true});
    reports.push({engine,viewport,status:'passed',checks});
  }catch(error){let index=0;const states=[];for(const context of contexts)for(const page of context.pages()){await page.screenshot({path:join(out,tag+'-failure-'+index+'.png'),fullPage:true}).catch(()=>{});states.push({index,status:await page.locator('#account-status').textContent().catch(()=>null)});index++;}await writeFile(join(out,tag+'-error.txt'),String(error.stack)+'\n'+errors.join('\n')+'\n'+JSON.stringify(states));throw error;}
  finally{for(const c of contexts)await c.close();await browser.close();}
}
await writeFile(join(out,'summary.json'),JSON.stringify(reports,null,2)+'\n');console.log(JSON.stringify(reports.map(({engine,viewport,checks})=>({engine,viewport,checks:checks.length,status:'passed'}))));
