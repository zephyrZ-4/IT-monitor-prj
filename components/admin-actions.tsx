"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export function LogoutButton({className="btn",iconOnly=false}:{className?:string;iconOnly?:boolean}) {
  const router = useRouter();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  return <><button type="button" className={className} disabled={busy} aria-label={busy?'正在退出':'退出登录'} title={busy?'正在退出':'退出登录'} aria-busy={busy} onClick={async () => {setBusy(true);setError('');try{const r=await fetch("/api/admin/logout", { method: "POST" });if(!r.ok)throw Error('退出失败，请重试');router.push("/admin/login");router.refresh();}catch(e){setError(e instanceof Error?e.message:'退出失败');}finally{setBusy(false);}}}>{iconOnly?<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 5H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h4M10 12h10m-4-4 4 4-4 4"/></svg>:busy?'正在退出…':'退出登录'}</button>{error&&<span role="alert">{error}</span>}</>;
}

export function UploadForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ id: string; duplicate: boolean; warnings: string[]; userCount: number } | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setResult(null);
    try {
      const response = await fetch("/api/import", { method: "POST", body: new FormData(event.currentTarget) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "导入失败");
      setResult(body); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "导入失败"); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}><div className="field-grid"><div className="field"><label>软件用户 XLSX *</label><input className="input" style={{ width: "100%" }} type="file" name="software" accept=".xlsx" required/></div><div className="field"><label>存储用量 CSV *</label><input className="input" style={{ width: "100%" }} type="file" name="usage" accept=".csv" required/></div><div className="field"><label>存储规则 CSV *</label><input className="input" style={{ width: "100%" }} type="file" name="rules" accept=".csv" required/></div></div><p className="muted">三份文件会作为一次快照统一校验和入库。重复上传同一组文件不会新增快照。</p>{error && <div className="notice error">{error}</div>}{result && <div className={`notice ${result.warnings.length ? "warning" : ""}`}>{result.duplicate ? "这组文件已导入，未创建新快照。" : `导入成功：${result.userCount} 个用户，${result.warnings.length} 条提示。`}{result.warnings.length > 0 && <details style={{ marginTop: 8 }}><summary>查看导入提示</summary><ul>{result.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></details>}</div>}<div className="form-actions"><button className="btn primary" disabled={busy}>{busy ? "正在校验并导入…" : "开始导入"}</button></div></form>;
}

export function TicketDecision({ id, initialStatus, initialNote, opinion=false, initialUses=1 }: { id: string; initialStatus: string; initialNote: string; opinion?: boolean; initialUses?: number }) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [note, setNote] = useState(initialNote);
  const [uses,setUses]=useState(initialUses);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function submit(event: React.FormEvent) {
    event.preventDefault(); setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/admin/tickets/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status, note, ...(opinion?{uses}:{}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || "保存失败");
      setMessage(opinion?"处理结果已保存。批准后的密钥可在工单查询中查看。":"处理状态已保存。业务数据会在下一次导入后更新。"); router.refresh();
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "保存失败"); }
    finally { setBusy(false); }
  }
  return <form onSubmit={submit}><div className="field-grid"><div className="field"><label>处理状态</label><select className="select" value={status} onChange={(event) => setStatus(event.target.value)}><option>待处理</option><option>处理中</option><option value="已处理">{opinion?"批准（发放密钥）":"已处理"}</option><option>已驳回</option></select></div>{opinion&&<label className="field"><span>密钥总使用次数</span><input className="input" type="number" min={1} max={100000} value={uses} onChange={e=>setUses(Number(e.target.value))} required/><small>重复保存不会重新发钥或重置已用次数；改回待处理或驳回会停用密钥。</small></label>}</div><div className="field" style={{ marginTop: 17 }}><label>管理员备注</label><textarea className="textarea" value={note} onChange={(event) => setNote(event.target.value)} maxLength={2000}/></div>{message && <div className="notice" style={{ marginTop: 15 }}>{message}</div>}<div className="form-actions"><button className="btn primary" disabled={busy}>{busy ? "保存中…" : "保存处理结果"}</button></div></form>;
}
