"use client";
import {useEffect,useState} from 'react';
import {readPolarion} from '@/lib/polarion-browser';
type Choice={id:string;title:string};
export function PolarionDocumentPicker({endpoint,project,value,onChange,disabled=false,label='文档'}:{endpoint:string;project:string;value:string;onChange:(id:string)=>void;disabled?:boolean;label?:string}){
 const [search,setSearch]=useState(''),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[documents,setDocuments]=useState<Choice[]>([]),[total,setTotal]=useState(0),[hasMore,setHasMore]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  if(!project)return;let live=true;const controller=new AbortController();setBusy(true);setError('');
  const timer=setTimeout(()=>{
   readPolarion(endpoint+'/documents?'+new URLSearchParams({project,search,offset:String(offset),refresh:revision&&offset===0?'1':'0'}),controller.signal).then(data=>{
    if(!live)return;setDocuments(old=>offset?[...new Map<string,Choice>([...old,...data.documents].map((d:Choice)=>[d.id,d])).values()]:data.documents);setTotal(data.total);setHasMore(data.hasMore);
   }).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setBusy(false);});
  },search?350:0);
  return()=>{live=false;clearTimeout(timer);controller.abort();};
 },[endpoint,project,search,offset,revision]);
 return <div className="field polarion-document-picker"><span>文档</span><select className="select" aria-label={label} value={value} disabled={disabled||!project} onChange={e=>onChange(e.target.value)}><option value="">{busy?'正在读取文档列表…':'请选择文档'}</option>{value&&!documents.some(d=>d.id===value)&&<option value={value}>{value}</option>}{documents.map(d=><option key={d.id} value={d.id}>{d.title} · {d.id}</option>)}</select>
  <div className="document-search"><input className="input" aria-label={label+'搜索'} placeholder="搜索文档名称或路径" value={search} disabled={disabled||!project} maxLength={120} onChange={e=>{setSearch(e.target.value);setOffset(0);setDocuments([]);}}/><button type="button" className="btn" disabled={disabled||!project||busy} onClick={()=>{setOffset(0);setRevision(v=>v+1);}}>刷新</button></div>
  {busy&&<small role="status">正在读取文档名称和路径…</small>}{!busy&&!error&&project&&<small className="muted">已显示 {documents.length} / {total} 份文档</small>}
  {hasMore&&!error&&<button type="button" className="btn" disabled={busy||disabled} onClick={()=>setOffset(documents.length)}>加载更多文档</button>}
  {error&&<small className="notice error" role="alert">{error} <button type="button" className="btn" onClick={()=>setRevision(v=>v+1)}>重试</button></small>}
 </div>;
}
