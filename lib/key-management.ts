import {pool,ensureSchema} from './db';
import {requireUUID} from './opinions';
import {validateUses,checkPendingUses} from './opinion-keys';
export async function managedKeys(input:{filter?:unknown;page?:unknown}){
 await ensureSchema();const filter=input.filter==='all'?'all':'active',page=Math.max(0,Math.min(100000,Math.floor(Number(input.page)||0)));
 const where="($1='all' OR (t.status='已处理' AND k.enabled AND k.expires_at>now()))";
 const [total,rows]=await Promise.all([
  pool().query(`SELECT count(*)::int n FROM opinion_keys k JOIN tickets t ON t.id=k.ticket_id WHERE ${where}`,[filter]),
  pool().query(`SELECT k.id,k.code,k.total_uses,k.used_uses,k.total_uses-k.used_uses remaining,k.enabled,k.version,k.created_at,k.expires_at,
   t.status ticket_status,t.applicant_name,t.employee_id,t.tracking_code,k.expires_at<=now() expired,
   CASE WHEN k.expires_at<=now() THEN '已过期' WHEN t.status<>'已处理' THEN '工单未批准' WHEN NOT k.enabled THEN '已禁用' WHEN k.used_uses>=k.total_uses THEN '次数用尽' ELSE '已激活' END state
   FROM opinion_keys k JOIN tickets t ON t.id=k.ticket_id WHERE ${where} ORDER BY k.created_at DESC,k.id LIMIT 30 OFFSET $2`,[filter,page*30])
 ]);return {filter,page,total:total.rows[0].n,rows:rows.rows};
}
export async function updateManagedKey(input:{id?:unknown;version?:unknown;totalUses?:unknown;enabled?:unknown},adminId:string){
 if(typeof input.id!=='string')throw Error('密钥标识无效');requireUUID(input.id);
 if(!Number.isSafeInteger(input.version))throw Error('请刷新密钥列表后重试');
 const total=validateUses(input.totalUses);if(typeof input.enabled!=='boolean')throw Error('请选择有效的启用状态');
 await ensureSchema();const db=await pool().connect();
 try{
  await db.query('BEGIN');
  // Use the same ticket -> key lock order as the approval action.
  const ticket=(await db.query('SELECT t.status FROM tickets t JOIN opinion_keys k ON k.ticket_id=t.id WHERE k.id=$1 FOR UPDATE OF t',[input.id])).rows[0];
  if(!ticket)throw Error('密钥不存在');
  const before=(await db.query('SELECT *,expires_at<=now() expired FROM opinion_keys WHERE id=$1 FOR UPDATE',[input.id])).rows[0];
  if(before.version!==input.version)throw Error('密钥配置已变化，请刷新后重试');
  if(total<before.used_uses)throw Error(`总次数不能小于已使用次数 ${before.used_uses}`);
  await checkPendingUses(db,input.id,total-before.used_uses);
  if(input.enabled&&(before.expired||ticket.status!=='已处理'))throw Error(before.expired?'密钥已过期，不能重新启用，请重新申请工单':'工单尚未批准，不能启用密钥');
  const after=(await db.query('UPDATE opinion_keys SET total_uses=$1,enabled=$2,version=version+1 WHERE id=$3 RETURNING id,total_uses,used_uses,enabled,expires_at,version',[total,input.enabled,input.id])).rows[0];
  await db.query('INSERT INTO opinion_key_management(key_id,admin_id,before_data,after_data) VALUES($1,$2,$3,$4)',[input.id,adminId,JSON.stringify(before),JSON.stringify(after)]);
  await db.query('COMMIT');return {ok:true};
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
