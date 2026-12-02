import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hand } from './helpers/catch-harness.mjs';

const root = resolve(process.env.CATCH_EXTRACTED_ROOT || '/tmp/catch-release-test');
const results = resolve(process.env.CATCH_BROWSER_RESULTS || '/tmp/catch-browser-results');
const runtime = process.env.CODEX_PRIMARY_RUNTIME_NODE_MODULES;
const playwright = runtime ? await import(pathToFileURL(join(runtime,'playwright/index.mjs'))) : await import('playwright');
const types = { '.html':'text/html', '.js':'text/javascript', '.mjs':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml' };
const server = createServer(async (req,res) => {
  const name = resolve(root, '.' + decodeURIComponent(new URL(req.url, 'http://localhost').pathname));
  if (!name.startsWith(root+sep)) { res.writeHead(403); res.end(); return; }
  try { const bytes = await readFile(name); res.writeHead(200, { 'Content-Type':types[extname(name)] || 'application/octet-stream' }); res.end(bytes); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise(r => server.listen(0,'127.0.0.1',r));
const url = `http://127.0.0.1:${server.address().port}/catch-v1.19.4.html`;
const report = [];
await mkdir(results,{recursive:true});
try {
  for (const engine of (process.env.CATCH_BROWSER_ENGINES || 'chromium,webkit').split(',')) {
    const browser = await playwright[engine].launch({ headless:true,
      ...(engine==='chromium' && process.env.CATCH_CHROMIUM_EXECUTABLE
        ? {executablePath:process.env.CATCH_CHROMIUM_EXECUTABLE} : {}) });
    try {
      for (const viewport of [{width:1366,height:768},{width:390,height:844}]) {
        const context = await browser.newContext({ viewport });
        await context.addInitScript(() => Object.defineProperty(navigator,'clipboard',
          { value: { writeText: async value => { window.copiedCatchReport = value; } } }));
        const page = await context.newPage(), errors = [], missing = [];
        page.setDefaultTimeout(10000);
        console.log(`Checking ${engine} ${viewport.width}x${viewport.height}`);
        page.on('pageerror',error => errors.push(error.message));
        page.on('response',response => { if(response.status()>=400) missing.push(response.url()); });
        try {
        await page.goto(url);
        const center = await page.evaluate(async () => {
          const {catchLabApp:app} = await import('./catch-app-v1.19.4.js');
          if(!app || app.disposed) throw Error('Catch did not boot');
          window.cancelAnimationFrame(app.frame);
          app.camera.dispose();
          app.camera = { running:true,state:'ready',generation:1, pause(){this.state='paused';},
            resume(){this.state='ready';}, dispose(){}, diagnostics(){return {cameraRate:30,handRate:15};} };
          const projected=app.scene.project(app.game.getSnapshot().ball);
          window.catchTestApp=app;
          return {x:projected.x/app.scene.width,y:projected.y/app.scene.height};
        });
        const samples = [
          [10,1,.8,.8],[100,1,.8,.8],[200,1,.18,.18],[300,1,.18,.18],[340,1,.18,.18],
          [400,.9,.18,.18],[500,.8,.18,.18],[600,.72,.18,.18],
          [700,.84,.18,.18],[800,1.04,.18,.18],[900,1.04,.8,.8],[1000,1.04,.8,.8],
        ].map(([at,scale,index,middle]) => ({at,raw:hand({...center,scale,index,middle})}));
        const observed = await page.evaluate(samples => {
          const app=window.catchTestApp, states=[];
          app.now=()=>0; app.game.reset(0); app.resetInputs();
          for(const {at,raw} of samples){
            app.now=()=>at;
            app.onCameraHands({left:null,right:raw},null,{timestamp:at,sessionId:1,width:640,height:480,inferenceMs:20});
            const snapshot=app.game.getSnapshot(), feedback=app.feedbackFor(snapshot,at);
            app.updateUi(snapshot,at,feedback);
            app.scene.render(snapshot,{hands:feedback.hands,now:at});
            states.push({at,phase:snapshot.phase,stage:document.getElementById('phase-badge').textContent,
              meter:Number(document.getElementById('load-meter').value),power:app.hands.right?.metrics.power,
              preparation:document.getElementById('energy-title').textContent});
          }
          return {states,stats:app.game.getSnapshot().stats,
            viewport:{width:innerWidth,height:innerHeight,scrollWidth:document.documentElement.scrollWidth,
              scrollHeight:document.documentElement.scrollHeight},
            version:document.body.textContent.includes('v1.19.4')};
        },samples);
        assert.equal(observed.version,true); assert.equal(observed.stats.throws,1);
        for(const label of ['HOLDING','PULLING BACK','THROWING','RELEASE'])
          assert.ok(observed.states.some(s=>s.stage===label),`${engine} missing ${label}`);
        const prepared=observed.states.find(s=>s.stage==='PULLING BACK');
        assert.equal(prepared.power,0); assert.ok(prepared.meter>0); assert.equal(prepared.preparation,'Preparation');
        const throwing=observed.states.find(s=>s.stage==='THROWING');
        assert.ok(Math.abs(throwing.meter-throwing.power*100)<=.5);
        assert.ok(observed.viewport.scrollWidth<=viewport.width+1);
        assert.ok(observed.viewport.scrollHeight<=viewport.height+1);
        await page.getByRole('button',{name:'Catch Lab settings',exact:true}).click();
        await page.getByRole('tab',{name:'Motion',exact:true}).click();
        await page.getByRole('button',{name:'Copy Diagnostic Report',exact:true}).click();
        const copied=await page.evaluate(()=>JSON.parse(window.copiedCatchReport));
        assert.equal(copied.schema,'pinch.catch.diagnostics.v1');
        assert.ok(copied.events.some(e=>e.type==='throw'));
        assert.doesNotMatch(JSON.stringify(copied.frames),/"landmarks"|"worldLandmarks"|"deviceId"/);
        await page.evaluate(()=>{navigator.clipboard.writeText=async()=>{throw Error('blocked');};});
        await page.getByRole('button',{name:'Copy Diagnostic Report',exact:true}).click();
        await page.locator('#diagnostic-report').waitFor({state:'visible'});
        assert.equal(JSON.parse(await page.locator('#diagnostic-report').inputValue()).schema,'pinch.catch.diagnostics.v1');
        await page.screenshot({path:join(results,`${engine}-${viewport.width}.png`)});
        assert.deepEqual(errors,[]); assert.deepEqual(missing,[]);
        report.push({engine,viewport,checks:'passed',states:observed.states,errors,missing});
        await page.evaluate(()=>window.catchTestApp.dispose());
        } catch(error) {
          await page.screenshot({path:join(results,`failure-${engine}-${viewport.width}.png`)});
          await writeFile(join(results,'failure.json'),JSON.stringify({engine,viewport,message:error.message,errors,missing},null,2));
          throw error;
        } finally { await context.close(); }
      }
    } finally { await browser.close(); }
  }
  await writeFile(join(results,'browser.json'),JSON.stringify(report,null,2));
  console.log(JSON.stringify(report.map(({engine,viewport,checks})=>({engine,viewport,checks}))));
} finally { await new Promise(r=>server.close(r)); }
