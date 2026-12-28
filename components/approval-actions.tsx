"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ApproverAccount } from "@/lib/approval-types";

async function submitAction(url: string, method: "PATCH" | "DELETE", payload?: unknown) {
  const response = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
  if (!response.ok) throw new Error((await response.json()).error || "操作失败");
}

export function ApproverLogout() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function logout() {
    setBusy(true); setError("");
    try {
      await submitAction("/api/approvals/session", "DELETE");
      router.replace("/approvals/login"); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "退出登录失败"); }
    finally { setBusy(false); }
  }
  return <div className="toolbar">{error && <span role="alert">{error}</span>}<button className="btn" disabled={busy} onClick={logout}>退出审批账号</button></div>;
}

export function ApprovalDecision({ id }: { id: string }) {
  const router = useRouter();
  const [action, setAction] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await submitAction(`/api/approvals/${id}`, "PATCH", { action, note });
      setDone(true); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "审批失败"); }
    finally { setBusy(false); }
  }
  return <section className="card"><div className="card-head"><h2>审批决定</h2></div><form className="card-body" onSubmit={submit}>
    <fieldset className="ticket-applicants" disabled={busy || done}>
      <label className="field"><span>审批结果 *</span><select className="select" value={action} onChange={event => setAction(event.target.value)} required>
        <option value="">请选择</option><option value="approved">通过，交由管理员处理</option><option value="rejected">驳回</option>
      </select></label>
      <label className="field ticket-applicant"><span>{action === "rejected" ? "驳回原因 *" : "审批意见（选填）"}</span><textarea className="textarea" value={note} onChange={event => setNote(event.target.value)} maxLength={2000} required={action === "rejected"}/></label>
      <p className="muted">申请人凭查询编号和工号可查看审批意见。</p>
      {error && <div className="notice error ticket-applicant" role="alert">{error}</div>}
      <div className="form-actions"><button className="btn primary">{busy ? "提交中…" : done ? "已提交" : "确认审批"}</button></div>
    </fieldset>
  </form></section>;
}

export function ApprovalReassign({ id, choices }: { id: string; choices: ApproverAccount[] }) {
  const router = useRouter();
  const [approverId, setApproverId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await submitAction(`/api/admin/tickets/${id}/approval`, "PATCH", { approverId });
      setApproverId(""); setDone(true); router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "改派失败"); }
    finally { setBusy(false); }
  }
  if (!choices.length) return <p className="muted">暂无其他已启用的审批账号可供改派。</p>;
  return <form onSubmit={submit}>
    <div className="form-fields">
      <label className="field"><span>改派给</span><select className="select" value={approverId} disabled={busy} required onChange={event => { setApproverId(event.target.value); setDone(false); }}>
        <option value="">请选择审批人</option>{choices.map(person => <option key={person.id} value={person.id}>{person.name}（{person.username}）</option>)}
      </select></label>
    </div>
    <div className="toolbar"><button className="btn" disabled={busy || !approverId}>{busy ? "改派中…" : "确认改派"}</button></div>
    {error && <p className="notice error ticket-applicant" role="alert">{error}</p>}
    {done && <p className="notice ticket-applicant" role="status">已改派。</p>}
  </form>;
}
