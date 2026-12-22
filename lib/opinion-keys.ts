import { randomInt, randomUUID, randomBytes, createHash } from "node:crypto";
import { cookies } from "next/headers";
import { ensureSchema, pool } from "./db";
import type { PoolClient } from "pg";
import { approvalBlocksProcessing } from "./approval-types";

export const KEY_COOKIE = "opinion_key_session";
const alphabet="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const tokenHash=(value:string)=>createHash("sha256").update(value).digest("hex");
export function normalizeKey(value:unknown):string {
 if(typeof value!=="string"||!/^[a-z0-9]{8}$/i.test(value.trim()))throw Error("请输入 8 位字母数字密钥");
 return value.trim().toUpperCase();
}
export function generateKey(){let code:string;do{code=Array.from({length:8},()=>alphabet[randomInt(alphabet.length)]).join("");}while(!/[A-Z]/.test(code)||!/[0-9]/.test(code));return code;}
export function validateUses(value:unknown){if(typeof value!=="number"||!Number.isInteger(value)||value<1||value>100000)throw Error("使用次数须为 1–100000 的整数");return value;}
export async function checkPendingUses(db:import("pg").PoolClient,keyId:string,remaining:number){
 const pending=await db.query('SELECT count(*)::int n FROM opinion_jobs WHERE key_id=$1 AND pending_backup IS NOT NULL AND NOT charged',[keyId]);
 if(remaining<pending.rows[0].n)throw Error('有写入正在核验，请保留足够次数');
}
export async function decideTicket(id:string,status:string,note:string,adminId:string,uses:unknown){
 await ensureSchema();const db=await pool().connect();
 try{
  await db.query("BEGIN");const ticket=await db.query("SELECT * FROM tickets WHERE id=$1 FOR UPDATE",[id]);
  if(!ticket.rowCount)throw Error("工单不存在");
  if(approvalBlocksProcessing(ticket.rows[0].approval_state))throw Error("此工单尚未通过在线审批，无法处理");
  const beforeKey=(await db.query('SELECT total_uses FROM opinion_keys WHERE ticket_id=$1',[id])).rows[0];
  if(ticket.rows[0].ticket_type==="opinion-access"&&status==="已处理"){
   const total=validateUses(uses);
   const existing=await db.query("SELECT id,used_uses FROM opinion_keys WHERE ticket_id=$1 FOR UPDATE",[id]);
   if(existing.rowCount){
    if(total<existing.rows[0].used_uses)throw Error("总次数不能小于已使用次数");
    await checkPendingUses(db,existing.rows[0].id,total-existing.rows[0].used_uses);
    await db.query("UPDATE opinion_keys SET total_uses=$1,version=version+1 WHERE ticket_id=$2",[total,id]);
   }else{
    // Retries avoid collisions without overwriting another applicant's key.
    let created=false;for(let i=0;i<20;i++){
     const result=await db.query("INSERT INTO opinion_keys(id,ticket_id,code,total_uses) VALUES($1,$2,$3,$4) ON CONFLICT(code) DO NOTHING",[randomUUID(),id,generateKey(),total]);
     if(result.rowCount){created=true;break;}
    }if(!created)throw Error("密钥生成失败，请重试");
   }
  }
  await db.query("UPDATE tickets SET status=$1,admin_note=$2,handled_by=$3,updated_at=now() WHERE id=$4",[status,note,adminId,id]);
  const afterKey=(await db.query('SELECT total_uses FROM opinion_keys WHERE ticket_id=$1',[id])).rows[0],old=ticket.rows[0];
  await db.query(`INSERT INTO ticket_processing_history(ticket_id,ticket_type,tracking_code,applicant_name,employee_id,previous_status,status,note,handled_by,total_uses_before,total_uses_after)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[id,old.ticket_type,old.tracking_code,old.applicant_name,old.employee_id,old.status,status,note,adminId,beforeKey?.total_uses??null,afterKey?.total_uses??null]);
  await db.query("COMMIT");
 }catch(error){await db.query("ROLLBACK");throw error;}finally{db.release();}
}
export async function loginOpinionKey(raw:unknown,ip:string){
 await ensureSchema();const ipHash=tokenHash(ip);
 const db=await pool().connect();try{
  await db.query("BEGIN");await db.query("SELECT pg_advisory_xact_lock(hashtext($1))",[ipHash]);
  await db.query("DELETE FROM opinion_key_attempts WHERE created_at<now()-interval '10 minutes'");
  const n=await db.query("SELECT count(*)::int n FROM opinion_key_attempts WHERE ip_hash=$1",[ipHash]);
  if(n.rows[0].n>=20)throw Error("尝试次数过多，请十分钟后重试");
  await db.query("INSERT INTO opinion_key_attempts(ip_hash) VALUES($1)",[ipHash]);await db.query("COMMIT");
 }catch(e){await db.query("ROLLBACK");throw e;}finally{db.release();}
 const code=normalizeKey(raw);
 const key=await pool().query("SELECT k.id FROM opinion_keys k JOIN tickets t ON t.id=k.ticket_id WHERE k.code=$1 AND t.status='已处理' AND k.enabled AND k.expires_at>now()",[code]);
 if(!key.rowCount)throw Error("密钥无效、已过期、已禁用或申请尚未批准");
 const token=randomBytes(32).toString("base64url");
 await pool().query("INSERT INTO opinion_sessions VALUES($1,$2,now()+interval '8 hours')",[tokenHash(token),key.rows[0].id]);
 return token;
}
export async function opinionSession(){
 const token=(await cookies()).get(KEY_COOKIE)?.value;if(!token)return null;await ensureSchema();
 const r=await pool().query("SELECT k.id,k.total_uses,k.used_uses,k.total_uses-k.used_uses AS remaining,k.expires_at FROM opinion_sessions s JOIN opinion_keys k ON k.id=s.key_id JOIN tickets t ON t.id=k.ticket_id WHERE s.token_hash=$1 AND s.expires_at>now() AND t.status='已处理' AND k.enabled AND k.expires_at>now()",[tokenHash(token)]);
 return r.rows[0]??null;
}
export async function requireActiveKey(keyId:string,db:PoolClient|ReturnType<typeof pool>=pool()){
 const r=await db.query("SELECT k.id FROM opinion_keys k JOIN tickets t ON t.id=k.ticket_id WHERE k.id=$1 AND t.status='已处理' AND k.enabled AND k.expires_at>now()",[keyId]);
 if(!r.rowCount)throw Error("密钥已停用、已过期或工单未获批准");
}
