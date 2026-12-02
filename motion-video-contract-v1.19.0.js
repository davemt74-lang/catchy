/** Optional recorded-media evidence. Original v1/v2 samples are never rewritten. */
import { validateMotionSample, validateExtractor, validateLandmarks, validMotionId, MotionContractError } from './motion-contract-v1.19.0.js';

export const VIDEO_ATTACHMENT_VERSION = 'pinch.motion.video-attachment.v1';
export const VIDEO_ANALYSIS_VERSION = 'pinch.motion.video-analysis.v1';
export const VIDEO_RECORD_VERSION = 'pinch.motion.video-record.v1';
export const VIDEO_BUNDLE_VERSION = 'pinch.motion.video-bundle.v1';
export const VIDEO_LIMITS = Object.freeze({ maxVideoBytes:32*1024*1024, maxEvidenceBytes:24*1024*1024,
  maxBundleBytes:70*1024*1024, minDurationMs:2000, maxDurationMs:16000, maxFrames:961,
  maxOffsetMs:1000, maxGapMs:600, maxStoredVideoBytes:128*1024*1024 });
const clone=value=>structuredClone(value);
const finite=value=>typeof value==='number'&&Number.isFinite(value);
const bound=(value,min,max)=>finite(value)&&value>=min&&value<=max;
const plain=value=>!!value&&typeof value==='object'&&!Array.isArray(value)
  &&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const fail=(message,code='invalid-video-data')=>{throw new MotionContractError(message,code);};
const exact=(value,keys,where)=>{if(!plain(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))fail(`${where} has missing or unsupported fields.`);};
const uuid=(value,where)=>{if(!validMotionId(value))fail(`${where} must be a UUID.`);};
const digest=(value,where)=>{if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))fail(`${where} must be a lowercase SHA-256 digest.`);};
const iso=(value,where)=>{if(typeof value!=='string'||value.length>40||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)||!Number.isFinite(Date.parse(value)))fail(`${where} must be an ISO timestamp.`);};
const reason=(value,where)=>{if(typeof value!=='string'||!/^[a-z][a-z0-9-]{0,79}$/.test(value))fail(`${where} must be a bounded diagnostic code.`);};
const geometry=(value)=>{
  if(value.topology!=='pose33'||value.coordinates!=='camera_image_normalized')fail('Video analysis requires unmirrored pose33 image coordinates.','unsupported-topology');
  if(!bound(value.image_aspect,.25,4)||typeof value.display_mirrored!=='boolean')fail('Video geometry metadata is invalid.');
};
export const validVideoMime=value=>typeof value==='string'&&value.length<=180
  &&/^video\/(?:webm|mp4)(?:\s*;\s*codecs=(?:"[a-zA-Z0-9., _-]+"|[a-zA-Z0-9.,_-]+))?$/i.test(value);

export function validateVideoAttachment(clip) {
  if(clip?.contract!==VIDEO_ATTACHMENT_VERSION)fail('Unsupported video attachment version.','unsupported-version');
  exact(clip,['contract','clip_id','sample_id','source','mime_type','bytes','sha256','duration_ms','width','height','has_audio','consent','sample_offset_ms','sync_method','captured_at'],'video attachment');
  uuid(clip.clip_id,'clip_id');uuid(clip.sample_id,'sample_id');digest(clip.sha256,'sha256');
  if(!['camera','simulated'].includes(clip.source))fail('A clip must retain camera or explicitly simulated origin.','invalid-source');
  if(!validVideoMime(clip.mime_type))fail('Unsupported recorded video format.','unsupported-media');
  if(!Number.isInteger(clip.bytes)||!bound(clip.bytes,1,VIDEO_LIMITS.maxVideoBytes))fail('Video size exceeds the 32 MiB bound.','too-large');
  if(!bound(clip.duration_ms,VIDEO_LIMITS.minDurationMs,VIDEO_LIMITS.maxDurationMs))fail('Video duration must be 2–16 seconds including capture overhead.','invalid-timing');
  if(![clip.width,clip.height].every(n=>Number.isInteger(n)&&bound(n,16,4096))||!bound(clip.width/clip.height,.25,4))fail('Video dimensions are invalid.');
  if(clip.has_audio!==false)fail('This recording contract excludes audio.','unexpected-audio');
  if(clip.consent!==true)fail('Explicit video recording consent is required.','consent-required');
  if(!bound(clip.sample_offset_ms,0,VIDEO_LIMITS.maxOffsetMs)||clip.sync_method!=='recorder-start-clock')fail('Invalid recorded-video synchronization metadata.','invalid-timing');
  iso(clip.captured_at,'captured_at');return clone(clip);
}

