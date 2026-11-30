"use client";
import {useEffect,useState} from 'react';
import {formatDate} from '@/lib/format';
import type {ExpertPlan} from '@/lib/expert-assignment';
type Row={id?:string;key?:string;ip?:string;time?:string;created_at?:string;employee_id?:string;reason?:string;project?:string;document_title?:string;state?:string;error?:string;success_count?:number;added_count?:number;item?:string;plan?:ExpertPlan};
type Listing={page:number;total:number;rows:Row[];job?:{employee_id:string;reason:string;document_title:string}};
export function PolarionHistory({kind}:{kind:'experts'|'opinions'}){
 const [filter,setFilter]=useState(''),[data,setData]=useState<Listing|null>(null),[detail,setDetail]=useState<Listing|null>(null),[job,setJob]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const opinions=kind==='opinions';
 async function load(page=0,jobId=''){
  setBusy(true);setError('');
  try{
   const r=await fetch('/api/admin/polarion-history',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind,page,...(opinions?{key:filter}:{employeeId:filter}),...(jobId?{job:jobId}:{})})});
   const body=await r.json();if(!r.ok)throw Error(body.error||'读取记录失败');
   if(jobId){setDetail(body);setJob(jobId);}else{setData(body);setDetail(null);}
  }catch(e){setError(e instanceof Error?e.message:'读取记录失败');}finally{setBusy(false);}
 }
 useEffect(()=>{void load();},[kind]);
 const pages=(value:Listing,jobId='')=><div className="toolbar" style={{marginTop:16}}><button className="btn" disabled={busy||!value.page} onClick={()=>load(value.page-1,jobId)}>上一页</button><span>{value.page+1} / {Math.max(1,Math.ceil(value.total/30))}</span><button className="btn" disabled={busy||(value.page+1)*30>=value.total} onClick={()=>load(value.page+1,jobId)}>下一页</button></div>;
 return <div className="card"><div className="card-head"><h2>{opinions?'刷取记录':'专家增加记录'}</h2><span className="tag info">仅管理员</span></div><div className="card-body">
  <form className="polarion-form-row" onSubmit={e=>{e.preventDefault();void load();}}><label className="field"><span>{opinions?'密钥（留空查询全部）':'操作工号（留空查询全部）'}</span><input className="input" value={filter} onChange={e=>setFilter(e.target.value)} maxLength={opinions?8:60} autoComplete="off"/></label><button className="btn" disabled={busy}>{busy?'查询中…':'查询记录'}</button></form>
  {error&&<p className="notice error" role="alert">{error}</p>}
  {data&&<><div className="table-wrap" style={{marginTop:16}}><table><thead><tr>{opinions?<><th>密钥</th><th>使用 IP</th><th>时间（北京）</th></>:<><th>时间（北京）</th><th>工号</th><th>原因</th><th>项目 / 文档</th><th>成功工作项 / 新增专家数</th><th>处理结果</th><th>操作</th></>}</tr></thead><tbody>{data.rows.map((r,n)=><tr key={r.id||n}>{opinions?<><td>{r.key}</td><td>{r.ip}</td><td>{formatDate(r.time!)}</td></>:<><td>{formatDate(r.created_at!)}</td><td>{r.employee_id}</td><td className="history-note">{r.reason}</td><td>{r.project}<br/>{r.document_title}</td><td>{r.success_count} / {r.added_count}</td><td className="history-note">{r.state}<br/>{r.error}</td><td><button className="btn" disabled={busy} onClick={()=>load(0,r.id)}>查看明细</button></td></>}</tr>)}</tbody></table>{!data.rows.length&&<p className="empty">暂无记录</p>}</div>{pages(data)}</>}
  {detail&&<div className="opinion-dialog" role="dialog" aria-modal="true" aria-label="专家增加历史明细"><div className="card"><div className="card-head"><h2>专家增加明细</h2><button className="btn" onClick={()=>setDetail(null)}>关闭</button></div><div className="card-body"><p>工号：{detail.job?.employee_id} · 原因：{detail.job?.reason}</p><p>{detail.job?.document_title}</p><div className="table-wrap"><table><thead><tr><th>标识 / 工作项</th><th>原有专家</th><th>增加后专家</th><th>结果</th></tr></thead><tbody>{detail.rows.map(r=><tr key={r.item}><td>{r.item}<br/>{r.plan?.id}</td><td>{r.plan?.before.map(a=><div key={a.userId}>{a.userId} · {r.plan?.roleNames?.[a.role]||a.role}</div>)}</td><td>{r.plan?.after.map(a=><div key={a.userId}>{a.userId} · {r.plan?.roleNames?.[a.role]||a.role}</div>)}</td><td className="history-note">{r.state}<br/>{r.plan?.errors.join('；')}</td></tr>)}</tbody></table></div>{pages(detail,job)}</div></div></div>}
 </div></div>;
}
