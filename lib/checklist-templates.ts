import {connectionSettings,polarionClient,svnClient} from './connection-settings';
import {cacheKey,cachedRead} from './checklist/read-budget.js';
import {templateId} from './checklist/svn.js';
export async function globalChecklistTypes(refresh=false){
 const settings=await connectionSettings();
 return cachedRead(cacheKey(settings.url,String(settings.version),'','checklist-types','global'),60000,async()=>{
  const p=await polarionClient(),{body}=await p.request('/enumerations/~/checklistType/~');
  const options=body?.data?.attributes?.options;
  if(!Array.isArray(options))throw Error('全局 checklistType 枚举格式无效');
  const seen=new Set<string>();return options.map((option:unknown)=>{
   if(!option||typeof option!=='object')throw Error('全局检查单名称格式无效');
   const value=option as {id:unknown;name:unknown},id=templateId(value.id as string);
   if(seen.has(id))throw Error('全局检查单类型 ID 重复');seen.add(id);
   return {id,title:typeof value.name==='string'?value.name:id};
  });
 },refresh);
}
export async function globalChecklistTemplate(id:string,refresh=false,catalogue?:ReadonlyArray<{id:string}>){
 templateId(id);const settings=await connectionSettings();
 return cachedRead(cacheKey(settings.effectiveSvnUrl,String(settings.version),'','checklist-template',id),30000,async()=>{
  if(!(catalogue??await globalChecklistTypes(refresh)).some(t=>t.id===id))throw Error(`全局 checklistType 中没有检查单类型 ${id}`);
  return (await svnClient()).template(id);
 },refresh);
}