const REQUIRED=[11,12,13,14,15,16,23,24,25,26,27,28];
const visible=p=>p&&bound(p.x,0,1)&&bound(p.y,0,1)&&bound(p.visibility,.55,1)&&bound(p.presence,.55,1);
export function videoFrameHasRequiredBody(frame) {
  const points=frame?.body?.landmarks;
  return frame?.participant_count===1&&Array.isArray(points)&&points.length===33
    &&REQUIRED.every(i=>visible(points[i]))&&[0,7,8].filter(i=>visible(points[i])).length>=2;
}

export function validateVideoAnalysis(analysis) {
  if(analysis?.contract!==VIDEO_ANALYSIS_VERSION)fail('Unsupported video analysis version.','unsupported-version');
  exact(analysis,['contract','analysis_id','sample_id','clip_id','video_sha256','source','origin_source','topology','coordinates','image_aspect','display_mirrored','extractor','created_at','media_duration_ms','frames','diagnostics'],'video analysis');
  for(const key of ['analysis_id','sample_id','clip_id'])uuid(analysis[key],key);
  digest(analysis.video_sha256,'video_sha256');
  if(analysis.source!=='recorded-video'||!['camera','simulated'].includes(analysis.origin_source))fail('Offline analysis must remain recorded-video with explicit original provenance.','invalid-source');
  geometry(analysis);validateExtractor(analysis.extractor);iso(analysis.created_at,'created_at');
  if(!bound(analysis.media_duration_ms,VIDEO_LIMITS.minDurationMs,VIDEO_LIMITS.maxDurationMs))fail('Invalid analyzed media duration.','invalid-timing');
  if(!Array.isArray(analysis.frames)||analysis.frames.length<1||analysis.frames.length>VIDEO_LIMITS.maxFrames)fail('Video analysis requires 1–961 observed frames.');
  let previous=-1,good=true;
  for(const [index,frame] of analysis.frames.entries()) {
    exact(frame,['t_ms','body','hands','participant_count'],`analysis.frames[${index}]`);
    if(!bound(frame.t_ms,0,analysis.media_duration_ms)||frame.t_ms<=previous)fail('Media timestamps must remain finite and strictly increasing.','invalid-timing');
    if(index&&frame.t_ms-previous>VIDEO_LIMITS.maxGapMs)good=false;
    if(!Number.isInteger(frame.participant_count)||!bound(frame.participant_count,0,2))fail('Video analysis supports zero, one or ambiguous multiple participants.');
    if(frame.body!==null){exact(frame.body,['t_ms','landmarks'],`analysis.frames[${index}].body`);
      if(frame.body.t_ms!==frame.t_ms)fail('A processed body must retain its original frame timestamp.','invalid-timing');
      validateLandmarks(frame.body.landmarks,33,{where:`analysis.frames[${index}].body.landmarks`});}
    exact(frame.hands,['left','right'],`analysis.frames[${index}].hands`);
    for(const side of ['left','right']) {
      const hand=frame.hands[side];if(hand===null)continue;
      exact(hand,['t_ms','landmarks','confidence'],`analysis.frames[${index}].hands.${side}`);
      if(hand.t_ms!==frame.t_ms||!bound(hand.confidence,0,1))fail('Processed hand timestamps/confidence are invalid.','invalid-timing');
      validateLandmarks(hand.landmarks,21,{hand:true,where:`analysis.frames[${index}].hands.${side}.landmarks`});
    }
    if(frame.participant_count!==1&&(frame.body!==null||frame.hands.left!==null||frame.hands.right!==null))fail('Ambiguous or missing participants cannot own body or hand landmarks.','participant-ambiguous');
    good&&=videoFrameHasRequiredBody(frame);previous=frame.t_ms;
  }
  const d=analysis.diagnostics;
  exact(d,['eligible','interrupted','reasons','quality_intervals','frame_count','sampled_hz','timestamp_source','sampled_not_all_frames'],'analysis.diagnostics');
  if(typeof d.eligible!=='boolean'||typeof d.interrupted!=='boolean')fail('Analysis quality flags must be explicit booleans.');
  if(!Array.isArray(d.reasons)||d.reasons.length>100||new Set(d.reasons).size!==d.reasons.length)fail('Diagnostic reasons must be bounded and unique.');
  d.reasons.forEach(code=>reason(code,'diagnostic reason'));
  if(!Array.isArray(d.quality_intervals)||d.quality_intervals.length>2000)fail('Quality intervals exceed the supported bound.');
  for(const interval of d.quality_intervals){
    exact(interval,['start_ms','end_ms','reason','missing_joints'],'quality interval');
    if(!bound(interval.start_ms,0,analysis.media_duration_ms)||!bound(interval.end_ms,interval.start_ms,analysis.media_duration_ms))fail('Invalid quality interval timing.','invalid-timing');
    reason(interval.reason,'quality interval reason');
    if(!Array.isArray(interval.missing_joints)||interval.missing_joints.length>33||new Set(interval.missing_joints).size!==interval.missing_joints.length||interval.missing_joints.some(i=>!Number.isInteger(i)||!bound(i,0,32)))fail('Missing body landmarks must be unique pose33 indices.');
  }
  if(d.frame_count!==analysis.frames.length||!bound(d.sampled_hz,.1,120)||!['media-time','seek-position'].includes(d.timestamp_source)||d.sampled_not_all_frames!==true)fail('Analysis sampling provenance is incomplete or inconsistent.');
  good&&=analysis.frames.length>=5&&analysis.frames[0].t_ms<=600&&analysis.media_duration_ms-analysis.frames.at(-1).t_ms<=600;
  if(d.eligible&&(d.interrupted||!good||d.reasons.length||d.quality_intervals.length))fail('Interrupted, ambiguous or incomplete tracking cannot be marked eligible.','ineligible-analysis');
  if(JSON.stringify(analysis).length>VIDEO_LIMITS.maxEvidenceBytes)fail('Video analysis evidence is too large.','too-large');
  return clone(analysis);
}

