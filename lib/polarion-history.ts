import {pool,ensureSchema} from './db';
import {normalizeKey} from './opinion-keys';
import {requireUUID} from './opinions';
export async function polarionHistory(input:{kind?:unknown;key?:unknown;employeeId?:unknown;page?:unknown;job?:unknown}){
 await ensureSchema();const page=Math.max(0,Math.min(100000,Math.floor(Number(input.page)||0)));
 if(input.kind==='opinions'){
  const key=input.key?normalizeKey(input.key):'';
  const [total,rows]=await Promise.all([
   pool().query("SELECT count(*)::int n FROM opinion_jobs j JOIN opinion_keys k ON k.id=j.key_id WHERE j.charged AND ($1='' OR k.code=$1)",[key]),
   pool().query("SELECT k.code AS key,COALESCE(j.client_ip,'旧记录未采集') AS ip,COALESCE(j.used_at,j.created_at) AS time FROM opinion_jobs j JOIN opinion_keys k ON k.id=j.key_id WHERE j.charged AND ($1='' OR k.code=$1) ORDER BY COALESCE(j.used_at,j.created_at) DESC,j.id LIMIT 30 OFFSET $2",[key,page*30])
  ]);return {page,total:total.rows[0].n,rows:rows.rows};
 }
 if(input.kind!=='experts')throw Error('请选择有效记录类型');
 if(input.job){
  if(typeof input.job!=='string')throw Error('任务标识无效');requireUUID(input.job);
  const job=(await pool().query('SELECT id,employee_id,reason,project,document,document_title,filename,target_type,state,error,created_at FROM expert_jobs WHERE id=$1',[input.job])).rows[0];
  if(!job)throw Error('记录不存在');
  const [total,items]=await Promise.all([
   pool().query('SELECT count(*)::int n FROM expert_items WHERE job=$1',[input.job]),
   pool().query('SELECT item,state,plan FROM expert_items WHERE job=$1 ORDER BY item LIMIT 30 OFFSET $2',[input.job,page*30])
  ]);return {job,page,total:total.rows[0].n,rows:items.rows};
 }
 const employee=typeof input.employeeId==='string'?input.employeeId.trim().slice(0,60):'';
 const [total,rows]=await Promise.all([
  pool().query("SELECT count(*)::int n FROM expert_jobs WHERE ($1='' OR employee_id=$1)",[employee]),
  pool().query(`SELECT j.id,j.employee_id,j.reason,j.project,j.document,j.document_title,j.filename,j.state,j.error,j.created_at,
   (SELECT count(*)::int FROM expert_items i WHERE i.job=j.id) AS item_count,
   (SELECT count(*)::int FROM expert_items i WHERE i.job=j.id AND i.state='导入成功') AS success_count,
   (SELECT COALESCE(sum((i.plan->>'additions')::int),0)::int FROM expert_items i WHERE i.job=j.id AND i.state='导入成功') AS added_count
   FROM expert_jobs j WHERE ($1='' OR j.employee_id=$1) ORDER BY j.created_at DESC,j.id LIMIT 30 OFFSET $2`,[employee,page*30])
 ]);return {page,total:total.rows[0].n,rows:rows.rows};
}
