import { analyzeComparisonSample } from './motion-comparison-v1.19.0.js';

/** Presentation-only timeline derived from original observed samples. */
export function motionTimelineData(sample, {hasVideo = false} = {}) {
  if (!sample?.frames?.length) return {durationMs:0,frames:[],phases:[],gaps:[],hasVideo:false,source:null};
  const durationMs = sample.frames.at(-1).t_ms;
  if (!Number.isFinite(durationMs) || durationMs <= 0) throw new Error('A recorded timeline needs a positive duration.');
  const analysis = analyzeComparisonSample(sample);
  return {durationMs, frames:sample.frames, phases:analysis.cycles.flatMap(cycle => cycle.phases.map(phase => ({...phase,cycle:cycle.index}))),
    gaps:analysis.quality.intervals.map(interval => ({...interval})), hasVideo:!!hasVideo, source:sample.source, aspect:sample.image_aspect};
}

export function observedFrameIndex(frames, timeMs, direction = 0) {
  if (!Array.isArray(frames) || !frames.length || !Number.isFinite(timeMs)) return -1;
  let index = 0;
  while (index + 1 < frames.length && frames[index + 1].t_ms <= timeMs + .01) index++;
  if (direction > 0) return Math.min(frames.length - 1, index + 1);
  if (direction < 0) return frames[index].t_ms < timeMs - .01 ? index : Math.max(0,index - 1);
  return index;
}

const bones = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28]];
const visible = point => point && Number.isFinite(point.x) && Number.isFinite(point.y) && point.visibility >= .55 && point.presence >= .55;

