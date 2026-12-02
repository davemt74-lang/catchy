import { CatchNaturalThrow } from './catch-natural-throw-v1.19.0.js';
import { CatchContactPair, catchContactMeasurement, catchPalmCenter } from './catch-throw-geometry-v1.19.0.js';

export const ASSISTED_TOSS_RULES = Object.freeze({
  basePower: .25, maximumBoostAgeMs: 500, historyMs: 500, velocityWindowMs: 200,
  slowFlightSeconds: 1.2, fastFlightSeconds: .7, steeringX: .8, steeringY: .35,
});
const finite = Number.isFinite;
const clamp = (v,low,high) => Math.max(low,Math.min(high,v));
const smooth = (low,high,v) => { const t=clamp((v-low)/(high-low),0,1); return t*t*(3-2*t); };
const emptyDepth = Object.freeze({ stage:'holding',power:0,energy:0,load:0,available:false,size:null,confidence:0 });
const noDepth = Object.freeze({reset(){},lose(){},observe(){return emptyDepth;},read(){return emptyDepth;}});

// The assisted grip uses the calibrated IMAGE contact ratios used by the
// shared pointer. Inferred world-depth disagreements cannot veto visible
// opening. Per-frame palm normalization supports changes in camera distance;
// temporal hysteresis and both linked contacts still confirm intent.
class ImageContactPair extends CatchContactPair {
  update(measurement,at) { this.reference=null; return super.update(measurement,at); }
}

export function assistedPowerAt(metrics, at) {
  if (metrics?.assistFrozen === true) return finite(metrics.power)
    ? clamp(metrics.power,ASSISTED_TOSS_RULES.basePower,1) : ASSISTED_TOSS_RULES.basePower;
  const recent = finite(metrics?.assistMotionAt) && finite(at) && at>=metrics.assistMotionAt
    && at-metrics.assistMotionAt<=ASSISTED_TOSS_RULES.maximumBoostAgeMs;
  const boost=recent && finite(metrics?.assistBoost) ? clamp(metrics.assistBoost,0,1) : 0;
  return ASSISTED_TOSS_RULES.basePower+(1-ASSISTED_TOSS_RULES.basePower)*boost;
}

/** Fit only actually observed palm centers; opening fingertips never supply
 * motion. Source timestamps, not rendering or observation count, set velocity.
 * Missing palm evidence removes the optional boost, never the gentle toss. */
export class CatchAssistedSwing {
  constructor(){this.reset();}
  reset(){this.samples=[];this.impulse=null;this.rejection=null;}
  observe(raw,at,aspect){
    const points=[0,5,9,17].map(i=>raw?.landmarks?.[i]);
    const valid=points.every(p=>p && finite(p.x) && finite(p.y) && p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1);
    const anchor=valid ? catchPalmCenter(raw,aspect) : null;
    if(!anchor || !finite(at)){this.reset();this.rejection='palm-unavailable';return;}
    let previous=this.samples.at(-1);
    if(previous && at<=previous.at)return;
    if(previous && at-previous.at>ASSISTED_TOSS_RULES.historyMs){this.reset();previous=null;}
    const step=previous ? Math.hypot(anchor.x-previous.x,anchor.y-previous.y) : 0;
    if(previous && step>.15+(at-previous.at)/1000*3){
      this.reset();this.rejection='palm-discontinuity';
    }
    this.samples.push({...anchor,at});
    while(this.samples.length>2 && at-this.samples[0].at>ASSISTED_TOSS_RULES.historyMs)this.samples.shift();
    if(this.samples.length>32)this.samples.splice(0,this.samples.length-32);
    if(this.samples.length<2)return;
    let start=this.samples.findIndex(p=>at-p.at<=ASSISTED_TOSS_RULES.velocityWindowMs);
    if(start>0)start--;
    const samples=this.samples.slice(Math.max(0,start)),first=samples[0],last=samples.at(-1);
    let time=0,x=0,y=0,path=0;
    for(let i=0;i<samples.length;i++){
      const p=samples[i];time+=(p.at-first.at)/1000;x+=p.x;y+=p.y;
      if(i)path+=Math.hypot(p.x-samples[i-1].x,p.y-samples[i-1].y);
    }
    time/=samples.length;x/=samples.length;y/=samples.length;
    let denominator=0,vx=0,vy=0;
    for(const p of samples){const t=(p.at-first.at)/1000-time;denominator+=t*t;vx+=t*(p.x-x);vy+=t*(p.y-y);}
    if(denominator<=0 || last.at-first.at<15)return;
    vx/=denominator;vy/=denominator;
    const speed=Math.hypot(vx,vy),travel=Math.hypot(last.x-first.x,last.y-first.y);
    const coherence=path>0 ? clamp(travel/path,0,1) : 0;
    const boost=clamp((speed-.08)/.72,0,1)*smooth(.006,.03,travel)*smooth(.4,.9,coherence);
    // Stationary callbacks cannot renew earlier movement. A small terminal
    // tremor cannot extend an old strong impulse under a new timestamp.
    if(step>=.001 && boost>.01){
      this.impulse={at,boost,x:vx,y:vy,speed,confidence:coherence};this.rejection=null;
    }
  }
  read(at){
    const p=this.impulse;
    return p && at>=p.at && at-p.at<=ASSISTED_TOSS_RULES.maximumBoostAgeMs
      ? {...p} : {at:null,boost:0,x:0,y:0,speed:0,confidence:0};
  }
}

