"use client";
import {useState} from 'react';
import {formatDate} from '@/lib/format';
type Settings={url:string;itemIdField:string;hasPat:boolean;version:number;targetVersion:number;updatedAt:string};
export function SystemSettings({initial}:{initial:Settings}){
 const [settings,setSettings]=useState(initial),[url,setUrl]=useState(initial.url),[field,setField]=useState(initial.itemIdField),[pat,setPat]=useState(''),[clearPat,setClearPat]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState('');
 async function submit(test=false){
  setBusy(true);setMessage('');setError('');
  try{
   const response=await fetch('/api/admin/settings',{method:test?'POST':'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,itemIdField:field,pat,clearPat,version:settings.version})});
   const result=await response.json();if(!response.ok)throw Error(result.error||'操作失败');
   if(test)setMessage(result.message+'；测试不会保存当前修改。');
   else{setSettings(result);setUrl(result.url);setField(result.itemIdField);setPat('');setClearPat(false);setMessage('配置已保存，意见填写和批量增加专家立即使用新配置。');}
  }catch(e){setError(e instanceof Error?e.message:'操作失败');}finally{setBusy(false);}
 }
 return <div className="card"><div className="card-head"><h2>Polarion 连接配置</h2><span className="tag info">仅管理员</span></div><div className="card-body"><form onSubmit={e=>{e.preventDefault();void submit();}}>
  <fieldset className="settings-fieldset" disabled={busy}>
   <div className="field"><label htmlFor="polarion-url">Polarion URL *</label><input id="polarion-url" className="input" type="url" value={url} onChange={e=>setUrl(e.target.value)} placeholder="http://192.168.200.128/polarion" maxLength={2048} required/><small className="muted">填写 Polarion 访问地址，可包含 /polarion，不需要填写 REST API 路径。</small></div>
   <div className="field"><label htmlFor="polarion-pat">PAT</label><input id="polarion-pat" className="input" type="password" value={pat} onChange={e=>{setPat(e.target.value);if(e.target.value)setClearPat(false);}} placeholder={settings.hasPat?'已配置；留空保持原 PAT':'请填写 Personal Access Token'} autoComplete="new-password" maxLength={16384}/><small className="muted">{settings.hasPat?'已保存 PAT，不显示原值。':'尚未配置 PAT。'} PAT 加密保存；更换时填写新值，留空保持不变。</small></div>
   <label className="settings-checkbox"><input type="checkbox" checked={clearPat} onChange={e=>{setClearPat(e.target.checked);if(e.target.checked)setPat('');}}/>清除已保存 PAT，暂停 Polarion 连接</label>
   <div className="field"><label htmlFor="polarion-field">标识字段 ID *</label><input id="polarion-field" className="input" value={field} onChange={e=>setField(e.target.value)} maxLength={100} pattern="[A-Za-z][A-Za-z0-9_]*" required/><small className="muted">默认 itemId，区分大小写，用于匹配 Excel 中的需求标识。</small></div>
   <p className="muted">任务运行时不能修改连接。修改地址或标识字段后，旧任务需按新连接重新创建；仅更换 PAT 可继续处理原任务。</p>
   {message&&<div className="notice" role="status">{message}</div>}{error&&<div className="notice error" role="alert">{error}</div>}
   <div className="polarion-form-row"><button className="btn primary" type="submit">{busy?'处理中…':'保存设置'}</button><button className="btn" type="button" onClick={()=>submit(true)}>测试连接</button><span className="muted">最近保存：{formatDate(settings.updatedAt)}</span></div>
  </fieldset>
 </form></div></div>;
}
