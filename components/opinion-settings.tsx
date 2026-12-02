"use client";
import { useEffect,useRef,useState,type ReactNode } from 'react';
import { OpinionConfig } from './opinion-config';
import type { OpinionRule } from '@/lib/checklist/mapping.js';
export function OpinionSettings({initiallyOpen=false,children}:{initiallyOpen?:boolean;children?:ReactNode}){
 const [open,setOpen]=useState(initiallyOpen),[rules,setRules]=useState<OpinionRule[]|null>(null),[error,setError]=useState(''),[dirty,setDirty]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);
 useEffect(()=>{if(!open)return;dialog.current?.showModal();setRules(null);setError('');let current=true;fetch('/api/polarion/rules').then(async response=>{const body=await response.json();if(!response.ok)throw Error(body.error||'读取配置失败');if(current)setRules(body);}).catch(e=>{if(current)setError(e.message);});return()=>{current=false;};},[open]);
 function close(){if(dirty&&!confirm('配置尚未保存，确定关闭？'))return;dialog.current?.close();setOpen(false);setDirty(false);trigger.current?.focus();}
 return <><div className="polarion-admin-toolbar">{children}<button className="btn opinion-settings-trigger" type="button" ref={trigger} onClick={()=>setOpen(true)} aria-label="意见填写设置" title="意见填写设置"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="3"/>{[0,45,90,135,180,225,270,315].map(angle=><path key={angle} d="M12 2v3" transform={`rotate(${angle} 12 12)`}/>)}</svg><span>设置</span></button></div>{open&&<dialog ref={dialog} className="opinion-settings-dialog" aria-labelledby="opinion-settings-title" onCancel={e=>{e.preventDefault();close();}}><div className="opinion-settings-head"><div><h2 id="opinion-settings-title">意见填写设置</h2><p>配置所有项目通用的状态和写入规则</p></div><button className="btn" type="button" onClick={close} aria-label="关闭设置">关闭 ×</button></div>{error?<div className="notice error" role="alert">{error}</div>:rules?<OpinionConfig initial={rules} onDirty={()=>setDirty(true)} onSaved={()=>setDirty(false)}/>:<p className="empty" role="status">正在加载配置…</p>}</dialog>}</>;
}
