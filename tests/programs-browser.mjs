import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const {chromium,webkit}=await import(pathToFileURL(join(process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES,'playwright/index.mjs')));
const out=process.env.PROGRAM_BROWSER_RESULTS||'/tmp/program-browser-results';
const base='http://127.0.0.1:18765/pinch';
const version='v1.31.0';
const reports=[];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
await mkdir(out,{recursive:true});

async function signIn(context, role, tag) {
  const api=base+'/api/accounts.php?action=';
  const initial=await (await context.request.get(api+'session')).json();
  const result=await context.request.post(api+'login',{headers:{'X-Vision-CSRF':initial.session.csrf},
    data:{email:role+'-'+tag+'@program.example',password:'Program test password 123!'}});
  assert.ok(result.ok(),'Login failed for '+role+' with HTTP '+result.status());
  return (await result.json()).session.user.id;
}
async function read(context, action, data) {
  const url=new URL(base+'/api/accounts.php');
  url.searchParams.set('action',action);
  for(const [k,v] of Object.entries(data))url.searchParams.set(k,v);
  const response=await context.request.get(url.toString());
  assert.ok(response.ok(),'API '+action+' failed with HTTP '+response.status());
  return response.json();
}
async function tab(page, name) {
  await page.locator('[data-vision-tab="'+name+'"]').click();
  await page.locator('[data-vision-panel="'+name+'"]').waitFor({state:'visible'});
}
async function reviewTake(page, kind) {
  await page.locator('#review-box').waitFor({state:'visible'});
  if(await page.evaluate(()=>matchMedia('(max-width:900px)').matches&&document.querySelector('.vision-shell').dataset.sidebarOpen==='true')){
    await page.locator('[data-vision-header] [data-vision-sidebar-toggle]').click();
  }
  await page.locator(kind==='hand'?'#replay-sample':'#replay-example').click();
  await page.waitForFunction(kind=>kind==='hand'?window.programEditor.state.review?.reviewed:window.programEditor.state.reviewComplete,kind);
  await tab(page,'examples');
}
async function openEditor(page, kind) {
  await page.goto(base+'/'+(kind==='hand'?'hand-training-':'motion-')+version+'.html');
  await page.locator('[data-workspace-account-identity]').waitFor();
  await page.evaluate(async ({kind,version})=>{
    const app=await import('./'+(kind==='hand'?'hand-training-app-':'motion-app-')+version+'.js');
    window.programEditor=kind==='hand'?app.handTrainingEditor:app.motionEditor;
  },{kind,version});
}
async function seed(page, kind) {
  await page.evaluate(async ({kind,version})=>{
    const e=window.programEditor,extractor=e.camera.extractor();
    const {localAccountKey}=await import('./account-context-'+version+'.js');
    if(kind==='hand'){
      const {makeHandTrainingDemo}=await import('./personal-hand-training-'+version+'.js');
      await e.store.ready();
      const profile=await e.store.createProfile('Routine author');
      for(const variant of [10,11]){
        const sample=makeHandTrainingDemo({kind:'pinch',label:'Pinch',profileId:profile.profile_id,variant});
        await e.store.saveSample(profile.profile_id,{...sample,source:'camera',extractor},{reviewed:true});
      }
      localStorage.setItem(localAccountKey('pinch-personal-hand-preferences-v1'),JSON.stringify({profileId:profile.profile_id,source:'camera'}));
    }else{
      const {MotionStore}=await import('./motion-storage-'+version+'.js');
      const {makeMotionSample}=await import('./motion-fixtures-'+version+'.js');
      const store=new MotionStore({name:localAccountKey('pinch-motion-examples-v2')});
      for(const seed of [10,11])await store.save({...makeMotionSample({kind:'waving',label:'Wave',seed,source:'camera',durationMs:2600,cycles:1}),extractor},{reviewed:true});
      store.close();
      localStorage.setItem(localAccountKey('pinch-motion-preferences-v1'),JSON.stringify({mode:'camera',recognizerKind:'custom'}));
    }
  },{kind,version});
  await openEditor(page,kind);
  await page.waitForFunction(()=>window.programEditor.state.model);
}
async function cameraFeed(page, kind, variant=99) {
  await page.evaluate(async ({kind,version,variant})=>{
    const camera=window.programEditor.camera;
    const tracks=kind==='hand'?[camera.tracker]:[camera.bodyTracker,camera.handTracker];
    for(const tracker of tracks){tracker.delegate='CPU';tracker.start=async()=>tracker;for(const name of ['stop','pauseProcessing','resumeProcessing','requestFrame'])tracker[name]=()=>{};}
    const {makeHandTrainingDemo}=await import('./personal-hand-training-'+version+'.js');
    const {makeMotionSample}=await import('./motion-fixtures-'+version+'.js');
    const sample=kind==='hand'?makeHandTrainingDemo({kind:'pinch',variant}):makeMotionSample({kind:'waving',seed:variant,source:'camera',durationMs:2600,cycles:1});
    const rest=kind==='hand'?makeHandTrainingDemo({kind:'open',variant}):makeMotionSample({kind:'standing',seed:variant,source:'camera',durationMs:2600,cycles:1});
    localStorage.setItem('pinch-recording-countdown-seconds-v1','1');
    window.programMoveAt=null;
    setInterval(()=>{
      const active=window.programMoveAt!==null;
      const packet=active?sample:rest;
      const progress=active?(performance.now()-window.programMoveAt)/packet.frames.at(-1).t_ms:0;
      const frame=packet.frames[Math.min(packet.frames.length-1,Math.floor(Math.max(0,progress)*(packet.frames.length-1)))];
      if(kind==='hand'){
        const hands=Object.fromEntries(['left','right'].map(side=>[side,frame.hands[side]?{landmarks:frame.hands[side].landmarks.map(p=>({x:1-p.x,y:p.y,z:0})),handedness_score:1}:null]));
        camera.accept(hands,{timestamp:performance.now(),width:640,height:480,fps:20,inferenceMs:4});
      }else camera._acceptBody({landmarks:[frame.body.landmarks]},{timestamp:performance.now(),width:640,height:480});
    },50);
  },{kind,version,variant});
}
async function openDetails(page, selector) {
  const details=page.locator(selector);
  if(!(await details.evaluate(node=>node.open)))await details.locator(':scope > summary').click();
  return details;
}
const ready=page=>page.evaluate(()=>{window.programMoveAt=null;});
const move=page=>page.evaluate(()=>{window.programMoveAt=performance.now();});

