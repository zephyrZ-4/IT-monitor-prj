import {randomUUID} from 'node:crypto';
import {hash} from './checklist/mapping.js';
import {mapExpertInputs,type ExpertInput,type ExpertPlan,type ExpertWorkItem} from './expert-assignment';
export const expertDemoEnabled=()=>process.env.EXPERT_DEMO_MODE==='true';
export const demoProjects=[{id:'demo-chip',title:'芯片验证项目（演示）'},{id:'demo-system',title:'系统验证项目（演示）'}];
const typeLabels:Record<string,string>={PhysicalTestRule:'物理测试规程',VerificationProcedure:'验证规程',heading:'标题'};
const roles=['验证工程师','需求工程师','设计工程师'];
const users=['001','002','003','004','005','006'];
function fixture():DemoDocument[]{return [
 {project:'demo-chip',id:'_default/physical-test',title:'功能仿真测试规程',items:[
  {id:'DEMO-1',itemId:'DEMO-VP-0001',title:'芯片复位初始化',type:'PhysicalTestRule',status:'draft',experts:[],revision:1},
  {id:'DEMO-2',itemId:'DEMO-VP-0002',title:'配置表加载检查',type:'PhysicalTestRule',status:'draft',experts:[],revision:1},
  {id:'DEMO-3',itemId:'DEMO-VP-0003',title:'FLASH 写入验证',type:'PhysicalTestRule',status:'draft',experts:[],revision:1},
  {id:'DEMO-4',itemId:'DEMO-VP-0004',title:'已有专家的验证规程',type:'VerificationProcedure',status:'draft',experts:[{userId:'001',role:'验证工程师'},{userId:'006',role:'设计工程师'}],revision:1},
  {id:'DEMO-5',itemId:'DEMO-VP-0005',title:'中断处理验证',type:'PhysicalTestRule',status:'draft',experts:[],revision:1},
  {id:'DEMO-6',itemId:'DEMO-VP-0006',title:'章节标题',type:'heading',status:'draft',experts:[],revision:1},
 ]},
 {project:'demo-chip',id:'_default/other',title:'另一份验证文档',items:[{id:'DEMO-101',itemId:'DEMO-VP-0101',title:'其他文档中的规程',type:'PhysicalTestRule',status:'draft',experts:[],revision:1}]},
 {project:'demo-chip',id:'_default/empty',title:'空文档（用于拦截测试）',items:[]},
 {project:'demo-system',id:'_default/system',title:'系统验证规程',items:[{id:'SYS-1',itemId:'SYS-VP-0001',title:'系统上电验证',type:'VerificationProcedure',status:'draft',experts:[],revision:1}]},
 ];}
