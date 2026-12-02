import type { OpinionRule } from './checklist/mapping.js';
import {commonOpinionRule,editableOpinionRules} from './opinion-policy';
export type EditorRule=Omit<OpinionRule,'checklistTemplates'|'checklistTypeIds'>;
export function editOpinionRules(rules:OpinionRule[]):EditorRule[]{return structuredClone(editableOpinionRules(rules));}
export function saveEditedRules(rules:EditorRule[]):OpinionRule[]{return rules.map(rule=>commonOpinionRule({...rule,type:rule.type.trim(),assessorField:rule.assessorField?.trim()||'countMember'}));}
export function newOpinionRule():EditorRule{return {project:'*',type:'*',assessorField:'countMember',statuses:[],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'}};}
