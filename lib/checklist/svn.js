'use strict';
const {responseText}=require('./read-budget.js');
function svnAddress(polarionUrl,custom=''){
 let url;try{url=new URL(custom.trim()||new URL(polarionUrl).origin+'/repo');}catch{throw Error('SVN 地址格式无效，请先配置 Polarion 地址');}
 if(!['http:','https:'].includes(url.protocol)||url.username||url.password||url.search||url.hash)throw Error('SVN 地址须为 HTTP/HTTPS，不能包含账号密码、查询参数或片段');
 return url.href.replace(/\/+$/,'');
}
function templateId(id){if(typeof id!=='string'||!id.trim()||id.length>200||/[\/\\\x00-\x1f]/.test(id)||['.','..'].includes(id))throw Error('检查单类型 ID 无效');return id;}
function parseTemplate(text){
 let rows;try{rows=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('SVN 检查单模板不是有效 JSON 文件');}
 if(!Array.isArray(rows)||rows.length>50000)throw Error('检查单模板格式无效或检查项过多');
 const uuids=new Set(),numbers=new Set();
 for(const row of rows){
  if(!row||typeof row!=='object'||Array.isArray(row)||Object.values(row).some(v=>typeof v!=='string'))throw Error('检查单模板必须是字符串字段组成的行数组');
  if(row.row_type==='group')continue;
  const uuid=row.uuid?.trim(),number=row.number?.trim();
  if(!uuid||uuid==='__STATUS__'||!number||uuids.has(uuid)||numbers.has(number))throw Error('检查单模板的原始 UUID 或编号缺失、重复');
  uuids.add(uuid);numbers.add(number);
 }
 if(!uuids.size)throw Error('检查单模板没有有效检查项');return rows;
}
class SvnReader{
 constructor(url,username,password){this.url=url;this.username=username;this.password=password;}
 async read(path){
  if(!this.username||!this.password)throw Error('请在系统管理 → 设置配置 SVN 账号和密码');
  let response,text;
  try{
   response=await fetch(this.url+'/'+path,{method:'GET',redirect:'manual',cache:'no-store',headers:{Authorization:'Basic '+Buffer.from(this.username+':'+this.password).toString('base64')},signal:AbortSignal.timeout(20000)});
   if(!response.ok){await response.body?.cancel();throw Error(response.status===401||response.status===403?'SVN 账号密码错误或没有读取权限':response.status===404?'SVN 路径不存在，请检查仓库地址和全局检查单模板':'SVN HTTP '+response.status+'，请检查仓库地址和服务状态');}
   text=await responseText(response);
  }catch(e){if(e.name==='TimeoutError'||e.name==='AbortError')throw Error('SVN 读取超时，请检查地址和网络');if(e instanceof Error&&e.message.startsWith('SVN '))throw e;throw Error('SVN 读取失败，请检查地址、网络和模板文件大小');}
  return text;
 }
 async test(){await this.read('.polarion/checklist/templates/');return {ok:true,message:'SVN 连接成功，已验证全局检查单目录读取权限'};}
 async template(id){return parseTemplate(await this.read('.polarion/checklist/templates/'+encodeURIComponent(templateId(id))));}
}
module.exports={svnAddress,templateId,parseTemplate,SvnReader};
