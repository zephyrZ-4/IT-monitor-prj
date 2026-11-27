import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {Polarion} from '../lib/checklist/polarion.js';
test('旧版本文档发现、内部域名分页和同名空间隔离',async()=>{
 const requests:string[]=[];
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url!,'http://localhost');requests.push(url.pathname+url.search);
  res.setHeader('Content-Type','application/json');
  if(url.pathname.endsWith('/documents')){res.statusCode=404;res.end('{}');return;}
  if(url.pathname.endsWith('/documents/Same')){res.end(JSON.stringify({data:{attributes:{title:'同名文档'}}}));return;}
  if(url.pathname.endsWith('/projects')){res.end(JSON.stringify({data:[{id:'p',attributes:{name:'项目'}}]}));return;}
  const second=url.searchParams.get('page[number]')==='2';
  const data=second?[{id:'p/W2',attributes:{itemId:'REQ-2',type:'unsupported'},relationships:{module:{data:{id:'p/other/Same'}}}}]:[{id:'p/W1',attributes:{itemId:'REQ-1',type:'hardwareRequirement'},relationships:{module:{data:{id:'p/_default/Same'}}}}];
  res.end(JSON.stringify({data,links:second?{}:{next:'http://internal.invalid/polarion/rest/v1/projects/p/workitems?page[number]=2'}}));
 });await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try{
  const p=new Polarion(`http://127.0.0.1:${(server.address() as {port:number}).port}`,'test');
  assert.deepEqual(await p.projects(),[{id:'p',title:'项目'}]);
  const docs=await p.documents('p');assert.equal(docs.source,'workitem-modules');assert.equal(docs.documents.length,2);
  const scope=await p.documentItems('p','_default/Same');assert.deepEqual(scope.items.map(i=>i.id),['p/W1']);
  await assert.rejects(()=>p.documentItems('p','../Same'),/有效文档/);
  assert.ok(requests.some(p=>p.includes('page[number]=2')));
 }finally{await new Promise<void>(r=>server.close(()=>r()));}
});
