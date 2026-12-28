"use client";
import { useState,useEffect } from 'react';
import type {Speed} from '@/lib/opinion-speed';
import type { OpinionRule } from '@/lib/checklist/mapping.js';
import { editOpinionRules,saveEditedRules,newOpinionRule,type EditorRule } from '@/lib/opinion-editor';

function StatusPicker({values,onChange}:{values:string[];onChange:(values:string[])=>void}){
 const [input,setInput]=useState('');
 function add(){const status=input.trim();if(status&&!values.includes(status))onChange([...values,status]);setInput('');}
 return <div><div className="opinion-status-options">{[['draft','草稿'],['reviewed','回签中'],['verify','确认中']].map(([id,label])=><label key={id}><input type="checkbox" checked={values.includes(id)} onChange={e=>onChange(e.target.checked?[...values,id]:values.filter(s=>s!==id))}/>{label} <small>{id}</small></label>)}</div><div className="form-fields"><label className="field"><span>其他允许的状态 ID</span><input className="input" aria-label="其他允许的状态 ID" value={input} onChange={e=>setInput(e.target.value)} placeholder="其他状态 ID" onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();add();}}}/></label></div><div className="toolbar"><button type="button" className="btn" onClick={add}>添加状态</button></div><div className="opinion-status-tags">{values.map(value=><span className="tag" key={value}>{value}<button type="button" aria-label={`移除状态 ${value}`} onClick={()=>onChange(values.filter(v=>v!==value))}>×</button></span>)}</div></div>;
}
function SpeedControl(){
 const [speed,setSpeed]=useState<Speed|null>(null);
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState('');
 useEffect(()=>{
  const abort=new AbortController();
  fetch('/api/polarion/speed',{signal:abort.signal,cache:'no-store'}).then(async response=>{
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'读取速度失败');
   setSpeed(data.speed);
  }).catch(e=>{if(!abort.signal.aborted)setMessage(e.message);});
  return ()=>abort.abort();
 },[]);
 async function change(value:Speed){
  setBusy(true);setMessage('正在保存…');
  try{
   const response=await fetch('/api/polarion/speed',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({speed:value})});
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'速度保存失败');
   setSpeed(data.speed);setMessage('速度已保存');
  }catch(e){setMessage(e instanceof Error?e.message:'保存失败，请重新打开设置核对');}
  finally{setBusy(false);}
 }
 return <section className="opinion-speed">
  <h3>刷取速度 <small className="muted" role="status">{message}</small></h3>
  <div role="group" aria-label="刷取速度">{(['slow','medium','fast'] as const).map((key,i)=>
   <button type="button" key={key} className="btn" aria-pressed={speed===key} disabled={!speed||busy}
    onClick={()=>{if(speed!==key)void change(key);}}>
    {['慢速','中速（推荐）','快速'][i]}<small>{['预览 1 · 写入 1','预览 3 · 写入 1','预览 5 · 写入 2'][i]}</small>
   </button>)}</div>
  <p className="muted">点击即保存，所有用户共享。正在处理的工作项会继续完成，后续工作项按新速度执行。服务器繁忙时自动降速。</p>
 </section>;
}
export function OpinionConfig({initial,onDirty,onSaved}:{initial:OpinionRule[];onDirty?:()=>void;onSaved?:()=>void}){
 const [rules,setRules]=useState(()=>editOpinionRules(initial)),[selected,setSelected]=useState(0),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[saved,setSaved]=useState(false);
 const current=rules[selected];
 function edit(fn:(rule:EditorRule)=>void){setRules(values=>{const next=structuredClone(values);fn(next[selected]);return next;});setMessage('');setSaved(false);onDirty?.();}
 function addRule(){setRules(v=>[...v,newOpinionRule()]);setSelected(rules.length);onDirty?.();setMessage('');setSaved(false);}
 function deleteRule(){if(!confirm('删除这条规则后，对应类型将使用其他适用规则；没有规则时不能填写。保存后生效，确定删除？'))return;setRules(v=>v.filter((_,i)=>i!==selected));setSelected(Math.max(0,selected-1));onDirty?.();setSaved(false);setMessage('');}
 async function submit(e:React.FormEvent){e.preventDefault();setBusy(true);setMessage('');setSaved(false);try{const value=saveEditedRules(rules);if(value.some(r=>!r.type||!r.statuses.length||!r.expertStates.length))throw Error('请填写工作项类型，并选择允许的工作项状态和专家意见状态。');const response=await fetch('/api/polarion/rules',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});const body=await response.json();if(!response.ok)throw Error(body.error||'保存失败');setRules(editOpinionRules(body));setSaved(true);setMessage('配置已保存。已有任务请重新预览后再导入。');window.dispatchEvent(new Event('polarion-rules-saved'));onSaved?.();}catch(e){setMessage(e instanceof Error?e.message:'保存失败');}finally{setBusy(false);}}
 return <form onSubmit={submit} className="opinion-config-form"><fieldset disabled={busy} className="opinion-config-fieldset"><div className="opinion-config-layout">
  <aside className="opinion-rule-list"><div className="opinion-rule-list-head"><strong>填写规则</strong><button className="btn" type="button" onClick={addRule}>＋ 添加</button></div>{rules.map((r,i)=><button className={'opinion-rule-item'+(selected===i?' active':'')} type="button" key={i} onClick={()=>setSelected(i)} aria-pressed={selected===i}><strong>{r.type==='*'?'通用规则':r.type||'未填写工作项类型'}</strong><span>所有可访问项目</span><small>{r.statuses.length} 个允许状态</small></button>)}{!rules.length&&<p className="muted">暂无规则，请添加。</p>}</aside>
  <div className="opinion-rule-editor"><SpeedControl/>{current?<>
   <div className="opinion-config-section-head"><h3>通用写入规则</h3><button className="btn danger" type="button" onClick={deleteRule}>删除本条规则</button></div><p className="notice">适用于所有可访问项目。项目、文档和检查单模板由用户在创建任务时选择。</p><div className="form-fields"><label className="field"><span>工作项类型 ID *</span><input className="input" required value={current.type} onChange={e=>edit(r=>{r.type=e.target.value;})} placeholder="* 表示所有非标题工作项"/><small>填写 * 设置默认规则；某类型有专用规则时，优先使用专用规则。</small></label></div>
   <section className="opinion-config-section"><h3>允许填写的工作项状态 *</h3><p className="muted">只允许所选状态下的工作项预览和导入；状态名称以项目工作流为准。</p><StatusPicker key={selected} values={current.statuses} onChange={values=>edit(r=>{r.statuses=values;})}/></section>
   <section className="opinion-config-section"><h3>评审专家与意见状态</h3><div className="field-grid"><label className="field"><span>评审专家字段 ID</span><input className="input" value={current.assessorField||'countMember'} onChange={e=>edit(r=>{r.assessorField=e.target.value;})}/><small>用于校验工作项中已经选定的专家。</small></label><div className="field"><span>允许修改的专家意见状态 *</span><div className="opinion-status-options">{[['DRAFT','草稿 / 尚未填写'],['SUBMITTED','已提交']].map(([id,label])=><label key={id}><input type="checkbox" checked={current.expertStates.includes(id)} onChange={e=>edit(r=>{r.expertStates=e.target.checked?[...r.expertStates,id]:r.expertStates.filter(s=>s!==id);})}/>{label}</label>)}</div></div></div><label className="opinion-toggle"><input type="checkbox" checked={current.setDraft} onChange={e=>edit(r=>{r.setDraft=e.target.checked;})}/><span>修改意见后，将受影响专家的意见状态设为草稿</span></label></section>
   <section className="opinion-config-section"><h3>评审结果映射</h3><p className="muted">Excel 评审结果 → Polarion 中实际保存的值。</p><div className="opinion-result-grid">{['ok','nok','na'].map(key=><label className="field" key={key}><span>{key.toUpperCase()} →</span><input className="input" required value={current.resultMap[key]||''} onChange={e=>edit(r=>{r.resultMap[key]=e.target.value;})}/></label>)}</div></section>

  </>:<div className="empty">点击“添加”，开始配置意见填写规则。</div>}</div>
 </div><div className="opinion-config-footer">{message&&<p className={'notice'+(saved?'':' error')} role="status">{message}</p>}<div className="toolbar"><span className="muted">共 {rules.length} 条规则 · 保存后生效</span><button type="submit" className="btn primary">{busy?'保存中…':'保存配置'}</button></div></div></fieldset></form>;
}
