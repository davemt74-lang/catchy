import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.env.CATCH_EXTRACTED_ROOT||'/tmp/catch-release-test'),out=resolve(process.env.LIVE_BROWSER_RESULTS||'/tmp/live-results');
const playwright=await import(pathToFileURL(join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')));
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{const file=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}if(file.endsWith('/favicon.ico')){res.writeHead(204).end();return;}try{res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));await mkdir(out,{recursive:true});
const signedIn=!!process.env.LIVE_ACCOUNTS_URL,base=process.env.LIVE_ACCOUNTS_URL||`http://127.0.0.1:${server.address().port}`,reports=[];
const historySave='**/api/accounts.php?action=save_training_session';
const editorURL=hand=>base+(hand?'/hand-training-v1.29.0.html':'/motion-v1.29.0.html');
async function signIn(context,engine,viewport,role='customer'){
 const api=base+'/api/accounts.php?action=';
 const initial=await context.request.get(api+'session');assert.ok(initial.ok());
 const {session}=await initial.json();const width=viewport.width===390?390:1440;
 const response=await context.request.post(api+'login',{headers:{'X-Vision-CSRF':session.csrf},data:{email:`${role}-${engine}-${width}@example.test`,password:'A secure password 123!'}});
 assert.ok(response.ok(),`Real PHP test account could not sign in: ${response.status()}`);
 return (await response.json()).session.user.id;
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function tab(page,hand){await page.locator(`[data-vision-tab="${hand?'recognizer':'test'}"]`).click();await page.locator(`[data-vision-panel="${hand?'recognizer':'test'}"]`).waitFor({state:'visible'});}
async function initialize(page,hand){
 await page.goto(editorURL(hand));await page.waitForFunction(()=>!document.querySelector('#app-status').textContent.startsWith('Loading'));
 await page.evaluate(async hand=>{
  const m=await import(hand?'./hand-training-app-v1.29.0.js':'./motion-app-v1.29.0.js');const e=hand?m.handTrainingEditor:m.motionEditor;const camera=e.camera;camera.handTracker&&(camera.handTracker.delegate='CPU');camera.tracker&&(camera.tracker.delegate='CPU');
  const {localAccountKey}=await import('./account-context-v1.29.0.js');
  const extractor=camera.extractor();
  if(hand){const {makeHandTrainingDemo}=await import('./personal-hand-training-v1.29.0.js');await e.store.ready();const profile=await e.store.createProfile('Live practice test');
   for(const [kind,label]of[['pinch','Pinch'],['fist','Fist']])for(let i=0;i<2;i++){const s=makeHandTrainingDemo({kind,label,profileId:profile.profile_id,variant:10+i+(kind==='fist'?20:0)});s.source='camera';s.extractor=extractor;await e.store.saveSample(profile.profile_id,s,{reviewed:true});}
   localStorage.setItem(localAccountKey('pinch-personal-hand-preferences-v1'),JSON.stringify({profileId:profile.profile_id,source:'camera'}));
  }else{const {MotionStore}=await import('./motion-storage-v1.29.0.js');const {makeMotionSample}=await import('./motion-fixtures-v1.29.0.js');const store=new MotionStore({name:localAccountKey('pinch-motion-examples-v2')});
   for(const [kind,label]of[['waving','Wave'],['squats','Squat']])for(let i=0;i<2;i++){const s=makeMotionSample({kind,label,seed:10+i+(kind==='squats'?20:0),source:'camera',durationMs:2600,cycles:1});s.extractor=extractor;await store.save(s,{reviewed:true});}store.close();localStorage.setItem(localAccountKey('pinch-motion-preferences-v1'),JSON.stringify({mode:'camera',recognizerKind:'custom'}));
  }
  localStorage.setItem('pinch-recording-countdown-seconds-v1','1');
 },hand);
 await page.reload();await page.waitForFunction(async hand=>{const m=await import(hand?'./hand-training-app-v1.29.0.js':'./motion-app-v1.29.0.js');window.editor=hand?m.handTrainingEditor:m.motionEditor;return !!window.editor.state.model;},hand);
 await page.evaluate(async hand=>{
  const camera=window.editor.camera,trackers=hand?[camera.tracker]:[camera.bodyTracker,camera.handTracker];
  for(const tracker of trackers){tracker.delegate='CPU';tracker.start=async()=>tracker;for(const name of ['stop','pauseProcessing','resumeProcessing','requestFrame'])tracker[name]=()=>{};}
  const {makeHandTrainingDemo}=await import('./personal-hand-training-v1.29.0.js'),{makeMotionSample}=await import('./motion-fixtures-v1.29.0.js');
  window.liveFeedKind=hand?'open':'standing';window.liveFeedAt=performance.now();window.liveFeedEnabled=true;
  const samples=Object.fromEntries((hand?['open','pinch','fist']:['standing','waving','squats']).map(kind=>[kind,hand?makeHandTrainingDemo({kind,variant:99}):makeMotionSample({kind,seed:99,source:'camera',durationMs:2600,cycles:1})]));
  window.liveFeedTimer=setInterval(()=>{
   if(!window.liveFeedEnabled)return;const sample=samples[window.liveFeedKind],elapsed=performance.now()-window.liveFeedAt,duration=sample.frames.at(-1).t_ms,index=Math.min(sample.frames.length-1,Math.floor(Math.max(0,elapsed)/duration*(sample.frames.length-1))),frame=sample.frames[index];
   if(hand){const hands=Object.fromEntries(['left','right'].map(side=>[side,frame.hands[side]?{landmarks:frame.hands[side].landmarks.map(p=>({x:1-p.x,y:p.y,z:0})),handedness_score:1}:null]));camera.accept(hands,{timestamp:performance.now(),width:640,height:480,fps:20,inferenceMs:4});}
   else camera._acceptBody({landmarks:[frame.body.landmarks]},{timestamp:performance.now(),width:640,height:480});
  },50);
 },hand);
}
async function move(page,kind){await page.evaluate(kind=>{window.liveFeedKind=kind;window.liveFeedAt=performance.now();},kind);}
async function start(page,host,{resume=false}={}){await page.locator(host+` [data-live-${resume?'resume':'start'}]`).click({delay:220});await page.locator('#recording-countdown').waitFor({state:'visible'});await page.waitForFunction(()=>window.editor.state.livePractice?.phase==='active');await page.locator('#recording-countdown').waitFor({state:'hidden'});}
async function exportSummary(page,host){const pending=page.waitForEvent('download');await page.locator(host+' [data-live-export]').click();const file=await pending;return JSON.parse(await readFile(await file.path(),'utf8'));}
async function verifySavedTraining(page,hand,host,a,b){
 const history=page.locator('[data-training-history]'),entries=history.locator('[data-sessions] > details');
 await history.getByText('Training history · Saved',{exact:true}).waitFor();
 await history.locator(':scope > summary').click();await entries.nth(1).waitFor();
 assert.equal(await entries.count(),2);
 await entries.first().locator('summary').click();
 assert.match(await entries.first().textContent(),new RegExp(`${a} · 2/2 reps`));
 assert.match(await entries.first().textContent(),new RegExp(`${b} · 1/1 reps`));
 await history.locator('[data-movements]').getByText(new RegExp(`${a}.*2/2 routine reps`)).waitFor();
 await history.locator('[data-movements]').getByText(new RegExp(`${b}.*2 detections.*1/1 routine reps`)).waitFor();
 await history.getByRole('button',{name:'Use suggested routine'}).click();
 assert.equal(await page.locator(host+' [data-live-mode]').inputValue(),'routine');
 const target=page.locator(host+' [data-live-reps]').first();assert.equal(await target.inputValue(),'2');await target.fill('3');
 assert.equal(await target.inputValue(),'3');
 assert.equal(await page.evaluate(hand=>hand?window.editor.camera.running:window.editor.camera.isRunning,hand),false);
}
try{
 for(const engine of (process.env.LIVE_ENGINES||'chromium,webkit').split(',')){const browser=await playwright[engine].launch({headless:true,...(engine==='chromium'&&process.env.LIVE_CHROMIUM?{executablePath:process.env.LIVE_CHROMIUM}:{})});try{
  for(const viewport of [{width:1366,height:768},{width:390,height:844}]){
   const report={engine,viewport,status:'passed',checks:[],errors:[],missing:[]};reports.push(report);
   // Use one authenticated fixture for both editors. Each fresh-device check below
   // still signs in separately without sharing the fixture's browser storage.
   let owner=null,cookies=[];
   if(signedIn){
    const fixture=await browser.newContext();
    try{owner=await signIn(fixture,engine,viewport);cookies=await fixture.cookies();}finally{await fixture.close();}
   }
   for(const hand of [true,false]){
    const context=await browser.newContext({viewport,acceptDownloads:true});const page=await context.newPage();page.setDefaultTimeout(15000);
    page.on('pageerror',e=>report.errors.push(String(e)));page.on('response',r=>{if(r.status()>=400)report.missing.push(`${r.status()} ${r.url()}`);});
    const label=hand?'hand':'body',host=hand?'#hand-live-practice':'#body-live-practice',a=hand?'Pinch':'Wave',b=hand?'Fist':'Squat',kindA=hand?'pinch':'waving',kindB=hand?'fist':'squats';
    try{
     console.log(`Live practice: ${engine} ${viewport.width} ${label}`);
     if(signedIn)await context.addCookies(cookies);
     await initialize(page,hand);await tab(page,hand);assert.equal(await page.locator(host+' [data-live-start]').isDisabled(),true);assert.equal(await page.evaluate(()=>window.editor.state.livePractice),null);report.checks.push(`${label}: loading taught movements keeps camera and practice off`);
     const before=await page.evaluate(hand=>({model:window.editor.state.model.model_id,samples:hand?window.editor.state.samples.length:null,evaluations:hand?window.editor.state.evaluations.length:window.editor.state.customValidation.rows.length}),hand);
     await page.locator('[data-vision-tab="capture"]').click();await page.locator('#start-camera').click();await wait(700);await tab(page,hand);
     await page.locator(host+' [data-live-start]').click({delay:220});await page.locator('#recording-countdown').waitFor({state:'visible'});assert.equal(await page.evaluate(()=>window.editor.state.livePractice),null);await page.locator('#cancel-countdown').click();await wait(250);assert.equal(await page.evaluate(()=>window.editor.state.livePractice),null);report.checks.push(`${label}: held Start click and Cancel cannot start early or create observations`);
     await tab(page,hand);await start(page,host);await move(page,kindA);await page.waitForFunction(a=>window.editor.state.livePractice?.counts[a]===1,a);await wait(3000);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.detections),1);report.checks.push(`${label}: continuous fresh geometry recognizes one complete movement and holds at one`);
     await page.evaluate(()=>window.dispatchEvent(new Event('blur')));await page.waitForFunction(()=>window.editor.state.livePractice.phase==='paused');assert.equal(await page.evaluate(()=>window.editor.state.livePractice.bufferCount),0);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.detections),1);report.checks.push(`${label}: focus loss pauses and discards unfinished evidence without losing completed counts`);
     await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await wait(700);await tab(page,hand);await page.locator(host+' [data-live-resume]').click();await page.locator('#recording-countdown').waitFor({state:'visible'});await page.locator('#cancel-countdown').click();assert.equal(await page.evaluate(()=>window.editor.state.livePractice.phase),'paused');assert.equal(await page.evaluate(()=>window.editor.state.livePractice.detections),1);report.checks.push(`${label}: Resume uses the saved countdown and Cancel preserves the paused summary`);
     await tab(page,hand);await start(page,host,{resume:true});assert.equal(await page.evaluate(()=>window.editor.state.livePractice.detections),1);await page.locator(hand?'#dock-stop':'#active-stop').click();assert.equal(await page.evaluate(()=>window.editor.state.livePractice.phase),'ended');report.checks.push(`${label}: explicit Resume restores counts with fresh evidence and End fences the worker`);
     if(signedIn){await tab(page,hand);await page.getByText('Training history · Saved',{exact:true}).waitFor();report.checks.push(`${label}: explicit End saves the session to the signed-in account`);}
     await tab(page,hand);await page.locator(host+' [data-live-mode]').selectOption('routine');let rows=page.locator(host+' .live-step');await rows.nth(0).locator('select').selectOption(a);await rows.nth(0).locator('input').fill('2');await page.locator(host+' [data-live-add]').click();await rows.nth(1).locator('select').selectOption(b);await rows.nth(1).locator('input').fill('1');await start(page,host);await move(page,kindB);
     await page.waitForFunction(b=>window.editor.state.livePractice?.counts[b]===1,b);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.stepIndex),0);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.stepReps),0);report.checks.push(`${label}: the coach presents the first move and ignores wrong-movement reps`);
     await move(page,kindA);await page.waitForFunction(()=>window.editor.state.livePractice.stepReps===1&&window.editor.state.livePractice.stepIndex===0);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.stepIndex),0);report.checks.push(`${label}: one completed rep stays on the current move until its full target is reached`);await page.waitForFunction(()=>window.editor.state.livePractice.lastLabel===null);await move(page,kindA);await page.waitForFunction(()=>window.editor.state.livePractice.stepIndex===1);await page.waitForFunction(b=>document.querySelector('[data-live-prompt]').textContent.includes(b),b);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.stepReps),0);report.checks.push(`${label}: completing the requested reps automatically presents the next move`);
     let serverSaved;
     if(signedIn)await page.route(historySave,async route=>{serverSaved=(await route.fetch()).status();await route.abort('failed');});
     await move(page,kindB);await page.waitForFunction(()=>window.editor.state.livePractice.phase==='complete');assert.equal(await page.evaluate(()=>window.editor.state.livePractice.stepIndex),2);assert.equal(await page.evaluate(()=>window.editor.state.livePractice.detections),4);await tab(page,hand);await page.screenshot({path:join(out,`${engine}-${viewport.width}-${label}-routine-complete.png`)});report.checks.push(`${label}: the final requested rep completes the routine without actions`);
     if(signedIn){await page.getByText('Training history · Save pending',{exact:true}).waitFor();assert.equal(serverSaved,200);await page.unroute(historySave);report.checks.push(`${label}: completed routine retains a retry record after losing the server acknowledgement`);}
     const summary=await exportSummary(page,host);assert.equal(summary.contract,'pinch.live-practice.v1');assert.equal(summary.mode,'routine');assert.equal(summary.phase,'complete');assert.doesNotMatch(JSON.stringify(summary),/landmarks|features|"frames"|bufferCount/);
     const after=await page.evaluate(hand=>({model:window.editor.state.model.model_id,samples:hand?window.editor.state.samples.length:null,evaluations:hand?window.editor.state.evaluations.length:window.editor.state.customValidation.rows.length}),hand);assert.deepEqual(after,before);report.checks.push(`${label}: exported summaries and routine progress never become teaching or formal validation`);
     await page.locator(host+' [data-live-teach-name]').selectOption(a);await page.locator(host+' [data-live-teach]').click();assert.equal(await page.locator(hand?'#motion-name':'#motion-label').inputValue(),a);assert.equal(await page.locator('[data-vision-panel="capture"]').isVisible(),true);report.checks.push(`${label}: Teach clearer selects the movement and requires the existing explicit recording/review/Save flow`);
     await tab(page,hand);await page.locator(host+' [data-live-mode]').selectOption('free');await start(page,host);await move(page,kindA);
     await page.evaluate(async hand=>{if(hand){const s=window.editor.state.samples[0];await window.editor.store.relabelSample(window.editor.state.profileId,s.sample_id,'Changed externally');}else{const {MotionStore}=await import('./motion-storage-v1.29.0.js'),{localAccountKey}=await import('./account-context-v1.29.0.js');const store=new MotionStore({name:localAccountKey('pinch-motion-examples-v2')}),rows=await store.list();await store.relabel(rows[0].sample_id,'Changed externally');store.close();}},hand);
     await page.waitForFunction(()=>window.editor.state.livePractice.phase==='ended');assert.equal(await page.evaluate(()=>window.editor.state.livePractice.detections),0);report.checks.push(`${label}: external teaching edits exclude the pending match before counting`);
     await page.reload();await page.waitForFunction(async hand=>{const m=await import(hand?'./hand-training-app-v1.29.0.js':'./motion-app-v1.29.0.js');window.editor=hand?m.handTrainingEditor:m.motionEditor;return !!window.editor.state.model;},hand);assert.equal(await page.evaluate(()=>window.editor.state.livePractice),null);assert.equal(await page.evaluate(hand=>hand?window.editor.camera.running:window.editor.camera.isRunning,hand),false);report.checks.push(`${label}: reload keeps saved teaching and returns with camera and practice off`);
     if(signedIn){
      await tab(page,hand);await verifySavedTraining(page,hand,host,a,b);
      report.checks.push(`${label}: retry after reload saves once, progress separates wrong movements, suggested reps stay editable`);
      const anotherDevice=await browser.newContext({viewport});
      try{
       assert.equal(await signIn(anotherDevice,engine,viewport),owner);
       const fresh=await anotherDevice.newPage();await fresh.goto(hand?editorURL(hand):base+'/vision-lab.html');await fresh.locator('[data-workspace-account-identity]').waitFor();await tab(fresh,hand);
       await fresh.locator('[data-training-history] > summary').click();await fresh.locator('[data-sessions] > details').nth(1).waitFor();
       assert.equal(await fresh.locator('[data-sessions] > details').count(),2);
       report.checks.push(`${label}: fresh browser retrieves the account sessions without local camera teaching`);
       const trainer=await signIn(anotherDevice,engine,viewport,'trainer');assert.notEqual(trainer,owner);
       const url=base+`/api/accounts.php?action=training_history&kind=${label}&account_id=`;
       assert.equal((await anotherDevice.request.get(url+owner)).status(),409);
       assert.deepEqual((await (await anotherDevice.request.get(url+trainer)).json()).sessions,[]);
       report.checks.push(`${label}: another signed-in account cannot read the first account history`);
      }finally{await anotherDevice.close();}
     }
     await tab(page,hand);const layout=await page.evaluate(()=>({doc:document.documentElement.scrollWidth,width:innerWidth,height:innerHeight,docHeight:document.documentElement.scrollHeight}));assert.ok(layout.doc<=layout.width+1);assert.ok(layout.docHeight<=layout.height+1);report.checks.push(`${label}: existing desktop/mobile editor layout has no page overflow`);
    }catch(error){report.status='failed';report.errors.push(`${label}: ${error.stack||error}`);report.diagnostics??=[];report.diagnostics.push(await page.evaluate(()=>({practice:window.editor?.state.livePractice,camera:window.editor?.camera.snapshot(),feed:window.liveFeedKind,elapsed:performance.now()-window.liveFeedAt})).catch(()=>null));await page.screenshot({path:join(out,`${engine}-${viewport.width}-${label}-failure.png`)}).catch(()=>{});}
    finally{await context.close();}
   }
  }
 }finally{await browser.close();}}
}finally{await writeFile(join(out,'live.json'),JSON.stringify(reports,null,2));server.close();}
console.log(JSON.stringify(reports));if(reports.some(r=>r.status!=='passed'||r.errors.length||r.missing.length))process.exitCode=1;

