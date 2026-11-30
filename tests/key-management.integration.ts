import assert from 'node:assert/strict';
import {ensureSchema,pool} from '../lib/db';
import {validateTicket,createTicket,lookupTicket} from '../lib/tickets';
import {decideTicket,loginOpinionKey,requireActiveKey} from '../lib/opinion-keys';
import {managedKeys,updateManagedKey} from '../lib/key-management';
async function main(){
 assert.match(process.env.DB_NAME||'',/^cluster_monitor_test_/);await ensureSchema();
 try{
  const admin=(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id;
  const ticket=await createTicket(validateTicket({type:'opinion-access',applicantName:'密钥期限测试',employeeId:'EXPIRY-TEST'}),'unknown');
  await decideTicket(ticket.id,'已处理','批准',admin,3);
  let key=(await pool().query('SELECT * FROM opinion_keys WHERE ticket_id=$1',[ticket.id])).rows[0];
  assert.equal(new Date(key.expires_at).getTime()-new Date(key.created_at).getTime(),7*24*3600*1000);
  await pool().query('UPDATE opinion_keys SET used_uses=2 WHERE id=$1',[key.id]);
  await assert.rejects(()=>updateManagedKey({id:key.id,version:key.version,totalUses:1,enabled:true},admin),/已使用/);
  await updateManagedKey({id:key.id,version:key.version,totalUses:5,enabled:false},admin);
  await assert.rejects(()=>loginOpinionKey(key.code,'expiry-test'),/禁用/);await assert.rejects(()=>requireActiveKey(key.id),/停用/);
  await assert.rejects(()=>updateManagedKey({id:key.id,version:key.version,totalUses:5,enabled:true},admin),/配置已变化/);
  key=(await pool().query('SELECT * FROM opinion_keys WHERE id=$1',[key.id])).rows[0];
  assert.equal(key.used_uses,2);
  await updateManagedKey({id:key.id,version:key.version,totalUses:5,enabled:true},admin);
  assert(await loginOpinionKey(key.code,'expiry-test'));
  const enabled=(await pool().query('SELECT * FROM opinion_keys WHERE id=$1',[key.id])).rows[0];assert.equal(+enabled.expires_at,+key.expires_at);
  await pool().query("UPDATE opinion_keys SET expires_at=now()-interval '1 second' WHERE id=$1",[key.id]);
  await assert.rejects(()=>loginOpinionKey(key.code,'expiry-test'),/过期/);await assert.rejects(()=>requireActiveKey(key.id),/过期/);
  await assert.rejects(()=>updateManagedKey({id:key.id,version:enabled.version,totalUses:5,enabled:true},admin),/过期/);
  assert(!(await managedKeys({filter:'active'})).rows.some(r=>r.id===key.id));
  assert((await managedKeys({filter:'all'})).rows.some(r=>r.id===key.id&&r.state==='已过期'));
  const before=enabled.expires_at;await decideTicket(ticket.id,'已处理','重复保存不延期',admin,6);
  assert((await pool().query('SELECT expires_at FROM opinion_keys WHERE id=$1',[key.id])).rows[0].expires_at<before);
  assert.equal((await lookupTicket(ticket.trackingCode,'EXPIRY-TEST','opinion-access')).remaining,4);
  assert.equal((await pool().query('SELECT count(*)::int n FROM opinion_key_management WHERE key_id=$1',[key.id])).rows[0].n,2);
  console.log('Key management passed: exact 7-day expiry, disable/enable, used-count protection, optimistic conflict, expired rejection, no automatic renewal and management audit.');
 }finally{await pool().end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
