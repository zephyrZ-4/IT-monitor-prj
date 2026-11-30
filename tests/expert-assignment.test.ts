import test from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {parseExpertSheets,parseExpertWorkbook,mapExpertInputs,type SheetLayout,type ExpertInput} from '../lib/expert-assignment';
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
