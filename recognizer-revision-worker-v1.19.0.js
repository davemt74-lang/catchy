import { compareRecognizerTake } from './recognizer-revision-v1.19.0.js';

self.onmessage=({data})=>{
  try{self.postMessage({result:compareRecognizerTake(data.program,data.model,data.sample,data.label)});}
  catch(error){self.postMessage({error:error.message||'The recognizers could not compare this take.'});}
};
