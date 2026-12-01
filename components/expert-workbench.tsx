"use client";
import {useEffect,useRef,useState} from 'react';
import type {ExpertPlan} from '@/lib/expert-assignment';
import {createRequestId} from '@/lib/browser-request-id';
type Choice={id:string;title:string};
type Scope={title:string;total:number;types:{id:string;count:number;supported:boolean}[]};
type Task={job:{id:string;document_title:string;target_type:string;employee_id:string;reason:string;state:string;error?:string;input_rows:number};page:number;total:number;selected:number;unpreviewed:number;blocked:number;plans:ExpertPlan[]};
async function api(path:string,body?:unknown){
 const r=await fetch('/api/polarion-experts/'+path,{method:body===undefined?'GET':'POST',headers:body instanceof FormData?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
 const value=await r.json();if(!r.ok)throw Error(value.error||'操作失败');return value;
}
const active=(state:string)=>['解析中','预览中','导入中'].includes(state);
export function ExpertWorkbench(){
 const [projects,setProjects]=useState<Choice[]>([]),[documents,setDocuments]=useState<Choice[]>([]),[project,setProject]=useState(''),[document,setDocument]=useState(''),[type,setType]=useState(''),[scope,setScope]=useState<Scope|null>(null);
 const [employeeId,setEmployeeId]=useState(''),[reason,setReason]=useState(''),[file,setFile]=useState<File|null>(null),[id,setId]=useState(''),[page,setPage]=useState(0),[task,setTask]=useState<Task|null>(null),[detail,setDetail]=useState<ExpertPlan|null>(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[error,setError]=useState('');
 const requestRef=useRef<{fingerprint:string;id:string}|null>(null);
 useEffect(()=>{let live=true;api('session').then(()=>api('projects')).then(p=>{if(live)setProjects(p);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[]);
 useEffect(()=>{
  setDocuments([]);setDocument('');setScope(null);setType('');if(!project)return;
  let live=true;setLoading(true);api('documents?'+new URLSearchParams({project})).then(d=>{if(live)setDocuments(d.documents);}).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[project]);
 useEffect(()=>{
  setScope(null);setType('');if(!document)return;
  let live=true;setLoading(true);api('scope?'+new URLSearchParams({project,document})).then(s=>{if(live)setScope(s);}).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};
 },[project,document]);
 useEffect(()=>{
  if(!id)return;let live=true;
  const refresh=()=>api(`jobs/${id}?page=${page}`).then(t=>{if(live)setTask(t);}).catch(e=>{if(live)setError(e.message);});
  void refresh();const timer=(!task||active(task.job.state))?setInterval(refresh,2000):undefined;
  return()=>{live=false;if(timer)clearInterval(timer);};
 },[id,page,task?.job.state]);
 const running=!!task&&active(task.job.state);
 async function act(work:()=>Promise<void>){setBusy(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}}
 async function refresh(){if(id)setTask(await api(`jobs/${id}?page=${page}`));}
 async function upload(){
  if(!employeeId.trim()||!reason.trim())throw Error('请先填写操作工号和增加原因');
  if(!file||!type)throw Error('请选择文档、工作项类型和 XLSX 文件');
  const latest=await api('scope?'+new URLSearchParams({project,document}));setScope(latest);
  const extra=(latest as Scope).types.filter(t=>t.id!==type);
  if(extra.length&&!confirm(`文档包含其他类型：${extra.map(t=>`${t.id}（${t.count} 个）`).join('、')}。仅映射 ${type}，其他类型会被忽略并拦截。是否继续？`))return;
  const fingerprint=[project,document,type,employeeId.trim(),reason.trim(),file.name,file.size,file.lastModified].join('\0');
  if(requestRef.current?.fingerprint!==fingerprint)requestRef.current={fingerprint,id:createRequestId()};
  const form=new FormData();form.set('file',file);form.set('project',project);form.set('document',document);form.set('type',type);form.set('employeeId',employeeId);form.set('reason',reason);form.set('requestId',requestRef.current!.id);
  const result=await api('upload',form);setId(result.id);setPage(0);setTask(await api('jobs/'+result.id+'?page=0'));setDetail(null);requestRef.current=null;
 }
 async function operation(action:string,body:unknown={}){await api(`jobs/${id}/${action}`,body);await refresh();setDetail(null);}
 return <>
  {error&&<div className="notice error" role="alert">{error}</div>}
  <div className="card"><div className="card-head"><h2>1. 填写操作信息</h2></div><div className="card-body"><div className="field-grid"><label className="field"><span>操作工号 *</span><input className="input" value={employeeId} onChange={e=>setEmployeeId(e.target.value)} maxLength={60} disabled={busy||running} required/></label><label className="field"><span>增加原因 *</span><textarea className="textarea" value={reason} onChange={e=>setReason(e.target.value)} maxLength={2000} disabled={busy||running} required/></label></div><p className="muted">工号和原因随本次任务保存，创建后不能更改。增加历史仅管理员可见。</p></div></div>
  <div className="card"><div className="card-head"><h2>2. 选择项目、文档和工作项类型</h2></div><div className="card-body"><div className="field-grid expert-scope">
   <label className="field"><span>Polarion 项目</span><select className="select" aria-label="专家分配项目" value={project} disabled={busy||running} onChange={e=>setProject(e.target.value)}><option value="">请选择项目</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}（{p.id}）</option>)}</select></label>
   <label className="field"><span>文档</span><select className="select" aria-label="专家分配文档" value={document} disabled={busy||running||loading||!project} onChange={e=>setDocument(e.target.value)}><option value="">{loading?'正在读取…':'请选择文档'}</option>{documents.map(d=><option key={d.id} value={d.id}>{d.title}</option>)}</select></label>
   <label className="field"><span>工作项类型</span><select className="select" aria-label="专家分配工作项类型" value={type} disabled={busy||running||!scope?.total} onChange={e=>setType(e.target.value)}><option value="">请选择工作项类型</option>{scope?.types.filter(t=>t.supported).map(t=><option key={t.id} value={t.id}>{t.id}（{t.count} 个）</option>)}</select></label>
  </div>{scope&&<p className={scope.total?'notice':'notice error'}>{scope.title} · 共 {scope.total} 个工作项。仅映射所选类型，其他类型及文档外的标识均会拦截。</p>}</div></div>
  <div className="card"><div className="card-head"><h2>3. 上传双 Sheet Excel</h2></div><div className="card-body"><div className="toolbar"><label className="field"><span>Excel 文件</span><input className="input" type="file" accept=".xlsx" aria-label="专家分配 Excel" disabled={busy||running} onChange={e=>setFile(e.target.files?.[0]||null)}/></label><button className="btn primary" disabled={busy||running||loading||!type||!file||!employeeId.trim()||!reason.trim()} onClick={()=>act(upload)}>解析并映射工作项</button></div><p>“评审工作安排”：第一列为 itemId，第 2 行为检查项目编号，第 3 行为检查角色，第 4 行起为分配代号。</p><p>“分配角色”：按“角色、部门、工号”三列为一组，代号对应真实 Polarion 用户账号。相同工号同角色自动去重；同一工号多角色会报错。导入保留已有专家。</p></div></div>
  {task&&<div className="card"><div className="card-head"><h2>4. 选择、预览并增加专家</h2><button className="btn" disabled={busy} onClick={()=>act(refresh)}>刷新</button></div><div className="card-body"><p>{task.job.document_title} · {task.job.target_type} · {task.job.state}</p><p>操作工号：{task.job.employee_id} · 原因：{task.job.reason}</p><p>共 {task.total} 个标识，已选 {task.selected} 个，拦截 {task.blocked} 个。{task.job.error}</p><div className="toolbar"><button className="btn" disabled={busy||running} onClick={()=>act(()=>operation('select',{all:true,selected:true}))}>全选可处理项</button><button className="btn" disabled={busy||running} onClick={()=>act(()=>operation('select',{all:true,selected:false}))}>取消全选</button><button className="btn primary" disabled={busy||running||!task.selected} onClick={()=>act(()=>operation('preview'))}>预览专家配置</button><button className="btn primary" disabled={busy||running||!task.selected||!!task.unpreviewed} onClick={()=>{if(confirm(`确认向 ${task.selected} 个工作项增加专家？将保存到真实 Polarion，并记录工号和原因。`))void act(()=>operation('import'));}}>增加所选工作项的专家</button></div></div>
   <div className="table-wrap"><table><thead><tr><th>选择</th><th>标识 / 工作项</th><th>标题 / 状态</th><th>专家配置</th><th>新增 / 重复</th><th>处理结果</th><th>明细</th></tr></thead><tbody>{task.plans.map(p=><tr key={p.itemId}><td><input type="checkbox" aria-label={'选择 '+p.itemId} checked={p.selected} disabled={busy||running||['已拦截','需核验','导入成功','无变化'].includes(p.state)} onChange={e=>act(()=>operation('select',{itemId:p.itemId,selected:e.target.checked}))}/></td><td>{p.itemId}<br/>{p.id}</td><td className="history-note">{p.title}<br/>{p.status}</td><td>{p.assignments.map(a=><div key={a.userId}>{a.userId} · {p.roleNames?.[a.role]||a.role}</div>)}</td><td>{p.additions} / {p.duplicates}</td><td className="history-note">{p.state}<br/>{p.errors.join('；')}</td><td><button className="btn" onClick={()=>setDetail(p)}>查看配置</button></td></tr>)}</tbody></table></div>
   <div className="toolbar card-body"><button className="btn" disabled={!page||busy} onClick={()=>setPage(page-1)}>上一页</button><span>{page+1} / {Math.max(1,Math.ceil(task.total/50))}</span><button className="btn" disabled={busy||(page+1)*50>=task.total} onClick={()=>setPage(page+1)}>下一页</button></div>
  </div>}
  {detail&&<div className="opinion-dialog" role="dialog" aria-modal="true" aria-label="专家配置预览"><div className="card"><div className="card-head"><h2>{detail.itemId}</h2><button className="btn" onClick={()=>setDetail(null)}>关闭</button></div><div className="card-body"><div className="grid-2"><section><h3>原有专家</h3>{detail.before.length?detail.before.map(a=><p key={a.userId}>{a.userId} · {detail.roleNames?.[a.role]||a.role}</p>):<p>暂无专家</p>}</section><section><h3>增加后专家</h3>{detail.after.map(a=><p key={a.userId}>{a.userId} · {detail.roleNames?.[a.role]||a.role}</p>)}</section></div>{detail.errors.length>0&&<p className="notice error">{detail.errors.join('；')}</p>}</div></div></div>}
 </>;
}