export function validateVideoRecord(input) {
  if(input?.contract!==VIDEO_RECORD_VERSION)fail('Unsupported video record version.','unsupported-version');
  exact(input,['contract','record_id','sample','clip','analysis'],'video record');
  uuid(input.record_id,'record_id');
  const sample=validateMotionSample(input.sample);
  if(input.record_id!==sample.sample_id)fail('The video record must bind the original sample ID.','sample-mismatch');
  const clip=input.clip===null?null:validateVideoAttachment(input.clip);
  const analysis=input.analysis===null?null:validateVideoAnalysis(input.analysis);
  if(clip) {
    if(clip.sample_id!==sample.sample_id||clip.source!==sample.source)fail('Video and skeleton provenance do not match.','sample-mismatch');
    if(Math.abs(clip.width/clip.height-sample.image_aspect)>1e-6)fail('Video and skeleton geometry do not match.','geometry-mismatch');
    if(clip.sample_offset_ms+sample.frames.at(-1).t_ms>clip.duration_ms+250)fail('The skeleton extends outside the recorded video timeline.','invalid-timing');
  }
  if(analysis) {
    if(analysis.sample_id!==sample.sample_id||analysis.origin_source!==sample.source)fail('Analysis and original sample provenance do not match.','sample-mismatch');
    if(analysis.image_aspect!==sample.image_aspect||analysis.display_mirrored!==sample.display_mirrored)fail('Analysis and original sample geometry do not match.','geometry-mismatch');
    if(clip&&(analysis.clip_id!==clip.clip_id||analysis.video_sha256!==clip.sha256||analysis.media_duration_ms!==clip.duration_ms))fail('Analysis must bind the exact recorded clip and timeline.','clip-mismatch');
  }
  const record={contract:VIDEO_RECORD_VERSION,record_id:input.record_id,sample,clip,analysis};
  if(JSON.stringify(record).length>VIDEO_LIMITS.maxEvidenceBytes)fail('Video record evidence is too large.','too-large');
  return record;
}
export const createVideoRecord=({sample,clip=null,analysis=null})=>validateVideoRecord({contract:VIDEO_RECORD_VERSION,record_id:sample?.sample_id,sample,clip,analysis});
export function exportVideoRecord(input) {
  const {blob,...record}=input||{};return JSON.stringify(validateVideoRecord(record));
}
export function importVideoRecord(text) {
  if(typeof text!=='string'||text.length>VIDEO_LIMITS.maxEvidenceBytes)fail('Video evidence file is too large or not text.','too-large');
  let parsed;try{parsed=JSON.parse(text);}catch{fail('Video evidence file is not valid JSON.','invalid-json');}
  return validateVideoRecord(parsed);
}
export async function sha256Blob(blob,{crypto=globalThis.crypto}={}) {
  if(!(blob instanceof Blob)||blob.size<1||blob.size>VIDEO_LIMITS.maxVideoBytes)fail('A non-empty bounded video Blob is required.','invalid-media');
  if(!crypto?.subtle?.digest)fail('Secure SHA-256 support is required for recorded-video integrity.','hash-unavailable');
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export async function validateVideoBlob(blob,clip,options) {
  const metadata=validateVideoAttachment(clip);
  if(!(blob instanceof Blob)||blob.size!==metadata.bytes||blob.type.toLowerCase()!==metadata.mime_type.toLowerCase())fail('Recorded media bytes or format do not match the attachment.','media-mismatch');
  if(await sha256Blob(blob,options)!==metadata.sha256)fail('The recorded video SHA-256 does not match its attachment.','hash-mismatch');
  return blob;
}
export async function exportVideoBundle(input,options) {
  const {blob,...raw}=input||{},record=validateVideoRecord(raw);let media=null;
  if(record.clip){await validateVideoBlob(blob,record.clip,options);const bytes=new Uint8Array(await blob.arrayBuffer());let binary='';
    for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));
    media={encoding:'base64',data:btoa(binary)};}
  return JSON.stringify({contract:VIDEO_BUNDLE_VERSION,record,media});
}
export async function importVideoBundle(text,options) {
  if(typeof text!=='string'||text.length>VIDEO_LIMITS.maxBundleBytes)fail('Recorded-video bundle exceeds its size bound.','too-large');
  let input;try{input=JSON.parse(text);}catch{fail('Recorded-video bundle is not valid JSON.','invalid-json');}
  if(input?.contract!==VIDEO_BUNDLE_VERSION)fail('Unsupported recorded-video bundle version.','unsupported-version');
  exact(input,['contract','record','media'],'video bundle');const record=validateVideoRecord(input.record);let blob=null;
  if(record.clip){exact(input.media,['encoding','data'],'video bundle media');
    const value=input.media.data,expectedLength=4*Math.ceil(record.clip.bytes/3);
    // A simple character scan stays bounded even at the 32 MiB clip ceiling;
    // repeated-group regexes can overflow the engine stack on large imports.
    const padding=record.clip.bytes%3===1?'==':record.clip.bytes%3===2?'=':'';
    if(input.media.encoding!=='base64'||typeof value!=='string'||value.length!==expectedLength
      ||!value.endsWith(padding)||/[^A-Za-z0-9+/]/.test(value.slice(0,value.length-padding.length)))fail('Invalid bounded base64 video payload.','invalid-media');
    const binary=atob(value),bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    blob=new Blob([bytes],{type:record.clip.mime_type});await validateVideoBlob(blob,record.clip,options);
  }else if(input.media!==null)fail('Unbound video bytes are not accepted.','media-mismatch');
  return {...record,blob};
}
