'use strict';
const {SaxesParser}=require('saxes');
const {ReadBudget,responseText}=require('./read-budget.js');
const escapeXml=value=>String(value).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
function parseXml(text){
 const root={name:'root',text:'',children:[],attributes:{}},stack=[root];
 const parser=new SaxesParser({xmlns:true});
 parser.on('doctype',()=>{throw Error('拒绝解析含 DTD 的 XML 响应');});
 parser.on('opentag',tag=>{if(stack.length>60)throw Error('XML 响应层级异常');const node={name:tag.local,text:'',attributes:Object.fromEntries(Object.values(tag.attributes).map(a=>[a.local,a.value])),children:[]};stack[stack.length-1].children.push(node);stack.push(node);});
 parser.on('text',value=>{stack[stack.length-1].text+=value;});parser.on('cdata',value=>{stack[stack.length-1].text+=value;});
 parser.on('closetag',()=>stack.pop());parser.write(text).close();return root;
}
function descendants(node,name){const result=[];function visit(n){if(n.name===name)result.push(n);for(const c of n.children)visit(c);}visit(node);return result;}
function childText(node,name){return node.children.find(c=>c.name===name)?.text||'';}
class PolarionSoap {
 constructor(portal,token,budget=new ReadBudget()){this.portal=portal;this.token=token;this.budget=budget;this.session='';}
 async call(service,operation,args='',budget=this.budget){
  const body='<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Header>'+(this.session?'<sessionID xmlns="http://ws.polarion.com/session">'+escapeXml(this.session)+'</sessionID>':'')+'</s:Header><s:Body><'+operation+' xmlns="http://ws.polarion.com/'+service+'-impl">'+args+'</'+operation+'></s:Body></s:Envelope>';
  let response,text;
  try{response=await fetch(this.portal+'/ws/services/'+service,{method:'POST',redirect:'manual',cache:'no-store',headers:{'Content-Type':'text/xml; charset=utf-8',SOAPAction:'""'},body,signal:AbortSignal.timeout(Math.min(20000,budget.remaining()))});text=await responseText(response);}
  catch(e){if(e.name==='TimeoutError'||e.name==='AbortError')throw Error('Polarion 文档读取超时，请缩小范围或稍后重试');throw e;}
  if(response.status===401||response.status===403)throw Error('Polarion Web Service 拒绝访问，请检查 PAT 和读取权限');
  if(response.status===404||response.status===405)throw Error('此版本未开放文档 Web Service，请联系管理员启用原生 Web Service');
  let xml;try{xml=parseXml(text);}catch(e){throw Error('Polarion Web Service 返回了无效 XML：'+e.message);}
  const fault=descendants(xml,'faultstring')[0]?.text;
  if(fault||!response.ok)throw Error(('Polarion Web Service '+(fault||'HTTP '+response.status)).split(this.token).join('[已遮蔽]'));
  return xml;
 }
 async open(){const xml=await this.call('SessionWebService','logInWithToken','<mechanism>AccessToken</mechanism><username xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/><token>'+escapeXml(this.token)+'</token>');this.session=descendants(xml,'sessionID')[0]?.text||'';if(!this.session)throw Error('Polarion Web Service 未返回有效会话');}
 async close(){if(!this.session)return;try{await this.call('SessionWebService','endSession','',new ReadBudget(2500));}catch{}finally{this.session='';}}
 async documents(project,search=''){
  const literal=x=>'"'+String(x).replace(/([+\-!(){}\[\]^"~*?:\\/|&])/g,'\\$1')+'"';
  const fields='<fields>id</fields><fields>title</fields><fields>moduleFolder</fields><fields>moduleName</fields>';
  let xml,operation;
  if(search){
   // Module 的 Lucene title 查询不能稳定匹配中文和路径；只在 MODULE 元数据表中做字面包含查询。
   const sqlValue=x=>"'"+String(x).replace(/'/g,"''")+"'";
   const pattern=sqlValue('%'+search.toLocaleLowerCase().replace(/[!%_]/g,c=>'!'+c)+'%');
   const sql='SELECT m.C_URI FROM MODULE m INNER JOIN PROJECT p ON m.FK_URI_PROJECT=p.C_URI WHERE p.C_ID='+sqlValue(project)+" AND (LOWER(COALESCE(m.C_TITLE,'')) LIKE "+pattern+" ESCAPE '!' OR LOWER(m.C_MODULEFOLDER||'/'||m.C_ID) LIKE "+pattern+" ESCAPE '!') ORDER BY m.C_MODULEFOLDER,m.C_ID,m.C_URI LIMIT 10001";
   operation='queryModulesBySQL';xml=await this.call('TrackerWebService',operation,'<sqlQuery>'+escapeXml(sql)+'</sqlQuery>'+fields);
  }else{
   operation='queryModules';xml=await this.call('TrackerWebService',operation,'<query>'+escapeXml('project.id:'+literal(project))+'</query><sort>id</sort>'+fields+'<resultsLimit>10001</resultsLimit>');
  }
  const records=descendants(xml,operation+'Return');if(records.length>10000)throw Error('匹配文档超过 10000 份，请缩小文档搜索范围');
  return records.filter(n=>n.attributes.unresolvable!=='true').map(n=>{const folder=childText(n,'moduleFolder'),name=childText(n,'moduleName')||childText(n,'id');return {id:folder+'/'+name,title:childText(n,'title')||name};}).filter(d=>d.id&&!d.id.startsWith('/')&&!d.id.endsWith('/'));
 }
}
module.exports={PolarionSoap,parseXml,descendants,childText,escapeXml};