/** Keep the existing pickup/three-finger ownership and confirmed-opening
 * lifecycle. Replace its depth/stroke scoring with an unconditional gentle
 * toss plus an optional, bounded palm-motion boost. */
export class CatchAssistedToss extends CatchNaturalThrow {
  reset(){
    super.reset();
    const options={closeRatio:this.options.closeRatio,releaseRatio:this.options.releaseRatio,stabilityMs:80};
    this.index=new ImageContactPair(options);this.middle=new ImageContactPair(options);
    this.depth=noDepth;this.swing=new CatchAssistedSwing();
  }
  clearMotion(){super.clearMotion();this.swing?.reset();}
  contactMeasurement(raw,tip,aspect){
    const measured=catchContactMeasurement(raw,tip,aspect);
    if(!measured || !finite(measured.imageRatio))return null;
    return {...measured,ratio:measured.imageRatio,worldRatio:null,source:'image'};
  }
  prepare(hands,at,aspect,context){
    const prepared=super.prepare(hands,at,aspect,context),current=this.current;
    if(this.owned && current?.index.known && !current.eligibleOpen && !prepared.clearAuthority)
      this.swing.observe(hands?.right,at,aspect);
    return prepared;
  }
  metrics(base,power=base.power,timing=null){
    const result=super.metrics(base,power,timing);
    const energy=power*100;
    return {...result,throwMode:'assisted',energy,launchEnergy:energy,
      assistBasePower:ASSISTED_TOSS_RULES.basePower,
      energyBreakdown:{...result.energyBreakdown,base:power>0 ? 25 : 0,
        hand:Math.max(0,power-ASSISTED_TOSS_RULES.basePower)*100,depth:0,total:energy,
        source:'gentle-assistance-plus-palm-motion'}};
  }
  throwStroke(base,at){
    const swing=this.swing.read(at),power=ASSISTED_TOSS_RULES.basePower+(1-ASSISTED_TOSS_RULES.basePower)*swing.boost;
    return this.metrics({...base,throwStage:swing.boost>.02 ? 'swinging' : 'holding',
      releaseLifecycle:swing.boost>.02 ? 'swinging' : 'holding',
      handVelocity:{x:swing.x/this.contactReference,y:swing.y/this.contactReference},
      aim:{x:clamp(swing.x/.9,-1,1),y:clamp(swing.y/.9,-1,1)},
      contactSpeed:swing.speed/this.contactReference,motionConfidence:swing.confidence,
      motionAt:swing.at,motionSource:'palm-center',assistMotionAt:swing.at,assistBoost:swing.boost,
      motionValidUntil:finite(swing.at) ? swing.at+ASSISTED_TOSS_RULES.maximumBoostAgeMs : null,
      depthAvailable:false,depthPower:0,depthLoad:0,preparationEnergy:0},power);
  }
  decorate(frame){
    const result=super.decorate(frame),hand=result.right;
    if(!hand)return result;
    if(this.pending){
      // The grip guard may expire a movement report. A confirmed opening must
      // still receive the base toss. Only the OPTIONAL boost has a deadline.
      const prior=this.lastClosed?.metrics ?? this.pending.metrics;
      const power=assistedPowerAt(prior,this.pending.at);
      this.pending.metrics=this.metrics({...this.pending.metrics,...prior,
        throwStage:'release',releaseLifecycle:'release-candidate',assistFrozen:true},power);
      hand.metrics=structuredClone(this.pending.metrics);
    }
    if(hand.release){
      const power=Math.max(ASSISTED_TOSS_RULES.basePower,hand.release.power);
      hand.release={...this.metrics(hand.release,power),throwStage:'release',releaseLifecycle:'released',
        decision:power>ASSISTED_TOSS_RULES.basePower ? 'assisted-swing' : 'gentle-release',assistFrozen:true};
    }
    return result;
  }
}
