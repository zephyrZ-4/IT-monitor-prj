// Cancel obsolete document reads and bound the whole response, including JSON parsing.
export async function readPolarion(path:string,signal?:AbortSignal){
 const controller=new AbortController(),abort=()=>controller.abort();let timedOut=false;
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)controller.abort();
 const timer=setTimeout(()=>{timedOut=true;controller.abort();},30000);
 try{const response=await fetch(path,{signal:controller.signal,cache:'no-store'}),body=await response.json();if(!response.ok)throw Error(body.error||'读取失败');return body;}
 catch(e){if(timedOut)throw Error('读取超时，请重试或缩小文档搜索范围');throw e;}
 finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);}
}
