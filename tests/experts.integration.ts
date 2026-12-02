import {saveConnectionSettings,connectionSettings} from '../lib/connection-settings';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
import {ensureSchema,pool} from '../lib/db';
import {createExpertJob,expertTask,startExpertJob,selectExperts,expertActor} from '../lib/experts';
import {polarionHistory} from '../lib/polarion-history';

async function main(){
 assert.match(process.env.DB_NAME||'',/^cluster_monitor_test_/,'必须使用隔离测试数据库');
 let version=1,patches=0;
 let data={id:'test/WI-1',type:'workitems',attributes:{id:'WI-1',itemId:'REQ-1',title:'专家测试',type:'hardwareRequirement',status:'draft',updated:'v1',checklistAssessorRoles:'{"4":"reqdec"}',checklistResultData:'{"keep":true}'},relationships:{module:{data:{type:'documents',id:'test/_default/Test'}},countMember:{data:[{type:'users',id:'4'}]}}};
 const mock=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');res.setHeader('ETag',`"${version}"`);
  if(req.url?.includes('/enumerations/')){res.end(JSON.stringify({data:{attributes:{options:[{id:'reqdec',name:'需求设计工程师'},{id:'design',name:'设计工程师'}]}}}));return;}
  if(req.url?.startsWith('/polarion/rest/v1/users/')){const id=req.url.split('/').pop();res.statusCode=['1','2','3','4'].includes(id||'')?200:404;res.end(JSON.stringify({data:{id}}));return;}
  if(req.url?.includes('/documents/Test')){res.end(JSON.stringify({data:{id:'test/_default/Test',attributes:{title:'专家测试文档'}}}));return;}
  if(req.method==='PATCH'){
   assert.equal(req.headers['if-match'],`"${version}"`);let raw='';for await(const chunk of req)raw+=chunk;
   const body=JSON.parse(raw).data;assert.deepEqual(Object.keys(body.attributes),['checklistAssessorRoles']);assert.deepEqual(Object.keys(body.relationships),['countMember']);
   data={...data,attributes:{...data.attributes,...body.attributes,updated:'v'+(++version)},relationships:{...data.relationships,...body.relationships}};patches++;res.end('{}');return;
  }
  const other={...data,id:'test/WI-2',attributes:{...data.attributes,id:'WI-2',itemId:'REQ-2',type:'other'}};
  const query=new URL(req.url!,'http://mock').searchParams.get('query')||'';
  if(query.includes('w.C_TYPE=')){const values=query.includes("w.C_TYPE='other'")?[other]:[data];res.end(JSON.stringify({data:values,meta:{totalCount:values.length}}));return;}
  res.end(JSON.stringify({data:req.url?.includes('/WI-1')?data:[data,other]}));
 });
 await new Promise<void>(r=>mock.listen(0,'127.0.0.1',r));process.env.POLARION_URL=`http://127.0.0.1:${(mock.address() as {port:number}).port}`;process.env.POLARION_TOKEN='mock';
 try{
  await ensureSchema();await saveConnectionSettings({url:process.env.POLARION_URL,itemIdField:'itemId',pat:process.env.POLARION_TOKEN,version:(await connectionSettings()).version},(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id);const owner=randomUUID();await pool().query("INSERT INTO expert_sessions VALUES($1,now()+interval '1 hour')",[owner]);
  const wb=new ExcelJS.Workbook(),a=wb.addWorksheet('评审工作安排'),b=wb.addWorksheet('分配角色');
  a.addRows([['安排'],['编号',1,2,3,4],['itemId','需求设计工程师','需求设计工程师','需求设计工程师','需求设计工程师'],['REQ-1','角色1','角色2','角色3','角色1'],['REQ-2','角色1'],['OUTSIDE','角色1']]);b.addRows([['角色','部门','工号'],['角色1','','1'],['角色2','','2'],['角色3','','3']]);
  const bytes=Buffer.from(await wb.xlsx.writeBuffer()),input={project:'test',document:'_default/Test',type:'hardwareRequirement',employeeId:'T001',reason:'专家增加测试原因',clientIp:'192.0.2.1',filename:'experts.xlsx',bytes,requestId:randomUUID()};
  assert.throws(()=>expertActor('','原因'),/工号/);assert.throws(()=>expertActor('T001',' '),/原因/);
  await assert.rejects(()=>createExpertJob(owner,{...input,reason:''}),/原因/);
  const job=await createExpertJob(owner,input);assert.equal((await createExpertJob(owner,input)).id,job.id);
  async function wait(id:string){for(let i=0;i<400;i++){const t=await expertTask(owner,id);if(!['解析中','预览中','导入中'].includes(t.job.state))return t;await new Promise(r=>setTimeout(r,25));}throw Error('专家任务超时');}
  let task=await wait(job.id);assert.equal(task.total,3);assert.equal(task.selected,1);assert.equal(task.blocked,2);
  assert.deepEqual(task.plans.find(p=>p.itemId==='REQ-1')?.after.map(a=>a.userId),['4','1','2','3']);
  await assert.rejects(()=>expertTask(randomUUID(),job.id),/无权访问/);
  assert.equal(task.job.state,'待导入');assert(task.unpreviewed>0,'无需手动预览即可导入');
  await startExpertJob(owner,job.id,'import');task=await wait(job.id);assert.equal(patches,1);assert.equal(task.plans.find(p=>p.itemId==='REQ-1')?.state,'导入成功');
  assert.equal(data.attributes.checklistResultData,'{"keep":true}');assert.equal(JSON.parse(data.attributes.checklistAssessorRoles)['4'],'reqdec');
  await selectExperts(owner,job.id,{all:true,selected:true});assert.equal((await expertTask(owner,job.id)).selected,0);
  const stale=await createExpertJob(owner,{...input,requestId:randomUUID()});await wait(stale.id);await startExpertJob(owner,stale.id,'preview');await wait(stale.id);
  data.attributes.updated='external-change';await startExpertJob(owner,stale.id,'import');task=await wait(stale.id);assert.equal(patches,1);assert.match(task.plans.find(p=>p.itemId==='REQ-1')?.errors.join()||'',/改变/);
  await selectExperts(owner,stale.id,{itemId:'REQ-1',selected:true});await startExpertJob(owner,stale.id,'preview');await wait(stale.id);await startExpertJob(owner,stale.id,'import');task=await wait(stale.id);assert.equal(task.plans.find(p=>p.itemId==='REQ-1')?.state,'无变化');assert.equal(patches,1);
  const history=await polarionHistory({kind:'experts',employeeId:'T001'});assert.equal(history.total,2);assert(history.rows.some((r:any)=>r.id===job.id&&r.added_count===3&&r.reason===input.reason));
  const details=await polarionHistory({kind:'experts',job:job.id});assert.equal(details.total,3);
  console.log('Expert integration passed: direct import without manual preview, automatic validation, actor validation, true role resolution, document scope, deduplication, existing experts preserved, atomic fields, readback, stale snapshot, no-change and durable history.');
 }finally{await new Promise<void>(r=>mock.close(()=>r()));await pool().end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
