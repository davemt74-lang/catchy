/** Atomic private storage for an original skeleton, optional video and offline review. */
import { validMotionId,validateMotionLabel,MotionContractError } from './motion-contract-v1.19.0.js';
import { createVideoRecord,validateVideoRecord,validateVideoAnalysis,validateVideoBlob,VIDEO_LIMITS } from './motion-video-contract-v1.19.0.js';

const clone=value=>structuredClone(value);
const canonical=value=>Array.isArray(value)?`[${value.map(canonical).join(',')}]`:value&&typeof value==='object'
  ?`{${Object.keys(value).sort().map(k=>`${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`:JSON.stringify(value);
const fail=(message,code)=>{throw new MotionContractError(message,code);};
const requireId=id=>{if(!validMotionId(id))fail('Invalid saved-video sample ID.','invalid-data');};
const metadata=row=>({sample_id:row.record_id,label:row.record.sample.label,source:row.record.sample.source,
  duration_ms:row.record.sample.frames.at(-1).t_ms,frame_count:row.record.sample.frames.length,
  participant_ref:row.record.sample.participant_ref,has_video:row.media_bytes>0,has_analysis:!!row.record.analysis,
  video_bytes:row.media_bytes,analysis_eligible:row.record.analysis?.diagnostics.eligible??null,
  created_at:row.created_at,updated_at:row.updated_at});

export class MotionVideoStore {
  constructor({indexedDB=globalThis.indexedDB,name,allowSimulated=false,limit=100,
    maxVideoBytes=VIDEO_LIMITS.maxStoredVideoBytes,crypto=globalThis.crypto}={}) {
    this.factory=indexedDB;this.allowSimulated=allowSimulated;
    this.name=name||(allowSimulated?'pinch-motion-video-practice-v1':'pinch-motion-video-v1');
    if(this.name==='pinch-motion-examples-v2'||this.name==='pinch-motion-practice-v2'||allowSimulated&&this.name==='pinch-motion-video-v1')fail('Video/practice records require separate storage.','source-isolation');
    if(!Number.isInteger(limit)||limit<1||limit>100||!Number.isInteger(maxVideoBytes)||maxVideoBytes<1||maxVideoBytes>VIDEO_LIMITS.maxStoredVideoBytes)fail('Video storage limits must be bounded positive integers.','invalid-storage-limit');
    this.limit=limit;this.maxVideoBytes=maxVideoBytes;
    this.crypto=crypto;this.db=null;this.opening=null;this.generation=0;this.persistent=false;this.error=null;
  }
  async ready() {
    if(this.db)return this;if(this.opening)return this.opening;
    if(!this.factory)fail('Persistent video storage is unavailable. This recording has not been saved.','storage-unavailable');
    const generation=this.generation;
    const pending=new Promise((resolve,reject)=>{
      let request,settled=false;const failed=error=>{if(settled)return;settled=true;this.persistent=false;this.error=error;reject(error);};
      try{request=this.factory.open(this.name,1);}catch(error){failed(error);return;}
      request.onupgradeneeded=()=>{for(const name of ['records','media'])if(!request.result.objectStoreNames.contains(name))request.result.createObjectStore(name,{keyPath:'record_id'});};
      request.onerror=()=>failed(request.error||new Error('Video storage could not open.'));
      request.onblocked=()=>failed(new Error('Video storage is open in another version. Close the other page and retry.'));
      request.onsuccess=()=>{if(settled||generation!==this.generation){request.result.close();failed(new Error('Video storage opening was cancelled.'));return;}
        settled=true;this.db=request.result;this.persistent=true;this.error=null;
        this.db.onversionchange=()=>{this.close();this.error=new Error('Video storage changed in another page. Retry the operation.');};resolve(this);};
    });this.opening=pending;try{return await pending;}finally{if(this.opening===pending)this.opening=null;}
  }
  async _transaction(mode,operation) {
    await this.ready();return new Promise((resolve,reject)=>{
      let transaction,result,failure,settled=false;
      const failed=error=>{failure||=error;try{transaction?.abort();}catch{/* already ended */}};
      try{transaction=this.db.transaction(['records','media'],mode);
        transaction.oncomplete=()=>{if(!settled){settled=true;resolve(clone(result));}};
        transaction.onerror=transaction.onabort=()=>{if(settled)return;settled=true;this.error=failure||transaction.error||new Error('Video storage transaction failed.');reject(this.error);};
        operation(transaction.objectStore('records'),transaction.objectStore('media'),value=>{result=value;},failed);
      }catch(error){settled=true;try{transaction?.abort();}catch{}reject(error);}
    });
  }
  async save({sample,clip=null,blob=null,analysis=null},{reviewed=false,keepVideo=false}={}) {
    if(reviewed!==true)fail('Review the recording and press Save explicitly.','review-required');
    if(typeof keepVideo!=='boolean')fail('Choose video retention explicitly.','invalid-retention');
    const original=createVideoRecord({sample,clip,analysis});
    if(original.sample.source!==(this.allowSimulated?'simulated':'camera'))fail('Camera and simulated video records belong in separate stores.','source-isolation');
    if(keepVideo&&!original.clip)fail('No recorded video is available to retain.','missing-video');
    // Discarding bytes after review must not silently validate a mismatched
    // supplied clip. Metadata-only imports may still keep skeleton/provenance.
    if(keepVideo||original.clip&&blob!==null)await validateVideoBlob(blob,original.clip,{crypto:this.crypto});
    const record=keepVideo?original:validateVideoRecord({...original,clip:null});
    const content=canonical({record:original,keepVideo}),mediaBytes=keepVideo?blob.size:0;
    return this._transaction('readwrite',(records,media,done,failed)=>{
      const get=records.get(record.record_id);get.onerror=()=>failed(get.error);
      get.onsuccess=()=>{const existing=get.result;
        if(existing){
          if(existing.original_content!==content&&(canonical(existing.record)!==canonical(record)||existing.media_bytes!==mediaBytes
            ||original.clip&&canonical(existing.video_provenance)!==canonical(original.clip))){failed(new MotionContractError('This sample ID already holds different evidence. Use explicit relabel or reviewed-analysis controls.','sample-id-conflict'));return;}
          done({saved:true,duplicate:true,persistent:true,sample_id:record.record_id,has_video:existing.media_bytes>0});return;
        }
        const all=records.getAll();all.onerror=()=>failed(all.error);
        all.onsuccess=()=>{
          if(all.result.length>=this.limit||all.result.reduce((sum,row)=>sum+row.media_bytes,0)+mediaBytes>this.maxVideoBytes){failed(new MotionContractError('Video example storage limit reached. Export or delete a saved clip before trying again.','storage-quota'));return;}
          const now=new Date().toISOString(),row={record_id:record.record_id,record,original_content:content,
            video_provenance:original.clip||null,media_bytes:mediaBytes,created_at:now,updated_at:now};
          const put=records.add(row);put.onerror=()=>failed(put.error);
          if(keepVideo){const mediaPut=media.add({record_id:record.record_id,blob});mediaPut.onerror=()=>failed(mediaPut.error);}
          done({saved:true,duplicate:false,persistent:true,sample_id:record.record_id,has_video:keepVideo});
        };
      };
    });
  }
  async list() {return this._transaction('readonly',(records,_media,done,failed)=>{const r=records.getAll();r.onerror=()=>failed(r.error);r.onsuccess=()=>{
    try{done(r.result.map(row=>{validateVideoRecord(row.record);return metadata(row);}).sort((a,b)=>b.created_at.localeCompare(a.created_at)||a.sample_id.localeCompare(b.sample_id)));}catch(error){failed(error);}
  };});}
  async get(id) {
    requireId(id);const result=await this._transaction('readonly',(records,media,done,failed)=>{
      const r=records.get(id);r.onerror=()=>failed(r.error);r.onsuccess=()=>{if(!r.result){done(null);return;}let record;
        try{record=validateVideoRecord(r.result.record);}catch(error){failed(error);return;}
        const m=media.get(id);m.onerror=()=>failed(m.error);m.onsuccess=()=>{
          const blob=m.result?.blob||null;
          if((r.result.media_bytes>0)!==!!blob||record.clip&&(!blob||blob.size!==record.clip.bytes)||!record.clip&&blob){failed(new MotionContractError('Saved video record is incomplete; no successful restore is claimed.','storage-corrupt'));return;}
          done({...record,blob});
        };
      };
    });
    if(result?.clip)await validateVideoBlob(result.blob,result.clip,{crypto:this.crypto});
    return result;
  }
  async relabel(id,label) {
    requireId(id);validateMotionLabel(label);return this._transaction('readwrite',(records,_media,done,failed)=>{
      const r=records.get(id);r.onerror=()=>failed(r.error);r.onsuccess=()=>{
        const row=r.result;if(!row){failed(new MotionContractError('The saved example no longer exists.','not-found'));return;}
        try{row.record=validateVideoRecord({...row.record,sample:{...row.record.sample,label}});row.updated_at=new Date().toISOString();}catch(error){failed(error);return;}
        const p=records.put(row);p.onerror=()=>failed(p.error);p.onsuccess=()=>done(metadata(row));
      };
    });
  }
  async saveAnalysis(id,analysis,{reviewed=false}={}) {
    requireId(id);if(reviewed!==true)fail('Review processed evidence before saving analysis.','review-required');
    const validated=validateVideoAnalysis(analysis);
    return this._transaction('readwrite',(records,_media,done,failed)=>{
      const r=records.get(id);r.onerror=()=>failed(r.error);r.onsuccess=()=>{
        const row=r.result;if(!row){failed(new MotionContractError('The original saved example no longer exists.','not-found'));return;}
        const provenance=row.record.clip||row.video_provenance||row.record.analysis;
        const clipId=provenance?.clip_id,sha=provenance?.sha256||provenance?.video_sha256,duration=provenance?.duration_ms||provenance?.media_duration_ms;
        if(!provenance||validated.clip_id!==clipId||validated.video_sha256!==sha||validated.media_duration_ms!==duration){failed(new MotionContractError('Processed analysis must bind this exact original clip.','clip-mismatch'));return;}
        if(row.record.analysis?.analysis_id===validated.analysis_id){
          if(canonical(row.record.analysis)!==canonical(validated)){failed(new MotionContractError('An analysis ID cannot be reused for different evidence.','analysis-id-conflict'));return;}
          done({saved:true,duplicate:true,sample_id:id,analysis_id:validated.analysis_id});return;
        }
        try{row.record=validateVideoRecord({...row.record,analysis:validated});row.updated_at=new Date().toISOString();}catch(error){failed(error);return;}
        const p=records.put(row);p.onerror=()=>failed(p.error);p.onsuccess=()=>done({saved:true,duplicate:false,sample_id:id,analysis_id:validated.analysis_id});
      };
    });
  }
  async deleteVideo(id) {
    requireId(id);return this._transaction('readwrite',(records,media,done,failed)=>{
      const r=records.get(id);r.onerror=()=>failed(r.error);r.onsuccess=()=>{
        const row=r.result;if(!row){done(false);return;}
        row.record={...row.record,clip:null};row.media_bytes=0;row.updated_at=new Date().toISOString();
        const p=records.put(row),d=media.delete(id);p.onerror=()=>failed(p.error);d.onerror=()=>failed(d.error);done(true);
      };
    });
  }
  async delete(id) {
    requireId(id);return this._transaction('readwrite',(records,media,done,failed)=>{
      const a=records.delete(id),b=media.delete(id);a.onerror=()=>failed(a.error);b.onerror=()=>failed(b.error);done(true);
    });
  }
  close(){this.generation++;this.db?.close();this.db=null;this.opening=null;this.persistent=false;}
}
