"use client";
import {useEffect,useState} from 'react';
import type {DemoTask} from '@/lib/expert-demo';
import type {ExpertPlan} from '@/lib/expert-assignment';
import {formatDate} from '@/lib/format';
type Context={projects:{id:string;title:string}[];documents:{project:string;id:string;title:string;total:number;types:{id:string;title:string;count:number;supported:boolean}[]}[];users:string[];roles:string[]};
async function api(path:string,body?:unknown){const r=await fetch('/api/expert-demo/'+path,{method:body===undefined?'GET':'POST',headers:body instanceof FormData?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});const result=await r.json();if(!r.ok)throw Error(result.error||'操作失败');return result;}
export function ExpertDemoWorkbench(){
 const [context,setContext]=useState<Context|null>(null),[project,setProject]=useState(''),[document,setDocument]=useState(''),[type,setType]=useState('');
 const [file,setFile]=useState<File|null>(null),[task,setTask]=useState<DemoTask|null>(null),[page,setPage]=useState(0),[busy,setBusy]=useState(false),[error,setError]=useState(''),[detail,setDetail]=useState<ExpertPlan|null>(null);
 useEffect(()=>{let live=true;api('context').then(data=>{if(live)setContext(data);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[]);
 const docs=context?.documents.filter(d=>d.project===project)||[],doc=docs.find(d=>d.id===document),selected=task?.plans.filter(p=>p.selected)||[];
 const eligible=task?.plans.filter(p=>!p.errors.length)||[],blocked=task?.plans.filter(p=>p.errors.length)||[];
 async function act(work:()=>Promise<void>){setBusy(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}}
 function clear(){setTask(null);setDetail(null);setPage(0);setError('');}
 async function upload(){if(!file)throw Error('请选择双工作表 XLSX 文件');const form=new FormData();form.set('file',file);form.set('project',project);form.set('document',document);form.set('type',type);const data=await api('upload',form);setTask(data);setPage(0);setDetail(null);}
 async function operation(action:string,body:unknown={}){if(!task)return;setTask(await api(`tasks/${task.id}/${action}`,body));setDetail(null);}
 return <>
  <div className="notice warning"><strong>本地演示模式</strong><p>项目、文档和工号均为演示数据。导入只更新当前浏览器会话中的模拟专家名单，不会连接或修改真实 Polarion。会话闲置一小时后失效。</p></div>
  {error&&<div className="notice error" role="alert">{error}</div>}
  <div className="card"><div className="card-head"><h2>1. 选择项目、文档和工作项类型</h2><a className="btn" href="/examples/expert-assignment-demo.xlsx" download>下载双 Sheet 样例</a></div><div className="card-body">
   <div className="field-grid expert-scope"><label className="field"><span>项目</span><select className="select" aria-label="专家分配项目" disabled={busy} value={project} onChange={e=>{setProject(e.target.value);setDocument('');setType('');clear();}}><option value="">请选择项目</option>{context?.projects.map(p=><option key={p.id} value={p.id}>{p.title}</option>)}</select></label>
   <label className="field"><span>文档</span><select className="select" aria-label="专家分配文档" disabled={busy||!project} value={document} onChange={e=>{setDocument(e.target.value);setType('');clear();}}><option value="">请选择文档</option>{docs.map(d=><option key={d.id} value={d.id}>{d.title}（{d.total} 个工作项）</option>)}</select></label>
   <label className="field"><span>工作项类型</span><select className="select" aria-label="专家分配工作项类型" disabled={busy||!doc?.total} value={type} onChange={e=>{setType(e.target.value);clear();}}><option value="">请选择工作项类型</option>{doc?.types.filter(t=>t.supported).map(t=><option key={t.id} value={t.id}>{t.title}（{t.count} 个）</option>)}</select></label></div>
   {doc&&!doc.total&&<p className="notice error">此文档没有工作项，不能映射导入。</p>}
   {doc&&type&&<p className="notice">只映射该文档内 {doc.types.find(t=>t.id===type)?.title} 类型的工作项。{doc.types.filter(t=>t.id!==type).length>0&&<>文档中的其他类型会被拦截：{doc.types.filter(t=>t.id!==type).map(t=>`${t.title}（${t.count} 个）`).join('、')}。</>}</p>}
  </div></div>
  <div className="card"><div className="card-head"><h2>2. 上传评审工作安排</h2></div><div className="card-body"><div className="form-fields"><label className="field"><span>Excel 文件</span><input className="input" type="file" accept=".xlsx" aria-label="专家分配 Excel" disabled={busy} onChange={e=>{setFile(e.target.files?.[0]||null);clear();}}/></label></div><div className="toolbar"><button className="btn primary" disabled={busy||!file||!type} onClick={()=>act(upload)}>{busy?'正在处理…':'解析并映射工作项'}</button></div>
   <p>“评审工作安排”：第 1 列为 itemId，第 2 行为检查项目编号，第 3 行为检查角色，第 4 行起为分配代号。支持一个编号跨多列合并。</p>
   <p>“分配角色”：按“角色、部门、工号”三列为一组，可横向重复多组；“人名”或“姓名”列也可识别，但内容必须填写工号。部门仅作说明。</p>
   <p className="muted">同一工作项中，同工号同角色自动去重；同工号多角色、未知代号或无效工号报错并拦截该工作项。已有专家会保留，新配置与已有角色冲突时也会拦截。</p>
   {context&&<details><summary>查看演示工号与角色</summary><p>可用工号：{context.users.join('、')}。角色：{context.roles.join('、')}。</p></details>}
  </div></div>
  {task&&<div className="card"><div className="card-head"><h2>3. 选择工作项并预览</h2><span>{task.documentTitle} · {task.type}</span></div><div className="card-body">
   <p>{task.filename}：读取 {task.inputRows} 行、{task.aliasCount} 个分配代号，共 {task.plans.length} 个工作项；可处理 {eligible.length} 个，拦截 {blocked.length} 个。</p>
   <div className="toolbar"><button className="btn" disabled={busy} onClick={()=>act(()=>operation('select',{all:true,selected:true}))}>全选可处理项</button><button className="btn" disabled={busy} onClick={()=>act(()=>operation('select',{all:true,selected:false}))}>取消全选</button><button className="btn primary" disabled={busy||!selected.length} onClick={()=>act(()=>operation('preview'))}>预览专家配置</button><button className="btn primary" disabled={busy||!selected.length||selected.some(p=>p.state!=='已预览')} onClick={()=>{if(confirm(`确认向 ${selected.length} 个演示工作项增加专家？此操作只更新模拟数据。`))void act(()=>operation('import'));}}>4. 导入所选工作项</button><span>已选 {selected.length} 个（覆盖全部页）</span></div>
  </div><div className="table-wrap"><table className="expert-plan-table"><thead><tr><th>选择</th><th>标识 / 工作项</th><th>标题 / 状态</th><th>专家分配</th><th>新增 / 重复</th><th>处理结果</th><th>明细</th></tr></thead><tbody>{task.plans.slice(page*50,(page+1)*50).map(p=><tr key={p.itemId}><td><input aria-label={'选择 '+p.itemId} type="checkbox" checked={p.selected} disabled={busy||!!p.errors.length||['导入成功','无变化'].includes(p.state)} onChange={e=>act(()=>operation('select',{itemId:p.itemId,selected:e.target.checked}))}/></td><td>{p.itemId}<br/><span className="muted">{p.id||'未匹配'}</span></td><td className="history-note">{p.title||'—'}<br/>{p.status}</td><td>{p.assignments.map(a=><div key={a.userId}>{a.userId} · {a.role}</div>)}</td><td>{p.additions} / {p.duplicates}</td><td className="history-note"><span className={'tag '+(p.errors.length?'danger':p.state==='导入成功'?'':'info')}>{p.state}</span>{p.errors.map((e,n)=><p key={n}>{e}</p>)}</td><td><button className="btn" onClick={()=>setDetail(p)}>查看配置</button></td></tr>)}</tbody></table></div>
   <div className="toolbar card-body"><button className="btn" disabled={page===0} onClick={()=>setPage(page-1)}>上一页</button><span>{page+1} / {Math.max(1,Math.ceil(task.plans.length/50))}</span><button className="btn" disabled={(page+1)*50>=task.plans.length} onClick={()=>setPage(page+1)}>下一页</button></div>
   <div className="card-body"><h3>本次操作记录</h3>{task.events.map((e,n)=><p key={n}>{formatDate(e.at)}　{e.message}</p>)}</div>
  </div>}
  {detail&&<div className="opinion-dialog" role="dialog" aria-modal="true" aria-label="专家配置预览"><div className="card"><div className="card-head"><h2>{detail.itemId} · 专家配置</h2><button className="btn" onClick={()=>setDetail(null)}>关闭</button></div><div className="card-body">
   {detail.errors.length>0&&<div className="notice error">此工作项已拦截：{detail.errors.join('；')}</div>}
   <div className="grid-2"><section><h3>原有专家（保留）</h3>{detail.before.length?detail.before.map(a=><p key={a.userId}>{a.userId} · {a.role}</p>):<p className="muted">暂无专家</p>}</section><section><h3>{detail.errors.length?'输入分配（不会导入）':'导入后的专家'}</h3>{(detail.errors.length?detail.assignments:detail.after).map(a=><p key={a.userId}>{a.userId} · {a.role}</p>)}</section></div>
   <h3>输入来源</h3><div className="table-wrap"><table><thead><tr><th>工号</th><th>角色</th><th>检查项目编号</th><th>源单元格</th></tr></thead><tbody>{detail.assignments.map(a=><tr key={a.userId}><td>{a.userId}</td><td>{a.role}</td><td>{a.checks.join('、')}</td><td className="history-note">{a.sources.join('，')}</td></tr>)}</tbody></table></div>
  </div></div></div>}
 </>;
}
