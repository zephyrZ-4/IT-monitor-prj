"use client";
import {useEffect,useRef,useState} from 'react';
import {readPolarion} from '@/lib/polarion-browser';
type Choice={id:string;title:string};
export function OpinionTemplateChoice({value,onChange,disabled}:{value:string;onChange:(value:string)=>void;disabled:boolean}){
 const [choices,setChoices]=useState<Choice[]>([]),[revision,setRevision]=useState(0),[loading,setLoading]=useState(false),[reading,setReading]=useState(false),[rows,setRows]=useState<Record<string,string>[]|null>(null),[error,setError]=useState('');
 const preview=useRef<AbortController|null>(null);
 useEffect(()=>{
  let live=true;const controller=new AbortController();setLoading(true);setError('');
  readPolarion('/api/polarion/templates'+(revision?'?refresh=1':''),controller.signal).then(data=>{if(live){setChoices(data.types);onChange('');}}).catch(e=>{if(live)setError(e.message);}).finally(()=>{if(live)setLoading(false);});
  return()=>{live=false;controller.abort();};
 },[revision,onChange]);
 useEffect(()=>{preview.current?.abort();setRows(null);setReading(false);return()=>preview.current?.abort();},[value]);
 async function show(){
  preview.current?.abort();const controller=new AbortController();preview.current=controller;setReading(true);setRows(null);setError('');
  try{const body=await readPolarion('/api/polarion/templates?'+new URLSearchParams({id:value,refresh:'1'}),controller.signal);if(!controller.signal.aborted)setRows(body.rows);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'读取检查单失败');}finally{if(!controller.signal.aborted)setReading(false);}
 }
 return <div className="field"><label htmlFor="opinion-task-template">检查单模板 *</label><select id="opinion-task-template" className="select" aria-label="意见检查单模板" value={value} disabled={disabled||loading} onChange={e=>onChange(e.target.value)} required><option value="">{loading?'正在读取检查单名称…':'请选择检查单模板'}</option>{choices.map(t=><option key={t.id} value={t.id}>{t.title}（{t.id}）</option>)}</select>
  <div className="document-search"><button className="btn" type="button" disabled={disabled||loading} onClick={()=>setRevision(v=>v+1)}>刷新模板</button><button className="btn" type="button" disabled={disabled||reading||!value} onClick={show}>{reading?'读取中…':'查看检查项'}</button></div><small className="muted">应与工作项已选的检查单类型一致。模板随本次任务保存，用于校验编号和首次填写意见。</small>
  {error&&<small className="notice error" role="alert">{error}</small>}
  {rows&&<details open><summary>{rows.filter(row=>row.row_type!=='group').length} 个检查项</summary><div className="table-wrap"><table><thead><tr><th>编号</th><th>检查项</th></tr></thead><tbody>{rows.slice(0,100).map((row,i)=>row.row_type==='group'?<tr key={i}><th colSpan={2}>{row.group||row.checkitem}</th></tr>:<tr key={i}><td>{row.number}</td><td>{row.checkitem}</td></tr>)}</tbody></table></div>{rows.length>100&&<small>显示前 100 行，映射使用完整模板。</small>}</details>}
 </div>;
}
