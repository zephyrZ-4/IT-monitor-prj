import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Polarion} from '../lib/checklist/polarion.js';
const {documentSql}=require('../lib/checklist/polarion.js');
const {parseXml}=require('../lib/checklist/soap.js');
const {cachedRead,cacheKey,ReadBudget}=require('../lib/checklist/read-budget.js');
async function serve(handler:http.RequestListener,work:(base:string)=>Promise<void>){const server=http.createServer(handler);await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));try{await work(`http://127.0.0.1:${(server.address() as {port:number}).port}`);}finally{await new Promise<void>(r=>server.close(()=>r()));}}
test('旧版本 SOAP 只枚举文档元数据，空文档、分页、缓存、搜索与刷新',async()=>{
 let metadata=0,workitems=0,closed=0;const queries:string[]=[];
 await serve(async(req,res)=>{
  if(req.url?.includes('/workitems')){workitems++;res.statusCode=500;res.end();return;}
  if(req.url?.includes('/rest/')){res.statusCode=404;res.end('{}');return;}
  let body='';for await(const chunk of req)body+=chunk;
  res.setHeader('Content-Type','text/xml');
  if(body.includes('<logInWithToken')){res.end('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Header><sessionID>session</sessionID></s:Header></s:Envelope>');return;}
  if(body.includes('<endSession')){closed++;res.end('<ok/>');return;}
  metadata++;queries.push(body);assert(!body.includes('homePageContent'));
  const operation=body.includes('<queryModulesBySQL')?'queryModulesBySQL':'queryModules';
  res.end('<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/" xmlns:m="urn:module"><s:Body>'+Array.from({length:205},(_,i)=>`<${operation}Return><m:id>D${i}</m:id><m:moduleFolder>${i?'_default':'empty'}</m:moduleFolder><m:moduleName>D${i}</m:moduleName><m:title>文档&#38;${i}</m:title></${operation}Return>`).join('')+'</s:Body></s:Envelope>');
 },async base=>{
  const p=new Polarion(base,'secret');let docs=await p.documents('p');assert.equal(docs.source,'soap-modules');assert.equal(docs.total,205);assert.equal(docs.documents.length,100);assert.equal(docs.documents[0].id,'empty/D0');assert.equal(docs.documents[0].title,'文档&0');assert.equal(docs.hasMore,true);
  docs=await p.documents('p',{offset:200});assert.equal(docs.documents.length,5);assert.equal(docs.hasMore,false);assert.equal(metadata,1);
  await p.documents('p',{refresh:true});assert.equal(metadata,2);const found=await p.documents('p',{search:'D20'});assert.equal(found.total,6);assert.match(queries.at(-1)!,/queryModulesBySQL/);assert.match(queries.at(-1)!,/LIMIT 10001/);
  assert.equal((await p.documents('p',{search:'文档&20'})).total,6);assert.equal((await p.documents('p',{search:'_DEFAULT/D20'})).total,6);
  await p.documents('p',{search:"_%!'"});const {descendants}=require('../lib/checklist/soap.js'),sql=descendants(parseXml(queries.at(-1)),'sqlQuery')[0].text;assert.match(sql,/!_!%!!''/);assert.match(sql,/p.C_ID='p'/);assert(!sql.includes('WORKITEM'));
  await new Polarion(base,'different-credential').documents('p');assert.equal(metadata,7);assert.equal(workitems,0);assert.equal(closed,7);
 });
});
test('大型文档只读取类型代表项和数量，映射只查询输入标识，严格隔离文档',async()=>{
 const requests:URL[]=[];
 await serve((req,res)=>{
  const url=new URL(req.url!,'http://localhost');requests.push(url);res.setHeader('Content-Type','application/json');
  if(url.pathname.includes('/documents/')){assert.equal(url.searchParams.get('fields[documents]'),'title,updated');res.end(JSON.stringify({data:{attributes:{title:'十万条工作项的文档'}}}));return;}
  const query=url.searchParams.get('query')||'';assert.match(query,/SQL:\(/);assert.match(query,/m.C_MODULEFOLDER='_default'/);assert.match(query,/m.C_ID='Large'/);
  const item={id:'p/W1',attributes:{type:'hardwareRequirement',itemId:'REQ-1'},relationships:{module:{data:{id:'p/_default/Large'}}}};
  if(query.includes('MIN(')){res.end(JSON.stringify({data:[item]}));return;}
  if(query.includes('w.C_TYPE=')){res.end(JSON.stringify({data:[item],meta:{totalCount:100000}}));return;}
  assert.match(query,/itemId:/);res.end(JSON.stringify({data:[item,{...item,id:'p/FOREIGN',relationships:{module:{data:{id:'p/other/Large'}}}}]}));
 },async base=>{
  const p=new Polarion(base,'test');const scope=await p.documentSummary('p','_default/Large');assert.equal(scope.total,100000);assert.equal(requests.length,3,'大文档概况请求数量不随工作项数增长');
  const result=await p.documentItems('p','_default/Large',Array.from({length:61},(_,i)=>'REQ-'+i));assert.deepEqual(result.items.map(i=>i.id),['p/W1']);assert.equal(requests.length,7,'仅按输入标识分三批读取');
  await assert.rejects(()=>p.documentInfo('p','../Large'),/有效文档/);
 });
 assert.match(documentSql("p' OR 1=1 --",'_default/Large'),/p.C_ID='p'' OR 1=1 --'/);
});
test('分页继续使用配置地址，拒绝异常分页、DTD 和超时预算',async()=>{
 const p=new Polarion('https://public/proxy/polarion','test');
 assert.equal((p as any).nextPath('http://internal/polarion/rest/v1/projects/p/workitems?page=2'),'/projects/p/workitems?page=2');
 assert.throws(()=>parseXml('<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>'),/DTD/);
 assert.throws(()=>new ReadBudget(-1).remaining(),/超时/);
 let calls=0;const key=cacheKey('base','secret','','failure',Date.now());
 await assert.rejects(()=>cachedRead(key,1000,async()=>{calls++;throw Error('失败');}));
 assert.equal(await cachedRead(key,1000,async()=>{calls++;return 'ok';}),'ok');assert.equal(calls,2,'错误响应不缓存');assert(!key.includes('secret'));
});
