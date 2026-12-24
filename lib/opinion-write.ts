import {pool} from './db';
import {requireActiveKey} from './opinion-keys';
import {hash} from './checklist/mapping.js';
import type {Polarion,WorkItem} from './checklist/polarion.js';

type Target={id:string;key_id:string;project:string};

// Persist the intent before PATCH. A lost response or process restart must
// lead to a read-back, never an automatic second PATCH.
export async function verifyPending(job:Target,client:Polarion,backupId:string){
 const pending=(await pool().query(
  `SELECT b.id,b.item,b.before_data,b.after_data,i.id AS work_id
   FROM opinion_jobs j JOIN opinion_backups b ON b.job=j.id
   JOIN opinion_items i ON i.job=j.id AND i.item=b.item WHERE j.id=$1 AND i.pending_id=b.id AND b.id=$2`,[job.id,backupId])).rows[0];
 if(!pending)return;
 let actual;
 try{actual=(await client.get(job.project,pending.work_id)).data.attributes.checklistResultData;}
 catch{throw Error('写入结果待核验，请恢复连接后再次点击确认导入，系统将先核验原写入');}
 const equals=(a:unknown,b:unknown)=>hash(canonical(a??null))===hash(canonical(b??null));
 const success=pending.after_data!=null&&equals(actual,pending.after_data);
 const unchanged=!success&&equals(actual,pending.before_data.attributes.checklistResultData);
 const db=await pool().connect();
 try{
  await db.query('BEGIN');
  // Same lock order as reservation, including concurrent writes in fast mode.
  await db.query('SELECT id FROM opinion_keys WHERE id=$1 FOR UPDATE',[job.key_id]);
  const result=await db.query('SELECT charged FROM opinion_jobs WHERE id=$1 AND EXISTS (SELECT 1 FROM opinion_items WHERE job=$1 AND pending_id=$2) FOR UPDATE',[job.id,pending.id]);
  if(!result.rowCount)throw Error('核验状态已变更，请刷新任务');
  const charge=success&&!result.rows[0].charged;
  if(charge){
   const used=await db.query('UPDATE opinion_keys SET used_uses=used_uses+1 WHERE id=$1 AND used_uses<total_uses',[job.key_id]);
   if(!used.rowCount)throw Error('写入已完成，额度变更，请管理员补充次数后重新核验');
  }
  await db.query(`UPDATE opinion_jobs SET pending_backup=(SELECT min(pending_id) FROM opinion_items WHERE job=$1 AND pending_id<>$3),charged=charged OR $2,
   used_at=CASE WHEN $2 THEN now() ELSE used_at END WHERE id=$1`,[job.id,charge,pending.id]);
  await db.query(`UPDATE opinion_items SET pending_id=NULL,retry=$5,state=$1,error=$2 WHERE job=$3 AND item=$4`,
   [success?'成功':'需重新预览',success?null:unchanged?'未检测到写入，请重新预览':'写后数据不一致，请人工核验',job.id,pending.item,!success]);
  await db.query('INSERT INTO opinion_audit(key_id,job,event,detail) VALUES($1,$2,$3,$4)',
   [job.key_id,job.id,success?'写入成功':'写后核验失败',JSON.stringify({item:pending.item,id:pending.work_id,charge})]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 if(!success)throw Error(unchanged?'未检测到写入，请重新预览':'写后数据不一致，请人工核验');
}

// JSONB reorders object keys.
function canonical(value:unknown):unknown{
 if(Array.isArray(value))return value.map(canonical);
 if(!value||typeof value!=='object')return value;
 return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a<b?-1:a>b?1:0).map(([k,v])=>[k,canonical(v)]));
}

export async function writeOpinion(job:Target,client:Polarion,item:{id:string;item:string},
 before:WorkItem,value:unknown,fields:string[],readTag?:string|null){
 const db=await pool().connect();
 let etag:string|null,backupId:string;
 if(value==null)throw Error('缺少目标意见，已取消写入');
 try{
  await db.query('BEGIN');
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,42))',[job.project+'/'+item.id]);
  const conflict=await db.query(`SELECT 1 FROM opinion_jobs j
   JOIN opinion_items i ON i.job=j.id AND i.pending_id IS NOT NULL WHERE j.project=$1 AND i.id=$2`,[job.project,item.id]);
  if(conflict.rowCount)throw Error('其他任务正在写入或核验此工作项，请稍后重新预览');
  // Reuse only a strong ETag. Without If-Match protection re-read under the lock.
  const fresh=readTag&&/^"[^"]*"$/.test(readTag)?{data:before,etag:readTag}:await client.get(job.project,item.id,fields);
  if(hash(fresh.data)!==hash(before))throw Error('工作项已变化，请重新预览');
  etag=fresh.etag;
  await db.query('SELECT id FROM opinion_keys WHERE id=$1 FOR UPDATE',[job.key_id]);
  await requireActiveKey(job.key_id,db);
  const capacity=await db.query(`SELECT j.charged,k.total_uses-k.used_uses-
    (SELECT count(*) FROM opinion_jobs p WHERE p.id<>j.id AND p.key_id=k.id AND NOT p.charged AND p.pending_backup IS NOT NULL) AS available
    FROM opinion_jobs j JOIN opinion_keys k ON k.id=j.key_id WHERE j.id=$1`,[job.id]);
  if(!capacity.rowCount)throw Error('当前任务仍有待核验的写入');
  if(!capacity.rows[0].charged&&Number(capacity.rows[0].available)<=0)throw Error('剩余次数不足或有写入待核验');
  const backup=await db.query('INSERT INTO opinion_backups(job,item,before_data,after_data) VALUES($1,$2,$3,$4) RETURNING id',
   [job.id,item.item,JSON.stringify(before),JSON.stringify(value)]);
  backupId=backup.rows[0].id;
  await db.query('UPDATE opinion_jobs SET pending_backup=coalesce(pending_backup,$2) WHERE id=$1',[job.id,backupId]);
  await db.query("UPDATE opinion_items SET pending_id=$3,state='写入中' WHERE job=$1 AND item=$2",[job.id,item.item,backupId]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
 let failure;
 try{await client.patch(job.project,item.id,value,etag);}catch(e){failure=e;}
 try{await verifyPending(job,client,backupId);}catch(e){
  if(failure instanceof Error&&e instanceof Error&&e.message.startsWith('未检测到'))throw failure;
  throw e;
 }
}
