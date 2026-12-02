import test from 'node:test';
import assert from 'node:assert/strict';
import {editOpinionRules,saveEditedRules,newOpinionRule} from '../lib/opinion-editor';
import {validateRules,type OpinionRule} from '../lib/checklist/mapping.js';
const initial:OpinionRule[]=[{project:'test',type:'hardwareRequirement',assessorField:'countMember',statuses:['reviewed'],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'},checklistTemplates:{'1':[{row_type:'group',group:'原分组',select:'保留'},{row_type:'item',uuid:'original-uuid',number:'01',checkitem:'检查项',checkpoint:'第一行\n第二行',character:'角色',select:'保留',group:'原分组'}]}}];
test('后台只保存通用写入规则，项目及模板选择属于任务，旧设置原数据不变',()=>{const editor=editOpinionRules(initial),saved=saveEditedRules(editor);assert.equal(saved[0].project,'*');assert.equal(saved[0].checklistTypeIds,undefined);assert.equal(saved[0].checklistTemplates,undefined);assert.equal(initial[0].checklistTemplates!['1'][1].uuid,'original-uuid');assert.equal(initial[0].project,'test');assert.deepEqual(editOpinionRules(saved),editor);});
test('相同历史项目规则合并，不同历史规则保留供管理员解决冲突',()=>{assert.equal(editOpinionRules([...initial,{...initial[0],project:'other'}]).length,1);const conflict=editOpinionRules([...initial,{...initial[0],project:'other',statuses:['draft']}]);assert.equal(conflict.length,2);assert.throws(()=>validateRules(saveEditedRules(conflict)),/不能重复/);});
test('新增规则默认不开放任何工作项状态，支持删除全部规则',()=>{const rule=newOpinionRule();assert.deepEqual(rule.statuses,[]);assert.deepEqual(rule.expertStates,['DRAFT']);assert.deepEqual(saveEditedRules([]),[]);});
