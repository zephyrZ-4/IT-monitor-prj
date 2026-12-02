import test from 'node:test';
import assert from 'node:assert/strict';
import {commonOpinionRule,ruleForType,requireTaskTemplate} from '../lib/opinion-policy';
import {mapChanges,type OpinionRule} from '../lib/checklist/mapping.js';
const rule:OpinionRule={project:'legacy-project',type:'hardwareRequirement',statuses:['reviewed'],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'}};
test('按类型的规则跨项目通用，专用规则优先，标题不开放',()=>{
 assert.equal(ruleForType('hardwareRequirement',[rule])?.project,'*');
 const universal={...rule,project:'*',type:'*',statuses:['draft']};assert.deepEqual(ruleForType('hardwareRequirement',[universal,rule])?.statuses,['reviewed']);assert.deepEqual(ruleForType('VerficaRule',[universal,rule])?.statuses,['draft']);assert.equal(ruleForType('heading',[universal]),undefined);assert.equal(ruleForType('other',[rule]),undefined);
 const conflict={...rule,project:'other',statuses:['draft']};assert.throws(()=>ruleForType(rule.type,[rule,conflict]),/不同的历史项目规则/);assert.deepEqual(ruleForType(rule.type,[rule,conflict,commonOpinionRule(rule)])?.statuses,['reviewed']);
});
test('任务模板须与实际工作项一致，缺失、多选和大小写不同都拦截',()=>{
 assert.equal(requireTaskTemplate('1','1'),'1');assert.equal(requireTaskTemplate(['1'],'1'),'1');assert.throws(()=>requireTaskTemplate(null,'1'),/尚未选择/);assert.throws(()=>requireTaskTemplate(['1','2'],'1'),/不唯一/);assert.throws(()=>requireTaskTemplate('other','1'),/不一致/);assert.throws(()=>requireTaskTemplate('RULE','rule'),/不一致/);
});
test('空意见按用户选定模板首次填写，已有意见也校验 UUID，保留原输入',()=>{
 const row={item:'REQ',user:'1',number:'01',result:'ok',comment:'意见'},template=[{uuid:'original-uuid',number:'01',checkitem:'原检查项'}],context={assessors:['1'],template,enforceTemplate:true};
 const result=mapChanges(null,[row],rule,context);assert.equal(JSON.parse(result.value as string)['1']['original-uuid'].attr.comment,'意见');
 const existing={'1':{__STATUS__:{attr:{state:'DRAFT'}},wrong:{column:{number:'01'},attr:{result:'na',comment:''}}}};
 assert.throws(()=>mapChanges(existing,[row],rule,context),/UUID.*不一致/);assert.equal(existing['1'].wrong.attr.comment,'');assert.throws(()=>mapChanges(null,[{...row,number:'missing'}],rule,context),/模板中不存在/);
});
