export class AccountRequestError extends Error {
  constructor(message, code = 'service_unavailable', status = 0) {super(message);this.code=code;this.status=status;}
}
export class AccountClient {
  constructor({fetch=globalThis.fetch,endpoint=new URL('./api/accounts.php',import.meta.url),timeout=8000}={}) {this.fetch=fetch.bind(globalThis);this.endpoint=endpoint;this.timeout=timeout;this.session=null;}
  async request(action, data={}, method='POST') {
    if(!/^[a-z_]+$/.test(action)||!['GET','POST'].includes(method))throw new Error('Invalid account request.');
    const url=new URL(this.endpoint);url.searchParams.set('action',action);
    if(method==='GET')for(const [key,value]of Object.entries(data))url.searchParams.set(key,String(value));
    if(method==='POST'&&!this.session)await this.refresh();
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),this.timeout);
    try{
      const response=await this.fetch(url,{method,credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:method==='POST'?{'Content-Type':'application/json','X-Vision-CSRF':this.session.csrf}:{},...(method==='POST'?{body:JSON.stringify(data)}:{})});
      let result;try{result=await response.json();}catch{throw new AccountRequestError('Accounts are unavailable on this server. Open the installer to set them up.','configuration_required',response.status);}
      if(!response.ok||result.ok!==true)throw new AccountRequestError(result.error?.message||'The account request could not finish.',result.error?.code,response.status);
      if(result.session)this.session=result.session;return result;
    }catch(error){if(error instanceof AccountRequestError)throw error;throw new AccountRequestError(error.name==='AbortError'?'The account request timed out. Please retry.':'Accounts could not connect. Please retry.');}
    finally{clearTimeout(timer);}
  }
  async refresh(){return (await this.request('session',{},'GET')).session;}
}
