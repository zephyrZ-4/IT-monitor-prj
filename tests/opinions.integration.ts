import {saveConnectionSettings,connectionSettings,polarionClient} from '../lib/connection-settings';
import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {opinionSchema} from '../lib/opinion-schema';
import ExcelJS from 'exceljs';
import {ensureSchema,pool} from '../lib/db';
import {validateTicket,createTicket,lookupTicket} from '../lib/tickets';
import {decideTicket,loginOpinionKey,requireActiveKey} from '../lib/opinion-keys';
import {readOpinionSpeed,saveOpinionSpeed,createOpinionJob,opinionJobItems,startOpinionJob,ownedJob,saveOpinionRules,opinionDocumentScope,opinionProjects,opinionDocuments,deleteOpinionJob} from '../lib/opinions';
import {opinionHistory} from '../lib/opinion-history';
import {polarionHistory} from '../lib/polarion-history';
async function processingHistory(_filters:Record<string,string>){return {rows:(await pool().query("SELECT ticket_id,previous_status,status FROM ticket_processing_history WHERE ticket_type='opinion-access' ORDER BY handled_at,id")).rows};}
async function main(){
 assert.match(process.env.DB_NAME||'',/^cluster_monitor_test_/,'必须使用独立测试数据库');
 let dropRead=true,blockVerification=false;
 let patches=0,revision=1,empty=false,svnDenied=false;
 let denySecond=false,reads=[0,0,0];
 let template=[{uuid:'original-template-uuid',number:'1',checkitem:'检查项',checkpoint:'原模板'}];
 let attrs:Record<string,unknown>={id:'WI-1',title:'初次意见测试',type:'hardwareRequirement',status:'reviewed',itemId:'REQ-1',checklistType:'1'};
 let secondResult:unknown,failFirst=false;
 const mock=http.createServer(async(req,res)=>{
  if(((blockVerification&&patches===2)||(failFirst&&patches>=3))&&req.method==='GET'&&req.url?.includes('/WI-1')){req.socket.destroy();return;}
  if(dropRead&&req.url?.includes('/WI-1')&&req.method==='GET'){dropRead=false;req.socket.destroy();return;}
  res.setHeader('Content-Type','application/json');res.setHeader('ETag',`"${revision}"`);
  if(req.url?.startsWith('/repo/')){assert.equal(req.method,'GET');assert.equal(req.headers.authorization,'Basic '+Buffer.from('svn-reader:svn-secret').toString('base64'));const second=req.url.endsWith('/2');reads[second?2:1]++;if(svnDenied||(second&&denySecond)){res.statusCode=401;res.end('拒绝');return;}res.end(JSON.stringify(second?[{...template[0],uuid:'second-uuid',checkitem:'第二模板检查项'}]:template));return;}
  if(req.url?.includes('/enumerations/')){res.end(JSON.stringify({data:{attributes:{options:[{id:'1',name:'全局模板'},{id:'2',name:'另一检查单'}]}}}));return;}
  const url=new URL(req.url!,'http://mock');
  if(url.pathname==='/polarion/rest/v1/projects'){res.end(JSON.stringify({data:[{id:'test',attributes:{name:'项目一'}},{id:'second',attributes:{name:'项目二'}}]}));return;}
  if(url.pathname==='/polarion/rest/v1/projects/second/documents'){res.end(JSON.stringify({data:[{id:'second/_default/Other',attributes:{title:'项目二文档'}}]}));return;}
  if(req.url?.includes('/documents/Test')){res.end(JSON.stringify({data:{id:'test/_default/Test',attributes:{title:'测试文档'}}}));return;}
  if(req.method==='PATCH'){assert.equal(req.headers['if-match'],`"${revision}"`);let b='';for await(const chunk of req)b+=chunk;if(req.url?.includes('/WI-3'))secondResult=JSON.parse(b).data.attributes.checklistResultData;else attrs={...attrs,...JSON.parse(b).data.attributes};patches++;revision++;req.socket.destroy();}
  else{const data={type:'workitems',id:'test/WI-1',attributes:attrs,relationships:{module:{data:{type:'documents',id:'test/_default/Test'}},countMember:{data:[{type:'users',id:'1'}]}}};const extra={...data,id:'test/WI-2',attributes:{...attrs,id:'WI-2',itemId:'REQ-BLOCKED',type:'unsupported'}};
   const query=new URL(req.url!,'http://mock').searchParams.get('query')||'';
   const wrong={...data,id:'test/WI-3',attributes:{...attrs,id:'WI-3',itemId:'REQ-WRONG',checklistType:'2',checklistResultData:secondResult}};
   if(query.includes('w.C_TYPE=')){const values=empty?[]:query.includes("w.C_TYPE='unsupported'")?[extra]:[data,wrong];res.end(JSON.stringify({data:values,meta:{totalCount:values.length}}));return;}
   res.end(JSON.stringify({data:req.url?.includes('/WI-1')?data:req.url?.includes('/WI-3')?wrong:empty?[]:[data,extra,wrong]}));}
 });await new Promise<void>(r=>mock.listen(0,'0.0.0.0',r));process.env.POLARION_URL=`http://127.0.0.1:${(mock.address() as {port:number}).port}`;process.env.POLARION_TOKEN='mock';
 try{
  await ensureSchema();await saveConnectionSettings({url:process.env.POLARION_URL,itemIdField:'itemId',pat:process.env.POLARION_TOKEN,version:(await connectionSettings()).version},(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id);const admin=(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id;
  assert.equal((await readOpinionSpeed()).speed,'medium');
  await assert.rejects(saveOpinionSpeed('invalid'));
  await saveOpinionSpeed('fast');
  assert.equal((await readOpinionSpeed()).speed,'fast');
  await saveOpinionSpeed('medium');
  const ticket=await createTicket(validateTicket({type:'opinion-access',applicantName:'额度测试',employeeId:'K001'}),'integration-test');
  let found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.equal(found.access_key,null);
  await decideTicket(ticket.id,'已处理','批准',admin,1);found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.match(found.access_key,/^[A-Z0-9]{8}$/);assert.equal(found.remaining,1);
  let history=await processingHistory({type:'opinion-access',sort:'time',order:'asc'});assert.equal(history.rows.filter(r=>r.ticket_id===ticket.id).length,1);assert.equal(history.rows.find(r=>r.ticket_id===ticket.id)?.previous_status,'待处理');
  await assert.rejects(()=>decideTicket(ticket.id,'已处理','无效次数',admin,0));history=await processingHistory({type:'opinion-access'});assert.equal(history.rows.filter(r=>r.ticket_id===ticket.id).length,1,'失败操作不能留下成功处理历史');
  const key=(await pool().query('SELECT * FROM opinion_keys WHERE ticket_id=$1',[ticket.id])).rows[0];
  assert.ok(await loginOpinionKey(found.access_key.toLowerCase(),'integration-test'));
  await saveConnectionSettings({url:process.env.POLARION_URL,itemIdField:'itemId',svnUsername:'svn-reader',svnPassword:'svn-secret',version:(await connectionSettings()).version},admin);
  const savedRules=await saveOpinionRules([{project:'legacy-project-only',type:'hardwareRequirement',statuses:['reviewed'],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'},assessorField:'countMember'}]);assert.equal(savedRules[0].project,'*');
  assert.deepEqual((await opinionProjects()).map(p=>p.id),['test','second']);assert.equal((await opinionDocuments('second')).documents[0].id,'_default/Other');
  async function wait(id:string){for(let i=0;i<400;i++){const result=await opinionJobItems(key.id,id,0);if(!['解析中','匹配中','预览中','导入中'].includes(result.job.state))return result;await new Promise(r=>setTimeout(r,30));}throw Error('任务超时');}
  const scope=await opinionDocumentScope('test','_default/Test');assert.equal(scope.eligible,2);assert.deepEqual(scope.extra,{unsupported:1});
  await assert.rejects(()=>createOpinionJob(key.id,'test','missing.xlsx',Buffer.from('x'),randomUUID(),'_default/Test'),/选择检查单模板/);
  await assert.rejects(()=>createOpinionJob(key.id,'test','unknown.xlsx',Buffer.from('x'),randomUUID(),'_default/Test','test','missing'),/模板不存在/);
  svnDenied=true;await assert.rejects(()=>createOpinionJob(key.id,'test','denied.xlsx',Buffer.from('x'),randomUUID(),'_default/Test','test','1'),/SVN/);svnDenied=false;assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,1);
  empty=true;await (await polarionClient()).documentSummary('test','_default/Test',{refresh:true});await assert.rejects(()=>createOpinionJob(key.id,'test','empty.xlsx',Buffer.from('x'),randomUUID(),'_default/Test','test','1'),/不包含工作项/);empty=false;await (await polarionClient()).documentSummary('test','_default/Test',{refresh:true});
  const bad=await createOpinionJob(key.id,'test','bad.xlsx',Buffer.from('invalid excel'),randomUUID(),'_default/Test','test','1');let d=await wait(bad.id);assert.equal(d.job.state,'失败');assert.equal(d.job.charged,false);found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.equal(found.remaining,1);
  await deleteOpinionJob(key.id,bad.id);await assert.rejects(()=>ownedJob(key.id,bad.id),/不存在/);const deleted=await opinionHistory({key:found.access_key.toLowerCase(),job:bad.id});assert.ok('job' in deleted&&deleted.job.deleted_at,'用户删除任务仍保留管理员核验记录');
  const wb=new ExcelJS.Workbook(),sheet=wb.addWorksheet('意见');sheet.addRow(['需求标识','编号','评审结果','评审专家','检查说明']);sheet.addRow(['REQ-1',1,'OK','1','首次填写']);sheet.addRow(['REQ-BLOCKED',1,'OK','1','不支持类型']);sheet.addRow(['REQ-OUTSIDE',1,'OK','1','不在文档']);sheet.addRow(['REQ-WRONG',1,'OK','1','模板不一致']);const bytes=Buffer.from(await wb.xlsx.writeBuffer());
  reads=[0,0,0];
  const mixed=await createOpinionJob(key.id,'test','mixed.xlsx',bytes,randomUUID(),'_default/Test','test',null);
  d=await wait(mixed.id);
  assert.deepEqual(reads,[0,1,1],JSON.stringify(d));
  assert.equal(d.types.length,2);
  assert.equal((await opinionJobItems(key.id,mixed.id,0,false,'2')).items[0].matched_title,'另一检查单');
  await startOpinionJob(key.id,mixed.id,'preview');d=await wait(mixed.id);
  assert.equal(d.items.filter(x=>x.state==='已预览').length,2,JSON.stringify(d));
  assert.deepEqual(reads,[0,2,2]);
  attrs.checklistType='2';
  await startOpinionJob(key.id,mixed.id,'preview');d=await wait(mixed.id);
  assert.match(d.items.find(x=>x.item==='REQ-1').error,/重新匹配/);
  attrs.checklistType='1';
  denySecond=true;
  await startOpinionJob(key.id,mixed.id,'match');d=await wait(mixed.id);denySecond=false;
  assert.equal(d.items.find(x=>x.item==='REQ-1').state,'已匹配');
  assert.equal((await opinionJobItems(key.id,mixed.id,0,true,'2')).items[0].state,'匹配失败');
  await deleteOpinionJob(key.id,mixed.id);
  const requestId=randomUUID();const [one,two]=await Promise.all([createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test','192.0.2.2','1'),createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test','192.0.2.2','1')]);assert.equal(one.id,two.id);
  d=await wait(one.id);assert.equal(d.total,4,JSON.stringify(d));assert.equal(d.job.checklist_type,'1');assert.equal(d.job.checklist_title,'全局模板');assert.equal(d.items.find(i=>i.item==='REQ-1')?.state,'已匹配');assert.match(d.items.find(i=>i.item==='REQ-BLOCKED')?.error||'',/类型.*拦截/);assert.match(d.items.find(i=>i.item==='REQ-OUTSIDE')?.error||'',/文档内.*0/);assert.match(d.items.find(i=>i.item==='REQ-WRONG')?.error||'',/模板.*不一致/);assert.equal(d.items.filter(i=>i.selected).length,1);found=await lookupTicket(ticket.trackingCode,'K001','opinion-access');assert.equal(found.remaining,1);
  assert.equal((await polarionHistory({kind:'opinions',key:found.access_key})).total,0);
  assert.equal((await createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test','test','1')).id,one.id,'重试相同请求不重复扣次');
  await assert.rejects(()=>createOpinionJob(key.id,'test','test.xlsx',bytes,requestId,'_default/Test','test','2'),/同一上传请求/);
  const parallel=await createOpinionJob(key.id,'test','parallel.xlsx',bytes,randomUUID(),'_default/Test','test','1');
  await wait(parallel.id);
  await startOpinionJob(key.id,parallel.id,'preview');await wait(parallel.id);
  await assert.rejects(()=>ownedJob(randomUUID(),one.id),/无权访问/);
  await startOpinionJob(key.id,one.id,'preview');d=await wait(one.id);assert.equal(d.items[0].state,'已预览');
  attrs.checklistType='2';await startOpinionJob(key.id,one.id,'import');d=await wait(one.id);assert.match(d.items[0].error||'',/模板.*不一致/);assert.equal(patches,0);attrs.checklistType='1';await startOpinionJob(key.id,one.id,'preview');d=await wait(one.id);assert.equal(d.items[0].state,'已预览');
  template=[{...template[0],checkpoint:'模板已更新'}];await startOpinionJob(key.id,one.id,'import');d=await wait(one.id);assert.match(d.items[0].error||'',/模板.*变化/);assert.equal(patches,0);
  await startOpinionJob(key.id,one.id,'preview');d=await wait(one.id);assert.equal(d.items[0].state,'已预览');
  await startOpinionJob(key.id,parallel.id,'preview');await wait(parallel.id);
  assert.equal(dropRead,false);
  await Promise.all([one,parallel].map(j=>startOpinionJob(key.id,j.id,'import')));
  const completed=await Promise.all([one,parallel].map(j=>wait(j.id)));
  assert.equal(completed.filter(j=>j.job.charged).length,1);
  const winner=completed.find(j=>j.job.charged)!;
  assert.equal(winner.items[0].state,'成功');
  assert.equal(patches,1,'PATCH 回包丢失时仅回读核验');
  const usage=await polarionHistory({kind:'opinions',key:found.access_key});assert.equal(usage.total,1);assert.deepEqual(Object.keys(usage.rows[0]).sort(),['ip','key','time']);
  await assert.rejects(()=>createOpinionJob(key.id,'test','test.xlsx',bytes,randomUUID(),'_default/Test','test','1'),/剩余次数/);
  assert.equal(patches,1);assert.equal(JSON.parse(attrs.checklistResultData as string)['1']['original-template-uuid'].attr.comment,'首次填写');
  await startOpinionJob(key.id,winner.job.id,'import');await wait(winner.job.id);assert.equal(patches,1,'同一成功项目不重复写入');
  const record=await opinionHistory({key:found.access_key.toLowerCase()});assert.ok(record.jobs);assert.equal(record.jobs.find(j=>j.id===winner.job.id)?.success_count,1);
  assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,0,'历史查询不改变额度');
  await deleteOpinionJob(key.id,winner.job.id);await assert.rejects(()=>ownedJob(key.id,winner.job.id),/不存在/);
  const other=await createTicket(validateTicket({type:'opinion-access',applicantName:'隔离测试',employeeId:'K002'}),'integration-test');await decideTicket(other.id,'已处理','批准',admin,1);const otherKey=(await lookupTicket(other.trackingCode,'K002','opinion-access')).access_key;
  await assert.rejects(()=>opinionHistory({key:otherKey,job:one.id}),/此密钥下没有/);
  await decideTicket(ticket.id,'已处理','重复保存',admin,1);assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,0);
  await decideTicket(ticket.id,'已处理','增加额度',admin,2);
  sheet.getCell('E2').value='再次填写';
  const next=await createOpinionJob(key.id,'test','test.xlsx',Buffer.from(await wb.xlsx.writeBuffer()),randomUUID(),'_default/Test','test','1');
  await wait(next.id);
  await startOpinionJob(key.id,next.id,'preview');await wait(next.id);
  blockVerification=true;
  await startOpinionJob(key.id,next.id,'import');
  const interrupted=await wait(next.id);
  assert.ok(interrupted.job.pending_backup);
  assert.equal(interrupted.job.charged,false);
  await assert.rejects(()=>deleteOpinionJob(key.id,next.id),/核验/);
  // 0.6.4 stored only the job pointer. Simulate migration with an omitted original field.
  await pool().query("UPDATE opinion_items SET pending_id=NULL WHERE job=$1",[next.id]);
  await pool().query("UPDATE opinion_backups SET before_data=before_data #- '{attributes,checklistResultData}' WHERE job=$1",[next.id]);
  await pool().query(opinionSchema);
  assert.equal((await wait(next.id)).items[0].pending,true);
  blockVerification=false;
  await startOpinionJob(key.id,next.id,'import');
  const recovered=await wait(next.id);
  assert.equal(recovered.job.charged,true);
  assert.equal(recovered.items[0].state,'成功');
  assert.equal(patches,2);
  assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,0);
  await pool().query("UPDATE opinion_keys SET total_uses=3 WHERE id=$1",[key.id]);
  sheet.getCell('E2').value='隔离测试';
  sheet.addRow(['REQ-BAD',1,'INVALID','1','格式不正确']);
  const run=await createOpinionJob(key.id,'test','recover.xlsx',Buffer.from(await wb.xlsx.writeBuffer()),randomUUID(),'_default/Test','test',null);
  await wait(run.id);
  attrs.status='unsupported';
  await startOpinionJob(key.id,run.id,'preview');d=await wait(run.id);
  assert.equal(d.items.find(x=>x.item==='REQ-1').state,'预览失败');
  attrs.status='reviewed';
  await startOpinionJob(key.id,run.id,'match',{retry:true,item:'REQ-1'});await wait(run.id);
  await startOpinionJob(key.id,run.id,'preview',{retry:true});d=await wait(run.id);
  assert.equal(d.ready,2,JSON.stringify(d));
  failFirst=true;
  await startOpinionJob(key.id,run.id,'import',{retry:true});d=await wait(run.id);
  assert.equal(d.items.find(x=>x.item==='REQ-1').state,'待核验',JSON.stringify(d));
  assert.equal(d.items.find(x=>x.item==='REQ-WRONG').state,'成功',JSON.stringify(d));
  assert.equal(d.errors,4);
  assert.equal((await opinionJobItems(key.id,run.id,0,false,'',true)).items.length,4);
  assert.equal(d.job.charged,true);
  assert.equal(patches,4);
  failFirst=false;
  await startOpinionJob(key.id,run.id,'import');d=await wait(run.id);
  assert.equal(d.job.pending_backup,null);
  assert.equal(d.items.find(x=>x.item==='REQ-1').state,'成功');
  assert.equal(patches,4);
  assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).remaining,0);
  console.log('missing field, isolated retries, pending verification, error summary and once-only charge OK');
  await decideTicket(ticket.id,'已驳回','停用',admin,undefined);await assert.rejects(()=>requireActiveKey(key.id),/已停用/);assert.equal((await lookupTicket(ticket.trackingCode,'K001','opinion-access')).access_key,null);
  history=await processingHistory({type:'opinion-access',sort:'time',order:'asc'});assert.deepEqual(history.rows.filter(r=>r.ticket_id===ticket.id).map(r=>r.status),['已处理','已处理','已处理','已驳回']);
  assert.ok((await opinionHistory({key:record.key.code})).total>=2,'停用密钥仍可由管理员查询历史');
  console.log('意见密钥集成测试通过：工单批准、大小写、失败不扣次、成功扣一次、并发重试、额度耗尽、隔离、首次意见写入和停用。');
 }finally{await new Promise<void>(r=>mock.close(()=>r()));await pool().end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
