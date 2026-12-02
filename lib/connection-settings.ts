import {pool,ensureSchema} from './db';
import {encryptPat,decryptPat} from './polarion-secret';
import {Polarion} from './checklist/polarion.js';
import {SvnReader,svnAddress} from './checklist/svn.js';
type Row={url:string;item_id_field:string;pat_encrypted:string;svn_url:string;svn_username:string;svn_password_encrypted:string;version:number;target_version:number;updated_at:Date};
type Input={url?:unknown;itemIdField?:unknown;pat?:unknown;clearPat?:unknown;version?:unknown;svnUrl?:unknown;svnUsername?:unknown;svnPassword?:unknown;clearSvnPassword?:unknown;kind?:unknown};
export function normalizeSvn(input:Input){
 if(input.svnUrl!==undefined&&(typeof input.svnUrl!=='string'||input.svnUrl.length>2048))throw Error('SVN 自定义地址无效');
 const custom=typeof input.svnUrl==='string'?input.svnUrl.trim():undefined;
 if(custom)svnAddress('',custom);
 if(input.svnUsername!==undefined&&(typeof input.svnUsername!=='string'||input.svnUsername.length>200||/[:\x00-\x1f]/.test(input.svnUsername)))throw Error('SVN 账号无效，不能包含冒号或控制字符');
 if(input.svnPassword!==undefined&&(typeof input.svnPassword!=='string'||input.svnPassword.length>4096||/[\r\n\x00]/.test(input.svnPassword)))throw Error('SVN 密码格式无效');
 if(input.clearSvnPassword!==undefined&&typeof input.clearSvnPassword!=='boolean')throw Error('SVN 密码清除选项无效');
 const password=typeof input.svnPassword==='string'?input.svnPassword:'';
 if(password&&input.clearSvnPassword)throw Error('请勿同时填写新 SVN 密码和选择清除密码');
 return {custom,username:typeof input.svnUsername==='string'?input.svnUsername.trim():undefined,password,clearPassword:input.clearSvnPassword===true};
}
export function normalizeConnection(input:Input){
 if(typeof input.url!=='string'||!input.url.trim()||input.url.length>2048)throw Error('请填写 Polarion URL');
 let url:URL;try{url=new URL(input.url.trim());}catch{throw Error('Polarion URL 格式无效');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('Polarion URL 须为 HTTP/HTTPS 地址，不能包含账号密码、查询参数或片段');
 let pathname=url.pathname.replace(/\/+$/,'').replace(/\/rest\/v1$/,'');
 if(!pathname.endsWith('/polarion'))pathname+='/polarion';
 if(typeof input.itemIdField!=='string'||!/^[A-Za-z][A-Za-z0-9_]{0,99}$/.test(input.itemIdField.trim()))throw Error('请填写有效的标识字段 ID，例如 itemId');
 if(input.pat!==undefined&&typeof input.pat!=='string')throw Error('PAT 格式无效');
 const pat=typeof input.pat==='string'?input.pat.trim():'';
 if(pat.length>16384||/\s/.test(pat))throw Error('PAT 不应包含空格或换行');
 if(input.clearPat!==undefined&&typeof input.clearPat!=='boolean')throw Error('PAT 清除选项无效');
 if(input.clearPat&&pat)throw Error('请勿同时填写新 PAT 和选择清除 PAT');
 return {url:url.origin+pathname,itemIdField:input.itemIdField.trim(),pat,clearPat:input.clearPat===true};
}
async function stored(){await ensureSchema();return (await pool().query<Row>('SELECT * FROM polarion_connection_settings WHERE id=1')).rows[0];}
function publicValue(row:Row){return {url:row.url,itemIdField:row.item_id_field,hasPat:!!row.pat_encrypted,svnUrl:row.svn_url,svnUsername:row.svn_username,hasSvnPassword:!!row.svn_password_encrypted,effectiveSvnUrl:row.url||row.svn_url?svnAddress(row.url,row.svn_url):'',version:row.version,targetVersion:row.target_version,updatedAt:row.updated_at};}
export async function connectionSettings(){return publicValue(await stored());}
export async function svnClient(){const row=await stored();return new SvnReader(svnAddress(row.url,row.svn_url),row.svn_username,decryptPat(row.svn_password_encrypted,'SVN 密码'));}
export async function polarionClient(){
 const row=await stored(),token=decryptPat(row.pat_encrypted);
 if(!row.url||!token)throw Error('管理员尚未在“系统管理 → 设置”配置 Polarion 地址和 PAT');
 return Object.assign(new Polarion(row.url,token,row.item_id_field),{connectionVersion:row.target_version});
}
export async function requireConnectionVersion(version:number){
 const row=await stored();if(row.target_version!==version)throw Error('Polarion 地址或标识字段已改变，请按当前连接重新创建任务');
}
export async function saveConnectionSettings(input:Input,adminId:string){
 const value=normalizeConnection(input),svn=normalizeSvn(input);if(!Number.isSafeInteger(input.version))throw Error('请刷新设置后重试');
 await ensureSchema();const db=await pool().connect();
 try{
  await db.query('BEGIN');await db.query('SELECT pg_advisory_xact_lock(8042412)');await db.query('SELECT pg_advisory_xact_lock(8042413)');
  const before=(await db.query<Row>('SELECT * FROM polarion_connection_settings WHERE id=1 FOR UPDATE')).rows[0];
  if(before.version!==input.version)throw Error('配置已被更新，请刷新后重试');
  const running=await db.query("SELECT 1 FROM opinion_jobs WHERE state IN ('解析中','匹配中','预览中','导入中') UNION ALL SELECT 1 FROM expert_jobs WHERE state IN ('解析中','预览中','导入中') LIMIT 1");
  if(running.rowCount)throw Error('任务正在运行，请等待完成后修改连接配置');
  const patChanged=value.clearPat||!!value.pat,encrypted=value.clearPat?'':value.pat?encryptPat(value.pat):before.pat_encrypted;
  const targetChanged=before.url.replace(/\/+$/,'').replace(/\/polarion$/,'')!==value.url.replace(/\/polarion$/,'')||before.item_id_field!==value.itemIdField;
  const svnPassword=svn.clearPassword?'':svn.password?encryptPat(svn.password):before.svn_password_encrypted;
  const after=(await db.query<Row>('UPDATE polarion_connection_settings SET url=$1,item_id_field=$2,pat_encrypted=$3,version=version+1,target_version=target_version+$4,svn_url=$5,svn_username=$6,svn_password_encrypted=$7,updated_at=now() WHERE id=1 RETURNING *',[value.url,value.itemIdField,encrypted,targetChanged?1:0,svn.custom??before.svn_url,svn.username??before.svn_username,svnPassword])).rows[0];
  await db.query('INSERT INTO polarion_connection_audit(admin_id,version,url,item_id_field,pat_changed,svn_url,svn_username,svn_password_changed) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[adminId,after.version,value.url,value.itemIdField,patChanged,after.svn_url,after.svn_username,svn.clearPassword||!!svn.password]);
  await db.query('COMMIT');return publicValue(after);
 }catch(e){await db.query('ROLLBACK');throw e;}finally{db.release();}
}
export async function testConnectionSettings(input:Input){
 const value=normalizeConnection(input),row=await stored();
 if(row.version!==input.version)throw Error('配置已被更新，请刷新后重试');
 if(input.kind==='svn'){
  const svn=normalizeSvn(input),password=svn.clearPassword?'':svn.password||decryptPat(row.svn_password_encrypted,'SVN 密码');
  return new SvnReader(svnAddress(value.url,svn.custom??row.svn_url),svn.username??row.svn_username,password).test();
 }
 const token=value.clearPat?'':value.pat||decryptPat(row.pat_encrypted);if(!token)throw Error('请填写 PAT');
 try{
  const p=new Polarion(value.url,token,value.itemIdField);
  const {body}=await p.request('/projects?'+new URLSearchParams({'page[size]':'1','fields[projects]':'name'}));
  if(!Array.isArray(body?.data))throw Error('接口响应格式无效，请检查 Polarion URL');
  return {ok:true,message:'连接成功，已验证项目读取权限'};
 }catch(e){throw Error((e instanceof Error?e.message:'连接失败').split(token).join('[已遮蔽]'));}
}
