import { LivePracticeSession } from './live-practice-v1.19.0.js';
let session=null;
self.onmessage=({data})=>{
  const {request,type,now}=data;
  try {
    if(type==='start')session=new LivePracticeSession({...data.options,now});
    else if(!session)throw Error('Start practice before sending observations.');
    else if(type==='frames'){
      if(!Array.isArray(data.frames)||!data.frames.length||data.frames.length>32)throw Error('Invalid bounded observation batch.');
      for(const [i,row]of data.frames.entries())session.observe(row.frame,row.now,i<data.frames.length-1);
    }
    else if(type==='tick')session.tick(now);
    else throw Error('Unsupported practice request.');
    self.postMessage({request,state:session.snapshot(),examples:session.drainExamples()});
  }catch(error){self.postMessage({request,error:String(error.message||error).slice(0,300)});}
};
