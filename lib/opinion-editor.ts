import type { OpinionRule } from './checklist/mapping.js';
export type TemplateRow=Record<string,string>;
export type EditorTemplate={typeId:string;rows:TemplateRow[]};
export type EditorRule=Omit<OpinionRule,'checklistTemplates'>&{templates:EditorTemplate[]};
export function editOpinionRules(rules:OpinionRule[]):EditorRule[]{return structuredClone(rules).map(({checklistTemplates,...rule})=>({...rule,templates:Object.entries(checklistTemplates||{}).map(([typeId,rows])=>({typeId,rows}))}));}
export function saveEditedRules(rules:EditorRule[]):OpinionRule[]{return rules.map(({templates,...rule},index)=>{const seen=new Set<string>();const entries=templates.map(({typeId,rows})=>{const id=typeId.trim();if(!id)throw Error(`规则 ${index+1} 的检查单类型不能为空`);if(seen.has(id))throw Error(`规则 ${index+1} 的检查单类型 ${id} 重复`);seen.add(id);return [id,rows] as const;});return {...rule,project:rule.project.trim(),type:rule.type.trim(),assessorField:rule.assessorField?.trim()||'countMember',checklistTemplates:Object.fromEntries(entries)};});}
export function newOpinionRule():EditorRule{return {project:'',type:'',assessorField:'countMember',statuses:[],expertStates:['DRAFT'],setDraft:false,resultMap:{ok:'ok',nok:'nok',na:'na'},templates:[]};}
