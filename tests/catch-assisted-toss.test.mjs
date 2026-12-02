import test from 'node:test';
import assert from 'node:assert/strict';
import { harness, hand } from './helpers/catch-harness.mjs';
import { ASSISTED_TOSS_RULES, assistedPowerAt } from '../catch-assisted-toss.js';
import { estimateCatchThrow } from '../catch-game.js';
import { CatchFeedback } from '../catch-feedback.js';

const floor=ASSISTED_TOSS_RULES.basePower;
const open=(options={})=>hand({...options,index:.8,middle:.8});
function release(h,at,options={},interval=100,delay=0){
  let out,releases=0,onset;
  for(let i=0;i<16;i++){
    out=h.send(at+delay,open(options),{timestamp:at});
    if(out.hand?.pendingRelease && !onset)onset={...out.game.ball};
    if(out.hand?.release)releases++;
    if(out.game.phase==='outbound')break;
    at+=interval;
  }
  assert.equal(out.game.phase,'outbound');assert.equal(releases,1);
  assert.equal(out.game.stats.throws,1);assert.equal(out.game.lastThrow.throwMode,'assisted');
  assert.ok(out.game.lastThrow.power>=floor);
  assert.deepEqual(out.game.lastThrow.releasePoint,{x:onset.x,y:onset.y,z:0});
  return out;
}

test('opening immediately after pickup needs no loading stroke or warmup',()=>{
  const h=harness({assisted:true});
  for(const [at,raw]of[[10,open()],[100,open()],[200,hand()],[300,hand()]])h.send(at,raw);
  assert.equal(h.app.game.getSnapshot().phase,'held');
  assert.equal(release(h,400).game.lastThrow.power,floor);
});

test('stationary intentional release always launches a gentle forward toss after a 30-second hold',()=>{
  const h=harness({assisted:true});h.pickup();
  for(let at=400;at<=30400;at+=100){
    const s=h.send(at,hand());assert.equal(s.hand.metrics.power,floor);assert.equal(s.feedback.energy,25);
    assert.equal(s.game.phase,'held');assert.equal(s.game.stats.throws,0);
  }
  const out=release(h,30500);
  assert.equal(out.game.lastThrow.power,floor);assert.equal(out.game.lastThrow.decision,'gentle-release');
  assert.ok(out.game.ball.velocity.z>0);assert.ok(out.game.ball.velocity.y>0);
  const flight=estimateCatchThrow(out.game.lastThrow.releasePoint,out.game.lastThrow);
  assert.equal(flight.reachesPartner,true);assert.ok(Math.abs(flight.target.y-1.7)<1e-10);
});

for(const fps of [10,15,20,30,60,'irregular']) for(const delay of [0,300]){
  test(`stationary assisted release at ${fps} FPS with ${delay}ms delivery delay`,()=>{
    const h=harness({assisted:true});h.pickup();let at=400,i=0;
    while(at<2000){h.send(at+delay,hand(),{timestamp:at});at+=fps==='irregular'?[270,470,330,410][i++%4]:1000/fps;}
    const out=release(h,at,{},fps==='irregular'?470:1000/fps,delay);
    assert.equal(out.game.lastThrow.power,floor);
  });
}

for(const fps of [10,15,20,30,60,'irregular']){
  test(`palm swing boosts power consistently at ${fps} FPS without any backpull`,()=>{
    const h=harness({assisted:true});h.pickup();let at=400,i=0,out;
    while(at<=2400.01){
      out=h.send(at,hand({x:.5+.2*(at-400)/1000}));
      assert.equal(out.game.phase,'held');
      const next=at+(fps==='irregular'?[270,470,330,410][i++%4]:1000/fps);
      at=next>2400.01 && at<2400 ?2400:next;
    }
    // The equivalent .2667 camera-height/s movement should give the same
    // relative boost at each cadence (rather than a sample-count reward).
    assert.ok(Math.abs(out.hand.metrics.power-.4444444444)<.044);
    assert.ok(Math.abs(out.feedback.energy-out.hand.metrics.power*100)<1e-8);
    const before=out.hand.metrics.power;
    out=release(h,h.app.motion._lastSource+(fps==='irregular'?470:1000/fps),{x:.9},fps==='irregular'?470:1000/fps);
    assert.ok(Math.abs(out.game.lastThrow.power-before)<.001);
  });
}

test('opening fingers supplies the base toss but never an added movement boost or origin jump',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());
  const before=h.app.game.getSnapshot().ball;
  const raw=open();raw.x=.72;
  const candidate=h.send(500,raw);assert.deepEqual(candidate.game.ball,before);
  const out=h.send(600,raw);
  assert.equal(out.game.lastThrow.power,floor);assert.equal(out.game.lastThrow.assistBoost,0);
  assert.equal(out.game.lastThrow.releasePoint.x,before.x);
});

test('index-only opening retains the three-finger hold until the thumb-middle grip opens',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());
  for(const at of [500,600,700,800]){
    const s=h.send(at,hand({index:.8}));assert.equal(s.game.phase,'held');assert.equal(s.game.stats.throws,0);
  }
  assert.equal(release(h,900).game.lastThrow.power,floor);
});

test('smaller/larger/rotated palms cannot disarm the gentle toss',()=>{
  for(const pose of [{scale:.45},{scale:1.6},{width:.4,length:1.3},{rotation:1.4},{rotation:-1.2,scale:.65}]){
    const h=harness({assisted:true});h.pickup();
    for(const at of [400,500,600,700])assert.equal(h.send(at,hand(pose)).game.phase,'held');
    const out=release(h,800,pose);
    assert.ok(out.game.lastThrow.power>=floor);
  }
});

