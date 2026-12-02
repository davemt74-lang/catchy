/** Recorded-media review. Media time, never the display refresh clock, drives overlays. */
import {prepareRecordedMedia,seekRecordedMedia} from './motion-video-media-v1.19.0.js';
export function sampleTimeFromMedia(mediaMs,clip) { return mediaMs-clip.sample_offset_ms; }
export function mediaTimeFromSample(sampleMs,clip) { return sampleMs+clip.sample_offset_ms; }
export function frameAtTime(frames,timeMs,{maxAgeMs=600}={}) {
  if(!Number.isFinite(timeMs)||!Array.isArray(frames)||!frames.length||timeMs<frames[0].t_ms)return null;
  let low=0,high=frames.length-1;
  while(low<high){const mid=Math.ceil((low+high)/2);if(frames[mid].t_ms<=timeMs)low=mid;else high=mid-1;}
  return timeMs-frames[low].t_ms<=maxAgeMs?frames[low]:null;
}
export function analysisCaptureFrame(analysis,timeMs) {
  const frame=frameAtTime(analysis.frames,timeMs);if(!frame)return null;
  return {schema:'pinch.motion.capture-frame.v1',source:'replay',session_id:`replay-${analysis.analysis_id}`,
    participant_ref:frame.participant_count===1?`replay-${analysis.sample_id}`:null,participant_count:frame.participant_count,
    timestamp_ms:frame.t_ms,image_aspect:analysis.image_aspect,display_mirrored:analysis.display_mirrored,extractor:analysis.extractor,
    body:frame.body?{timestamp_ms:frame.body.t_ms,landmarks:frame.body.landmarks}:null,
    hands:Object.fromEntries(['left','right'].map(side=>{const hand=frame.hands?.[side];return [side,hand?{timestamp_ms:hand.t_ms,landmarks:hand.landmarks,confidence:hand.confidence}:null];}))};
}

