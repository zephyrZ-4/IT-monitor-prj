import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {parseExpertSheets,parseExpertWorkbook,mapExpertInputs,type SheetLayout,type ExpertInput} from '../lib/expert-assignment';
import {demoSession,createDemoTask,previewDemoTask,importDemoTask,selectDemoTask} from '../lib/expert-demo';
const sheet=(matrix:unknown[][],merges:string[]=[]):SheetLayout=>({rows:matrix.map((values,i)=>({number:i+1,values:[undefined,...values]})),merges});
const roleSheet=()=>sheet([['角色','部门','工号','角色','部门','工号'],['验证1','2101','001','设计1','2101','002']]);
test('重复分配按工号去重，编号合并单元格和多组角色映射可识别',()=>{
 const plan=parseExpertSheets(sheet([['安排'],['编号',1,2,3,null],['itemId','验证工程师','验证工程师','需求工程师','设计工程师'],['REQ-1','验证1','验证1','验证1','设计1']],['D2:E2']),roleSheet());
 assert.equal(plan.columns.length,4);assert.equal(plan.columns[3].check,'3');
 assert.equal(plan.items[0].duplicates,1);assert.match(plan.items[0].errors.join(),/工号 001 角色冲突/);
 assert.equal(plan.items[0].assignments[0].userId,'001');assert.deepEqual(plan.items[0].assignments[0].checks,['1','2']);
});
test('缺失代号定位到源单元格，空工号和缺少检查编号拒绝解析',()=>{
 const plan=parseExpertSheets(sheet([[],['',1],['itemId','验证工程师'],['REQ-1','未知']]),roleSheet());assert.match(plan.items[0].errors[0],/B4.*未知/);
 assert.throws(()=>parseExpertSheets(sheet([[],['',1],['itemId','验证工程师']]),sheet([['角色','部门','工号'],['验证1','2101','']])),/必须同时填写/);
 assert.throws(()=>parseExpertSheets(sheet([[],[],['itemId','验证工程师']]),roleSheet()),/检查项目编号/);
});
test('同一代号可对应多个人，同工号同角色跨重复记录合并',()=>{
 const plan=parseExpertSheets(sheet([[],['',1],['itemId','验证工程师'],['REQ-1','验证1'],['REQ-1','验证1']]),sheet([['角色','部门','工号'],['验证1','2101','001，002'],['验证1','2101','001']]));
 assert.equal(plan.items.length,1);assert.equal(plan.items[0].assignments.length,2);assert.equal(plan.items[0].duplicates,2);assert.equal(plan.items[0].errors.length,0);
});
test('作用域、重复标识、账号不存在以及原有角色冲突均被拦截',()=>{
 const input:ExpertInput={itemId:'REQ-1',rows:[4],assignments:[{userId:'001',role:'验证工程师',checks:['1'],sources:['B4']}],errors:[],duplicates:0};
 const wi={id:'W1',itemId:'REQ-1',title:'测试',type:'test',status:'draft',experts:[{userId:'001',role:'设计工程师'}],revision:1};
 const plan=mapExpertInputs([input],[wi],'other',new Set(),new Set(['验证工程师']))[0];assert.equal(plan.selected,false);assert.match(plan.errors.join(),/工作项类型/);assert.match(plan.errors.join(),/不存在/);assert.match(plan.errors.join(),/原有角色/);
 assert.match(mapExpertInputs([input],[],'test',new Set(['001']),new Set(['验证工程师']))[0].errors.join(),/匹配 0/);
 assert.match(mapExpertInputs([input],[wi,{...wi,id:'W2'}],'test',new Set(['001']),new Set(['验证工程师']))[0].errors.join(),/匹配 2/);
 assert.equal(wi.experts[0].role,'设计工程师');
});
test('实际双 Sheet 样例可解析并保留前导零；混合类型和文档外标识被拦截',async()=>{
 const data=await parseExpertWorkbook(resolve('public/examples/expert-assignment-demo.xlsx'));
 assert.equal(data.items.length,8);assert.equal(data.aliasCount,6);assert.equal(data.columns.length,6);assert.equal(data.columns[4].check,'4');
 const normal=data.items.find(i=>i.itemId==='DEMO-VP-0001')!;assert.equal(normal.assignments.length,3);assert.equal(normal.duplicates,3);assert.equal(normal.assignments[0].userId,'001');
 const {session}=demoSession(),task=createDemoTask(session,{...data,filename:'demo.xlsx',project:'demo-chip',document:'_default/physical-test',type:'PhysicalTestRule'});
 assert.equal(task.plans.filter(p=>p.selected).length,2);assert.equal(task.plans.filter(p=>p.errors.length).length,6);
 assert.throws(()=>importDemoTask(session,task),/预览/);
 const before=session.documents[0].items[0].experts;assert.equal(before.length,0);
 previewDemoTask(session,task);importDemoTask(session,task);assert.equal(task.plans.filter(p=>p.state==='导入成功').length,2);assert.equal(session.documents[0].items[0].experts.length,3);
 const other=demoSession().session;assert.equal(other.documents[0].items[0].experts.length,0,'浏览器会话之间隔离');
 selectDemoTask(task,{all:true,selected:true});assert.equal(task.plans.filter(p=>p.selected).length,0,'成功和拦截项均不能重复选入');
});
test('已有专家保留、重复导入无变化、过期预览不得覆盖更新',()=>{
 const {session}=demoSession(),input:ExpertInput={itemId:'DEMO-VP-0004',rows:[4],assignments:[{userId:'003',role:'需求工程师',checks:['1'],sources:['B4']}],errors:[],duplicates:0};
 const setup={filename:'demo.xlsx',project:'demo-chip',document:'_default/physical-test',type:'VerificationProcedure',items:[input],inputRows:1,aliasCount:1};
 const first=createDemoTask(session,setup),second=createDemoTask(session,setup);previewDemoTask(session,first);previewDemoTask(session,second);importDemoTask(session,second);importDemoTask(session,first);
 assert.equal(first.plans[0].state,'需重新预览');assert.equal(session.documents[0].items[3].experts.length,3);assert.ok(session.documents[0].items[3].experts.some(e=>e.userId==='006'));
 const third=createDemoTask(session,setup);previewDemoTask(session,third);importDemoTask(session,third);assert.equal(third.plans[0].state,'无变化');
 assert.throws(()=>createDemoTask(session,{...setup,document:'_default/empty'}),/不包含工作项/);
});