test('inferred world-coordinate disagreement cannot veto a visibly open assisted grip',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());
  const raw=open();
  raw.worldLandmarks=Array.from({length:21},()=>({x:0,y:0,z:0}));
  raw.worldLandmarks[0].y=.06;raw.worldLandmarks[9].y=-.04;
  raw.worldLandmarks[5].x=-.025;raw.worldLandmarks[17].x=.025;
  raw.worldLandmarks[4].x=.001;raw.worldLandmarks[8].x=.002;raw.worldLandmarks[12].x=.002;
  raw.worldLandmarksSource='mediapipe-world';raw.worldLandmarksCoordinates='mirrored-camera';
  assert.equal(h.send(500,raw).game.phase,'held');
  const out=h.send(600,raw);assert.equal(out.game.stats.throws,1);assert.equal(out.game.lastThrow.power,floor);
});

test('canceled opening does not launch; a fresh intentional release still gets the base toss',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());
  h.send(500,open());h.send(540,hand());h.send(640,hand());
  assert.equal(h.app.game.getSnapshot().stats.throws,0);
  assert.equal(release(h,740).game.lastThrow.power,floor);
});

test('missing detections, inference stalls and reopened lost hands cannot manufacture releases',()=>{
  for(const type of ['missing','stall']){
    const h=harness({assisted:true});h.pickup();h.send(400,hand());
    for(let at=500;at<=2600;at+=100){h.send(at,null,type==='stall'?{timestamp:undefined}:{});h.tick(at);}
    assert.equal(h.app.game.getSnapshot().stats.throws,0);
    for(const at of [2700,2800,2900])h.send(at,open());
    assert.equal(h.app.game.getSnapshot().stats.throws,0);
  }
});

test('an interrupted release candidate requires newly confirmed opening evidence',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());h.send(500,open());
  h.send(540,null,{timestamp:undefined});assert.equal(h.app.game.getSnapshot().stats.throws,0);
  assert.equal(h.send(600,open()).game.phase,'held');
  assert.equal(h.send(700,open()).game.stats.throws,1);
});

test('duplicate, stale, reordered and pre-Reset frames cannot trigger a base toss',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());
  for(const [at,timestamp]of[[450,400],[480,350],[1000,410]])h.send(at,open(),{timestamp});
  assert.equal(h.app.game.getSnapshot().stats.throws,0);
  h.app.resetInputs();h.app.game.reset(1000);
  h.send(1100,open(),{timestamp:900});assert.equal(h.app.game.getSnapshot().phase,'ready');
  assert.equal(h.app.game.getSnapshot().stats.throws,0);
});

test('old motion boost expires to the gentle baseline without disabling release',()=>{
  const h=harness({assisted:true});h.pickup();
  for(const [at,x]of[[400,.56],[500,.68],[600,.82]])h.send(at,hand({x}));
  assert.ok(h.app.hands.right.metrics.power>floor);
  for(let at=700;at<=1800;at+=100)h.send(at,hand({x:.82}));
  assert.equal(h.app.hands.right.metrics.power,floor);
  assert.equal(release(h,1900,{x:.82}).game.lastThrow.power,floor);
});

test('the same baseline/boost meter is independent of 10/30/60/120Hz display rate',()=>{
  for(const fps of[10,30,60,120]){
    const feedback=new CatchFeedback(),snapshot={phase:'held',heldBy:'right'};
    const metrics={throwMode:'assisted',throwStage:'swinging',power:.625,energy:62.5,
      assistMotionAt:100,assistBoost:.5,aim:{x:0,y:0},energyBreakdown:{base:25,hand:37.5,total:62.5}};
    const right={known:true,closed:true,point:{x:0,y:1,z:0},metrics,observedAt:400,receivedAt:400};
    for(let now=400;now<=800;now+=1000/fps){
      const f=feedback.update(snapshot,{hands:{right},now});
      const expected=now<=600?62.5:25;
      assert.equal(f.energy,expected);assert.equal(f.metrics.power,expected/100);
    }
  }
  assert.equal(assistedPowerAt({assistBoost:1,assistMotionAt:0},501),floor);
});

test('gentle/strong assisted arcs are forward and above ground across the permitted release plane',()=>{
  for(const x of[-3.6,0,3.6])for(const y of[.25,1.1,4.6])for(const power of[floor,.6,1])for(const aimX of[-1,0,1]){
    const arc=estimateCatchThrow({x,y,z:0},{throwMode:'assisted',power,aim:{x:aimX,y:.5},handVelocity:{x:0,y:0}});
    assert.ok(arc.velocity.z>0);assert.equal(arc.reachesPartner,true);
    assert.ok(Math.abs(arc.target.x)<=ASSISTED_TOSS_RULES.steeringX+1e-9);
    assert.ok(arc.samples.every(p=>p.y>=.18 && p.y<5.5));
  }
});

test('a released report and subsequent input remain a single launch',()=>{
  const h=harness({assisted:true});h.pickup();h.send(400,hand());release(h,500);
  for(const at of[700,800,900,1000])assert.equal(h.send(at,open()).game.stats.throws,1);
  assert.equal(h.app.diagnostics.counts.throw,1);assert.equal(h.app.diagnostics.counts.drop??0,0);
});
