import type {OpinionRule} from './checklist/mapping.js';
// Projects and documents are task inputs; policies describe the workflow of a type across projects.
export function commonOpinionRule(rule:OpinionRule):OpinionRule{
 return {project:'*',type:rule.type,statuses:[...rule.statuses],expertStates:[...rule.expertStates],setDraft:rule.setDraft,resultMap:{...rule.resultMap},assessorField:rule.assessorField||'countMember'};
}
function signature(rule:OpinionRule){const common=commonOpinionRule(rule);return JSON.stringify({...common,statuses:[...common.statuses].sort(),expertStates:[...common.expertStates].sort(),resultMap:Object.fromEntries(Object.entries(common.resultMap).sort(([a],[b])=>a.localeCompare(b)))});}
export function ruleForType(type:string,rules:OpinionRule[]):OpinionRule|undefined{
 if(!type||type==='heading')return;
 const exact=rules.filter(r=>r.type===type),matches=exact.length?exact:rules.filter(r=>r.type==='*');
 const global=matches.filter(r=>r.project==='*'),candidates=global.length?global:matches;
 if(!candidates.length)return;
 if(new Set(candidates.map(signature)).size>1)throw Error(`工作项类型 ${type} 存在不同的历史项目规则，请管理员合并为通用规则`);
 return commonOpinionRule(candidates[0]);
}
export function editableOpinionRules(rules:OpinionRule[]):OpinionRule[]{
 const seen=new Set<string>();return rules.map(commonOpinionRule).filter(r=>{const key=signature(r);if(seen.has(key))return false;seen.add(key);return true;});
}
export function workItemChecklistType(value:unknown):string{
 if(Array.isArray(value)){if(value.length!==1)throw Error('工作项检查单类型为空或不唯一');value=value[0];}
 if(typeof value!=='string'||!value)throw Error('工作项尚未选择检查单类型');return value;
}
export function requireTaskTemplate(value:unknown,selected:string){
 const actual=workItemChecklistType(value);
 if(actual!==selected)throw Error(`工作项检查单类型 ${actual} 与任务选择的模板 ${selected} 不一致，已拦截`);
 return actual;
}