for(const engine of (process.env.PROGRAM_ENGINES||'chromium,webkit').split(',')){
  const browser=await ({chromium,webkit})[engine].launch({headless:true,...(engine==='chromium'&&process.env.PROGRAM_CHROMIUM?{executablePath:process.env.PROGRAM_CHROMIUM}:{})});
  try{
    for(const viewport of [{width:1366,height:768},{width:390,height:844}]){
      const report={engine,viewport,status:'passed',checks:[],errors:[]};
      reports.push(report);
      const tag=engine+'-'+viewport.width;
      const trainer=await browser.newContext({viewport});
      const customer=await browser.newContext({viewport});
      try{
        const trainerId=await signIn(trainer,'trainer',tag), customerId=await signIn(customer,'customer',tag);
        for(const kind of ['hand','body']){
          console.log('Training programs '+tag+' '+kind);
          const owner=await trainer.newPage(), athlete=await customer.newPage();
          for(const page of [owner,athlete]){
            page.setDefaultTimeout(16000);
            page.on('pageerror',error=>report.errors.push(error.message));
          }
          const exerciseTab=kind==='hand'?'recognizer':'test';
          const label=kind==='hand'?'Pinch':'Wave';
          const programName=kind==='hand'?'Finger routine':'Body routine';
          const host=kind==='hand'?'#hand-live-practice':'#body-live-practice';
          try{
            await openEditor(owner,kind);await seed(owner,kind);await tab(owner,exerciseTab);
            await owner.locator(host+' [data-live-mode]').selectOption('routine');
            await owner.locator(host+' [data-live-reps]').first().fill('2');
            const ownPanel=await openDetails(owner,'[data-training-programs]');
            await ownPanel.locator('[data-program-name]').fill(programName);
            await ownPanel.locator('[data-program-save]').click();
            await ownPanel.getByText(programName+' · v1 loaded. Start the camera when ready.',{exact:true}).waitFor();
            const card=(await read(trainer,'program_list',{account_id:trainerId,kind})).programs[0];
            await ownPanel.locator('[data-program-assign]').click();
            await ownPanel.getByText('Program customer · v1',{exact:false}).waitFor();
            report.checks.push(kind+' trainer saves and assigns a trained routine through the editor');

            await openEditor(athlete,kind);await cameraFeed(athlete,kind);await tab(athlete,exerciseTab);
            assert.equal(await athlete.evaluate(()=>window.programEditor.state.model),null);
            const panel=await openDetails(athlete,'[data-training-programs]');
            await panel.locator('option[value="'+card.version_id+'"]').waitFor({state:'attached'});
            await panel.locator('[data-program-list]').selectOption(card.version_id);
            await panel.locator('[data-program-load]').click();
            await panel.getByText(programName+' · v1 loaded. Start the camera when ready.',{exact:true}).waitFor();
            assert.equal(await athlete.evaluate(()=>window.programEditor.state.model),null);
            assert.equal(await athlete.locator(host+' [data-live-reps]').first().inputValue(),'2');
            assert.equal(await panel.locator('[data-program-capture]').isChecked(),false);
            report.checks.push(kind+' fresh device loads the pinned recognizer with the camera off');

            await panel.locator('[data-program-capture]').check();
            await athlete.locator(host+' [data-live-camera]').click();
            await pause(650);
            await tab(athlete,exerciseTab);
            await athlete.locator(host+' [data-live-start]').click();
            await athlete.waitForFunction(()=>window.programEditor.state.livePractice?.phase==='active');
            await move(athlete);
            await athlete.waitForFunction(()=>window.programEditor.state.livePractice?.stepReps===1);
            await ready(athlete);await pause(1000);await move(athlete);
            await athlete.waitForFunction(()=>window.programEditor.state.livePractice?.phase==='complete');
            await tab(athlete,exerciseTab);
            await athlete.getByText('Training history · Saved',{exact:true}).waitFor();
            await openDetails(athlete,'[data-training-programs]');
            const review=panel.getByRole('heading',{name:'Review workout examples'});
            await review.waitFor();
            const before=await read(trainer,'program_review',{account_id:trainerId,program_id:card.id});
            assert.deepEqual(before.examples,[]);assert.deepEqual(before.results,[]);
            const take=panel.locator('section details').first();
            await take.locator('summary').click();
            await take.getByRole('slider',{name:'Review motion frames'}).focus();
            await take.locator('[data-program-submit-take]').click();
            await take.getByText(label+' · Submitted',{exact:true}).waitFor();
            const contributed=await read(trainer,'program_review',{account_id:trainerId,program_id:card.id});
            assert.deepEqual(contributed.examples.map(example=>example.origin),['workout']);
            report.checks.push(kind+' workout completes without local examples and submits only after take review');
            await panel.locator('[data-program-submit-workout]').click();
            await panel.getByText('All selected workout takes submitted.',{exact:true}).waitFor();
            const workoutArchive=await read(trainer,'program_review',{account_id:trainerId,program_id:card.id});
            assert.deepEqual(workoutArchive.examples.map(example=>example.origin),['workout','workout']);
            report.checks.push(kind+' submits remaining opted-in workout takes in one action');

            const history=await openDetails(athlete,'[data-training-history]');
            await history.locator('[data-sessions] > details > summary').first().click();
            await history.getByRole('button',{name:'Share result with trainer'}).click();
            await history.getByText('Workout result shared with your trainer.',{exact:true}).waitFor();
            const shared=await read(trainer,'program_review',{account_id:trainerId,program_id:card.id});
            assert.equal(shared.results[0].summary.program.version_id,card.version_id);
            assert.equal(shared.results[0].summary.routine[0].counted,2);
            const privateHistory=await read(customer,'training_history',{account_id:customerId,kind});
            assert.equal(privateHistory.sessions.length,1);
            report.checks.push(kind+' explicit result sharing keeps the completed program revision and reps');

            await panel.locator('[data-program-teach]').click();
            await athlete.getByText('Record a take, play it through, then choose Submit reviewed take.',{exact:true}).waitFor();
            const startCamera=athlete.locator('#start-camera');
            if(await startCamera.isEnabled())await startCamera.click();
            await ready(athlete);await pause(700);
            await tab(athlete,'capture');
            await athlete.locator('#record-example').click();
            await athlete.waitForFunction(()=>window.programEditor.recorder.state==='recording');
            await move(athlete);await pause(kind==='hand'?1750:2950);
            const end=athlete.locator(kind==='hand'?'#dock-stop':'#active-stop');
            await end.click();
            await reviewTake(athlete,kind);
            const submit=athlete.locator('[data-program-submit-teaching]');
            await submit.waitFor();
            await submit.click();
            await tab(athlete,exerciseTab);
            await panel.getByText('Motion example submitted for routine review.',{exact:true}).waitFor();
            const collected=await read(trainer,'program_review',{account_id:trainerId,program_id:card.id});
            assert.deepEqual(collected.examples.map(example=>example.origin).sort(),['teaching','workout','workout']);
            assert.equal((await read(customer,'training_history',{account_id:customerId,kind})).sessions.length,1);
            report.checks.push(kind+' dedicated teaching submits replayed takes independently of workout progress');

            await openEditor(athlete,kind);await tab(athlete,exerciseTab);
            await openDetails(athlete,'[data-training-programs]');
            const ownTakes=await openDetails(athlete,'[data-program-submissions]');
            await ownTakes.getByText(/Train the robot/).waitFor();
            assert.equal(await ownTakes.locator('[data-program-withdraw]').count(),3);
            await ownTakes.getByText(/Workout/).first().locator('[data-program-withdraw]').click();
            await athlete.waitForFunction(()=>document.querySelectorAll('[data-program-withdraw]').length===2);
            report.checks.push(kind+' contributor reloads and withdraws a stored take from the account archive');

            await ownPanel.getByRole('button',{name:'Refresh activity'}).click();
            const teaching=collected.examples.find(item=>item.origin==='teaching');
            const teachingRow=ownPanel.locator('[data-program-example="'+teaching.id+'"]');
            await teachingRow.waitFor();
            for(const [selector,value] of [['[data-program-filter-contributor]',customerId],['[data-program-filter-movement]',label]]){
              const filter=ownPanel.locator(selector),previous=await filter.elementHandle();
              await filter.selectOption(value);
              await owner.waitForFunction(previous=>!previous.isConnected,previous);
              assert.equal(await filter.inputValue(),value);
            }
            await teachingRow.locator('[data-program-review-take]').click();
            await owner.locator('#review-box').waitFor({state:'visible'});
            report.checks.push(kind+' routine owner opens a contributed take in the existing review editor');
            await reviewTake(owner,kind);
            await owner.locator('[data-revision-keep]').click();
            await tab(owner,exerciseTab);
            await openDetails(owner,'[data-training-programs]');
            await teachingRow.getByText(/Kept in training memory/).waitFor();
            assert.equal(await owner.evaluate(()=>window.programEditor.state.model.training.length),2);
            report.checks.push(kind+' trainer filters submitted takes and keeps a reviewed take in routine memory');
            await teachingRow.locator('[data-revision-example]').check();
            await ownPanel.locator('[data-revision-prepare]').click();
            await ownPanel.getByText('Draft ready for comparison.',{exact:true}).waitFor();
            await ownPanel.locator('[data-revision-publish]').waitFor();
            assert.equal(await ownPanel.locator('[data-revision-publish]').isDisabled(),true);
            await cameraFeed(owner,kind,117);
            await ownPanel.locator('[data-revision-record]').click();
            await owner.getByText('Perform the expected reps, pause briefly, then stop and replay the whole take.',{exact:true}).waitFor();
            await owner.locator('#start-camera').click();
            await ready(owner);await pause(700);
            await tab(owner,'capture');
            await owner.locator('#record-example').click();
            await owner.waitForFunction(()=>window.programEditor.recorder.state==='recording');
            await move(owner);await pause(kind==='hand'?2650:3650);
            await owner.locator(kind==='hand'?'#dock-stop':'#active-stop').click();
            await reviewTake(owner,kind);
            assert.equal(await owner.locator(kind==='hand'?'#save-sample':'#save-example').isDisabled(),true);
            await owner.locator('[data-revision-compare]').click();
            await tab(owner,exerciseTab);
            await openDetails(owner,'[data-training-programs]');
            const result=ownPanel.locator('[data-paired-result]');
            await result.getByText(/Draft ·/).waitFor();
            assert.match(await result.textContent(),/1 expected reps.*Published.*missed.*Draft.*missed/);
            assert.equal(await owner.evaluate(()=>window.programEditor.state.model.training.length),2);
            report.checks.push(kind+' compares a new replay against both recognizers without saving it as teaching');
            await ownPanel.locator('[data-revision-publish]').click();
            await ownPanel.getByText(programName+' · v2 loaded. Start the camera when ready.',{exact:true}).waitFor();
            assert.equal((await read(customer,'program_list',{account_id:customerId,kind})).programs[0].version_id,card.version_id);
            report.checks.push(kind+' reviewed teaching publishes a new version while the prior assignment stays pinned');
            await ownPanel.locator('[data-revision-select]').selectOption(card.version_id);
            await ownPanel.locator('[data-revision-switch]').click();
            await ownPanel.getByText('Current published revision v1',{exact:true}).waitFor();
            assert.equal((await read(trainer,'program_list',{account_id:trainerId,kind})).programs[0].version_id,card.version_id);
            assert.equal((await read(customer,'training_history',{account_id:customerId,kind})).sessions[0].program.version_id,card.version_id);
            report.checks.push(kind+' restores an older recognizer without changing saved workout history');
            const layout=await athlete.evaluate(()=>({width:document.documentElement.scrollWidth,view:innerWidth}));
            assert.ok(layout.width<=layout.view+1);
          }catch(error){
            report.status='failed';report.errors.push(kind+': '+(error.stack||error));
            report.diagnostics??=[];
            for(const [role,page] of [['contributor',athlete],['trainer',owner]]){
              report.diagnostics.push({role,...await page.evaluate(()=>({practice:window.programEditor?.state.livePractice,notice:document.querySelector('#app-status')?.textContent,routines:document.querySelector('[data-training-programs]')?.innerText?.slice(0,2300)})).catch(()=>null)});
              await page.screenshot({path:join(out,tag+'-'+kind+'-'+role+'-failure.png')}).catch(()=>{});
            }
          }finally{await athlete.close();await owner.close();}
        }
      }finally{await trainer.close();await customer.close();}
      if(report.errors.length)report.status='failed';
    }
  }finally{await browser.close();}
}
await writeFile(join(out,'programs.json'),JSON.stringify(reports,null,2));
console.log(JSON.stringify(reports));
if(reports.some(report=>report.status!=='passed'))process.exitCode=1;
