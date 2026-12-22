// Cancel obsolete document reads and bound the whole response, including JSON parsing.
export class PolarionSessionExpired extends Error {}
export async function readPolarion(path:string,signal?:AbortSignal,retry=true):Promise<any>{
 const controller=new AbortController(),abort=()=>controller.abort();let timedOut=false;
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
 const timer=setTimeout(()=>{timedOut=true;controller.abort();},30000);
 try{
  const response=await fetch(path,{signal:controller.signal,cache:'no-store'});
  if([502,503,504].includes(response.status))throw new TypeError('网关暂时不可用');
  const body=await response.json();
  if(response.status===401)throw new PolarionSessionExpired(body.error||'请重新验证密钥');
  if(!response.ok)throw Error(body.error||'读取失败');
  return body;
 }catch(e){
  if(signal?.aborted)throw e;
  if(timedOut)throw Error('读取超时，请重试或缩小文档搜索范围');
  if(e instanceof TypeError||e instanceof SyntaxError){
   if(retry){
    await new Promise(resolve=>setTimeout(resolve,500));
    return readPolarion(path,signal,false);
   }
   throw Error('读取服务连接中断，请检查网络后重试');
  }
  throw e;
 }
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
