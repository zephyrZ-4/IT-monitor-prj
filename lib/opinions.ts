import {scheduler,isSpeed} from './opinion-speed';
import {verifyPending,writeOpinion} from './opinion-write';
import { randomUUID } from "node:crypto";
import { mkdtemp,writeFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ensureSchema,pool } from "./db";
import { requireActiveKey,tokenHash } from "./opinion-keys";
import { hash,normalize,mapChanges,validateRules,type OpinionRule,type InputRow } from "./checklist/mapping.js";
import { readFirstSheet } from "./checklist/excel-reader.js";
import { type WorkItem } from "./checklist/polarion.js";

import {polarionClient,requireConnectionVersion} from "./connection-settings";
import {globalChecklistTemplate,globalChecklistTypes} from './checklist-templates';
import {ruleForType,commonOpinionRule,requireTaskTemplate,workItemChecklistType} from './opinion-policy';

type Job={row_count:number;pending_backup:string|null;connection_version:number;id:string;key_id:string;project:string;document:string;document_title:string;checklist_type:string|null;checklist_title:string|null;state:string;charged:boolean;cancelled:boolean};
const active=["解析中","匹配中","预览中","导入中"];
// The short admission check runs under the existing settings advisory lock.
async function admit(db:import('pg').PoolClient){
 const count=await db.query('SELECT count(*)::int n FROM opinion_jobs WHERE state=ANY($1)',[active]);
 if(count.rows[0].n>=3)throw Error('已有 3 个任务正在运行，请稍后重试');
}
async function checkTarget(db:import('pg').PoolClient,version:number){
 const target=await db.query('SELECT target_version FROM polarion_connection_settings WHERE id=1');
 if(target.rows[0]?.target_version!==version)throw Error('Polarion 地址或标识字段已改变，请重新创建任务');
}
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function requireUUID(id:string){if(!uuid.test(id))throw Error("任务标识无效");}
const client=polarionClient;
let speedGeneration=0;
export async function readOpinionSpeed(){
 await ensureSchema();
 const generation=speedGeneration;
 const {rows}=await pool().query('SELECT speed FROM opinion_settings WHERE id=1');
 if(generation===speedGeneration)scheduler.configure(rows[0].speed);
 return {speed:scheduler.speed,effective:scheduler.effective};
}
export async function saveOpinionSpeed(speed:unknown){
 if(!isSpeed(speed))throw Error('无效的刷取速度');
 await ensureSchema();
 await pool().query('UPDATE opinion_settings SET speed=$1 WHERE id=1',[speed]);
 speedGeneration++;
 scheduler.configure(speed);
 return {speed,effective:scheduler.effective};
}
async function limitedDocumentClient(){
 await readOpinionSpeed();
 const api=await client();
 // Keep internal HTTP retries on the original client, inside the same slot.
 const limited:typeof api=Object.create(api);
 limited.request=async (...args)=>{
  let result!:Awaited<ReturnType<typeof api.request>>;
  await scheduler.run([args],false,async params=>{
   result=await scheduler.measure(()=>api.request(...params));
  });
  return result;
 };
 return limited;
}
async function timedClient(){
 await readOpinionSpeed();
 const api=await client();
 const get=api.get.bind(api),patch=api.patch.bind(api);
 api.get=(...args)=>scheduler.measure(()=>get(...args));
 api.patch=(...args)=>scheduler.measure(()=>patch(...args));
 return api;
}
export async function opinionRules(){await ensureSchema();return (await pool().query("SELECT value FROM opinion_settings WHERE id=1")).rows[0].value as OpinionRule[];}
export async function opinionProjects(){return (await client()).projects();}
export async function opinionDocuments(project:string,options?:{search?:string;offset?:number;refresh?:boolean}){return (await client()).documents(project,options);}
export async function opinionDocumentScope(project:string,document:string){
 if(!document)throw Error('请先选择文档；旧任务请按文档重新上传');
 const rules=await opinionRules(),allowed=new Set<string>();
 const data=await (await limitedDocumentClient()).documentSummary(project,document),extra:Record<string,number>={};let eligible=0;
 for(const type of data.types){if(ruleForType(type.id,rules)){allowed.add(type.id);eligible+=type.count;}else extra[type.id||'未定义']=type.count;}
 return {...data,eligible,allowed:[...allowed],extra};
}
function requireMappable(scope:{total:number;eligible:number}){if(!scope.total)throw Error('文档不包含工作项，不能映射');if(!scope.eligible)throw Error('文档没有允许类型的工作项，不能映射');}
export async function saveOpinionRules(value:unknown){
 const rules=validateRules(validateRules(value).map(commonOpinionRule));await ensureSchema();const db=await pool().connect();
 try{await db.query("BEGIN");await db.query("SELECT pg_advisory_xact_lock(8042412)");
 if((await db.query("SELECT 1 FROM opinion_jobs WHERE state=ANY($1) LIMIT 1",[active])).rowCount)throw Error("任务运行中，请等待完成后修改配置");
 await db.query("UPDATE opinion_settings SET value=$1 WHERE id=1",[JSON.stringify(rules)]);await db.query("COMMIT");
 }catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
 return rules;
}
export async function ownedJob(keyId:string,id:string,db:import("pg").PoolClient|ReturnType<typeof pool>=pool()){requireUUID(id);const r=await db.query("SELECT * FROM opinion_jobs WHERE id=$1 AND key_id=$2 AND deleted_at IS NULL",[id,keyId]);if(!r.rowCount)throw Error("任务不存在或无权访问");return r.rows[0] as Job;}
async function audit(job:Job,event:string,detail:unknown={}){await pool().query("INSERT INTO opinion_audit(key_id,job,event,detail) VALUES($1,$2,$3,$4)",[job.key_id,job.id,event,JSON.stringify(detail)]);}
const message=(e:unknown)=>e instanceof Error?e.message:"处理失败";
type RetryScope={retry?:boolean;item?:string};
async function verifyAll(job:Job){
 const polarion=await timedClient();
 const pending=await pool().query("SELECT item,pending_id FROM opinion_items WHERE job=$1 AND pending_id IS NOT NULL ORDER BY item",[job.id]);
 await scheduler.run(pending.rows,true,async row=>{
  try{await verifyPending(job,polarion,row.pending_id);}
  catch(e){await recordFailure(job,row.item,'import',e);}
 });
}
async function recordFailure(job:Job,item:string,stage:'preview'|'import',e:unknown){
 const error=message(e);
 await pool().query(`UPDATE opinion_items SET retry=true,preview=NULL,error=$1,
  state=CASE WHEN pending_id IS NOT NULL THEN '待核验' ELSE $2 END
  WHERE job=$3 AND item=$4 AND state NOT IN ('成功','无变化')`,
  [error,stage==='preview'?'预览失败':'导入失败',job.id,item]);
 await audit(job,'处理异常',{item,stage,error});
}
async function finish(job:Job,work:()=>Promise<void>,done="待操作"){
 try{
  await work();
  const counts=await pool().query("SELECT state,count(*)::int n FROM opinion_items WHERE job=$1 AND error IS NOT NULL GROUP BY state ORDER BY state",[job.id]);
  const summary=counts.rows.map(r=>r.state+' '+r.n+' 项').join('，');
  await pool().query("UPDATE opinion_jobs SET state=CASE WHEN cancelled THEN '已暂停' ELSE $1 END,error=$3 WHERE id=$2",[done,job.id,summary||null]);
 }
 catch(e){await pool().query("UPDATE opinion_jobs SET state='失败',error=$1 WHERE id=$2",[message(e),job.id]);await audit(job,"任务失败",{error:message(e)});}
}
async function rowsFor(job:string,items:string[]){
 const rows=await pool().query("SELECT item,value FROM opinion_rows WHERE job=$1 AND item=ANY($2::text[]) ORDER BY id",[job,items]);
 const groups=new Map<string,InputRow[]>();
 for(const row of rows.rows){
  if(!groups.has(row.item))groups.set(row.item,[]);
  groups.get(row.item)!.push(row.value);
 }
 return groups;
}
export async function createOpinionJob(keyId:string,project:string,filename:string,bytes:Buffer,requestId:string,document:string,clientIp='unknown',selectedTemplate:string|null=''){
 await ensureSchema();requireUUID(requestId);if(!project||project.length>120)throw Error("请输入项目 ID");
 if(!filename.toLowerCase().endsWith(".xlsx")||bytes.length>50*1024*1024||!bytes.length)throw Error("请选择不超过 50MB 的 XLSX 文件");
 if(selectedTemplate==='')throw Error('请先选择检查单模板');
 const connection=await client(),template=selectedTemplate===null?{id:null,title:'自动识别'}:(await globalChecklistTypes()).find(t=>t.id===selectedTemplate);
 if(!template)throw Error('选择的全局检查单模板不存在，请刷新后重试');
 if(selectedTemplate)await globalChecklistTemplate(selectedTemplate,true);
 const scope=await opinionDocumentScope(project,document);requireMappable(scope);
 const digest=tokenHash(project+"\0"+document+"\0"+(selectedTemplate??'\0auto')+"\0"+bytes.toString("base64"));
 const db=await pool().connect();let job:Job;
 try{await db.query("BEGIN");await db.query("SELECT pg_advisory_xact_lock(8042412)");await requireActiveKey(keyId,db);await checkTarget(db,connection.connectionVersion);
  const existing=await db.query("SELECT id,content_hash,deleted_at FROM opinion_jobs WHERE key_id=$1 AND request_id=$2",[keyId,requestId]);
  if(existing.rowCount){if(existing.rows[0].deleted_at)throw Error('任务已删除，请重新创建任务');if(existing.rows[0].content_hash!==digest)throw Error("同一上传请求不能更换文件、项目、文档或检查单模板");await db.query("COMMIT");return {id:existing.rows[0].id};}
  const key=await db.query("SELECT total_uses-used_uses remaining FROM opinion_keys WHERE id=$1",[keyId]);if(key.rows[0].remaining<=0)throw Error("密钥剩余次数为 0，不能创建新任务");
  await admit(db);
  const r=await db.query("INSERT INTO opinion_jobs(id,key_id,request_id,project,filename,content_hash,state,document,document_title,client_ip,connection_version,checklist_type,checklist_title) VALUES($1,$2,$3,$4,$5,$6,'解析中',$7,$8,$9,$10,$11,$12) RETURNING *",[randomUUID(),keyId,requestId,project,filename.slice(0,250),digest,document,scope.title,clientIp.slice(0,64),connection.connectionVersion,template.id,template.title]);job=r.rows[0];await db.query("COMMIT");
 }catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
 void finish(job,()=>parseAndMatch(job,bytes));return {id:job.id};
}
async function parseAndMatch(job:Job,bytes:Buffer){
 const dir=await mkdtemp(join(tmpdir(),"it-opinions-"));const filename=join(dir,"input.xlsx");
 let count=0,headers:string[]|undefined,batch:(InputRow&{inputError?:string})[]=[];
 async function flush(){if(!batch.length)return;const db=await pool().connect();try{await db.query("BEGIN");
 await db.query("INSERT INTO opinion_rows(job,item,value) SELECT $1::uuid,v->>'item',v FROM jsonb_array_elements($2::jsonb) v",[job.id,JSON.stringify(batch)]);
 await db.query("INSERT INTO opinion_items(job,item) SELECT DISTINCT $1::uuid,v->>'item' FROM jsonb_array_elements($2::jsonb) v ON CONFLICT DO NOTHING",[job.id,JSON.stringify(batch)]);
 await db.query("COMMIT");batch=[];}catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}}
 try{
  await writeFile(filename,bytes);
  for await(const row of readFirstSheet(filename)){
   const vals=row.values.slice(1).map(v=>v&&typeof v==="object"?((v as {text?:string;result?:unknown}).text??(v as {result?:unknown}).result??""):v);
   if(!headers){headers=vals.map(v=>String(v??"").trim());for(const h of ["需求标识","编号","评审结果","评审专家","检查说明"])if(headers.filter(x=>x===h).length!==1)throw Error("表头缺失或重复："+h);continue;}
   if(!vals.some(v=>String(v??"").trim()))continue;
   if(++count>500000)throw Error("单文件最多支持 50 万条意见");
   const cells=Object.fromEntries(headers.map((h,i)=>[h,vals[i]]));
   try{batch.push({...normalize(cells),excelRow:row.number});}
   catch(e){
    const item=String(cells['需求标识']??'').trim()||`[缺少需求标识：Excel 第 ${row.number} 行]`;
    batch.push({item,number:'',user:'',result:'',comment:'',excelRow:row.number,inputError:`第 ${row.number} 行：${message(e)}，请修正后重新上传`});
   }
   if(batch.length>=500)await flush();
  }
  await flush();if(!count)throw Error("第一张工作表没有数据");
  await pool().query("UPDATE opinion_jobs SET row_count=$1,state='匹配中' WHERE id=$2",[count,job.id]);
 }catch(e){await pool().query("DELETE FROM opinion_rows WHERE job=$1",[job.id]);await pool().query("DELETE FROM opinion_items WHERE job=$1",[job.id]);throw e;}
 finally{await rm(dir,{recursive:true,force:true});}
 await matchItems(job);
}
async function matchItems(job:Job,scopeFilter:RetryScope={}){
 await requireConnectionVersion(job.connection_version);
 const items=(await pool().query(`SELECT item FROM opinion_items WHERE job=$1 AND pending_id IS NULL
  AND state NOT IN ('成功','无变化') AND (NOT $2 OR retry) AND ($3::text IS NULL OR item=$3) ORDER BY item`,
  [job.id,!!scopeFilter.retry,scopeFilter.item??null])).rows;
 if(!items.length)return;
 const invalid=new Map((await pool().query(`SELECT item,string_agg(value->>'inputError','；' ORDER BY id) reason
  FROM opinion_rows WHERE job=$1 AND value ? 'inputError' GROUP BY item`,[job.id])).rows.map(row=>[row.item,row.reason]));
 const polarion=await limitedDocumentClient(),scope=await opinionDocumentScope(job.project,job.document);requireMappable(scope);
 const matched=await polarion.documentItems(job.project,job.document,items.map(i=>i.item));
 const byItem=new Map<string,WorkItem[]>();for(const data of matched.items){const value=String(data.attributes[polarion.field]??'').trim();if(value)byItem.set(value,[...(byItem.get(value)||[]),data]);}
 const catalogue=await globalChecklistTypes(true);
 const names=new Map(catalogue.map(t=>[t.id,t.title]));
 const templates=new Map<string,Promise<Record<string,string>[]>>();
 for(const item of items){
 let type:string|null=null,title:string|null=null;
 try{
  if(invalid.has(item.item))throw Error(invalid.get(item.item));
  await requireActiveKey(job.key_id);const found=byItem.get(item.item)||[];if(found.length!==1)throw Error(`所选文档内 itemId 精确匹配 ${found.length} 个工作项，不会匹配文档外的工作项`);
  const d=found[0];if(!scope.allowed.includes(d.attributes.type))throw Error(`工作项类型 ${d.attributes.type} 不在允许范围，已拦截并忽略`);
  type=workItemChecklistType(d.attributes.checklistType);
  title=names.get(type)??null;
  if(job.checklist_type)requireTaskTemplate(type,job.checklist_type);
  if(!title)throw Error('全局检查单类型不存在：'+type);
  if(!templates.has(type))templates.set(type,globalChecklistTemplate(type,true,catalogue));
  try{await templates.get(type);}catch(e){throw Error(`读取检查单 ${title}（${type}）失败：${message(e)}`);}
  await pool().query("UPDATE opinion_items SET selected=CASE WHEN id IS NULL THEN true ELSE selected END,matched_type=$6,matched_title=$7,id=$1,title=$2,status=$3,state='已匹配',error=NULL,preview=NULL,baseline=NULL WHERE job=$4 AND item=$5",[d.attributes.id||d.id.split('/').pop(),d.attributes.title||'',d.attributes.status??null,job.id,item.item,type,title]);
 }catch(e){await pool().query("UPDATE opinion_items SET retry=true,title='',status=NULL,matched_type=$4,matched_title=$5,id=NULL,state='匹配失败',error=$1,preview=NULL,baseline=NULL,selected=false WHERE job=$2 AND item=$3",[message(e),job.id,item.item,type,title]);}}
}
function ruleFor(data:WorkItem,rules:OpinionRule[]){const r=ruleForType(data.attributes.type,rules);if(!r)throw Error(`工作项类型 ${data.attributes.type} 尚未配置写入规则`);if(!r.statuses.includes(data.attributes.status))throw Error(`当前状态 ${data.attributes.status} 不允许；允许状态：${r.statuses.join(", ")}`);return r;}
async function contextFor(data:WorkItem,rule:OpinionRule,job:Job,templates:Map<string,Promise<Record<string,string>[]>>){
 const field=rule.assessorField||"countMember",raw=data.relationships?.[field]?.data??data.attributes[field];
 const list=raw==null?[]:Array.isArray(raw)?raw:[raw];const assessors=[...new Set<string>(list.map((v:any)=>typeof v==='string'?v:v.id).filter(Boolean))];
 const type=job.checklist_type?requireTaskTemplate(data.attributes.checklistType,job.checklist_type):workItemChecklistType(data.attributes.checklistType);
 if(!templates.has(type))templates.set(type,globalChecklistTemplate(type,true));
 return {assessors,template:await templates.get(type)!,enforceTemplate:true};
}
const snapshot=(data:WorkItem)=>hash({attributes:data.attributes,relationships:data.relationships});
async function eachItem(job:Job,mode:"preview"|"import",filter:RetryScope){
 await requireConnectionVersion(job.connection_version);
 if(job.pending_backup&&mode==='import'&&!filter.retry&&!filter.item){await verifyAll(job);return;}
 const scope=await opinionDocumentScope(job.project,job.document);requireMappable(scope);
 const polarion=await timedClient(),items=(await pool().query(`SELECT * FROM opinion_items WHERE job=$1
  AND pending_id IS NULL AND id IS NOT NULL AND state NOT IN ('成功','无变化')
  AND (CASE WHEN $2 THEN retry ELSE selected END) AND ($3::text IS NULL OR item=$3)
  AND (NOT $4 OR state='已预览') ORDER BY item`,[job.id,!!filter.retry,filter.item??null,mode==='import'])).rows;
 const templates=new Map<string,Promise<Record<string,string>[]>>();
 // Rule edits are blocked during active jobs. Speed edits are independent.
 const rules=await opinionRules(),fields=rules.map(r=>r.assessorField||'countMember');
 for(let offset=0;offset<items.length;offset+=50){
 const batch=items.slice(offset,offset+50);
 const inputs=await rowsFor(job.id,batch.map(i=>i.item));
 let stopped=false;
 await scheduler.run(batch,mode==='import',async item=>{
  if((await pool().query("SELECT cancelled FROM opinion_jobs WHERE id=$1",[job.id])).rows[0].cancelled){stopped=true;return false;}

  try{
   await requireActiveKey(job.key_id);if(!item.id)throw Error(item.error||"工作项未匹配");if(mode==='import'&&item.state!=='已预览')throw Error("请先生成有效预览");

   const current=await polarion.get(job.project,item.id,fields);
   if(current.data.relationships?.module?.data?.id!==job.project+'/'+job.document)throw Error('工作项不再属于所选文档，已拦截');
   await pool().query("UPDATE opinion_items SET status=$1,title=$2 WHERE job=$3 AND item=$4",[current.data.attributes.status??null,current.data.attributes.title||'',job.id,item.item]);
   const rule=ruleFor(current.data,rules);
   if(String(current.data.attributes[polarion.field]??'').trim()!==item.item)throw Error("itemId 已改变，请重新匹配");
   if(item.matched_type&&workItemChecklistType(current.data.attributes.checklistType)!==item.matched_type)throw Error('工作项检查单与匹配时的模板类型不一致，请重新匹配');
   const context=await contextFor(current.data,rule,job,templates),ruleHash=hash({rule,checklistType:job.checklist_type??item.matched_type,template:context.template});
   if(mode==='import'&&(snapshot(current.data)!==item.baseline||ruleHash!==item.rule))throw Error("数据、规则或全局模板在预览后变化，请重新预览");
   const mapped=mapChanges(current.data.attributes.checklistResultData,inputs.get(item.item)??[],rule,context);
   if(mode==='preview')await pool().query("UPDATE opinion_items SET state='已预览',error=NULL,baseline=$1,preview=$2,rule=$3 WHERE job=$4 AND item=$5",[snapshot(current.data),JSON.stringify(mapped.diffs),ruleHash,job.id,item.item]);
   else if(!mapped.diffs.length)await pool().query("UPDATE opinion_items SET retry=false,state='无变化',error=NULL WHERE job=$1 AND item=$2",[job.id,item.item]);
   else{
    await writeOpinion(job,polarion,item,current.data,mapped.value,fields,current.etag);
   }
  }catch(e){await recordFailure(job,item.item,mode,e);}

 });
 if(stopped)break;
 }
}
export async function startOpinionJob(keyId:string,id:string,mode:"preview"|"import"|"match",filter:RetryScope={}){
 if(!filter||typeof filter!=='object'||(filter.item!==undefined&&(typeof filter.item!=='string'||!filter.item||filter.retry!==true))||
    (filter.retry!==undefined&&typeof filter.retry!=='boolean'))throw Error('无效的重试范围');
 requireUUID(id);
 const db=await pool().connect();let job:Job;
 try{await db.query("BEGIN");await db.query("SELECT pg_advisory_xact_lock(8042412)");await requireActiveKey(keyId,db);job=await ownedJob(keyId,id,db);
  await checkTarget(db,job.connection_version);
  if(active.includes(job.state))throw Error("当前任务正在运行");
  if(mode==='import'&&!job.charged&&!job.pending_backup){
   const key=await db.query('SELECT total_uses-used_uses remaining FROM opinion_keys WHERE id=$1',[keyId]);
   if(key.rows[0].remaining<=0)throw Error('密钥剩余次数为 0，不能导入新任务');
  }
  if(filter.retry){
   const targets=await db.query(`SELECT 1 FROM opinion_items WHERE job=$1 AND retry AND pending_id IS NULL
    AND state NOT IN ('成功','无变化') AND ($2::text IS NULL OR item=$2)
    AND ($3='match' OR id IS NOT NULL) AND ($3<>'import' OR state='已预览') LIMIT 1`,[id,filter.item??null,mode]);
   if(!targets.rowCount)throw Error('没有符合条件的重试项，请先核验、匹配或预览');
  }
  if(!job.row_count&&!job.charged)throw Error("该文件未成功解析，请重新上传");
  await admit(db);
  await db.query("UPDATE opinion_jobs SET state=$1,error=NULL,cancelled=false WHERE id=$2",[mode==='preview'?'预览中':mode==='import'?'导入中':'匹配中',id]);
  await db.query("INSERT INTO opinion_audit(key_id,job,event) VALUES($1,$2,$3)",[keyId,id,mode==='preview'?'开始预览':mode==='import'?'开始导入':'重试匹配']);await db.query("COMMIT");
 }catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
 void finish(job,()=>mode==='match'?matchItems(job,filter):eachItem(job,mode,filter),mode==='import'?(job.pending_backup&&!filter.retry?'核验结束':'导入结束（请查看明细）'):'待操作');
}
export async function opinionJobItems(keyId:string,id:string,page:number,failedOnly=false,filterType="",allErrors=false){const job=await ownedJob(keyId,id);const [count,states,items,types,summary]=await Promise.all([
 pool().query("SELECT count(*)::int n FROM opinion_items WHERE job=$1",[id]),
 pool().query("SELECT state,count(*)::int n FROM opinion_items WHERE job=$1 AND ($2='' OR matched_type=$2) GROUP BY state",[id,filterType]),
 pool().query("SELECT retry,pending_id IS NOT NULL AS pending,matched_type,matched_title,item,id,title,status,selected,state,error,preview IS NOT NULL AS has_preview FROM opinion_items WHERE job=$1 AND (NOT $3::boolean OR state='匹配失败') AND ($4='' OR matched_type=$4) AND (NOT $5 OR error IS NOT NULL) ORDER BY item LIMIT 50 OFFSET $2",[id,page*50,failedOnly,filterType,allErrors]),
 pool().query("SELECT matched_type AS id,max(matched_title) AS title,count(*)::int AS n FROM opinion_items WHERE job=$1 AND matched_type IS NOT NULL GROUP BY matched_type ORDER BY matched_type",[id]),
 pool().query(`SELECT count(*) FILTER(WHERE error IS NOT NULL)::int AS errors,count(*) FILTER(WHERE retry AND pending_id IS NULL)::int AS retries,count(*) FILTER(WHERE retry AND state='已预览')::int AS ready FROM opinion_items WHERE job=$1`,[id])]);return {job,errors:summary.rows[0].errors,retries:summary.rows[0].retries,ready:summary.rows[0].ready,types:types.rows,total:count.rows[0].n,counts:states.rows,items:items.rows};}
export async function selectOpinionItems(keyId:string,id:string,input:{all?:boolean;item?:string;selected?:boolean}){const job=await ownedJob(keyId,id);if(active.includes(job.state))throw Error("任务运行中不能更改选择");if(typeof input.selected!=='boolean')throw Error("请选择工作项");await pool().query("UPDATE opinion_items SET selected=$1 WHERE job=$2 AND pending_id IS NULL AND state NOT IN ('成功','无变化') AND (NOT $1 OR id IS NOT NULL) AND ($3::boolean OR item=$4)",[input.selected,id,input.all===true,input.item||'']);}
export async function deleteOpinionJob(keyId:string,id:string){const db=await pool().connect();try{await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(8042412)');const job=await ownedJob(keyId,id,db);if(active.includes(job.state))throw Error('任务运行中不能删除');if(job.pending_backup)throw Error('请先核验上次写入');await db.query('UPDATE opinion_jobs SET deleted_at=now() WHERE id=$1 AND key_id=$2',[id,keyId]);await db.query("INSERT INTO opinion_audit(key_id,job,event) VALUES($1,$2,'用户删除任务')",[keyId,id]);await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}}
