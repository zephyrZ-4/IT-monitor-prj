import {randomUUID} from 'node:crypto';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pool,ensureSchema} from './db';
import {type WorkItem} from './checklist/polarion.js';
import {hash} from './checklist/mapping.js';
import {parseExpertWorkbook,mapExpertInputs,type ExpertInput,type ExpertPlan,type ExpertWorkItem} from './expert-assignment';
import {requireUUID,opinionRules} from './opinions';

import {polarionClient,requireConnectionVersion} from './connection-settings';

const active=['解析中','预览中','导入中'];
type Job={connection_version:number;id:string;owner_hash:string;project:string;document:string;target_type:string;employee_id:string;reason:string;state:string};
type Role={id:string;name:string};
const message=(e:unknown)=>e instanceof Error?e.message:'处理失败';
export const expertClient=polarionClient;
export function expertActor(employee:unknown,reason:unknown){
 if(typeof employee!=='string'||!employee.trim()||employee.trim().length>60)throw Error('请填写 1–60 个字符的操作工号');
 if(typeof reason!=='string'||!reason.trim()||reason.trim().length>2000)throw Error('请填写 1–2000 个字符的增加原因');
 return {employeeId:employee.trim(),reason:reason.trim()};
}
export async function expertScope(project:string,document:string){
 const scope=await (await expertClient()).documentItems(project,document);
 const types=new Map<string,number>();for(const wi of scope.items){const type=String(wi.attributes.type||'');if(type)types.set(type,(types.get(type)||0)+1);}
 return {...scope,total:scope.items.length,types:[...types].map(([id,count])=>({id,count,supported:id!=='heading'}))};
}
function requireScope(scope:Awaited<ReturnType<typeof expertScope>>,type:string){
 if(!scope.total)throw Error('文档不包含工作项，不能映射');
 if(type==='heading'||!scope.types.some(t=>t.id===type))throw Error('文档中没有所选类型的可分配工作项');
}
async function configuration(project:string,type:string){
 const rule=(await opinionRules()).find(r=>r.project===project&&r.type===type);
 const field=rule?.assessorField||'countMember';
 if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(field))throw Error('评审专家字段配置无效');
 const {body}=await (await expertClient()).request(`/projects/${encodeURIComponent(project)}/enumerations/~/ExpertRole/~`);
 const roles=(body.data.attributes.options as Role[]).filter(r=>r.id&&r.name);
 if(!roles.length)throw Error('此项目未配置 ExpertRole 评审角色');
 return {field,roles,signature:hash({field,roles})};
}
async function existing(project:string,id:string,field:string){
 const p=await expertClient();
 const result=await p.request(p.path(project,id)+'?'+new URLSearchParams({'fields[workitems]':`id,title,type,status,module,updated,${p.field},${field},checklistAssessorRoles`}));
 const data=result.body.data as WorkItem;
 const raw=data.attributes.checklistAssessorRoles;
 const roleMap=raw==null||raw===''?{}:typeof raw==='string'?JSON.parse(raw):raw;
 if(!roleMap||Array.isArray(roleMap)||typeof roleMap!=='object'||Object.values(roleMap).some(v=>typeof v!=='string'))throw Error('已有专家角色数据格式错误，不能覆盖');
 const value=data.relationships?.[field]?.data??data.attributes[field]??[];
 const members=(Array.isArray(value)?value:[value]).map(v=>typeof v==='string'?v:String(v.id||''));
 if(members.some(v=>!v))throw Error('已有评审专家账号格式无效');
 const experts=[...new Set(members)].map(userId=>({userId,role:roleMap[userId]||''}));
 if(experts.some(e=>!e.role))throw Error('已有专家缺少角色，请先在 Polarion 中补充配置');
 const wi:ExpertWorkItem={id:String(data.attributes.id||id),itemId:String(data.attributes[p.field]??'').trim(),title:String(data.attributes.title||''),type:String(data.attributes.type||''),status:String(data.attributes.status||''),experts,revision:0};
 return {...result,data,wi,roleMap:roleMap as Record<string,string>,snapshot:hash(data)};
}
async function validUsers(ids:string[]){
 const users=new Set<string>();const p=await expertClient();
 for(const id of [...new Set(ids)])try{await p.request('/users/'+encodeURIComponent(id));users.add(id);}catch(e){if(!/HTTP 404/.test(message(e)))throw e;}
 return users;
}
function resolveRoles(items:ExpertInput[],roles:Role[]){
 return items.map(item=>{const errors=[...item.errors];const assignments=item.assignments.map(a=>{
  const found=roles.filter(r=>r.id===a.role||r.name===a.role);
  if(found.length!==1)errors.push(`检查角色“${a.role}”匹配 ${found.length} 个 Polarion 角色`);
  return {...a,role:found.length===1?found[0].id:a.role};
 });return {...item,errors,assignments};});
}
async function owned(owner:string,id:string){
 requireUUID(id);const result=await pool().query('SELECT * FROM expert_jobs WHERE id=$1 AND owner_hash=$2',[id,owner]);
 if(!result.rowCount)throw Error('任务不存在或无权访问');return result.rows[0] as Job;
}
async function event(job:string,name:string,detail:unknown={}){await pool().query('INSERT INTO expert_events(job,event,detail) VALUES($1,$2,$3)',[job,name,JSON.stringify(detail)]);}
async function savePlan(job:string,plan:ExpertPlan,baseline:string|null=null,context:string|null=null){
 await pool().query(`INSERT INTO expert_items(job,item,plan,selected,state,baseline,context_hash) VALUES($1,$2,$3,$4,$5,$6,$7)
  ON CONFLICT(job,item) DO UPDATE SET plan=$3,selected=$4,state=$5,baseline=$6,context_hash=$7,updated_at=now()`,[job,plan.itemId,JSON.stringify(plan),plan.selected,plan.state,baseline,context]);
}
async function finish(job:Job,work:()=>Promise<void>,state:string){
 try{await work();await pool().query('UPDATE expert_jobs SET state=$1,updated_at=now() WHERE id=$2',[state,job.id]);}
 catch(e){await pool().query("UPDATE expert_jobs SET state='失败',error=$1,updated_at=now() WHERE id=$2",[message(e),job.id]);await event(job.id,'任务失败',{error:message(e)});}
}
export async function createExpertJob(owner:string,input:{project:string;document:string;type:string;employeeId:unknown;reason:unknown;clientIp:string;filename:string;bytes:Buffer;requestId:string}){
 await ensureSchema();const actor=expertActor(input.employeeId,input.reason);requireUUID(input.requestId);
 if(!input.filename.toLowerCase().endsWith('.xlsx')||!input.bytes.length||input.bytes.length>10*1024*1024)throw Error('请选择不超过 10MB 的双 Sheet XLSX 文件');
 const connection=await expertClient();const scope=await expertScope(input.project,input.document);requireScope(scope,input.type);
 const digest=hash({project:input.project,document:input.document,type:input.type,...actor,bytes:input.bytes.toString('base64')});
 const db=await pool().connect();let job:Job;
 try{
  await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(8042413)');await requireConnectionVersion(connection.connectionVersion);
  const previous=await db.query('SELECT id,digest FROM expert_jobs WHERE owner_hash=$1 AND request_id=$2',[owner,input.requestId]);
  if(previous.rowCount){if(previous.rows[0].digest!==digest)throw Error('相同请求不能更换文件、范围、工号或原因');await db.query('COMMIT');return {id:previous.rows[0].id};}
  if((await db.query('SELECT 1 FROM expert_jobs WHERE state=ANY($1)',[active])).rowCount)throw Error('已有专家任务运行，请稍后重试');
  const result=await db.query(`INSERT INTO expert_jobs(id,owner_hash,request_id,employee_id,reason,client_ip,project,document,document_title,target_type,filename,digest,state,connection_version)
   VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'解析中',$13) RETURNING *`,[randomUUID(),owner,input.requestId,actor.employeeId,actor.reason,input.clientIp,input.project,input.document,scope.title,input.type,input.filename.slice(0,250),digest,connection.connectionVersion]);job=result.rows[0];
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 void finish(job,()=>parseJob(job,input.bytes),'待导入');return {id:job.id};
}
async function parseJob(job:Job,bytes:Buffer){
 await requireConnectionVersion(job.connection_version);
 const directory=await mkdtemp(join(tmpdir(),'expert-assignment-'));
 try{
  const file=join(directory,'input.xlsx');await writeFile(file,bytes);const parsed=await parseExpertWorkbook(file);
  if(parsed.items.length>5000)throw Error('单次最多处理 5000 个工作项，请拆分文件');
  const scope=await expertScope(job.project,job.document);requireScope(scope,job.target_type);
  const config=await configuration(job.project,job.target_type),inputs=resolveRoles(parsed.items,config.roles);
  const users=await validUsers(inputs.flatMap(i=>i.assignments.map(a=>a.userId)));
  const itemField=(await expertClient()).field;const indexed=new Map<string,WorkItem[]>();for(const wi of scope.items){const id=String(wi.attributes[itemField]??'').trim();if(id)indexed.set(id,[...(indexed.get(id)||[]),wi]);}
  for(const input of inputs){
   const found=indexed.get(input.itemId)||[];let workitems:ExpertWorkItem[]=[];
   if(found.length>1)input.errors.push(`所选文档内 itemId 匹配 ${found.length} 个工作项`);
   if(found.length===1){
    try{workitems=[(await existing(job.project,String(found[0].attributes.id||found[0].id.split('/').pop()),config.field)).wi];}
    catch(e){input.errors.push(message(e));}
   }
   const plan=mapExpertInputs([input],workitems,job.target_type,users,new Set(config.roles.map(r=>r.id)))[0];
   plan.roleNames=Object.fromEntries(config.roles.map(r=>[r.id,r.name]));
   if(plan.state==='待预览')plan.state='待导入';
   await savePlan(job.id,plan);
  }
  await pool().query('UPDATE expert_jobs SET input_rows=$1,alias_count=$2 WHERE id=$3',[parsed.inputRows,parsed.aliasCount,job.id]);
  await event(job.id,'解析并匹配完成',{inputRows:parsed.inputRows,items:inputs.length});
 }finally{await rm(directory,{recursive:true,force:true});}
}
export async function expertTask(owner:string,id:string,page=0){
 const job=await owned(owner,id);const offset=Math.max(0,Math.min(100000,Math.floor(page)||0));
 const [counts,items]=await Promise.all([
  pool().query<{total:number;selected:number;unpreviewed:number;blocked:number}>('SELECT count(*)::int total,count(*) FILTER(WHERE selected)::int selected,count(*) FILTER(WHERE selected AND state<>\'已预览\')::int unpreviewed,count(*) FILTER(WHERE state=\'已拦截\')::int blocked FROM expert_items WHERE job=$1',[id]),
  pool().query<{plan:ExpertPlan;selected:boolean;state:string}>('SELECT plan,selected,state FROM expert_items WHERE job=$1 ORDER BY item LIMIT 50 OFFSET $2',[id,offset*50])
 ]);
 const {owner_hash,...publicJob}=job;
 return {job:publicJob,...counts.rows[0],page:offset,plans:items.rows.map(r=>({...r.plan,selected:r.selected,state:r.state}))};
}
export async function selectExperts(owner:string,id:string,input:{all?:boolean;itemId?:string;selected?:boolean}){
 const db=await pool().connect();try{
  await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(8042413)');const job=await owned(owner,id);
  if(active.includes(job.state))throw Error('任务运行中不能修改选择');if(typeof input.selected!=='boolean')throw Error('请选择工作项');
  await db.query(`UPDATE expert_items SET selected=$1 WHERE job=$2 AND ($3::boolean OR item=$4) AND (NOT $1 OR state NOT IN ('已拦截','导入成功','无变化','写入中','需核验'))`,[input.selected,id,input.all===true,input.itemId||'']);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
export async function startExpertJob(owner:string,id:string,mode:'preview'|'import'){
 const db=await pool().connect();let job:Job;
 try{
  await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(8042413)');job=await owned(owner,id);await requireConnectionVersion(job.connection_version);expertActor(job.employee_id,job.reason);
  if((await db.query('SELECT 1 FROM expert_jobs WHERE state=ANY($1)',[active])).rowCount)throw Error('已有专家任务运行，请稍后重试');
  const selected=await db.query('SELECT state FROM expert_items WHERE job=$1 AND selected',[id]);if(!selected.rowCount)throw Error('请选择可处理的工作项');
  await db.query('UPDATE expert_jobs SET state=$1,error=NULL,updated_at=now() WHERE id=$2',[mode==='preview'?'预览中':'导入中',id]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 await event(job.id,mode==='import'?'开始增加专家':'开始预览');
 void finish(job,async()=>{
  if(mode==='import')await processItems(job,'check');
  await processItems(job,mode);
 },mode==='preview'?'待导入':'导入结束（请查看明细）');
}
async function processItems(job:Job,mode:'preview'|'check'|'import'){
 await requireConnectionVersion(job.connection_version);
 const scope=await expertScope(job.project,job.document);requireScope(scope,job.target_type);
 const members=new Set(scope.items.map(i=>i.id)),config=await configuration(job.project,job.target_type),p=await expertClient();
 const rows=(await pool().query('SELECT * FROM expert_items WHERE job=$1 AND selected ORDER BY item',[job.id])).rows;
 const users=await validUsers(rows.flatMap(r=>(r.plan as ExpertPlan).assignments.map(a=>a.userId)));
 for(const row of rows){
  if(mode==='check'&&row.state==='已预览'&&row.baseline&&row.context_hash)continue;
  const old=row.plan as ExpertPlan;let attempted=false;
  try{
   if(!old.id)throw Error('工作项未匹配');
   const current=await existing(job.project,old.id,config.field);
   if(!members.has(current.data.id)||current.data.relationships?.module?.data?.id!==job.project+'/'+job.document)throw Error('工作项不再属于所选文档');
   if(current.wi.itemId!==old.itemId)throw Error('itemId 已改变，请重新创建任务');
   const plan=mapExpertInputs([{...old,errors:[]}],[current.wi],job.target_type,users,new Set(config.roles.map(r=>r.id)))[0];
   plan.roleNames=Object.fromEntries(config.roles.map(r=>[r.id,r.name]));
   for(const a of plan.assignments)if(current.roleMap[a.userId]&&current.roleMap[a.userId]!==a.role)plan.errors.push(`工号 ${a.userId} 与原有角色记录冲突`);
   if(plan.errors.length)throw Error(plan.errors.join('；'));
   if(mode!=='import'){
    plan.state=mode==='preview'?'已预览':'已校验';await savePlan(job.id,plan,current.snapshot,config.signature);continue;
   }
   if(row.baseline!==current.snapshot||row.context_hash!==config.signature)throw Error('工作项或角色配置在校验后改变，请重新选择并重试');
   if(!plan.additions){plan.state='无变化';plan.selected=false;await savePlan(job.id,plan);await event(job.id,'无变化',{item:plan.itemId,id:plan.id});continue;}
   const roleMap={...current.roleMap};for(const a of plan.after)roleMap[a.userId]=a.role;
   const after={experts:plan.after,roles:roleMap};
   await pool().query("UPDATE expert_items SET state='写入中',before_data=$1,after_data=$2 WHERE job=$3 AND item=$4",[JSON.stringify(current.data),JSON.stringify(after),job.id,plan.itemId]);
   attempted=true;
   await p.request(p.path(job.project,plan.id),{method:'PATCH',headers:current.etag?{'If-Match':current.etag}:{},body:JSON.stringify({data:{type:'workitems',id:job.project+'/'+plan.id,attributes:{checklistAssessorRoles:JSON.stringify(roleMap)},relationships:{[config.field]:{data:plan.after.map(a=>({type:'users',id:a.userId}))}}}})});
   const actual=await existing(job.project,plan.id!,config.field);
   if(hash([...actual.wi.experts].sort((a,b)=>a.userId.localeCompare(b.userId)))!==hash([...plan.after].sort((a,b)=>a.userId.localeCompare(b.userId))))throw Error('写后核验不一致，请人工核验');
   plan.state='导入成功';plan.selected=false;await savePlan(job.id,plan);
   await event(job.id,'增加专家成功',{item:plan.itemId,id:plan.id,added:plan.additions});
  }catch(e){
   const plan={...old,state:mode==='preview'?'预览失败':mode==='check'?'校验失败':attempted?'需核验':'导入失败',errors:[message(e)],selected:false};
   await savePlan(job.id,plan);await event(job.id,'处理异常',{item:old.itemId,error:message(e),mayHaveWritten:attempted});
  }
 }
}
