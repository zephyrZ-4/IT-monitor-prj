export const profiles = {
 slow: { preview:1, writes:1, total:2, delay:50 },
 medium: { preview:3, writes:1, total:5, delay:50 },
 fast: { preview:5, writes:2, total:8, delay:20 }
} as const;
export type Speed = keyof typeof profiles;
export function isSpeed(value:unknown):value is Speed {
 return value==='slow'||value==='medium'||value==='fast';
}
type Lane = {write:boolean; active:number; remaining:number; start:(delay:number)=>void};

export class OpinionScheduler {
 speed:Speed='medium';
 private penalty=0;
 private slow=0;
 private healthy=0;
 private pauseUntil=0;
 private lanes:Lane[]=[];
 private active=0;
 private writing=0;
 private timer?:ReturnType<typeof setTimeout>;

 get effective():Speed {
  const order:Speed[]=['slow','medium','fast'];
  return order[Math.max(0,order.indexOf(this.speed)-this.penalty)];
 }
 configure(speed:Speed){this.speed=speed;this.pump();}
 observe(ms:number,error?:unknown){
  const overload=/HTTP (429|503|502|504)|超时|连接中断/.test(String(error));
  if(overload||ms>=5000){
   this.penalty=2;
   if(overload)this.pauseUntil=Date.now()+5000;
   this.healthy=this.slow=0;
  }else if(ms>=2000){
   this.healthy=0;
   if(++this.slow>=3){this.penalty=Math.min(2,this.penalty+1);this.slow=0;}
  }else{
   this.slow=0;
   if(error||Date.now()<this.pauseUntil)this.healthy=0;
   else if(this.penalty&&++this.healthy>=12){this.penalty--;this.healthy=0;}
  }
 }
 async measure<T>(fn:()=>Promise<T>){
  const start=Date.now();
  try{const result=await fn();this.observe(Date.now()-start);return result;}
  catch(error){this.observe(Date.now()-start,error);throw error;}
 }
 // Round robin between jobs. Hold a write slot through verification.
 private pump(){
  if(!this.lanes.length)return;
  const wait=this.pauseUntil-Date.now();
  if(wait>0){
   this.timer??=setTimeout(()=>{this.timer=undefined;this.pump();},wait);
   return;
  }
  const p=profiles[this.effective];
  while(this.active<p.total){
   const i=this.lanes.findIndex(l=>l.remaining>0&&(l.write?this.writing<p.writes:l.active<p.preview));
   if(i<0)return;
   const [lane]=this.lanes.splice(i,1);
   this.lanes.push(lane);
   this.active++;if(lane.write)this.writing++;
   lane.active++;lane.remaining--;
   lane.start(p.delay);
  }
 }
 run<T>(items:T[],write:boolean,work:(item:T)=>Promise<void|false>):Promise<void>{
  if(!items.length)return Promise.resolve();
  return new Promise((resolve,reject)=>{
   let next=0,failed=false,cause:unknown;
   const lane:Lane={write,active:0,remaining:items.length,start:async delay=>{
    const item=items[next++];
    try{
     if(await work(item)===false)lane.remaining=0;
    }catch(e){failed=true;cause=e;lane.remaining=0;}
    if(lane.remaining||this.lanes.length>1)await new Promise(r=>setTimeout(r,delay));
    this.active--;if(write)this.writing--;
    lane.active--;
    if(!lane.remaining&&!lane.active){
     this.lanes.splice(this.lanes.indexOf(lane),1);
     if(failed)reject(cause);else resolve();
    }
    this.pump();
   }};
   this.lanes.push(lane);
   this.pump();
  });
 }
}
// One Web process in the Compose deployment, shared across Next route bundles.
const shared=globalThis as typeof globalThis & {opinionScheduler?:OpinionScheduler};
export const scheduler=shared.opinionScheduler??=new OpinionScheduler();