type DemoDocument={project:string;id:string;title:string;items:ExpertWorkItem[]};
export type DemoTask={id:string;filename:string;project:string;document:string;documentTitle:string;type:string;createdAt:string;inputRows:number;aliasCount:number;plans:ExpertPlan[];events:{at:string;message:string}[]};
type Session={expires:number;documents:DemoDocument[];tasks:Map<string,DemoTask>};
declare global {var expertDemoSessions:Map<string,Session>|undefined;}
const sessions=():Map<string,Session>=>global.expertDemoSessions??=new Map<string,Session>();
export function demoSession(token?:string):{id:string;session:Session}{
 const store=sessions();for(const [id,s] of store)if(s.expires<Date.now())store.delete(id);
 if(token&&store.has(token)){const s=store.get(token)!;s.expires=Date.now()+3600000;return {id:token,session:s};}
 if(store.size>=50)throw Error('演示会话过多，请稍后重试');
 const id=randomUUID(),session={expires:Date.now()+3600000,documents:fixture(),tasks:new Map<string,DemoTask>()};store.set(id,session);return {id,session};
}
function documentFor(session:Session,project:string,document:string,type:string){
 const d=session.documents.find(d=>d.project===project&&d.id===document);if(!d)throw Error('请选择有效的项目和文档');
 if(!d.items.length)throw Error('文档不包含工作项，不能映射');
 if(type==='heading'||!d.items.some(i=>i.type===type))throw Error('文档中没有所选类型的可分配工作项');return d;
}
export function demoContext(session:Session){return {demo:true,projects:demoProjects,documents:session.documents.map(d=>({project:d.project,id:d.id,title:d.title,total:d.items.length,types:[...new Set(d.items.map(i=>i.type))].map(id=>({id,title:typeLabels[id]||id,count:d.items.filter(i=>i.type===id).length,supported:id!=='heading'}))})),roles,users};}
export function createDemoTask(session:Session,input:{filename:string;project:string;document:string;type:string;items:ExpertInput[];inputRows:number;aliasCount:number}){
 if(session.tasks.size>=20)throw Error('当前演示最多保留 20 个任务，请重置演示数据');
 if(input.items.length>5000)throw Error('本地演示单次最多支持 5000 个工作项');
 const doc=documentFor(session,input.project,input.document,input.type),plans=mapExpertInputs(input.items,doc.items,input.type,new Set(users),new Set(roles));
 const task:DemoTask={id:randomUUID(),filename:input.filename,project:input.project,document:input.document,documentTitle:doc.title,type:input.type,createdAt:new Date().toISOString(),inputRows:input.inputRows,aliasCount:input.aliasCount,plans,events:[]};
 task.events.push({at:new Date().toISOString(),message:`解析 ${input.inputRows} 行，匹配 ${plans.length} 个标识，其中 ${plans.filter(p=>p.errors.length).length} 个被拦截`});session.tasks.set(task.id,task);return task;
}
export function demoTask(session:Session,id:string){const task=session.tasks.get(id);if(!task)throw Error('任务不存在或演示会话已失效，请重新上传');return task;}
export function selectDemoTask(task:DemoTask,input:{all?:boolean;itemId?:string;selected?:boolean}){
 if(typeof input.selected!=='boolean')throw Error('请选择工作项');
 for(const p of task.plans)if(input.all||p.itemId===input.itemId)p.selected=input.selected&&!p.errors.length&&!['导入成功','无变化'].includes(p.state);return task;
}
const snapshot=(wi:ExpertWorkItem)=>hash({id:wi.id,itemId:wi.itemId,type:wi.type,revision:wi.revision,experts:wi.experts});
const snapshots=new WeakMap<ExpertPlan,string>();
export function previewDemoTask(session:Session,task:DemoTask){
 const doc=documentFor(session,task.project,task.document,task.type),selected=task.plans.filter(p=>p.selected);if(!selected.length)throw Error('请先选择可处理的工作项');
 for(const p of selected){
  const mapped=mapExpertInputs([{itemId:p.itemId,rows:p.rows,assignments:p.assignments,errors:[],duplicates:p.duplicates}],doc.items,task.type,new Set(users),new Set(roles))[0];
  Object.assign(p,mapped);if(p.errors.length){p.selected=false;continue;}
  p.state='已预览';snapshots.set(p,snapshot(doc.items.find(i=>i.id===p.id)!));
 }
 task.events.unshift({at:new Date().toISOString(),message:`已预览 ${selected.length} 个工作项，保留原有专家，新增名单等待确认`});return task;
}
export function importDemoTask(session:Session,task:DemoTask){
 const doc=documentFor(session,task.project,task.document,task.type),selected=task.plans.filter(p=>p.selected);if(!selected.length)throw Error('请先选择并预览工作项');
 if(selected.some(p=>!['已预览','导入成功','无变化'].includes(p.state)||p.errors.length))throw Error('所选项存在未预览或被拦截的工作项，请重新预览');
 let count=0;
 for(const p of selected){
  if(['导入成功','无变化'].includes(p.state))continue;
  if(p.state!=='已预览'||p.errors.length)throw Error('所选项存在未预览或被拦截的工作项，请重新预览');
  const wi=doc.items.find(i=>i.id===p.id&&i.itemId===p.itemId&&i.type===task.type);
  if(!wi||snapshots.get(p)!==snapshot(wi)){p.state='需重新预览';p.errors=['预览后工作项或专家已变化，请重新上传或预览'];p.selected=false;continue;}
  if(p.additions){wi.experts=structuredClone(p.after);wi.revision++;p.state='导入成功';count++;}else p.state='无变化';
  p.selected=false;
 }
 task.events.unshift({at:new Date().toISOString(),message:`模拟导入完成：${count} 个工作项增加了专家；未连接或修改真实 Polarion`});return task;
}
export function resetDemoSession(session:Session){session.documents=fixture();session.tasks.clear();}