export class MotionVideoReview {
  constructor({video,URLClass=globalThis.URL,setTimeoutFn=(callback,ms)=>globalThis.setTimeout(callback,ms),clearTimeoutFn=id=>globalThis.clearTimeout(id),onError=()=>{}}={}) {
    this.video=video;this.urls=URLClass;this.setTimeout=setTimeoutFn;this.clearTimeout=clearTimeoutFn;this.onError=onError;
    this.url=null;this.generation=0;this.operation=0;this.active=false;this.mediaMs=0;this.frameHandle=null;this.pending=new Set();
    this.expectedSeek=false;
    this.onSeeking=()=>{if(this.active&&!this.expectedSeek){this.stop();this.onError(new Error('Playback position changed. Replay from the beginning before Save.'));}};
    video.addEventListener('seeking',this.onSeeking);
  }
  _wait(event,timeout=5000) {
    return new Promise((resolve,reject)=>{
      let timer;const cleanup=()=>{this.clearTimeout(timer);this.video.removeEventListener(event,ok);this.video.removeEventListener('error',bad);this.pending.delete(cancel);};
      const ok=()=>{cleanup();resolve();},bad=()=>{cleanup();reject(new Error('This browser could not decode the recorded clip. Export it or try a supported browser.'));};
      const cancel=()=>{cleanup();reject(new Error('Media review cancelled.'));};this.pending.add(cancel);
      this.video.addEventListener(event,ok,{once:true});this.video.addEventListener('error',bad,{once:true});
      timer=this.setTimeout(()=>{cleanup();reject(new Error('Recorded video did not become ready in time.'));},timeout);
    });
  }
  async load(blob,clip) {
    this.unload();const generation=this.generation;this.loadController=new AbortController();this.clip=clip;this.url=this.urls.createObjectURL(blob);this.video.muted=true;
    const ready=this._wait('loadedmetadata',8000);this.video.src=this.url;this.video.load();await ready;
    if(generation!==this.generation)throw new Error('Media review replaced.');
    if(!this.video.videoWidth||!this.video.videoHeight)throw new Error('The recorded clip has no decodable video track.');
    if(this.video.videoWidth!==clip.width||this.video.videoHeight!==clip.height)throw new Error('Decoded video dimensions do not match the recorded attachment.');
    await prepareRecordedMedia(this.video,{durationMs:clip.duration_ms,signal:this.loadController.signal,setTimer:this.setTimeout,clearTimer:this.clearTimeout});
    await seekRecordedMedia(this.video,clip.sample_offset_ms,{signal:this.loadController.signal,setTimer:this.setTimeout,clearTimer:this.clearTimeout});
    if(generation!==this.generation)throw new Error('Media review replaced.');this.mediaMs=this.video.currentTime*1000;return this;
  }
  async seek(mediaMs) {
    if(!this.clip)throw new Error('Open a recorded clip before seeking.');
    this.stop();const operation=this.operation;this.expectedSeek=true;this.seekController=new AbortController();
    const seconds=Math.max(0,Math.min(this.clip.duration_ms,mediaMs))/1000;
    try{
      await seekRecordedMedia(this.video,seconds*1000,{signal:this.seekController.signal,setTimer:this.setTimeout,clearTimer:this.clearTimeout});
      if(operation!==this.operation)throw new Error('Media seek cancelled.');
      this.mediaMs=this.video.currentTime*1000;return this.mediaMs;
    }finally{this.expectedSeek=false;}
  }
  async play({startMs,endMs,rate=1}) {
    if(![.25,.5,1,2].includes(rate)||!Number.isFinite(startMs)||!Number.isFinite(endMs)||startMs<0||endMs<=startMs)throw new Error('Invalid media review range.');
    await this.seek(startMs);const operation=this.operation;this.endMs=endMs;this.video.playbackRate=rate;
    await this.video.play();if(operation!==this.operation){this.video.pause();throw new Error('Media playback cancelled.');}
    this.active=true;this._frames();return this;
  }
  _frames() {
    if(!this.active||!this.video.requestVideoFrameCallback)return;
    this.frameHandle=this.video.requestVideoFrameCallback((_now,metadata)=>{this.frameHandle=null;
      if(!this.active)return;if(Number.isFinite(metadata.mediaTime))this.mediaMs=metadata.mediaTime*1000;this._frames();});
  }
  tick() {
    // currentTime is the browser's media clock. rVFC supplies the displayed frame timestamp where available.
    if(!this.video.requestVideoFrameCallback||!this.active)this.mediaMs=this.video.currentTime*1000;
    const ended=this.video.ended,clockMs=this.video.currentTime*1000;
    const complete=this.active&&(this.mediaMs>=this.endMs-1||ended&&clockMs>=this.endMs-120);
    if(ended&&this.active&&!complete){this.stop();throw new Error('Video ended before the skeleton review completed. Use original skeleton only or record a new clip. Save remains locked.');}
    if(complete){this.mediaMs=Math.max(this.mediaMs,this.endMs);this.stop();}
    return {mediaTimeMs:this.mediaMs,complete,active:this.active};
  }
  setRate(rate){if(![.25,.5,1,2].includes(rate))throw new Error('Unsupported playback rate.');this.video.playbackRate=rate;}
  stop() {this.active=false;this.operation++;this.seekController?.abort('Media seek cancelled.');this.seekController=null;this.video.pause();if(this.frameHandle!==null){this.video.cancelVideoFrameCallback?.(this.frameHandle);this.frameHandle=null;}}
  unload() {this.stop();this.loadController?.abort('Media review cancelled.');this.loadController=null;this.generation++;for(const cancel of [...this.pending])cancel();
    if(this.url){this.urls.revokeObjectURL(this.url);this.url=null;}this.clip=null;this.video.removeAttribute('src');this.video.load();this.mediaMs=0;}
  dispose(){this.unload();this.video.removeEventListener('seeking',this.onSeeking);}
}
