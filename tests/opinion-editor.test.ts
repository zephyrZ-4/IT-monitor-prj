import test from 'node:test';
import assert from 'node:assert/strict';
import {editOpinionRules,saveEditedRules,newOpinionRule} from '../lib/opinion-editor';
import type {OpinionRule} from '../lib/checklist/mapping.js';
const initial:OpinionRule[]=[{project:'test',type:'hardwareRequirement',assessorField:'countMember',statuses:['reviewed'],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'},checklistTemplates:{'1':[{row_type:'group',group:'原分组',select:'保留'},{row_type:'item',uuid:'original-uuid',number:'01',checkitem:'检查项',checkpoint:'第一行\n第二行',character:'角色',select:'保留',group:'原分组'}]}}];
test('可视化配置往返保留原 UUID、分组、额外字段和换行',()=>{const editor=editOpinionRules(initial);assert.deepEqual(saveEditedRules(editor),initial);editor[0].templates[0].rows[1].checkitem='已修改';assert.equal(initial[0].checklistTemplates!['1'][1].checkitem,'检查项');const saved=saveEditedRules(editor);assert.equal(saved[0].checklistTemplates!['1'][1].uuid,'original-uuid');assert.equal(saved[0].checklistTemplates!['1'][1].number,'01');});
test('可视化配置拒绝空或重复的模板类型，避免保存时覆盖其他模板',()=>{const editor=editOpinionRules(initial);editor[0].templates.push({typeId:' 1 ',rows:[]});assert.throws(()=>saveEditedRules(editor),/重复/);editor[0].templates[1].typeId='';assert.throws(()=>saveEditedRules(editor),/不能为空/);});
test('新增规则默认不开放任何工作项状态，支持删除全部规则',()=>{const rule=newOpinionRule();assert.deepEqual(rule.statuses,[]);assert.deepEqual(rule.expertStates,['DRAFT']);assert.deepEqual(saveEditedRules([]),[]);});
