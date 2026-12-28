"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { APPROVER_PASSWORD_MAX_LENGTH, APPROVER_PASSWORD_MIN_LENGTH, approvalModes, isApprovalMode, type ApprovalPolicy, type ApproverAccount } from "@/lib/approval-types";
import { ActiveTicketTypeOptions, type TicketTypeOption } from "@/components/active-ticket-type-options";

async function saveSettings(method: "PUT" | "POST", body: unknown) {
  const response = await fetch("/api/admin/approvals", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw new Error((await response.json()).error ?? "保存失败");
}

export function ApprovalPolicyForm({ type, initialPolicy, accounts, typeOptions, lockType = false }: { type: string; initialPolicy: ApprovalPolicy; accounts: ApproverAccount[]; typeOptions?: TicketTypeOption[]; lockType?: boolean }) {
  const router = useRouter();
  const [policy, setPolicy] = useState(initialPolicy);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const enabled = accounts.filter(account => account.enabled);
  const disabledNames = accounts.filter(account => !account.enabled && policy.approverIds.includes(account.id)).map(account => account.name);

  function update(next: ApprovalPolicy) {
    setPolicy(next);
    setSaved(false);
    setError("");
  }

  function addOfflineApprover() {
    const next = name.trim();
    if (!next) return;
    if (policy.offlineNames.includes(next)) { setError("该审批人已存在"); return; }
    update({ ...policy, offlineNames: [...policy.offlineNames, next] });
    setName("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError(""); setSaved(false);
    try {
      const approverIds = policy.approverIds.filter(id => enabled.some(account => account.id === id));
      await saveSettings("PUT", { type, policy: { ...policy, approverIds } });
      setPolicy({ ...policy, approverIds });
      setSaved(true);
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "配置保存失败"); }
    finally { setBusy(false); }
  }

  return <section className="card">
    <div className="card-head"><h2>{lockType ? "审批" : "按工单类型配置"}</h2></div>
    <div className="card-body">
      <p className="notice">配置保存后对新提交的工单生效。待审批工单可以在工单详情中改派。</p>
      <form onSubmit={submit}>
        <fieldset className="ticket-applicants" disabled={busy}>
          <div className="field-grid">
            {!lockType && <label className="field"><span>工单类型</span><select className="select" value={type} onChange={event => router.replace(`/admin/approvals?type=${event.target.value}`)}>
              <ActiveTicketTypeOptions options={typeOptions}/>
            </select></label>}
            <label className="field"><span>审批模式</span><select className="select" value={policy.mode} onChange={event => {
              const mode = event.target.value;
              if (isApprovalMode(mode)) update({ ...policy, mode });
            }}>{Object.entries(approvalModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
          </div>
          {policy.mode === "offline" && <div className="ticket-applicant">
            <h3 className="section-title">线下审批人</h3>
            <div className="form-fields">
              <label className="field"><span>审批人姓名</span><input className="input" aria-label="新增线下审批人姓名" placeholder="输入姓名" value={name} maxLength={200} onChange={event => setName(event.target.value)} onKeyDown={event => {
                if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); addOfflineApprover(); }
              }}/></label>
            </div>
            <div className="toolbar">
              <button className="btn" type="button" disabled={!name.trim()} onClick={addOfflineApprover}>添加</button>
            </div>
            <div className="table-wrap ticket-applicant"><table><thead><tr><th>姓名</th><th>操作</th></tr></thead><tbody>
              {policy.offlineNames.map(item => <tr key={item}><td>{item}</td><td><button className="btn danger" type="button" onClick={() => update({ ...policy, offlineNames: policy.offlineNames.filter(entry => entry !== item) })}>移除</button></td></tr>)}
            </tbody></table>{!policy.offlineNames.length && <p className="muted">请添加至少一位线下审批人。</p>}</div>
          </div>}
          {policy.mode === "online" && <div className="ticket-applicant">
            <h3 className="section-title">在线审批人</h3>
            {disabledNames.length > 0 && <p className="notice warning">已停用的账号不会收到新工单。保存时将移出候选名单 · {disabledNames.join("、")}</p>}
            {enabled.length === 0 && <p className="notice warning">请先在工单配置的公共配置中创建或启用审批账号。</p>}
            <div className="field-grid">{enabled.map(account => <label key={account.id}>
              <input type="checkbox" checked={policy.approverIds.includes(account.id)} onChange={event => update({
                ...policy, approverIds: event.target.checked ? [...policy.approverIds, account.id] : policy.approverIds.filter(id => id !== account.id),
              })}/> {account.name} <span className="muted">{account.username}</span>
            </label>)}</div>
          </div>}
          {error && <p className="notice error ticket-applicant" role="alert">{error}</p>}
          {saved && <p className="notice ticket-applicant" role="status">审批配置已保存。</p>}
          <div className="form-actions"><button className="btn primary" type="submit">{busy ? "保存中…" : "保存审批配置"}</button></div>
        </fieldset>
      </form>
    </div>
  </section>;
}

type Editor = { id?: string; username: string; name: string; enabled: boolean; password: string };
const newAccount: Editor = { username: "", name: "", enabled: true, password: "" };

export function ApprovalAccounts({ accounts }: { accounts: ApproverAccount[] }) {
  const router = useRouter();
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  function open(account?: ApproverAccount) {
    setEditor(account ? { ...account, password: "" } : newAccount);
    setSaved(false); setError("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setBusy(true); setError("");
    try {
      await saveSettings("POST", { ...editor, password: editor.password || undefined });
      setEditor(null); setSaved(true);
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "账号保存失败"); }
    finally { setBusy(false); }
  }

  return <section className="card">
    <div className="card-head"><h2>审批账号</h2><button className="btn primary" type="button" disabled={busy} onClick={() => open()}>新增审批账号</button></div>
    {saved && <div className="card-body"><div className="notice" role="status">账号已保存。</div></div>}
    {editor && <form className="card-body" onSubmit={submit}>
      <h3 className="section-title">{editor.id ? "编辑审批账号" : "创建审批账号"}</h3>
      <fieldset className="ticket-applicants" disabled={busy}>
        <div className="field-grid">
          <label className="field"><span>登录账号</span><input className="input" value={editor.username} readOnly={Boolean(editor.id)} required maxLength={60} onChange={event => setEditor({ ...editor, username: event.target.value })}/></label>
          <label className="field"><span>姓名</span><input className="input" value={editor.name} required maxLength={60} onChange={event => setEditor({ ...editor, name: event.target.value })}/></label>
          <label className="field"><span>{editor.id ? "新密码（留空保持原密码）" : "初始密码"}</span><input type="password" autoComplete="new-password" className="input" placeholder={`至少 ${APPROVER_PASSWORD_MIN_LENGTH} 位`} value={editor.password} required={!editor.id} minLength={APPROVER_PASSWORD_MIN_LENGTH} maxLength={APPROVER_PASSWORD_MAX_LENGTH} onChange={event => setEditor({ ...editor, password: event.target.value })}/></label>
          <label className="field"><span>账号状态</span><select className="select" value={editor.enabled ? "enabled" : "disabled"} onChange={event => setEditor({ ...editor, enabled: event.target.value === "enabled" })}><option value="enabled">启用</option><option value="disabled">停用</option></select></label>
        </div>
        <p className="muted">停用账号或重置密码后，已有登录会失效。</p>
        {error && <p className="notice error" role="alert">{error}</p>}
        <div className="form-actions"><button className="btn" type="button" onClick={() => setEditor(null)}>取消</button><button className="btn primary" type="submit">{busy ? "保存中…" : "保存账号"}</button></div>
      </fieldset>
    </form>}
    <div className="table-wrap"><table><thead><tr><th>姓名</th><th>登录账号</th><th>状态</th><th>操作</th></tr></thead><tbody>
      {accounts.map(account => <tr key={account.id}><td>{account.name}</td><td>{account.username}</td><td>{account.enabled ? "启用" : "停用"}</td><td><button className="btn" type="button" disabled={busy} onClick={() => open(account)}>编辑</button></td></tr>)}
    </tbody></table>{!accounts.length && <div className="empty">还没有审批账号</div>}</div>
  </section>;
}
