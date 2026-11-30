"use client";
import {useEffect,useRef,useState,type ReactNode} from 'react';
import {PolarionHistory} from './polarion-history';
import {OpinionSettings} from './opinion-settings';
import {formatDate} from '@/lib/format';
type Key={id:string;code:string;total_uses:number;used_uses:number;remaining:number;enabled:boolean;version:number;expired:boolean;expires_at:string;employee_id:string;applicant_name:string;ticket_status:string;state:string};
type Keys={page:number;total:number;rows:Key[]};
function AdminDialog({title,label,children}:{title:string;label:string;children:ReactNode}){
 const [open,setOpen]=useState(false);const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(open)dialog.current?.showModal();},[open]);
 function close(){dialog.current?.close();setOpen(false);trigger.current?.focus();}
 return <><button className="btn" ref={trigger} type="button" onClick={()=>setOpen(true)}>{label}</button>{open&&<dialog ref={dialog} className="polarion-admin-dialog" aria-label={title} onCancel={e=>{e.preventDefault();close();}}><div className="polarion-dialog-head"><h2>{title}</h2><button className="btn" type="button" onClick={close}>关闭 ×</button></div><div className="polarion-dialog-body">{children}</div></dialog>}</>;
}
function KeyManagement(){
 const [data,setData]=useState<Keys|null>(null),[filter,setFilter]=useState('active'),[page,setPage]=useState(0),[values,setValues]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false),[error,setError]=useState('');
 async function load(){const r=await fetch('/api/admin/opinion-keys',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({filter,page})});const body=await r.json();if(!r.ok)throw Error(body.error||'读取密钥失败');setData(body);setValues({});}
 async function act(work:()=>Promise<void>){setBusy(true);setError('');try{await work();}catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}}
 useEffect(()=>{void act(load);},[filter,page]);
 async function save(key:Key,enabled=key.enabled){
  const total=enabled===key.enabled?Number(values[key.id]??key.total_uses):key.total_uses;
  const r=await fetch('/api/admin/opinion-keys',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:key.id,version:key.version,totalUses:total,enabled})});const body=await r.json();if(!r.ok)throw Error(body.error||'保存失败');await load();
 }
 return <>
  <form className="polarion-form-row" onSubmit={e=>{e.preventDefault();void act(load);}}><label className="field"><span>密钥范围</span><select className="select" value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}} disabled={busy}><option value="active">现有激活密钥</option><option value="all">全部密钥</option></select></label><button className="btn" disabled={busy}>刷新</button></form>
  <p className="muted">有效期从首次批准起为 7 天。修改次数、禁用或启用均不延长有效期；已过期密钥需要重新申请。次数用尽的激活密钥仍会列出，可增加总次数。</p>
  {error&&<p className="notice error" role="alert">{error}</p>}
  <div className="table-wrap"><table className="polarion-keys-table"><thead><tr><th>密钥</th><th>申请人 / 工号</th><th>状态</th><th>到期时间（北京）</th><th>已用 / 剩余</th><th>总次数</th><th>操作</th></tr></thead><tbody>{data?.rows.map(k=><tr key={k.id}><td className="mono">{k.code}</td><td>{k.applicant_name}<br/>{k.employee_id}</td><td>{k.state}</td><td>{formatDate(k.expires_at)}</td><td>{k.used_uses} / {k.remaining}</td><td><input className="input key-uses-input" aria-label={'总次数 '+k.code} type="number" min={Math.max(1,k.used_uses)} max={100000} value={values[k.id]??k.total_uses} onChange={e=>setValues({...values,[k.id]:e.target.value})} disabled={busy||k.expired||k.ticket_status!=='已处理'}/></td><td><div className="polarion-row-actions"><button className="btn" disabled={busy||k.expired||k.ticket_status!=='已处理'} onClick={()=>act(()=>save(k))}>保存次数</button><button className={'btn '+(k.enabled?'danger':'')} disabled={busy||k.expired||k.ticket_status!=='已处理'} onClick={()=>{if(confirm(`确认${k.enabled?'禁用':'启用'}该密钥？`))void act(()=>save(k,!k.enabled));}}>{k.enabled?'禁用':'启用'}</button></div></td></tr>)}</tbody></table>{data&&!data.rows.length&&<p className="empty">暂无符合条件的密钥</p>}</div>
  {data&&<div className="polarion-form-row"><button className="btn" disabled={busy||!page} onClick={()=>setPage(page-1)}>上一页</button><span>{page+1} / {Math.max(1,Math.ceil(data.total/30))}</span><button className="btn" disabled={busy||(page+1)*30>=data.total} onClick={()=>setPage(page+1)}>下一页</button></div>}
 </>;
}
export function PolarionAdminTools({kind,initiallySettingsOpen=false}:{kind:'opinions'|'experts';initiallySettingsOpen?:boolean}){
 const history=<AdminDialog title={kind==='opinions'?'刷取历史':'专家增加历史'} label="历史"><PolarionHistory kind={kind}/></AdminDialog>;
 if(kind==='experts')return <div className="polarion-admin-toolbar">{history}</div>;
 return <OpinionSettings initiallyOpen={initiallySettingsOpen}><AdminDialog title="密钥管理" label="密钥管理"><KeyManagement/></AdminDialog>{history}</OpinionSettings>;
}
