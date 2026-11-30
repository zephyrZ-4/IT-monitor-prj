import {readSheetLayout} from './checklist/excel-reader.js';
export type SheetLayout={rows:{number:number;values:unknown[]}[];merges:string[]};
export type Assignment={userId:string;role:string;checks:string[];sources:string[]};
export type ExpertInput={itemId:string;rows:number[];assignments:Assignment[];errors:string[];duplicates:number};
const text=(v:unknown)=>String(v??'').trim();
const parts=(v:string)=>v.split(/[,，;；、\r\n]+/).map(s=>s.trim()).filter(Boolean);
function address(ref:string){const m=/^([A-Z]+)([1-9]\d*)$/i.exec(ref);if(!m)throw Error('合并单元格地址无效：'+ref);let col=0;for(const c of m[1].toUpperCase())col=col*26+c.charCodeAt(0)-64;return {row:Number(m[2]),col};}
export function cellRef(row:number,col:number){let name='';for(let c=col;c>0;c=Math.floor((c-1)/26))name=String.fromCharCode(65+(c-1)%26)+name;return name+row;}
function sheetReader(sheet:SheetLayout){
 const rows=new Map(sheet.rows.map(r=>[r.number,r.values]));
 const merges=sheet.merges.map(ref=>{const [a,b]=ref.split(':');return {a:address(a),b:address(b||a)};});
 return {get(row:number,col:number){const value=text(rows.get(row)?.[col]);if(value)return value;const m=merges.find(m=>row>=m.a.row&&row<=m.b.row&&col>=m.a.col&&col<=m.b.col);return m?text(rows.get(m.a.row)?.[m.a.col]):'';},maxCol:Math.max(0,...sheet.rows.map(r=>r.values.length-1),...merges.map(m=>m.b.col))};
}
export function parseExpertSheets(schedule:SheetLayout,roles:SheetLayout){
 const first=sheetReader(schedule),second=sheetReader(roles),aliases=new Map<string,Set<string>>();
 const roleGroups:number[]=[];
 for(let c=1;c<=second.maxCol;c++)if(second.get(1,c)==='角色')roleGroups.push(c);
 if(!roleGroups.length)throw Error('分配角色：第 1 行没有“角色”表头');
 const peopleHeaders=new Set(['工号','人名','姓名','人员','账号','用户ID','用户 ID']);
 for(let group=0;group<roleGroups.length;group++){
  const c=roleGroups[group],end=roleGroups[group+1]||second.maxCol+1;
  let person=0;for(let p=c+1;p<end;p++)if(peopleHeaders.has(second.get(1,p))){person=p;break;}
  if(!person)throw Error(`分配角色 ${cellRef(1,c)} 后缺少“工号”或“人名”列`);
  for(const row of roles.rows.filter(r=>r.number>1)){
   const alias=second.get(row.number,c),value=second.get(row.number,person);if(!alias&&!value)continue;
   if(!alias||!value)throw Error(`分配角色第 ${row.number} 行：角色代号和工号必须同时填写（${cellRef(row.number,c)} / ${cellRef(row.number,person)}）`);
   const users=aliases.get(alias)||new Set<string>();for(const user of parts(value))users.add(user);aliases.set(alias,users);
  }
 }
 const columns:{column:number;check:string;role:string}[]=[];
 for(let c=2;c<=first.maxCol;c++){
  const check=first.get(2,c);if(!/^\d+$/.test(check))continue;
  const role=first.get(3,c);if(!role)throw Error(`评审工作安排 ${cellRef(3,c)} 缺少检查角色`);
  columns.push({column:c,check,role});
 }
 if(!columns.length)throw Error('评审工作安排：第 2 行没有检查项目编号');
 const items=new Map<string,ExpertInput>();let inputRows=0;
 for(const row of schedule.rows.filter(r=>r.number>=4)){
  const id=first.get(row.number,1),hasAssignments=columns.some(c=>first.get(row.number,c.column));if(!id&&!hasAssignments)continue;
  if(!id)throw Error(`评审工作安排 A${row.number} 缺少 itemId`);
  inputRows++;const item=items.get(id)||{itemId:id,rows:[],assignments:[],errors:[],duplicates:0};item.rows.push(row.number);items.set(id,item);
  for(const col of columns){
   const value=first.get(row.number,col.column);if(!value||['-','—'].includes(value))continue;
   for(const alias of parts(value)){
    const users=aliases.get(alias),source=`评审工作安排!${cellRef(row.number,col.column)}`;
    if(!users){item.errors.push(`${source}：分配角色中找不到“${alias}”`);continue;}
    for(const userId of users){
     const previous=item.assignments.find(a=>a.userId===userId);
     if(previous){
      if(previous.role!==col.role)item.errors.push(`工号 ${userId} 角色冲突：“${previous.role}”与“${col.role}”（${source}）`);
      else{item.duplicates++;if(!previous.checks.includes(col.check))previous.checks.push(col.check);previous.sources.push(source);}
     }else item.assignments.push({userId,role:col.role,checks:[col.check],sources:[source]});
    }
   }
  }
 }
 if(!items.size)throw Error('评审工作安排：第 4 行起没有工作项数据');
 for(const item of items.values())if(!item.assignments.length&&!item.errors.length)item.errors.push('该工作项没有分配任何专家');
 return {items:[...items.values()],inputRows,aliasCount:aliases.size,columns};
}
export async function parseExpertWorkbook(filename:string){
 const schedule=await readSheetLayout(filename,'评审工作安排'),roles=await readSheetLayout(filename,'分配角色');return parseExpertSheets(schedule,roles);
}
export type ExpertWorkItem={id:string;itemId:string;title:string;type:string;status:string;experts:{userId:string;role:string}[];revision:number};
export type ExpertPlan=ExpertInput&{id?:string;title?:string;status?:string;before:{userId:string;role:string}[];after:{userId:string;role:string}[];additions:number;revision?:number;state:string;selected:boolean;roleNames?:Record<string,string>};
export function mapExpertInputs(inputs:ExpertInput[],workitems:ExpertWorkItem[],type:string,users:Set<string>,roles:Set<string>):ExpertPlan[]{
 return inputs.map(input=>{
  const errors=[...input.errors],found=workitems.filter(w=>w.itemId===input.itemId);
  if(found.length!==1)errors.push(`所选文档内 itemId 匹配 ${found.length} 个工作项`);
  const wi=found.length===1?found[0]:undefined;
  if(wi&&wi.type!==type)errors.push(`工作项类型为 ${wi.type}，不属于所选类型 ${type}`);
  const before=(wi?.experts||[]).map(e=>({...e})),after=before.map(e=>({...e}));let additions=0;
  const existing=new Map<string,string>();for(const expert of before){if(existing.has(expert.userId)&&existing.get(expert.userId)!==expert.role)errors.push(`原有工号 ${expert.userId} 已有多个角色`);existing.set(expert.userId,expert.role);}
  for(const a of input.assignments){
   if(!users.has(a.userId))errors.push(`工号 ${a.userId} 不存在，请使用有效账号 ID`);
   if(!roles.has(a.role))errors.push(`检查角色“${a.role}”未配置`);
   if(existing.has(a.userId)){
    if(existing.get(a.userId)!==a.role)errors.push(`工号 ${a.userId} 与原有角色“${existing.get(a.userId)}”冲突，输入为“${a.role}”`);
   }else{existing.set(a.userId,a.role);after.push({userId:a.userId,role:a.role});additions++;}
  }
  const uniqueErrors=[...new Set(errors)];return {...input,errors:uniqueErrors,id:wi?.id,title:wi?.title,status:wi?.status,before,after,additions,revision:wi?.revision,state:uniqueErrors.length?'已拦截':'待预览',selected:!uniqueErrors.length};
 });
}
