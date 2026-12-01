import {saveConnectionSettings,connectionSettings} from '../lib/connection-settings';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import ExcelJS from 'exceljs';
import {ensureSchema,pool} from '../lib/db';
import {validateTicket,createTicket,lookupTicket} from '../lib/tickets';
import {decideTicket,loginOpinionKey,requireActiveKey} from '../lib/opinion-keys';
import {createOpinionJob,opinionJobItems,startOpinionJob,ownedJob,saveOpinionRules,opinionDocumentScope,deleteOpinionJob} from '../lib/opinions';
import {opinionHistory} from '../lib/opinion-history';
import {polarionHistory} from '../lib/polarion-history';
async function processingHistory(_filters:Record<string,string>){return {rows:(await pool().query("SELECT ticket_id,previous_status,status FROM ticket_processing_history WHERE ticket_type='opinion-access' ORDER BY handled_at,id")).rows};}
async function main(){
 assert.match(process.env.DB_NAME||'',/^cluster_monitor_test_/,'必须使用独立测试数据库');
 let patches=0,revision=1,empty=false;
 let attrs:Record<string,unknown>={id:'WI-1',title:'初次意见测试',type:'hardwareRequirement',status:'reviewed',itemId:'REQ-1',checklistType:'1',checklistResultData:null};
 const mock=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');res.setHeader('ETag',`"${revision}"`);
  if(req.url?.includes('/documents/Test')){res.end(JSON.stringify({data:{id:'test/_default/Test',attributes:{title:'测试文档'}}}));return;}
  if(req.method==='PATCH'){assert.equal(req.headers['if-match'],`"${revision}"`);let b='';for await(const chunk of req)b+=chunk;attrs={...attrs,...JSON.parse(b).data.attributes};patches++;revision++;res.end('{}');}
  else{const data={type:'workitems',id:'test/WI-1',attributes:attrs,relationships:{module:{data:{type:'documents',id:'test/_default/Test'}},countMember:{data:[{type:'users',id:'1'}]}}};const extra={...data,id:'test/WI-2',attributes:{...attrs,id:'WI-2',itemId:'REQ-BLOCKED',type:'unsupported'}};res.end(JSON.stringify({data:req.url?.includes('/WI-1')?data:empty?[]:[data,extra]}));}
 });await new Promise<void>(r=>mock.listen(0,'0.0.0.0',r));process.env.POLARION_URL=`http://127.0.0.1:${(mock.address() as {port:number}).port}`;process.env.POLARION_TOKEN='mock';
 try{
  await ensureSchema();await saveConnectionSettings({url:process.env.POLARION_URL,itemIdField:'itemId',pat:process.env.POLARION_TOKEN,version:(await connectionSettings()).version},(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id);const admin=(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id;
  const ticket=await createTicket(validateTicket({type:'opinion-access',applicantName:'额度测试',employeeId:'K001'}),'integration-test');
  let found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.equal(found.access_key,null);
  await decideTicket(ticket.id,'已处理','批准',admin,1);found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.match(found.access_key,/^[A-Z0-9]{8}$/);assert.equal(found.remaining,1);
  let history=await processingHistory({type:'opinion-access',sort:'time',order:'asc'});assert.equal(history.rows.filter(r=>r.ticket_id===ticket.id).length,1);assert.equal(history.rows.find(r=>r.ticket_id===ticket.id)?.previous_status,'待处理');
  await assert.rejects(()=>decideTicket(ticket.id,'已处理','无效次数',admin,0));history=await processingHistory({type:'opinion-access'});assert.equal(history.rows.filter(r=>r.ticket_id===ticket.id).length,1,'失败操作不能留下成功处理历史');
  const key=(await pool().query('SELECT * FROM opinion_keys WHERE ticket_id=$1',[ticket.id])).rows[0];
  assert.ok(await loginOpinionKey(found.access_key.toLowerCase(),'integration-test'));
  await saveOpinionRules([{project:'test',type:'hardwareRequirement',statuses:['reviewed'],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'},assessorField:'countMember',checklistTemplates:{'1':[{uuid:'original-template-uuid',number:'1',checkitem:'检查项'}]}}]);
  async function wait(id:string){for(let i=0;i<400;i++){const result=await opinionJobItems(key.id,id,0);if(!['解析中','匹配中','预览中','导入中'].includes(result.job.state))return result;await new Promise(r=>setTimeout(r,30));}throw Error('任务超时');}
  const scope=await opinionDocumentScope('test','_default/Test');assert.equal(scope.eligible,1);assert.deepEqual(scope.extra,{unsupported:1});
  empty=true;await assert.rejects(()=>createOpinionJob(key.id,'test','empty.xlsx',Buffer.from('x'),randomUUID(),'_default/Test'),/不包含工作项/);empty=false;
  const bad=await createOpinionJob(key.id,'test','bad.xlsx',Buffer.from('invalid excel'),randomUUID(),'_default/Test');let d=await wait(bad.id);assert.equal(d.job.state,'失败');assert.equal(d.job.charged,false);found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.equal(found.remaining,1);
  await deleteOpinionJob(key.id,bad.id);await assert.rejects(()=>ownedJob(key.id,bad.id),/不存在/);const deleted=await opinionHistory({key:found.access_key.toLowerCase(),job:bad.id});assert.ok('job' in deleted&&deleted.job.deleted_at,'用户删除任务仍保留管理员核验记录');
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('意见');sheet.addRow(['需求标识','编号','评审结果','评审专家','检查说明']);sheet.addRow(['REQ-1',1,'OK','1','首次填写']);sheet.addRow(['REQ-BLOCKED',1,'OK','1','不支持类型']);sheet.addRow(['REQ-OUTSIDE',1,'OK','1','不在文档']);const bytes=Buffer.from(await wb.xlsx.writeBuffer());
  const requestId=randomUUID();const [one,two]=await Promise.all([createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test','192.0.2.2'),createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test','192.0.2.2')]);assert.equal(one.id,two.id);
  d=await wait(one.id);assert.equal(d.total,3,JSON.stringify(d));assert.equal(d.items.find(i=>i.item==='REQ-1')?.state,'已匹配');assert.match(d.items.find(i=>i.item==='REQ-BLOCKED')?.error||'',/类型.*拦截/);assert.match(d.items.find(i=>i.item==='REQ-OUTSIDE')?.error||'',/文档内.*0/);assert.equal(d.items.filter(i=>i.selected).length,1);found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.equal(found.remaining,0);
  const usage=await polarionHistory({kind:'opinions',key:found.access_key});assert.equal(usage.total,1);assert.equal(usage.rows[0].ip,'192.0.2.2');assert.deepEqual(Object.keys(usage.rows[0]).sort(),['ip','key','time']);
  assert.equal((await createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test')).id,one.id,'重试相同请求不重复扣次');
  await assert.rejects(()=>createOpinionJob(key.id,'test','test.xlsx',bytes,randomUUID(),'_default/Test'),/剩余次数/);
  await assert.rejects(()=>ownedJob(randomUUID(),one.id),/无权访问/);
  await startOpinionJob(key.id,one.id,'preview');d=await wait(one.id);assert.equal(d.items[0].state,'已预览');
  await startOpinionJob(key.id,one.id,'import');d=await wait(one.id);assert.equal(d.items[0].state,'成功');assert.equal(patches,1);assert.equal(JSON.parse(attrs.checklistResultData as string)['1']['original-template-uuid'].attr.comment,'首次填写');
  await startOpinionJob(key.id,one.id,'import');await wait(one.id);assert.equal(patches,1,'同一成功项目不重复写入');
  const record=await opinionHistory({key:found.access_key.toLowerCase()});assert.ok(record.jobs);assert.equal(record.jobs.find(j=>j.id===one.id)?.success_count,1);
  assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,0,'历史查询不改变额度');
  const other=await createTicket(validateTicket({type:'opinion-access',applicantName:'隔离测试',employeeId:'K002'}),'integration-test');await decideTicket(other.id,'已处理','批准',admin,1);const otherKey=(await lookupTicket(other.trackingCode,'K002','opinion-access')).access_key;
  await assert.rejects(()=>opinionHistory({key:otherKey,job:one.id}),/此密钥下没有/);
  await decideTicket(ticket.id,'已处理','重复保存',admin,1);assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,0);
  await decideTicket(ticket.id,'已驳回','停用',admin,undefined);await assert.rejects(()=>requireActiveKey(key.id),/已停用/);assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).access_key,null);
  history=await processingHistory({type:'opinion-access',sort:'time',order:'asc'});assert.deepEqual(history.rows.filter(r=>r.ticket_id===ticket.id).map(r=>r.status),['已处理','已处理','已驳回']);
  assert.ok((await opinionHistory({key:record.key.code})).total>=2,'停用密钥仍可由管理员查询历史');
  console.log('意见密钥集成测试通过：工单批准、大小写、失败不扣次、成功扣一次、并发重试、额度耗尽、隔离、首次意见写入和停用。');
 }finally{await new Promise<void>(r=>mock.close(()=>r()));await pool().end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
