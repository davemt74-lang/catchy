import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join,extname,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
const root=resolve(process.env.CATCH_EXTRACTED_ROOT||'/tmp/catch-release-test'),out=resolve(process.env.TEACHING_BROWSER_RESULTS||'/tmp/teaching-results');
const playwright=await import(pathToFileURL(join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')));
const types={'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.svg':'image/svg+xml'};
const server=createServer(async(req,res)=>{const file=resolve(root,'.'+decodeURIComponent(new URL(req.url,'http://localhost').pathname));if(!file.startsWith(root+sep)){res.writeHead(403).end();return;}if(file.endsWith('/favicon.ico')){res.writeHead(204).end();return;}try{res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream'}).end(await readFile(file));}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));await mkdir(out,{recursive:true});const base=`http://127.0.0.1:${server.address().port}`,reports=[];
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function tab(page,key){await page.locator(`[data-vision-tab="${key}"]`).click();await page.locator(`[data-vision-panel="${key}"]`).waitFor({state:'visible'});}
async function stage(page){if(await page.evaluate(()=>matchMedia('(max-width:900px)').matches&&document.querySelector('.vision-shell').dataset.sidebarOpen==='true'))await page.locator('[data-vision-header] [data-vision-sidebar-toggle]').click();}
async function adapter(page,hand){await page.evaluate(async hand=>{
 const module=await import(hand?'./hand-training-app-v1.24.0.js':'./motion-app-v1.24.0.js');window.editor=hand?module.handTrainingEditor:module.motionEditor;
 const camera=window.editor.camera,trackers=hand?[camera.tracker]:[camera.bodyTracker,camera.handTracker];
 for(const tracker of trackers){tracker.delegate='CPU';tracker.start=async()=>tracker;for(const name of ['stop','pauseProcessing','resumeProcessing','requestFrame'])tracker[name]=()=>{};}
 window.feedKind=hand?'pinch':'waving';window.feedVariant=20;window.feedEnabled=true;
 const {makeHandTrainingDemo}=await import('./personal-hand-training-v1.24.0.js');const {makeMotionFrames}=await import('./motion-fixtures-v1.24.0.js');
 window.feedTimer=setInterval(()=>{
  if(!window.feedEnabled)return;const state=window.editor.state,recorder=state.testRun?.recorder||window.editor.recorder;
  const start=recorder.state==='recording'?recorder.startedAt:null,elapsed=start?performance.now()-start:0;
  if(hand){const sample=makeHandTrainingDemo({kind:window.feedKind,variant:window.feedVariant});const frame=sample.frames[Math.min(sample.frames.length-1,Math.floor(elapsed/50))];const hands=Object.fromEntries(['left','right'].map(side=>[side,frame.hands[side]?{landmarks:frame.hands[side].landmarks.map(point=>({x:1-point.x,y:point.y,z:0})),handedness_score:1}:null]));camera.accept(hands,{timestamp:performance.now(),width:640,height:480,fps:20,inferenceMs:4});}
  else{const frames=makeMotionFrames({kind:window.feedKind,seed:window.feedVariant,cycles:1,durationMs:5000});const frame=frames[Math.min(frames.length-1,Math.floor(elapsed/50))];camera._acceptBody({landmarks:[frame.body.landmarks]},{timestamp:performance.now(),width:640,height:480});}
 },50);
},hand);}
async function countdown(page,panel='capture'){await tab(page,panel);const node=page.locator(`[data-vision-panel="${panel}"] [data-recording-delay-input]`);await node.fill('1');await node.dispatchEvent('change');}
async function recordExample(page,hand){
 const before=await page.evaluate(()=>window.editor.state.teaching.count);
 await tab(page,'capture');await page.locator('#record-example').click();await page.locator('#recording-countdown').waitFor({state:'visible'});
 assert.equal(await page.evaluate(()=>window.editor.recorder.frames.length),0);
 await page.waitForFunction(()=>window.editor.recorder.state==='recording');await page.locator('#recording-countdown').waitFor({state:'hidden'});
 await wait(hand?1400:2400);await page.locator(hand?'#dock-stop':'#active-stop').click();
 await page.waitForFunction(hand?()=>!!window.editor.state.review:()=>!!window.editor.state.pendingReview);await tab(page,'examples');
 assert.equal(await page.locator(hand?'#save-sample':'#save-example').isDisabled(),true);assert.equal(await page.evaluate(()=>window.editor.state.teaching.count),before);
 await page.locator(hand?'#review-replay':'#coach-replay').click();
 await page.waitForFunction(hand?()=>window.editor.state.review?.reviewed:()=>window.editor.state.reviewComplete);
 await tab(page,'examples');await page.locator(hand?'#save-sample':'#save-example').click();
 await page.waitForFunction(hand?()=>!window.editor.state.review:()=>!window.editor.state.pendingReview);
}
async function customTest(page,kind,expected){
 await page.evaluate(kind=>{window.feedKind=kind;window.feedVariant+=7;},kind);await tab(page,'test');await page.locator('#custom-expected').selectOption(expected);await page.locator('#custom-test-duration').fill('3');
 const before=await page.evaluate(()=>window.editor.state.customValidation.rows.length);await page.locator('#start-test').click();await page.locator('#recording-countdown').waitFor({state:'visible'});
 await page.waitForFunction(()=>window.editor.state.testRun?.kind==='custom');await page.locator('#recording-countdown').waitFor({state:'hidden'});await wait(2400);await page.locator('#active-stop').click();
 await page.waitForFunction(n=>window.editor.state.customValidation.rows.length>n,before);await tab(page,'test');
}
try{
 for(const engine of ['chromium','webkit']){const browser=await playwright[engine].launch({headless:true});try{
  for(const viewport of [{width:1366,height:768},{width:390,height:844}]){
   console.log(`Teaching: ${engine} ${viewport.width}`);const context=await browser.newContext({viewport}),page=await context.newPage(),checks=[],errors=[],missing=[];page.setDefaultTimeout(18000);
   page.on('pageerror',e=>errors.push(e.message));page.on('response',r=>{if(r.status()>=400)missing.push(r.url());});
   try{
    await page.goto(base+'/hand-training-v1.24.0.html');await adapter(page,true);await page.waitForFunction(()=>document.getElementById('storage-note').textContent.startsWith('Reviewed examples'));
    await tab(page,'capture');await page.locator('#new-profile').click();await page.locator('#profile-name').fill('Guided teaching');await page.locator('#save-profile').click();await page.waitForFunction(()=>!!window.editor.state.profileId);
    await page.locator('#motion-name').fill('Natural pinch');await page.locator('#hand-teaching-start').click();assert.equal(await page.evaluate(()=>window.editor.camera.running),false);checks.push('starting a hand session never starts the camera');
    await countdown(page);await page.locator('#start-camera').click();await page.waitForFunction(()=>window.editor.camera.running);
    await tab(page,'capture');await page.locator('#record-example').click();await page.locator('#recording-countdown').waitFor({state:'visible'});await page.locator('#cancel-countdown').click();assert.equal(await page.evaluate(()=>window.editor.state.teaching.count),0);checks.push('canceling a countdown never advances the teaching goal');
    for(let i=0;i<3;i++){await page.evaluate(i=>window.feedVariant=20+i*7,i);await recordExample(page,true);await page.waitForFunction(n=>window.editor.state.teaching.count===n,i+1);}
    await page.waitForFunction(()=>window.editor.state.teaching.complete&&!!window.editor.state.model);await page.locator('[data-vision-panel="recognizer"]').waitFor({state:'visible'});checks.push('three hand recordings require countdown, full replay and explicit Save','hand session counts distinct reviewed examples and opens Try it when complete');
    const handModel=await page.evaluate(()=>window.editor.state.model.model_id);await page.reload();await adapter(page,true);await page.waitForFunction(()=>window.editor.state.teaching.count===3);assert.equal(await page.evaluate(()=>window.editor.camera.running),false);checks.push('hand teaching setup and progress restore with camera off');
    await tab(page,'capture');await page.locator('#hand-teaching-stop').click();assert.equal(await page.evaluate(()=>window.editor.state.samples.length),3);assert.equal(await page.evaluate(()=>window.editor.state.model.model_id),handModel);checks.push('ending a guided hand session preserves saved learning');
    await page.goto(base+'/motion-v1.24.0.html');await adapter(page,false);await page.waitForFunction(()=>document.documentElement.dataset.motionState==='ready'||!!window.editor);
    await tab(page,'capture');await page.locator('#motion-label').fill('Natural wave');await page.locator('#body-teaching-start').click();await page.waitForFunction(()=>window.editor.state.recognizerKind==='custom');assert.equal(await page.evaluate(()=>window.editor.camera.isRunning),false);checks.push('custom body teaching is explicit and never starts a camera automatically');
    await countdown(page);await page.locator('#start-camera').click();await page.waitForFunction(()=>window.editor.camera.isRunning);
    for(let i=0;i<3;i++){await page.evaluate(i=>window.feedVariant=30+i*11,i);await recordExample(page,false);await page.waitForFunction(n=>window.editor.state.teaching.count===n,i+1);}
    await page.waitForFunction(()=>window.editor.state.teaching.complete&&!!window.editor.state.model);await page.locator('[data-vision-panel="test"]').waitFor({state:'visible'});assert.deepEqual(await page.evaluate(()=>window.editor.state.model.labels),['Natural wave']);checks.push('body teaching learns a named wave without jumping-jack cycles','three body takes are distinct, reviewed, saved and followed by Test');
    const frozen=await page.evaluate(()=>window.editor.state.model.model_id),eventCounts=await page.locator('#event-counts').innerText();await countdown(page,'test');
    await customTest(page,'waving','positive:'+encodeURIComponent('Natural wave'));assert.equal(await page.evaluate(()=>window.editor.state.customValidation.positiveHits),1);checks.push('fresh custom movement matches the intended name');
    await customTest(page,'standing','negative');assert.equal(await page.evaluate(()=>window.editor.state.customValidation.falsePositives),0);checks.push('other-movement tests stay separate from positive matches');
    await tab(page,'test');await page.locator('#custom-test-duration').fill('2');await page.locator('#start-test').click();await page.waitForFunction(()=>!!window.editor.state.testRun);await page.waitForFunction(()=>window.editor.state.customValidation.negativeAttempts===2);assert.equal(await page.evaluate(()=>window.editor.state.customValidation.interrupted),0);checks.push('minimum custom test time waits for two seconds of observed frames');
    assert.equal(await page.evaluate(()=>window.editor.state.teaching.count),3);assert.equal(await page.evaluate(()=>window.editor.state.model.model_id),frozen);assert.equal(await page.locator('#event-counts').innerText(),eventCounts);checks.push('custom tests never train, change thresholds or publish action events');
    await page.screenshot({path:join(out,`${engine}-${viewport.width}-custom-body-results.png`)});
    await page.reload();await adapter(page,false);await page.waitForFunction(()=>window.editor.state.model?.contract==='pinch.body.custom-recognizer.v1');assert.equal(await page.evaluate(()=>window.editor.state.model.model_id),frozen);assert.equal(await page.evaluate(()=>window.editor.state.customValidation.positiveHits),1);assert.equal(await page.evaluate(()=>window.editor.camera.isRunning),false);checks.push('custom frozen identity and result summaries restore with camera off');
    await tab(page,'capture');await page.locator('#start-camera').click();await page.waitForFunction(()=>window.editor.camera.isRunning);await page.evaluate(()=>{window.feedKind='squats';window.feedVariant=81;});await tab(page,'capture');await page.locator('#motion-label').fill('Natural squat');
    await recordExample(page,false);await page.waitForFunction(()=>window.editor.state.model?.labels.length===2);checks.push('another named body movement joins the frozen label set');
    await countdown(page,'test');await customTest(page,'squats','positive:'+encodeURIComponent('Natural wave'));assert.equal(await page.evaluate(()=>window.editor.state.customValidation.missed),1);assert.equal(await page.evaluate(()=>window.editor.state.customValidation.confused),1);checks.push('a wrong learned movement is a miss, never a positive hit');
    await page.evaluate(()=>window.feedKind='waving');await tab(page,'test');await page.locator('#custom-expected').selectOption('positive:'+encodeURIComponent('Natural wave'));await page.locator('#start-test').click();await page.waitForFunction(()=>!!window.editor.state.testRun);await wait(2200);
    await page.evaluate(async()=>{const {MotionStore}=await import('./motion-storage-v1.24.0.js');const store=new MotionStore();const rows=await store.list();await store.delete(rows.find(row=>row.label==='Natural squat').sample_id);store.close();});
    await page.locator('#active-stop').click();await page.waitForFunction(()=>window.editor.state.model?.labels.length===1&&!window.editor.state.testRun);await tab(page,'test');assert.equal(await page.evaluate(()=>window.editor.state.model.model_id),frozen);assert.equal(await page.evaluate(()=>window.editor.state.customValidation.positiveHits),1);assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('pinch-custom-body-evaluations-v1')).rows.at(-1).interrupted),true);assert.match(await page.locator('#test-status').innerText(),/excluded|changed/i);checks.push('external teaching edits exclude a stale test and refresh recognition');
    await tab(page,'recognizer');await page.locator('#recognizer-kind').selectOption('cycles');await page.waitForFunction(()=>window.editor.state.recognizerKind==='cycles');assert.equal(await page.locator('#custom-test-fields').isHidden(),true);checks.push('original jumping-jack mode remains available','existing UI and saved countdown remain in use');
    const size=await page.evaluate(()=>({w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight}));assert.ok(size.w<=viewport.width+1&&size.h<=viewport.height+1,JSON.stringify(size));assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);checks.push('responsive layout has no page overflow, page errors or missing assets');
    reports.push({engine,viewport,status:'passed',checks,errors,missing});
   }catch(error){await page.screenshot({path:join(out,`${engine}-${viewport.width}-failure.png`)});await writeFile(join(out,'failure.json'),JSON.stringify({engine,viewport,message:error.message,checks,errors,missing,status:await page.locator('#app-status').textContent().catch(()=>null),state:await page.evaluate(()=>({kind:window.editor?.state.recognizerKind,model:window.editor?.state.model?.model_id,teaching:window.editor?.state.teaching,test:!!window.editor?.state.testRun,customValidation:window.editor?.state.customValidation})).catch(()=>null)},null,2));throw error;}finally{await context.close();}
  }
 }finally{await browser.close();}}
 await writeFile(join(out,'teaching.json'),JSON.stringify(reports,null,2));console.log(JSON.stringify(reports.map(r=>({engine:r.engine,width:r.viewport.width,checks:r.checks.length,status:r.status}))));
}finally{await new Promise(r=>server.close(r));}
