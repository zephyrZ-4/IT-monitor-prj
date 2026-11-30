import {ensureSchema,pool} from './db';
import {normalizeKey} from './opinion-keys';
import {requireUUID} from './opinions';
export async function opinionHistory(input:{key:unknown;page?:unknown;job?:unknown;itemPage?:unknown}){
 await ensureSchema();const code=normalizeKey(input.key),page=Math.max(0,Math.min(100000,Math.floor(Number(input.page)||0)));
 const key=(await pool().query(`SELECT k.id,k.code,k.total_uses,k.used_uses,k.total_uses-k.used_uses AS remaining,t.tracking_code,t.applicant_name,t.employee_id,t.status
  FROM opinion_keys k JOIN tickets t ON t.id=k.ticket_id WHERE k.code=$1`,[code])).rows[0];
 if(!key)throw Error('未找到此密钥');
 if(input.job){
  if(typeof input.job!=='string')throw Error('任务标识无效');requireUUID(input.job);
  const job=(await pool().query('SELECT id,project,document,document_title,filename,state,error,row_count,charged,created_at,deleted_at FROM opinion_jobs WHERE id=$1 AND key_id=$2',[input.job,key.id])).rows[0];
  if(!job)throw Error('此密钥下没有该任务');
  const itemPage=Math.max(0,Math.min(100000,Math.floor(Number(input.itemPage)||0)));
  const [total,items,events]=await Promise.all([
   pool().query('SELECT count(*)::int n FROM opinion_items WHERE job=$1',[job.id]),
   pool().query('SELECT item,id,title,status,state,error FROM opinion_items WHERE job=$1 ORDER BY item LIMIT 50 OFFSET $2',[job.id,itemPage*50]),
   pool().query('SELECT event,detail,created_at FROM opinion_audit WHERE key_id=$1 AND job=$2 ORDER BY created_at DESC,id DESC LIMIT 50',[key.id,job.id])
  ]);return {key,job,itemPage,total:total.rows[0].n,items:items.rows,events:events.rows};
 }
 const [total,jobs]=await Promise.all([
  pool().query('SELECT count(*)::int n FROM opinion_jobs WHERE key_id=$1',[key.id]),
  pool().query(`SELECT j.id,j.project,j.document,j.document_title,j.filename,j.state,j.error,j.charged,j.row_count,j.created_at,j.deleted_at,
   (SELECT count(*)::int FROM opinion_items i WHERE i.job=j.id) AS item_count,
   (SELECT count(DISTINCT a.detail->>'item')::int FROM opinion_audit a WHERE a.job=j.id AND a.event='写入成功') AS success_count,
   (SELECT count(*)::int FROM opinion_items i WHERE i.job=j.id AND i.state='无变化') AS unchanged_count,
   (SELECT count(*)::int FROM opinion_items i WHERE i.job=j.id AND (i.state LIKE '%失败%' OR i.state LIKE '%异常%')) AS error_count
   FROM opinion_jobs j WHERE key_id=$1 ORDER BY created_at DESC,id DESC LIMIT 20 OFFSET $2`,[key.id,page*20])
 ]);return {key,page,total:total.rows[0].n,jobs:jobs.rows};
}
