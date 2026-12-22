'use strict';
const {ReadBudget,responseText,cacheKey,cachedRead,parallelMap}=require('./read-budget.js');
const {PolarionSoap}=require('./soap.js');
const sqlValue=value=>"'"+String(value).replace(/'/g,"''")+"'";
const luceneValue=value=>'"'+String(value).replace(/([+\-!(){}\[\]^"~*?:\\/|&])/g,'\\$1')+'"';
const unsupported=error=>/Polarion HTTP (404|405)(?:\D|$)/.test(error.message);
function documentParts(document){
 const parts=String(document).split('/');
 if(parts.length<2||parts.some(p=>!p||p==='.'||p==='..'||/[\\\x00-\x1f]/.test(p)))throw Error('请选择有效文档');
 return {folder:parts.slice(0,-1).join('/'),name:parts[parts.length-1]};
}
function documentSql(project,document){
 const {folder,name}=documentParts(document);
 return 'SELECT w.C_URI FROM WORKITEM w INNER JOIN MODULE m ON w.FK_URI_MODULE=m.C_URI INNER JOIN PROJECT p ON m.FK_URI_PROJECT=p.C_URI WHERE p.C_ID='+sqlValue(project)+' AND m.C_MODULEFOLDER='+sqlValue(folder)+' AND m.C_ID='+sqlValue(name);
}
class Polarion {
 constructor(base,token,field='itemId'){
  if(!/^[A-Za-z][A-Za-z0-9_]*$/.test(field))throw Error('标识字段 ID 无效');
  this.portal=base.replace(/\/+$/,'').replace(/\/rest\/v1$/,'');if(!this.portal.endsWith('/polarion'))this.portal+='/polarion';
  this.base=this.portal+'/rest/v1';this.token=token;this.field=field;
 }
 async request(path,options={}){
  const {budget,timeoutMs=60000,retry=true,...requestOptions}=options;let response,body;
  try{
   response=await fetch(this.base+path,{...requestOptions,redirect:'manual',cache:'no-store',signal:AbortSignal.timeout(Math.min(timeoutMs,budget?budget.remaining():timeoutMs)),headers:{Authorization:`Bearer ${this.token}`,Accept:'application/json','Content-Type':'application/json',...requestOptions.headers}});
   body=await responseText(response);
  }catch(e){
   const read=(options.method||'GET')==='GET';
   if(e.name==='TimeoutError'||e.name==='AbortError')throw Error(read?'Polarion 读取超时，请稍后重试':'Polarion 写入超时，需回读核验');
   if(!(e instanceof TypeError))throw e;
   if(read&&retry){
    await new Promise(resolve=>setTimeout(resolve,350));
    return this.request(path,{...options,retry:false});
   }
   throw Error('Polarion '+(read?'读取':'写入')+'连接中断（'+(e.cause?.code||'网络异常')+'）');
  }
  if(retry&&(!options.method||options.method==='GET')&&[502,503,504].includes(response.status)){
   await new Promise(resolve=>setTimeout(resolve,500));
   return this.request(path,{...options,retry:false});
  }
  if(!response.ok){let detail='';try{const parsed=body?JSON.parse(body):null;detail=parsed?.errors?.map(e=>e.detail||e.title||e.status).filter(Boolean).join('；')||parsed?.message||'';}catch{detail=body.slice(0,300);}throw Error((`Polarion HTTP ${response.status}${detail?'：'+detail:'；请检查权限、字段配置或服务日志'}`).split(this.token).join('[已遮蔽]'));}
  let json;try{json=body?JSON.parse(body):null;}catch{throw Error('Polarion 未返回 JSON，请检查服务地址和登录拦截配置');}
  return {body:json,etag:response.headers.get('etag')};
 }
 path(project,id=''){return `/projects/${encodeURIComponent(project)}/workitems${id?'/'+encodeURIComponent(id):''}`;}
 nextPath(next){
  const url=new URL(typeof next==='string'?next:next.href,this.base+'/');
  const prefixes=[new URL(this.base).pathname,'/polarion/rest/v1'];
  const prefix=prefixes.find(p=>url.pathname.startsWith(p+'/'));if(!prefix)throw Error('分页地址无效');
  return url.pathname.slice(prefix.length)+url.search;
 }
 async list(path,{budget=new ReadBudget(),maxItems=10000}={}){
  const result=[],seen=new Set();
  while(path){budget.remaining();if(seen.has(path)||seen.size>=10000)throw Error('Polarion 分页异常');seen.add(path);
   const {body}=await this.request(path,{budget});if(!Array.isArray(body?.data))throw Error('Polarion 列表格式无效');result.push(...body.data);
   if(result.length>maxItems)throw Error('返回记录过多，请缩小文档或输入范围');
   path=body?.links?.next?this.nextPath(body.links.next):'';
  }return result;
 }
 async projects(){return (await this.list('/projects?'+new URLSearchParams({'fields[projects]':'name','page[size]':'100'}))).map(p=>({id:p.id,title:p.attributes?.name||p.id}));}
 documentPath(project,document){const {folder,name}=documentParts(document);return `/projects/${encodeURIComponent(project)}/spaces/${encodeURIComponent(folder)}/documents/${encodeURIComponent(name)}`;}
 async documentInfo(project,document,budget=new ReadBudget()){
  const {body}=await this.request(this.documentPath(project,document)+'?'+new URLSearchParams({'fields[documents]':'title,updated'}),{budget});
  if(!body?.data||Array.isArray(body.data))throw Error('文档信息格式无效');return {title:body.data.attributes?.title||document};
 }
 async documents(project,options={}){
  if(!project||project.length>120)throw Error('请选择有效项目');
  const search=String(options.search||'').trim();if(search.length>120)throw Error('文档搜索内容过长');
  const key=cacheKey(this.base,this.token,this.field,'documents',[project,search]);
  const catalog=await cachedRead(key,60000,async()=>{
   const budget=new ReadBudget(25000);
   try{
    const data=await this.list(`/projects/${encodeURIComponent(project)}/documents?`+new URLSearchParams({'fields[documents]':'title,moduleFolder','page[size]':'100'}),{budget});
    return {source:'documents',documents:data.filter(d=>d.id?.startsWith(project+'/')).map(d=>({id:d.id.slice(project.length+1),title:d.attributes?.title||d.id}))};
   }catch(e){if(!unsupported(e)&&!(search&&e.message==='返回记录过多，请缩小文档或输入范围'))throw e;}
   // 旧版直接枚举 Module 元数据，禁止退回全项目工作项扫描。
   const soap=new PolarionSoap(this.portal,this.token,budget);
   try{await soap.open();return {source:'soap-modules',documents:await soap.documents(project,search)};}finally{await soap.close();}
  },options.refresh===true);
  const needle=search.toLocaleLowerCase(),matches=catalog.documents.filter(d=>!needle||d.title.toLocaleLowerCase().includes(needle)||d.id.toLocaleLowerCase().includes(needle));
  const offset=Math.max(0,Math.floor(Number(options.offset)||0)),limit=Math.min(200,Math.max(1,Math.floor(Number(options.limit)||100)));
  return {source:catalog.source,documents:matches.slice(offset,offset+limit),total:matches.length,offset,hasMore:offset+limit<matches.length};
 }
 async documentSummary(project,document,options={}){
  const key=cacheKey(this.base,this.token,this.field,'summary',[project,document]);
  return cachedRead(key,10000,async()=>{
   const budget=new ReadBudget(25000),info=await this.documentInfo(project,document,budget),sql=documentSql(project,document);
   const representatives=await this.list(this.path(project)+'?'+new URLSearchParams({query:'SQL:('+sql.replace('SELECT w.C_URI','SELECT MIN(w.C_URI)')+' GROUP BY w.C_TYPE)','fields[workitems]':'id,type,module','page[size]':'100'}),{budget,maxItems:500});
   const ids=[...new Set(representatives.filter(w=>w.relationships?.module?.data?.id===project+'/'+document).map(w=>String(w.attributes?.type||'')))];
   const types=await parallelMap(ids,4,async id=>{
    const {body}=await this.request(this.path(project)+'?'+new URLSearchParams({query:'SQL:('+sql+' AND w.C_TYPE='+sqlValue(id)+')','fields[workitems]':'id,module','page[size]':'1'}),{budget});
    const count=body?.meta?.totalCount??(!body?.links?.next?body?.data?.length:undefined);if(!Number.isSafeInteger(count)||count<0)throw Error('Polarion 未返回文档工作项总数，无法准确校验文档范围');return {id,count};
   });return {...info,total:types.reduce((n,t)=>n+t.count,0),types};
  },options.refresh===true);
 }
 async documentItems(project,document,identifiers){
  const budget=new ReadBudget(120000),info=await this.documentInfo(project,document,budget),sql=documentSql(project,document);
  if(identifiers!==undefined&&!identifiers.length)return {...info,items:[]};
  const unique=identifiers===undefined?null:[...new Set(identifiers.map(s=>String(s).trim()))],batches=[];
  if(unique){for(let i=0;i<unique.length;i+=25)batches.push(unique.slice(i,i+25));}else batches.push(null);
  const groups=await parallelMap(batches,3,async batch=>{
   const query='SQL:('+sql+')'+(batch?' AND ('+batch.map(id=>this.field+':'+luceneValue(id)).join(' OR ')+')':'');
   return this.list(this.path(project)+'?'+new URLSearchParams({query,'fields[workitems]':`id,title,type,status,module,checklistType,${this.field}`,'page[size]':'100'}),{budget,maxItems:100000});
  });
  const byUri=new Map();for(const item of groups.flat())if(item.relationships?.module?.data?.id===project+'/'+document)byUri.set(item.id,item);
  return {...info,items:[...byUri.values()]};
 }
 async find(project,item){const query=new URLSearchParams({query:this.field+':'+luceneValue(item),'fields[workitems]':`id,title,type,status,${this.field}`,'page[size]':'100'});return (await this.list(this.path(project)+'?'+query)).filter(x=>String(x.attributes?.[this.field]??'').trim()===item);}
 async get(project,id,reviewerFields=[]){const fields=['id','title','type','status','module',this.field,'checklistResultData','checklistType','submitRevision','updated',...reviewerFields];const result=await this.request(this.path(project,id)+'?'+new URLSearchParams({'fields[workitems]':[...new Set(fields)].join(',')}));return {data:result.body.data,etag:result.etag};}
 async patch(project,id,value,etag){return this.request(this.path(project,id),{method:'PATCH',headers:etag?{'If-Match':etag}:{},body:JSON.stringify({data:{type:'workitems',id:`${project}/${id}`,attributes:{checklistResultData:value}}})});}
}
module.exports={Polarion,documentParts,documentSql};