export class VisionMotionTimeline {
  constructor({canvas,playhead,onSeek = () => {}} = {}) {
    this.canvas=canvas;this.playhead=playhead;this.context=canvas?.getContext?.('2d')||null;this.onSeek=onSeek;
    this.data=motionTimelineData(null);this.position=0;this.mirrored=true;this.lastHead=null;
    this.click=event=>{if(!this.data.durationMs)return;const width=this.canvas.clientWidth||640,left=width<430?62:86;
      const x=Number.isFinite(event.offsetX)?event.offsetX:event.clientX-this.canvas.getBoundingClientRect().left;
      if(x<left||x>width-6)return;this.onSeek(Math.max(0,Math.min(1,(x-left)/(width-left-6)))*this.data.durationMs);};
    canvas?.addEventListener?.('click',this.click);
    if(typeof globalThis.ResizeObserver==='function'){this.resizeObserver=new ResizeObserver(()=>this.render());this.resizeObserver.observe(canvas);}
  }
  setSample(sample,options={}) {
    this.data=motionTimelineData(sample,options);this.mirrored=options.mirrored??true;this.position=0;this.render();
  }
  setAnalysis(analysis,{mirrored=true,hasVideo=true}={}) {
    this.data={durationMs:analysis.media_duration_ms,frames:analysis.frames,phases:[],gaps:analysis.diagnostics.quality_intervals,
      hasVideo:!!hasVideo,source:'replay',aspect:analysis.image_aspect,processed:true};
    this.mirrored=mirrored;this.position=0;this.render();
  }
  setPosition(value) {
    this.position=Math.max(0,Math.min(this.data.durationMs,Number(value)||0));
    if(!this.playhead)return;
    this.playhead.hidden=!this.data.durationMs;
    const width=this.canvas?.clientWidth||640,left=width<430?62:86;
    const px=left+(width-left-6)*(this.data.durationMs?this.position/this.data.durationMs:0)+(this.canvas?.offsetLeft||0);
    const next=`${px.toFixed(2)}px`;
    if(next!==this.lastHead){this.playhead.style.left=next;this.lastHead=next;}
  }
  render() {
    const c=this.context,canvas=this.canvas;if(!c||!canvas)return;
    const width=canvas.clientWidth||640,height=canvas.clientHeight||130,dpr=Math.max(1,Math.min(globalThis.devicePixelRatio||1,2));
    canvas.width=Math.round(width*dpr);canvas.height=Math.round(height*dpr);c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,width,height);
    const left=width<430?62:86,right=width-6,span=right-left;
    if(!this.data.durationMs){c.fillStyle='#607387';c.font='14px system-ui, sans-serif';c.textAlign='center';c.fillText('Record or open an example',width/2,height/2-5);c.fillText('to review its timeline.',width/2,height/2+17);this.setPosition(0);return;}
    const scale=time=>left+span*time/this.data.durationMs;
    const small=height<118,rowH=small?15:24,gap=small?3:4,rows=[26,26+rowH+gap,26+2*(rowH+gap)];
    c.textAlign='left';c.font='12px system-ui, sans-serif';c.fillStyle='#54677b';
    const ticks=Math.max(2,Math.min(7,Math.floor(span/80)));
    for(let i=0;i<=ticks;i++){const x=left+span*i/ticks,t=this.data.durationMs*i/ticks;c.fillText(`${(t/1000).toFixed(t%1000?1:0)}s`,Math.min(x,right-24),12);c.strokeStyle='#cdd9e4';c.beginPath();c.moveTo(x,17);c.lineTo(x,22);c.stroke();}
    const box=(x,y,w,h,color)=>{c.fillStyle=color;c.beginPath();if(c.roundRect)c.roundRect(x,y,w,h,4);else c.rect(x,y,w,h);c.fill();};
    for(const [i,label] of ['Video','Skeleton','Phases'].entries()){c.fillStyle='#32445a';c.font='600 12px system-ui, sans-serif';c.fillText(label,2,rows[i]+rowH*.65);box(left,rows[i],span,rowH,i===1?'#e6f6f0':'#eef2f7');}
    c.font='12px system-ui, sans-serif';c.fillStyle='#52697c';c.fillText(this.data.hasVideo?'Recorded video · original media clock':'Skeleton-only recording',left+9,rows[0]+rowH*.65);
    const count=Math.max(3,Math.min(16,Math.floor(span/48)));
    for(let slot=0;slot<count;slot++){
      const t=this.data.durationMs*(slot+.5)/count,frame=this.data.frames[observedFrameIndex(this.data.frames,t)],points=frame?.body?.landmarks;
      if(!points||t-frame.body.t_ms>250)continue;
      const center=left+span*(slot+.5)/count,poseH=rowH-4,poseW=poseH*(this.data.aspect||4/3),x0=center-poseW/2,y0=rows[1]+2;
      c.lineWidth=1.1;c.strokeStyle='#1b8f7c';
      for(const [a,b] of bones){if(!visible(points[a])||!visible(points[b]))continue;const x=p=>x0+(this.mirrored?1-p.x:p.x)*poseW;c.beginPath();c.moveTo(x(points[a]),y0+points[a].y*poseH);c.lineTo(x(points[b]),y0+points[b].y*poseH);c.stroke();}
    }
    for(const gap of this.data.gaps)box(scale(gap.start_ms),rows[1],Math.max(2,scale(gap.end_ms)-scale(gap.start_ms)),rowH,'#eed3ce');
    if(!this.data.phases.length){c.fillStyle='#607387';c.fillText(this.data.processed?'Sampled analysis · original training unchanged':'No complete cycle observed',left+9,rows[2]+rowH*.65,span-14);}
    for(const phase of this.data.phases){const x=scale(phase.start_ms),w=Math.max(2,scale(phase.end_ms)-x);box(x,rows[2],w,rowH,phase.id==='open'?'#c8eee3':phase.id==='opening'?'#e6e1f4':'#dce5ee');
      if(w>45){c.save();c.beginPath();c.rect(x,rows[2],w,rowH);c.clip();c.font='11px system-ui, sans-serif';c.fillStyle='#294f4b';c.fillText(phase.id[0].toUpperCase()+phase.id.slice(1),x+5,rows[2]+rowH*.65);c.restore();}}
    this.setPosition(this.position);
  }
  dispose(){this.resizeObserver?.disconnect();this.canvas?.removeEventListener?.('click',this.click);}
}
