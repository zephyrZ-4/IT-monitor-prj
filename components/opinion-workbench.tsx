"use client";
import { useCallback,useEffect,useRef,useState } from "react";
import {OpinionSearch} from './opinion-search';
import {PolarionSessionExpired} from '@/lib/polarion-browser';
import Link from "next/link";
import { formatDate } from "@/lib/format";
import {createRequestId} from '@/lib/browser-request-id';
import {readPolarion} from '@/lib/polarion-browser';
import {PolarionDocumentPicker} from './polarion-document-picker';
import {OpinionTemplateChoice} from './opinion-template-choice';
type Job={request_id?:string;pending_backup?:string|null;id:string;project:string;document?:string;document_title?:string;checklist_type?:string;checklist_title?:string;filename:string;state:string;error?:string;charged:boolean;row_count:number;created_at:string};
type Item={pending:boolean;retry:boolean;matched_type?:string;matched_title?:string;item:string;id?:string;title:string;status:string;state:string;error?:string;selected:boolean;has_preview:boolean};
type Detail={errors:number;retries:number;ready:number;types:{id:string;title:string|null;n:number}[];job:Job;total:number;counts:{state:string;n:number}[];items:Item[]};
type Session={remaining:number;total_uses:number;used_uses:number;expires_at:string};
async function api(route:string,method='GET',body?:unknown){
 if(method==='GET')return readPolarion('/api/polarion/'+route);
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),120000);
 try{
 const response=await fetch('/api/polarion/'+route,{signal:controller.signal,method,headers:body instanceof FormData?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});
 const result=await response.json();if(!response.ok)throw Error(result.error||'请求失败');return result;
 }catch(e){
  if(controller.signal.aborted||e instanceof TypeError||e instanceof SyntaxError)
   throw Error('连接中断，操作结果待确认。请查看任务状态后再重试。');
  throw e;
 }finally{clearTimeout(timer);}
}
export function OpinionWorkbench(){
 const [key,setKey]=useState(''),[session,setSession]=useState<Session|null>(null),[jobs,setJobs]=useState<Job[]>([]),[id,setId]=useState(''),[page,setPage]=useState(0),[detail,setDetail]=useState<Detail|null>(null);
 const [auto,setAuto]=useState(true),[typeFilter,setTypeFilter]=useState('');
 const [failedOnly,setFailedOnly]=useState(false);
 const [errorsOnly,setErrorsOnly]=useState(false);
 const failures=detail?.counts.find(c=>c.state==='匹配失败')?.n??0;
 const visibleTotal=errorsOnly?(detail?.errors??0):failedOnly?failures:detail?.counts.reduce((sum,c)=>sum+c.n,0)??0;
 const [project,setProject]=useState(''),[template,setTemplate]=useState(''),[file,setFile]=useState<File|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const [projects,setProjects]=useState<{id:string;title:string}[]>([]),[document,setDocument]=useState('');
 const [scope,setScope]=useState<{title:string;total:number;eligible:number;allowed:string[];extra:Record<string,number>}|null>(null),[loadingScope,setLoadingScope]=useState(false);
 const [diff,setDiff]=useState<{item:string;offset:number;total:number;diffs:unknown[]}|null>(null);
 const requestRef=useRef<{fingerprint:string;id:string}|null>(null);
 const generation=useRef(0);
 const refresh=useCallback(async()=>{
  const seq=++generation.current;
  let s;
  try{s=await api('session');}catch(e){
   if(seq===generation.current&&e instanceof PolarionSessionExpired)setSession(null);
   throw e;
  }
  const list=await api('jobs') as Job[];
  if(seq!==generation.current)return;
  setSession(s);setJobs(list);
  const pending=requestRef.current;
  if(pending&&list.some(j=>j.request_id===pending.id))requestRef.current=null;
  const current=id&&list.some(j=>j.id===id)?id:list[0]?.id||'';
  if(current!==id){setId(current);setPage(0);}
  const next=current?await api(`jobs/${current}/items?page=${current===id?page:0}&type=${encodeURIComponent(typeFilter)}${errorsOnly?'&match=errors':failedOnly?'&match=failed':''}`):null;
  if(seq!==generation.current)return;
  const total=errorsOnly?next?.errors:failedOnly?next?.counts.find((c:Detail['counts'][number])=>c.state==='匹配失败')?.n:next?.counts.reduce((sum:number,c:Detail["counts"][number])=>sum+c.n,0);
  if(current===id&&page>0&&page*50>=(total??0))setPage(0);
  setDetail(next);
 },[id,page,failedOnly,errorsOnly,typeFilter]);
 useEffect(()=>{api('session').then(setSession).catch(()=>{});},[]);
 useEffect(()=>{
  if(!session){setProjects([]);setProject('');setDocument('');setTemplate('');setAuto(true);return;}let live=true;
  const load=()=>readPolarion('/api/polarion/projects').then(p=>{if(live){setProjects(p);setProject(current=>p.some((v:{id:string})=>v.id===current)?current:'');}}).catch(e=>{if(live)setMessage(e.message);});
  void load();window.addEventListener('polarion-rules-saved',load);return()=>{live=false;window.removeEventListener('polarion-rules-saved',load);};
 },[!!session]);
 useEffect(()=>{
  setScope(null);if(!project||!document){setLoadingScope(false);return;}let live=true;const controller=new AbortController();setLoadingScope(true);setMessage('');
  readPolarion('/api/polarion/document-scope?'+new URLSearchParams({project,document}),controller.signal).then(s=>{if(live)setScope(s);}).catch(e=>{if(live)setMessage(e.message);}).finally(()=>{if(live)setLoadingScope(false);});
  return()=>{live=false;controller.abort();};
 },[project,document]);
 useEffect(()=>{
  if(!session||busy)return;
  let live=true,timer:ReturnType<typeof setTimeout>;
  async function poll(){
   try{await refresh();}catch(e){if(live)setMessage(e instanceof Error?e.message:'读取任务失败');}
   if(live)timer=setTimeout(poll,3000);
  }
  void poll();
  return()=>{live=false;generation.current++;clearTimeout(timer);};
 },[!!session,refresh,busy]);
 async function act(work:()=>Promise<void>){setBusy(true);setMessage('');try{await work();}catch(e){setMessage(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}}
 async function upload(){
  if(!file||!file.name.toLowerCase().endsWith('.xlsx'))throw Error('请选择 XLSX 文件');
  if(!auto&&!template)throw Error('请选择检查单模板');
  if(!document||!scope?.eligible)throw Error('请选择包含允许类型工作项的文档');
  const latest=scope;
  if(!latest.eligible)throw Error('文档为空或没有允许类型的工作项，不能映射');
  const extra=Object.entries(latest.extra).map(([type,count])=>`${type}（${count} 个）`).join('、');
  if(extra&&!confirm(`文档工作项类型不统一，多出以下允许范围以外的类型：${extra}。这些工作项将被忽略并拦截，只映射 ${latest.allowed.join('、')}。是否继续？`))return;
  const fingerprint=[project,document,auto?'auto':'manual',template,file.name,file.size,file.lastModified].join(':');
  if(requestRef.current?.fingerprint!==fingerprint)requestRef.current={fingerprint,id:createRequestId()};
  const form=new FormData();form.set('file',file);form.set('project',project);form.set('document',document);if(auto)form.set('templateMode','auto');else form.set('checklistType',template);form.set('requestId',requestRef.current!.id);
  let result;
  try{result=await api('upload','POST',form);}
  catch(e){
   if(!(e instanceof Error)||!e.message.startsWith('连接中断'))throw e;
   // A lost upload response may already have created the task.
   result=await api('jobs?requestId='+requestRef.current!.id);
   if(!result?.id)throw e;
  }
  requestRef.current=null;
  setDetail(null);setDiff(null);setId(result.id);setPage(0);setFailedOnly(false);setErrorsOnly(false);setTypeFilter('');
  setMessage('任务已创建，首次写入并核验成功后扣一次。');
 }
 async function operation(action:string,body?:unknown){if(!id)throw Error('请先选择任务');await api(`jobs/${id}/${action}`,'POST',body);await refresh();}
 async function showDiff(item:string,offset=0){const data=await api(`jobs/${id}/diff?`+new URLSearchParams({item,offset:String(offset)}));setDiff({item,offset,...data});}
 if(!session)return <div className="card"><div className="card-head"><h2>填写密钥</h2></div><div className="card-body"><form onSubmit={e=>{e.preventDefault();void act(async()=>{await api('login','POST',{key});setKey('');setSession(await api('session'));});}}><div className="form-fields"><label className="field"><span>8 位密钥</span><input className="input" value={key} onChange={e=>setKey(e.target.value.toUpperCase())} minLength={8} maxLength={8} autoComplete="off" required/></label></div><div className="toolbar"><button className="btn primary" disabled={busy}>验证密钥</button></div></form>{message&&<p className="notice error" role="alert">{message}</p>}<p>还没有密钥？<Link className="link" href="/tickets/opinion">提交意见填写工单</Link>，批准后在工单查询中领取。</p></div></div>;
 const running=detail&&['解析中','匹配中','预览中','导入中'].includes(detail.job.state);
 function retry(stage:'match'|'preview'|'import',item?:string){
  if(stage==='import'&&!confirm(item?'确认写入已重新预览的 '+item+'？':'确认写入本任务全部已重新预览的重试项（'+detail?.ready+' 项）？不受勾选和分页影响。'))return;
  void act(()=>operation(stage,{retry:true,item}));
 }
 return <>
  <div className="notice toolbar"><strong>密钥已验证 · 剩余 {session.remaining} 次 / 共 {session.total_uses} 次</strong><span>有效期至 {formatDate(session.expires_at)}（北京）。每个任务首次写入并核验成功扣一次。</span><button className="btn" disabled={busy} onClick={()=>act(async()=>{await api('logout','POST');setSession(null);setJobs([]);setDetail(null);setId('');})}>更换密钥</button></div>
  <div className="card"><div className="card-head"><h2>1. 创建意见填写任务</h2></div><div className="card-body"><div className="field-grid opinion-task-grid"><div className="field"><span>Polarion 项目</span><OpinionSearch label="意见填写项目" choices={projects} disabled={busy} value={project} onChange={value=>{setProject(value);setDocument('');setScope(null);}}/></div><PolarionDocumentPicker key={project} endpoint="/api/polarion" project={project} value={document} onChange={setDocument} disabled={busy} label="意见填写文档"/><div className="field"><label>检查单匹配方式</label>
   <select className="select" aria-label="检查单匹配方式" disabled={busy} value={auto?'auto':'manual'} onChange={e=>setAuto(e.target.value==='auto')}>
    <option value="auto">自动识别（支持多套检查单）</option><option value="manual">限定单一模板</option>
   </select>
   {auto?<small className="muted">按每个工作项的检查单类型读取对应的 SVN 模板。类型缺失或模板不可用的工作项会标红。</small>:<OpinionTemplateChoice value={template} onChange={setTemplate} disabled={busy}/>}</div></div><div className="opinion-upload-row">
   <span>意见 Excel</span>
   <label className="opinion-file"><input aria-label="选择意见 Excel" type="file" disabled={busy} accept=".xlsx"  onChange={e=>{const chosen=e.target.files?.[0];if(chosen){setFile(chosen);requestRef.current=null;}e.target.value="";}}/>
    <span className="btn">{file?'更换文件':'选择文件'}</span>
    <span className="opinion-filename" title={file?.name} aria-live="polite">{file?.name||'请选择 .xlsx 文件'}</span>
   </label>
   <button className="btn primary" disabled={!file||busy||loadingScope||!scope?.eligible||(!auto&&!template)||session.remaining<=0} onClick={()=>act(upload)}>{detail?.job.state==="失败"&&!detail.job.row_count?"重新上传并解析":"开始映射并解析"}</button></div>{loadingScope&&<p className="muted" role="status">正在校验所选文档的工作项类型和数量…</p>}{scope&&<p className={scope.eligible?"notice":"notice error"}>所选文档：{scope.title} · 工作项 {scope.total} 个 · 允许类型 {scope.eligible} 个。允许：{scope.allowed.join("、")}。{Object.keys(scope.extra).length>0&&<>文档工作项类型不统一；以下额外类型会被忽略并拦截：{Object.entries(scope.extra).map(([t,n])=>`${t}（${n} 个）`).join("、")}。</>}{!scope.eligible&&"没有可映射的工作项，不能创建任务。"}</p>}<p className="muted">第一张工作表列名：需求标识、编号、评审结果、评审专家、检查说明。仅在所选文档内按 itemId 精确匹配；评审专家账号须已配置，已有检查项按专家和编号匹配，新增项使用对应工作项的检查单模板。</p></div></div>
  {message&&<div className="notice" role="status">{message}</div>}
  <div className="card"><div className="card-head"><h2>2. 选择任务与工作项</h2></div><div className="card-body">
   <div className="toolbar"><select aria-label="选择任务" className="select" style={{maxWidth:'75%'}} value={id} onChange={e=>{setDetail(null);setId(e.target.value);setPage(0);setFailedOnly(false);setErrorsOnly(false);setTypeFilter('');setDiff(null);}}>{jobs.map(j=><option key={j.id} value={j.id}>{formatDate(j.created_at)} · {j.project} · {j.filename} · {j.checklist_title||j.checklist_type||'旧任务'} · {j.state}</option>)}</select><button className="btn" disabled={busy} onClick={()=>act(refresh)}>刷新</button><button className="btn danger" disabled={busy||!id||!!running} onClick={()=>{if(confirm('删除任务？已扣次数不会退回，管理员保留写入备份和历史。'))void act(async()=>{await api('jobs/'+id,'DELETE');setDetail(null);setDiff(null);setId('');});}}>删除任务</button></div>
   {detail&&<><p>任务：{detail.job.state} · {detail.job.charged?'已扣次':'未扣次'} · 文档 {detail.job.document_title||detail.job.document||"旧任务未绑定文档，请重新上传"} · 检查单 {detail.job.checklist_title||detail.job.checklist_type||'按工作项原类型'} · 工作项 {detail.total} · 已识别 {detail.types.length} 种检查单 · 意见 {detail.job.row_count} 条 · {detail.counts.map(c=>`${c.state}: ${c.n}`).join(' / ')} {detail.job.error}</p>
    {!running&&detail.errors>0&&<div className="notice error" role="status">
     共 {detail.errors} 个异常工作项。{detail.job.pending_backup?'待核验项只回读，不会重复写入。':''}
     <button className="btn" onClick={()=>{setErrorsOnly(!errorsOnly);setTypeFilter('');setFailedOnly(false);setPage(0);}}>{errorsOnly?'返回全部':'查看全部异常'}</button>
     <a className="btn" href={`/api/polarion/jobs/${id}/report?errors=1`}>下载全部异常</a>
    </div>}
    {errorsOnly&&!detail.errors&&<button className="btn" onClick={()=>{setErrorsOnly(false);setPage(0);}}>返回全部</button>}
    {detail.retries>0&&<div className="toolbar opinion-retry">
      <strong>重试项 {detail.retries} 个</strong>
      <button className="btn" disabled={busy||!!running} onClick={()=>retry('match')}>重试项重新匹配</button>
      <button className="btn" disabled={busy||!!running} onClick={()=>retry('preview')}>预览已匹配的重试项</button>
      <button className="btn primary" disabled={busy||!!running||!detail.ready} onClick={()=>retry('import')}>写入已预览的重试项（{detail.ready}）</button>
      <small>仅处理本任务的重试项，包含已修复项。批量重试跨页执行，忽略勾选和筛选。</small>
    </div>}
    <div className="toolbar"><select className="select" style={{maxWidth:'100%',width:'auto'}} aria-label="筛选检查单" disabled={busy||errorsOnly} value={typeFilter} onChange={e=>{setTypeFilter(e.target.value);setPage(0);setDiff(null);}}>
   <option value="">全部检查单</option>{detail.types.map(t=><option key={t.id} value={t.id}>{t.title||t.id}（{t.id}） · {t.n}</option>)}</select>
   <label><input type="checkbox" checked={failedOnly} disabled={busy||errorsOnly} onChange={e=>{setFailedOnly(e.target.checked);setPage(0);setDiff(null);}}/> 仅看匹配失败（{failures}）</label><button className="btn" disabled={errorsOnly||!!typeFilter||failedOnly||busy||!!running} onClick={()=>act(()=>operation('select',{all:true,selected:true}))}>全选全部页</button><button className="btn" disabled={errorsOnly||!!typeFilter||failedOnly||busy||!!running} onClick={()=>act(()=>operation('select',{all:true,selected:false}))}>取消全选</button><button className="btn" disabled={busy||!!running||errorsOnly||failedOnly||!!typeFilter} onClick={()=>act(()=>operation('match'))}>重新匹配未完成项</button><button className="btn primary" disabled={errorsOnly||!!typeFilter||failedOnly||busy||!!running} onClick={()=>act(()=>operation('preview'))}>3. 预览映射</button><button className="btn primary" disabled={busy||!!running||(!detail.job.pending_backup&&(errorsOnly||!!typeFilter||failedOnly))} onClick={()=>{if(detail.job.pending_backup||confirm('确认导入所选工作项的意见？请先查看差异，并确认当前无人同时编辑。'))void act(()=>operation('import'));}}>{detail.job.pending_backup?'核验上次写入':'4. 确认导入所选项'}</button><button className="btn" disabled={busy||!['预览中','导入中'].includes(detail.job.state)} onClick={()=>act(()=>operation('cancel'))}>暂停</button><a className="btn" href={`/api/polarion/jobs/${id}/report`}>下载结果</a></div>
    <p className="muted">失败项可逐行重试。待核验项须先核验，成功和无变化项自动跳过。数据或规则在预览后变化会阻止保存。没有 ETag 时，请安排无并发编辑的导入窗口。</p>
   </>}
  </div><div className="table-wrap"><table className="opinion-items">
   <colgroup><col style={{width:'6%'}}/><col style={{width:'17%'}}/><col/><col style={{width:'13%'}}/><col style={{width:'9%'}}/><col style={{width:'24%'}}/><col style={{width:'13%'}}/></colgroup><thead><tr><th>选择</th><th>需求标识 / 工作项</th><th>标题</th><th>检查单模板</th><th>状态</th><th>处理结果</th><th>预览</th></tr></thead><tbody>{detail?.items.map(item=><tr key={item.item} className={item.error||item.pending||/失败|异常|待核验/.test(item.state)?'match-error':item.id?'match-ok':''}><td><input type="checkbox" aria-label={`选择 ${item.item}`} checked={item.selected} disabled={busy||!!running||!item.id||item.pending||['成功','无变化'].includes(item.state)} onChange={e=>act(()=>operation('select',{item:item.item,selected:e.target.checked}))}/></td><td>{item.item}<br/>{item.id}</td><td className="item-title" title={item.title}>{item.title}</td><td>{item.matched_title||item.matched_type||(detail.job.checklist_type&&detail.job.checklist_title)||'—'}{item.matched_type&&item.matched_title&&<small>（{item.matched_type}）</small>}</td><td>{item.status||'未读取'}</td><td><strong>{item.state}</strong> {item.error}
     {item.retry&&!item.pending&&<div className="opinion-item-actions">
      <button className="btn" disabled={busy||!!running} onClick={()=>retry('match',item.item)}>重新匹配</button>
      {item.id&&<button className="btn" disabled={busy||!!running} onClick={()=>retry('preview',item.item)}>重新预览</button>}
      {item.state==='已预览'&&<button className="btn" disabled={busy||!!running} onClick={()=>retry('import',item.item)}>确认写入</button>}
     </div>}</td><td><button className="btn" disabled={!item.has_preview||busy} onClick={()=>act(()=>showDiff(item.item))}>{item.has_preview?'查看差异':'待有效预览'}</button></td></tr>)}</tbody></table>{detail&&failedOnly&&!failures&&<p className="empty">没有匹配失败的工作项</p>}{!detail&&<p className="empty">上传 Excel 后创建任务</p>}</div><div className="toolbar card-body"><button className="btn" disabled={page<=0} onClick={()=>setPage(page-1)}>上一页</button><span>{page+1} / {Math.max(1,Math.ceil(visibleTotal/50))}</span><button className="btn" disabled={(page+1)*50>=visibleTotal} onClick={()=>setPage(page+1)}>下一页</button></div></div>
  {diff&&<div role="dialog" aria-modal="true" aria-label="意见修改预览" className="opinion-dialog"><div className="card"><div className="card-head"><h2>意见修改预览</h2><button className="btn" onClick={()=>setDiff(null)}>关闭</button></div><div className="card-body"><p>{diff.item} · 共 {diff.total} 条变化</p><pre>{JSON.stringify(diff.diffs,null,2)}</pre><div className="toolbar"><button className="btn" disabled={busy||diff.offset===0} onClick={()=>act(()=>showDiff(diff.item,Math.max(0,diff.offset-100)))}>上一页</button><button className="btn" disabled={busy||diff.offset+100>=diff.total} onClick={()=>act(()=>showDiff(diff.item,diff.offset+100))}>下一页</button></div></div></div></div>}
 </>;
}
