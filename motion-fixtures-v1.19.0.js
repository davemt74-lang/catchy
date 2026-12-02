/** Deterministic synthetic pose33 fixtures for practice and regression tests.
 * These are not camera measurements or accuracy evidence. No automatic saving. */
const clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value));
const mix=(a,b,t)=>a+(b-a)*t;
function random(seed) {let state=(Number(seed)||1)>>>0;return ()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;};}
function hashSeed(value) {let hash=2166136261;for(const c of String(value)){hash^=c.charCodeAt(0);hash=Math.imul(hash,16777619);}return hash>>>0;}
function uuid(seed) {const rand=random(seed), bytes=Array.from({length:16},()=>Math.floor(rand()*256));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;const h=bytes.map(n=>n.toString(16).padStart(2,'0')).join('');return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;}
const smooth=t=>{const x=clamp(t);return x*x*(3-2*x);};
function cycleOpen(t,period) {
  const u=(Math.max(0,t)%period)/period;
  if(u<.12)return 0;if(u<.42)return smooth((u-.12)/.30);if(u<.62)return 1;
  if(u<.9)return 1-smooth((u-.62)/.28);return 0;
}

/** Full anatomically named pose33 slots; optional mirror flips image x only,
 * retaining anatomical labels. This is useful to prove view invariance. */
export function syntheticBody(open=0,{kind='jumping-jacks',time=0,seed=1,scale=1,offsetX=0,offsetY=0,mirror=false,noise=.0007,leftArmOpen,rightArmOpen}={}) {
  const rng=random(hashSeed(`${seed}:${time}`));
  const points=Array.from({length:33},()=>({x:.5,y:.3,z:0,visibility:.99,presence:.99}));
  const set=(i,x,y)=>{points[i].x=x;points[i].y=y;};
  set(0,.5,.17);set(1,.515,.158);set(2,.527,.158);set(3,.54,.162);set(4,.485,.158);set(5,.473,.158);set(6,.46,.162);
  set(7,.556,.18);set(8,.444,.18);set(9,.518,.20);set(10,.482,.20);
  set(11,.60,.32);set(12,.40,.32);set(23,.55,.57);set(24,.45,.57);
  for(const side of [1,-1]) {
    const shoulder=side===1?11:12,elbow=side===1?13:14,wrist=side===1?15:16;
    const hip=side===1?23:24,knee=side===1?25:26,ankle=side===1?27:28;
    const override=side===1?leftArmOpen:rightArmOpen;
    const handOpen=Number.isFinite(override)?clamp(override):kind==='waving'?(side===1?(Math.sin(time/190)+1)/2:.0):open;
    const wx=.5+side*mix(.12,.20,handOpen),wy=mix(.65,.10,handOpen);
    set(wrist,wx,wy);set(elbow,mix(points[shoulder].x,wx,.5),mix(points[shoulder].y,wy,.5));
    let ax=.5+side*mix(.04,.23,open),ay=mix(.91,.88,open);
    if(kind==='walking') {ax=.5+side*.04;ay=.89+side*Math.sin(time/220)*.025;}
    set(ankle,ax,ay);set(knee,mix(points[hip].x,ax,.5),mix(points[hip].y,ay,.5));
    if(kind==='squats') {const bend=(Math.sin(time/350)+1)/2;points[hip].y+=bend*.13;points[knee].x+=side*bend*.09;points[knee].y-=bend*.025;points[shoulder].y+=bend*.13;points[elbow].y+=bend*.13;points[wrist].y+=bend*.13;}
    for(const [i,dx,dy] of side===1?[[17,.012,.012],[19,.008,-.01],[21,-.01,0]]:[[18,-.012,.012],[20,-.008,-.01],[22,.01,0]])set(i,wx+dx,wy+dy);
    set(side===1?29:30,ax-side*.01,ay+.015);set(side===1?31:32,ax+side*.022,ay+.025);
  }
  for(const point of points) {
    point.x=.5+(point.x-.5)*scale+offsetX+(rng()-.5)*noise;
    point.y=.5+(point.y-.5)*scale+offsetY+(rng()-.5)*noise;
    if(mirror)point.x=1-point.x;
    if(point.x<0||point.x>1||point.y<0||point.y>1)point.visibility=0;
  }
  return points;
}

export function makeMotionFrames({kind='jumping-jacks',seed=1,cycles=3,durationMs,frameMs=50,scale=1,offsetX=0,offsetY=0,mirror=false,noise=.0007,partialAmplitude=.8,leftArmLagMs=0,rightArmLagMs=0}={}) {
  const cycleMs=1700+(hashSeed(seed)%450), length=durationMs??Math.max(2200,cycles*cycleMs+650);
  const steps=Math.max(1,Math.floor(length/frameMs)), frames=[];
  for(let i=0;i<=steps;i++) {
    const t=i===steps?length:i*frameMs;
    let open=t<300||t>300+cycles*cycleMs?0:cycleOpen(t-300,cycleMs);
    if(['standing','walking','waving','squats'].includes(kind))open=0;
    if(kind==='partial')open*=partialAmplitude;
    if(kind==='held-open')open=t<500?cycleOpen(t,1500):1;
    const armAt=lag=>{const at=t-lag;return at<300||at>300+cycles*cycleMs?0:cycleOpen(at-300,cycleMs);};
    frames.push({t_ms:t,body:{t_ms:t,landmarks:syntheticBody(open,{kind,time:t,seed,scale,offsetX,offsetY,mirror,noise,
      ...(leftArmLagMs?{leftArmOpen:armAt(leftArmLagMs)}:{}),...(rightArmLagMs?{rightArmOpen:armAt(rightArmLagMs)}:{})})},hands:{left:null,right:null}});
  }
  return frames;
}

export function makeMotionSample(options={}) {
  const {kind='jumping-jacks',seed=1,source='simulated',label='Jumping jacks'}=options;
  const frames=makeMotionFrames(options);
  return {contract:'vp3.motion.sample.v2',sample_id:uuid(hashSeed(`${kind}:${seed}`)),label,source,
    topology:'pose33',coordinates:'camera_image_normalized',image_aspect:4/3,display_mirrored:true,
    extractor:{name:'pinch-synthetic-pose33',version:'1.0.0',model:'deterministic-fixture',adapter:'motion-fixtures-v1'},
    participant_ref:`synthetic-track-${seed}`,captured_at:'2026-11-30T00:00:00.000Z',consent:true,frames};
}

export function makeEvaluationFixtureSet() {
  const training=Array.from({length:5},(_,i)=>makeMotionSample({seed:2101+i,cycles:3,scale:.83+i*.035}));
  const positives=Array.from({length:20},(_,i)=>makeMotionSample({seed:2801+i,cycles:2,
    scale:.66+(i%7)*.055,offsetX:(i%3-1)*.025,offsetY:(i%4-1.5)*.006,mirror:i%2===1}));
  const negativeKinds=['standing','walking','waving','squats','partial'];
  const negatives=Array.from({length:20},(_,i)=>makeMotionSample({seed:3201+i,kind:negativeKinds[i%5],cycles:2,
    partialAmplitude:[.65,.70,.80,.85][Math.floor(i/5)],scale:.7+(i%5)*.055,mirror:i%2===0,label:negativeKinds[i%5]}));
  return {source:'simulated',training,positives,negatives};
}
