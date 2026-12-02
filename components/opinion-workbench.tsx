"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import Link from "next/link";
import { formatDate } from "@/lib/format";
import {createRequestId} from '@/lib/browser-request-id';
import {readPolarion} from '@/lib/polarion-browser';
import {PolarionDocumentPicker} from './polarion-document-picker';
import {OpinionTemplateChoice} from './opinion-template-choice';
type Job={id:string;project:string;document?:string;document_title?:string;checklist_type?:string;checklist_title?:string;filename:string;state:string;error?:string;charged:boolean;row_count:number;created_at:string};
type Item={item:string;id?:string;title:string;status:string;state:string;error?:string;selected:boolean;has_preview:boolean};
type Detail={job:Job;total:number;counts:{state:string;n:number}[];items:Item[]};
type Session={remaining:number;total_uses:number;used_uses:number;expires_at:string};
async function api(route:string,method='GET',body?:unknown){
 const response=await fetch('/api/polarion/'+route,{method,headers:body instanceof FormData?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
 const result=await response.json();if(!response.ok)throw Error(result.error||'请求失败');return result;
}
export function OpinionWorkbench(){
 const [key,setKey]=useState(''),[session,setSession]=useState<Session|null>(null),[jobs,setJobs]=useState<Job[]>([]),[id,setId]=useState(''),[page,setPage]=useState(0),[detail,setDetail]=useState<Detail|null>(null);
 const [project,setProject]=useState(''),[template,setTemplate]=useState(''),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [projects,setProjects]=useState<{id:string;title:string}[]>([]),[document,setDocument]=useState('');
 const [scope,setScope]=useState<{title:string;total:number;eligible:number;allowed:string[];extra:Record<string,number>}|null>(null),[loadingScope,setLoadingScope]=useState(false);
 const [diff,setDiff]=useState<{item:string;offset:number;total:number;diffs:unknown[]}|null>(null);
 const requestRef=useRef<{fingerprint:string;id:string}|null>(null);
 const refresh=useCallback(async()=>{
  let s;try{s=await api('session');}catch(e){setSession(null);throw e;}setSession(s);const list=await api('jobs') as Job[];setJobs(list);
  const current=id&&list.some(j=>j.id===id)?id:list[0]?.id||'';
  if(current!==id){setId(current);setPage(0);}
  if(current)setDetail(await api(`jobs/${current}/items?page=${current===id?page:0}`));else setDetail(null);
 },[id,page]);
 useEffect(()=>{api('session').then(setSession).catch(()=>{});},[]);
 useEffect(()=>{
  if(!session){setProjects([]);setProject('');setDocument('');setTemplate('');return;}let live=true;
  const load=()=>readPolarion('/api/polarion/projects').then(p=>{if(live){setProjects(p);setProject(current=>p.some((v:{id:string})=>v.id===current)?current:'');}}).catch(e=>{if(live)setMessage(e.message);});
  void load();window.addEventListener('polarion-rules-saved',load);return()=>{live=false;window.removeEventListener('polarion-rules-saved',load);};
 },[!!session]);
 useEffect(()=>{
  setScope(null);if(!project||!document){setLoadingScope(false);return;}let live=true;const controller=new AbortController();setLoadingScope(true);setMessage('');
  readPolarion('/api/polarion/document-scope?'+new URLSearchParams({project,document}),controller.signal).then(s=>{if(live)setScope(s);}).catch(e=>{if(live)setMessage(e.message);}).finally(()=>{if(live)setLoadingScope(false);});
  return()=>{live=false;controller.abort();};
 },[project,document]);
 useEffect(()=>{if(!session)return;refresh().catch(e=>setMessage(e.message));const timer=setInterval(()=>refresh().catch(e=>setMessage(e.message)),3000);return()=>clearInterval(timer);},[!!session,refresh]);
 async function act(work:()=>Promise<void>){setBusy(true);setMessage('');try{await work();}catch(e){setMessage(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}}
 async function upload(){
  if(!file||!file.name.toLowerCase().endsWith('.xlsx'))throw Error('请选择 XLSX 文件');
  if(!template)throw Error('请选择检查单模板');
  if(!document||!scope?.eligible)throw Error('请选择包含允许类型工作项的文档');
  const latest=await api('document-scope?'+new URLSearchParams({project,document}));setScope(latest);
  if(!latest.eligible)throw Error('文档为空或没有允许类型的工作项，不能映射');
  const extra=Object.entries(latest.extra).map(([type,count])=>`${type}（${count} 个）`).join('、');
  if(extra&&!confirm(`文档工作项类型不统一，多出以下允许范围以外的类型：${extra}。这些工作项将被忽略并拦截，只映射 ${latest.allowed.join('、')}。是否继续？`))return;
  const fingerprint=[project,document,template,file.name,file.size,file.lastModified].join(':');
  if(requestRef.current?.fingerprint!==fingerprint)requestRef.current={fingerprint,id:createRequestId()};
  const form=new FormData();form.set('file',file);form.set('project',project);form.set('document',document);form.set('checklistType',template);form.set('requestId',requestRef.current!.id);
  const result=await api('upload','POST',form);setJobs(await api('jobs'));setId(result.id);setPage(0);setDetail(await api(`jobs/${result.id}/items?page=0`));requestRef.current=null;setMessage('任务已创建；解析成功后扣一次，解析失败不扣次。');
 }
 async function operation(action:string,body?:unknown){if(!id)throw Error('请先选择任务');await api(`jobs/${id}/${action}`,'POST',body);await refresh();}
 async function showDiff(item:string,offset=0){const data=await api(`jobs/${id}/diff?`+new URLSearchParams({item,offset:String(offset)}));setDiff({item,offset,...data});}
 if(!session)return <div className="card"><div className="card-head"><h2>填写密钥</h2></div><div className="card-body"><form className="toolbar" onSubmit={e=>{e.preventDefault();void act(async()=>{await api('login','POST',{key});setKey('');setSession(await api('session'));});}}><label className="field"><span>8 位密钥</span><input className="input" value={key} onChange={e=>setKey(e.target.value.toUpperCase())} minLength={8} maxLength={8} autoComplete="off" required/></label><button className="btn primary" disabled={busy}>验证密钥</button></form>{message&&<p className="notice error" role="alert">{message}</p>}<p>还没有密钥？<Link className="link" href="/tickets/opinion">提交意见填写工单</Link>，批准后在工单查询中领取。</p></div></div>;
 const running=detail&&['解析中','匹配中','预览中','导入中'].includes(detail.job.state);
 return <>
  <div className="notice toolbar"><strong>密钥已验证 · 剩余 {session.remaining} 次 / 共 {session.total_uses} 次</strong><span>有效期至 {formatDate(session.expires_at)}（北京）。解析成功扣一次。</span><button className="btn" disabled={busy} onClick={()=>act(async()=>{await api('logout','POST');setSession(null);setJobs([]);setDetail(null);setId('');})}>更换密钥</button></div>
  <div className="card"><div className="card-head"><h2>1. 创建意见填写任务</h2></div><div className="card-body"><div className="field-grid opinion-task-grid"><label className="field"><span>Polarion 项目</span><select className="select" aria-label="意见填写项目" disabled={busy} value={project} onChange={e=>{setProject(e.target.value);setDocument('');setScope(null);}}><option value="">请选择项目</option>{projects.map(p=><option key={p.id} value={p.id}>{p.title}（{p.id}）</option>)}</select></label><PolarionDocumentPicker key={project} endpoint="/api/polarion" project={project} value={document} onChange={setDocument} disabled={busy} label="意见填写文档"/><OpinionTemplateChoice value={template} onChange={setTemplate} disabled={busy}/></div><div className="toolbar opinion-upload-row"><label className="field"><span>意见 Excel</span><input className="input" type="file" accept=".xlsx" onChange={e=>{setFile(e.target.files?.[0]||null);requestRef.current=null;}}/></label><button className="btn primary" disabled={busy||loadingScope||!scope?.eligible||!template||session.remaining<=0} onClick={()=>act(upload)}>开始映射并解析</button></div>{loadingScope&&<p className="muted" role="status">正在校验所选文档的工作项类型和数量…</p>}{scope&&<p className={scope.eligible?"notice":"notice error"}>所选文档：{scope.title} · 工作项 {scope.total} 个 · 允许类型 {scope.eligible} 个。允许：{scope.allowed.join("、")}。{Object.keys(scope.extra).length>0&&<>文档工作项类型不统一；以下额外类型会被忽略并拦截：{Object.entries(scope.extra).map(([t,n])=>`${t}（${n} 个）`).join("、")}。</>}{!scope.eligible&&"没有可映射的工作项，不能创建任务。"}</p>}<p className="muted">第一张工作表列名：需求标识、编号、评审结果、评审专家、检查说明。仅在所选文档内按 itemId 精确匹配；评审专家账号须已配置，编号及已有检查项须与所选模板一致。</p></div></div>
  {message&&<div className="notice" role="status">{message}</div>}
  <div className="card"><div className="card-head"><h2>2. 选择任务与工作项</h2></div><div className="card-body">
   <div className="toolbar"><select aria-label="选择任务" className="select" style={{maxWidth:'75%'}} value={id} onChange={e=>{setId(e.target.value);setPage(0);setDiff(null);}}>{jobs.map(j=><option key={j.id} value={j.id}>{formatDate(j.created_at)} · {j.project} · {j.filename} · {j.checklist_title||j.checklist_type||'旧任务'} · {j.state}</option>)}</select><button className="btn" disabled={busy} onClick={()=>act(refresh)}>刷新</button><button className="btn danger" disabled={busy||!id||!!running} onClick={()=>{if(confirm('删除任务？已扣次数不会退回，有写入备份的任务须保留。'))void act(async()=>{await api('jobs/'+id,'DELETE');setId('');await refresh();});}}>删除任务</button></div>
   {detail&&<><p>任务：{detail.job.state} · 文档 {detail.job.document_title||detail.job.document||"旧任务未绑定文档，请重新上传"} · 检查单 {detail.job.checklist_title||detail.job.checklist_type||'按工作项原类型'} · 工作项 {detail.total} · 意见 {detail.job.row_count} 条 · {detail.counts.map(c=>`${c.state}: ${c.n}`).join(' / ')} {detail.job.error}</p>
    <div className="toolbar"><button className="btn" disabled={busy||!!running} onClick={()=>act(()=>operation('select',{all:true,selected:true}))}>全选全部页</button><button className="btn" disabled={busy||!!running} onClick={()=>act(()=>operation('select',{all:true,selected:false}))}>取消全选</button><button className="btn" disabled={busy||!!running} onClick={()=>act(()=>operation('match'))}>重试匹配</button><button className="btn primary" disabled={busy||!!running} onClick={()=>act(()=>operation('preview'))}>3. 预览映射</button><button className="btn primary" disabled={busy||!!running} onClick={()=>{if(confirm('确认导入所选工作项的意见？请先查看差异，并确认当前无人同时编辑。'))void act(()=>operation('import'));}}>4. 确认导入所选项</button><button className="btn" disabled={busy||!['预览中','导入中'].includes(detail.job.state)} onClick={()=>act(()=>operation('cancel'))}>暂停</button><a className="btn" href={`/api/polarion/jobs/${id}/report`}>下载结果</a></div>
    <p className="muted">数据或规则在预览后变化会阻止保存。没有 ETag 时，请安排无并发编辑的导入窗口。</p>
   </>}
  </div><div className="table-wrap"><table><thead><tr><th>选择</th><th>需求标识 / 工作项</th><th>标题</th><th>状态</th><th>处理结果</th><th>预览</th></tr></thead><tbody>{detail?.items.map(item=><tr key={item.item}><td><input type="checkbox" aria-label={`选择 ${item.item}`} checked={item.selected} disabled={busy||!!running||!item.id} onChange={e=>act(()=>operation('select',{item:item.item,selected:e.target.checked}))}/></td><td>{item.item}<br/>{item.id}</td><td>{item.title}</td><td>{item.status||'未读取'}</td><td style={{whiteSpace:'normal',minWidth:210}}>{item.state} {item.error}</td><td><button className="btn" disabled={!item.has_preview||busy} onClick={()=>act(()=>showDiff(item.item))}>{item.has_preview?'查看差异':'待有效预览'}</button></td></tr>)}</tbody></table>{!detail&&<p className="empty">上传 Excel 后创建任务</p>}</div><div className="toolbar card-body"><button className="btn" disabled={page<=0} onClick={()=>setPage(page-1)}>上一页</button><span>{page+1} / {Math.max(1,Math.ceil((detail?.total||0)/50))}</span><button className="btn" disabled={(page+1)*50>=(detail?.total||0)} onClick={()=>setPage(page+1)}>下一页</button></div></div>
  {diff&&<div role="dialog" aria-modal="true" aria-label="意见修改预览" className="opinion-dialog"><div className="card"><div className="card-head"><h2>意见修改预览</h2><button className="btn" onClick={()=>setDiff(null)}>关闭</button></div><div className="card-body"><p>{diff.item} · 共 {diff.total} 条变化</p><pre>{JSON.stringify(diff.diffs,null,2)}</pre><div className="toolbar"><button className="btn" disabled={busy||diff.offset===0} onClick={()=>act(()=>showDiff(diff.item,Math.max(0,diff.offset-100)))}>上一页</button><button className="btn" disabled={busy||diff.offset+100>=diff.total} onClick={()=>act(()=>showDiff(diff.item,diff.offset+100))}>下一页</button></div></div></div></div>}
 </>;
}
