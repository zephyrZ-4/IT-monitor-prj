'use strict';
const {createHash}=require('node:crypto');
const cache=new Map(),inflight=new Map();let bytes=0;
class ReadBudget {
 constructor(ms=25000){this.end=Date.now()+ms;}
 remaining(){const left=this.end-Date.now();if(left<=0)throw Error('Polarion 读取超时，请缩小范围或稍后重试');return Math.max(1,left);}
}
async function responseText(response,maxBytes=8*1024*1024){
 if(!response.body)return '';
 const reader=response.body.getReader(),chunks=[];let size=0;
 try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>maxBytes){await reader.cancel();throw Error('Polarion 返回内容过大，请缩小读取范围');}chunks.push(Buffer.from(value));}}
 finally{reader.releaseLock();}
 return Buffer.concat(chunks).toString('utf8');
}
const cacheKey=(base,token,field,kind,scope)=>createHash('sha256').update(JSON.stringify([base,token,field,kind,scope])).digest('hex');
async function cachedRead(key,ttl,work,refresh=false){
 const now=Date.now();for(const [k,v] of cache)if(v.until<=now){bytes-=v.size;cache.delete(k);}
 if(!refresh&&cache.has(key))return structuredClone(cache.get(key).value);
 if(inflight.has(key))return structuredClone(await inflight.get(key));
 if(inflight.size>=12)throw Error('文档读取请求较多，请稍后重试');
 const promise=(async()=>{
  const value=await work(),size=Buffer.byteLength(JSON.stringify(value));
  if(cache.has(key)){bytes-=cache.get(key).size;cache.delete(key);}
  if(size<=4*1024*1024){while(cache.size&&(cache.size>=64||bytes+size>16*1024*1024)){const oldest=cache.keys().next().value;bytes-=cache.get(oldest).size;cache.delete(oldest);}cache.set(key,{value,until:Date.now()+ttl,size});bytes+=size;}
  return value;
 })();
 inflight.set(key,promise);try{return structuredClone(await promise);}finally{inflight.delete(key);}
}
async function parallelMap(values,limit,work){
 const result=new Array(values.length);let next=0;
 await Promise.all(Array.from({length:Math.min(limit,values.length)},async()=>{for(;;){const index=next++;if(index>=values.length)return;result[index]=await work(values[index],index);}}));return result;
}
module.exports={ReadBudget,responseText,cacheKey,cachedRead,parallelMap};
