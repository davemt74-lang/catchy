import test from 'node:test';
import assert from 'node:assert/strict';
import { harness,hand } from './helpers/catch-harness.mjs';
import { createCatchMotionTracker } from '../catch-app.js';

test('1,000 assisted rallies: gentle releases, boosted swings, retrievals and return catches',()=>{
  const h=harness({assisted:true});h.pickup();let now=340,gentleTosses=0,freshPickups=1,misses=0;
  const send=raw=>h.send(now+=100,raw),open=()=>hand({index:.8,middle:.8});
  for(let round=0;round<1000;round++){
    const mode=round%5;send(hand());send(hand());
    let held={};
    if(mode===1){for(const scale of[.9,.75,.6])send(hand({scale}));held={scale:.6};}
    if(mode===2){for(const x of[.55,.68,.82])send(hand({x}));held={x:.82};}
    if(mode===3){for(let i=0;i<3;i++)send(hand({index:.8}));}
    if(mode===4){
      send(hand({x:.6}));send(hand({x:.75}));
      h.send(now+=40,null,{timestamp:undefined});
      for(let i=0;i<9;i++)send(hand({x:.75}));held={x:.75};
    }
    // Put Orbit out of reach for a subset of throws to exercise its real
    // miss/retrieval/carry-back route rather than shortcutting that lifecycle.
    if(round%20===2)Object.assign(h.app.game.partner,{x:-4,y:1.7,z:0});
    let out;
    for(let i=0;i<4;i++){
      out=send(hand({...held,index:.8,middle:.8}));
      if(out.game.phase==='outbound')break;
    }
    assert.equal(out.game.phase,'outbound',`release ${round}`);
    assert.equal(out.game.stats.throws,round+1);
    assert.ok(out.game.lastThrow.power>=.25);
    if(out.game.lastThrow.power===.25)gentleTosses++;
    assert.equal(h.app.diagnostics.counts.drop??0,0);
    const intentionalMiss=round%25===24;if(intentionalMiss)misses++;
    let closed=false,complete=false;
    for(let frame=0;frame<220;frame++){
      const state=h.app.game.getSnapshot();
      if(state.phase==='held'){complete=true;break;}
      if(state.phase==='ready'){
        assert.ok(intentionalMiss,`unplanned missed return ${round}`);
        send(open());send(open());send(hand());send(hand());
        assert.equal(h.app.game.getSnapshot().phase,'held');freshPickups++;complete=true;break;
      }
      if(!intentionalMiss && state.phase==='returning' && state.ball.z<.45)closed=true;
      const s=send(closed?hand():open());
      assert.ok([s.game.ball.x,s.game.ball.y,s.game.ball.z,...Object.values(s.game.ball.velocity)].every(Number.isFinite));
    }
    assert.ok(complete,`complete assisted rally ${round}`);
    assert.ok(h.app.motion._natural.swing.samples.length<=32);
    assert.ok(h.app.motion._natural.closedTimes.length<=8);
    assert.ok(h.app.game._returnHistory.length<=180);
  }
  const stats=h.app.game.getSnapshot().stats;
  assert.equal(stats.throws,1000);assert.equal(stats.catches,960);assert.equal(freshPickups,41);
  assert.ok(gentleTosses>=700);assert.ok(stats.retrievals>0);assert.ok(stats.partnerCatches>0);
  assert.equal(h.app.diagnostics.frames.count,240);assert.equal(h.app.diagnostics.events.count,100);
  console.log(JSON.stringify({assistedRallies:1000,gentleTosses,freshPickups,intentionallyMissed:misses,
    simulatedMinutes:now/60000,stats,phantomDrops:h.app.diagnostics.counts.drop??0}));
});

for(const fps of[10,15,20,30,60])test(`assisted three-finger pickup repeats at ${fps} FPS`,()=>{
  const h=harness({assisted:true});let now=10;
  for(let round=0;round<20;round++){
    if(round)h.app.game._toReady(now,'Fresh acquisition fixture');
    for(let i=0;i<Math.ceil(fps*.3);i++)h.send(now+=1000/fps,hand({index:.8,middle:.8}));
    for(let i=0;i<Math.ceil(fps*.3);i++)h.send(now+=1000/fps,hand());
    assert.equal(h.app.game.getSnapshot().phase,'held');
    assert.equal(h.app.game.getSnapshot().stats.throws,0);
  }
});

test('the production tracker factory always selects assisted toss despite retained legacy preferences',()=>{
  const tracker=createCatchMotionTracker({motion:{assistedToss:false,naturalThrow:true,stagedThrow:true}});
  assert.equal(tracker.options.assistedToss,true);
  assert.equal(tracker._natural.constructor.name,'CatchAssistedToss');
});
