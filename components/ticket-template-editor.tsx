"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { IconPicker } from "@/components/icon-picker";
import { approvalModes, type ApproverAccount } from "@/lib/approval-types";
import { resolveNavIcon, type NavIconName } from "@/lib/nav-icons";
import { emptyTemplateDraft, newFieldId, TEMPLATE_FIELD_TYPES, type TemplateDraft, type TemplateField, type TemplateFieldType } from "@/lib/ticket-template";
import type { CatalogCategory, CatalogTemplate } from "@/lib/ticket-catalog";
import type { OaRecipient } from "@/lib/oa-mail";

const fieldTypeLabel = { text: "单行文本", textarea: "多行文本", select: "下拉选项", images: "图片附件" } as const;
const steps = [
  { id: "basic", label: "基本信息" },
  { id: "fields", label: "表单字段" },
  { id: "rules", label: "审批与通知" },
] as const;
type Step = (typeof steps)[number]["id"];

export function TicketTemplateEditor({ template, categories, accounts, recipients, bindings, initialStep = "basic" }: {
  template: CatalogTemplate; categories: CatalogCategory[]; accounts: ApproverAccount[];
  recipients: OaRecipient[]; bindings: { approver_id: string; oa_id: string }[]; initialStep?: Step;
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>(initialStep);
  const [name, setName] = useState(template.name);
  const [icon, setIcon] = useState<NavIconName>(resolveNavIcon(template.icon, "/tickets/form/" + template.id));
  const [categoryId, setCategoryId] = useState(template.categoryId);
  const [draft, setDraft] = useState<TemplateDraft>(template.draft ?? emptyTemplateDraft());
  const [status, setStatus] = useState(template.status);
  const [published, setPublished] = useState(template.publishedVersion != null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  useEffect(() => { setStep(initialStep); setMessage(""); setError(""); }, [initialStep]);
  const bound = new Map(bindings.map(item => [item.approver_id, item.oa_id]));
  const recipientName = new Map(recipients.map(item => [item.id, item.name]));

  function updateField(id: string, patch: Partial<TemplateField>) {
    setDraft(current => ({ ...current, fields: current.fields.map(field => field.id === id ? { ...field, ...patch } : field) }));
  }
  function moveField(index: number, direction: number) {
    const next = index + direction;
    if (next < 0 || next >= draft.fields.length) return;
    const fields = [...draft.fields];
    [fields[index], fields[next]] = [fields[next], fields[index]];
    setDraft(current => ({ ...current, fields }));
  }

  async function submit(action: "saveTemplate" | "publishTemplate" | "disableTemplate") {
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/admin/ticket-catalog", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id: template.id, name, icon, categoryId, draft }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "保存失败");
      if (action === "publishTemplate") { setStatus("published"); setPublished(true); }
      if (action === "disableTemplate") setStatus("disabled");
      setMessage(action === "publishTemplate" ? "工单已发布，刷新用户页面后可见。" : action === "disableTemplate" ? "工单已停用，历史记录仍可查询。" : "草稿已保存。");
      router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "保存失败"); }
    finally { setBusy(false); }
  }

  return <div className="ticket-settings-layout">
    <nav className="card ticket-settings-categories" aria-label="模板编辑步骤">
      <div className="admin-section-label">编辑步骤</div>
      {steps.map(item => <button key={item.id} type="button" aria-pressed={step === item.id} onClick={() => {
        setStep(item.id); setMessage(""); setError("");
        router.replace(item.id === "basic" ? "/admin/ticket-settings/templates/" + template.id : "/admin/ticket-settings/templates/" + template.id + "?step=" + item.id, { scroll: false });
      }}>{item.label}</button>)}
    </nav>
    <section className="card ticket-settings-list">
      <div className="card-head"><div><h2>{steps.find(item => item.id === step)?.label}</h2><p className="muted">{status === "published" ? "已发布" : status === "disabled" ? "已停用" : "草稿"} · {name}</p></div></div>
      <div className="card-body homepage-admin-form">
        {step === "basic" && <div className="form-fields">
          <label className="field"><span>工单名称</span><input className="input" value={name} maxLength={40} onChange={event => setName(event.target.value)}/></label>
          <label className="field"><span>分类</span><select className="select" value={categoryId} onChange={event => setCategoryId(event.target.value)}>{categories.map(category => <option key={category.id} value={category.id}>{category.label}{category.enabled ? "" : "（已停用）"}</option>)}</select></label>
          <div className="field"><span>侧栏图标</span><IconPicker value={icon} onChange={setIcon} disabled={busy}/></div>
        </div>}
        {step === "fields" && <section>
          <div className="toolbar" style={{ justifyContent: "space-between", marginBottom: 12 }}><h3 className="section-title" style={{ margin: 0 }}>表单字段</h3>
            <button className="btn" type="button" disabled={busy || draft.fields.length >= 30} onClick={() => setDraft(current => ({ ...current, fields: [...current.fields, { id: newFieldId(), type: "text", label: "新字段", required: true, options: [], optionSource: "manual" }] }))}>＋ 添加字段</button>
          </div>
          {draft.fields.map((field, index) => <div className="ticket-item" key={field.id}>
            <div className="ticket-item-head"><span>字段 {index + 1}</span><div className="toolbar">
              <button className="btn" type="button" disabled={index === 0} onClick={() => moveField(index, -1)}>上移</button>
              <button className="btn" type="button" disabled={index === draft.fields.length - 1} onClick={() => moveField(index, 1)}>下移</button>
              <button className="btn danger" type="button" disabled={draft.fields.length <= 1} onClick={() => setDraft(current => ({ ...current, fields: current.fields.filter(item => item.id !== field.id) }))}>删除</button>
            </div></div>
            <div className="field-grid">
              <label className="field"><span>字段名称</span><input className="input" value={field.label} maxLength={40} onChange={event => updateField(field.id, { label: event.target.value })}/></label>
              <label className="field"><span>字段类型</span><select className="select" value={field.type} onChange={event => updateField(field.id, { type: event.target.value as TemplateFieldType, options: [], optionSource: "manual" })}>{TEMPLATE_FIELD_TYPES.map(type => <option key={type} value={type}>{fieldTypeLabel[type]}</option>)}</select></label>
              {field.type === "select" && <label className="field"><span>选项来源</span><select className="select" value={field.optionSource} onChange={event => updateField(field.id, { optionSource: event.target.value as TemplateField["optionSource"] })}>
                <option value="manual">手工填写</option><option value="cluster-projects">集群项目列表</option><option value="polarion-projects">Polarion 项目列表</option><option value="polarion-categories">Polarion 工作处理类型</option>
              </select></label>}
            </div>
            <label className="settings-checkbox"><input type="checkbox" checked={field.required} onChange={event => updateField(field.id, { required: event.target.checked })}/>必填</label>
            {field.type === "select" && field.optionSource === "manual" && <label className="field"><span>选项，每行一个</span><textarea className="textarea" value={field.options.join("\n")} onChange={event => updateField(field.id, { options: event.target.value.split("\n") })}/></label>}
          </div>)}
        </section>}
        {step === "rules" && <>
          <div className="form-fields"><label className="field"><span>审批模式</span><select className="select" value={draft.approval.mode} onChange={event => setDraft(current => ({ ...current, approval: { ...current.approval, mode: event.target.value as TemplateDraft["approval"]["mode"] } }))}>{Object.entries(approvalModes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label></div>
          {draft.approval.mode === "offline" && <label className="field"><span>线下审批人，每行一个</span><textarea className="textarea" value={draft.approval.offlineNames.join("\n")} onChange={event => setDraft(current => ({ ...current, approval: { ...current.approval, offlineNames: event.target.value.split("\n").map(item => item.trim()).filter(Boolean) } }))}/></label>}
          {draft.approval.mode === "online" && <div className="homepage-shortcut-picks">{accounts.filter(account => account.enabled).map(account => {
            const oaId = bound.get(account.id);
            return <label key={account.id} className="settings-checkbox"><input type="checkbox" checked={draft.approval.approverIds.includes(account.id)} onChange={() => setDraft(current => ({ ...current, approval: { ...current.approval, approverIds: current.approval.approverIds.includes(account.id) ? current.approval.approverIds.filter(id => id !== account.id) : [...current.approval.approverIds, account.id] } }))}/>{account.name}{draft.mail.enabled ? <span className="muted"> · {oaId ? `已绑定 ${recipientName.get(oaId) ?? oaId}` : "未绑定 OA 收件人"}</span> : null}</label>;
          })}</div>}
          <label className="settings-checkbox"><input type="checkbox" checked={draft.submitter.restricted} onChange={event => setDraft(current => ({ ...current, submitter: { ...current.submitter, restricted: event.target.checked } }))}/>仅指定人员可提单</label>
          {draft.submitter.restricted && <label className="field"><span>提单人，每行“姓名,工号”</span><textarea className="textarea" value={draft.submitter.people.map(person => person.name + "," + person.employeeId).join("\n")} onChange={event => setDraft(current => ({ ...current, submitter: { ...current.submitter, people: event.target.value.split("\n").map(line => { const [personName, employeeId] = line.split(","); return { name: (personName ?? "").trim(), employeeId: (employeeId ?? "").trim() }; }).filter(person => person.name && person.employeeId) } }))}/></label>}
          <label className="settings-checkbox"><input type="checkbox" checked={draft.mail.enabled} onChange={event => setDraft(current => ({ ...current, mail: { ...current.mail, enabled: event.target.checked } }))}/>开启邮件通知</label>
          {draft.mail.enabled && <>
            <p className="muted">管理人员收件人留空时使用默认收件人。在线审批提醒发给所选审批人绑定的 OA 邮箱。<Link className="link" href="/admin/ticket-settings?section=mail&tab=recipients">前往收件人绑定</Link></p>
            {recipients.length ? <div className="homepage-shortcut-picks">{recipients.map(person => <label key={person.id} className="settings-checkbox"><input type="checkbox" checked={draft.mail.recipientIds.includes(person.id)} onChange={() => setDraft(current => ({ ...current, mail: { ...current.mail, recipientIds: current.mail.recipientIds.includes(person.id) ? current.mail.recipientIds.filter(id => id !== person.id) : [...current.mail.recipientIds, person.id] } }))}/>{person.name}</label>)}</div> : <p className="muted">请先在邮件通知中确认 OA 收件人。</p>}
          </>}
        </>}
        {message && <div className="notice" role="status">{message}</div>}
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="toolbar">
          <button className="btn" type="button" disabled={busy} onClick={() => submit("saveTemplate")}>保存草稿</button>
          <Link className="btn" href={"/admin/ticket-settings/preview/" + template.id}>预览</Link>
          <button className="btn primary" type="button" disabled={busy} onClick={() => submit("publishTemplate")}>发布</button>
          {published && status === "published" && <button className="btn danger" type="button" disabled={busy} onClick={() => submit("disableTemplate")}>停用</button>}
          <Link className="btn" href="/admin/ticket-settings">返回工单配置</Link>
        </div>
      </div>
    </section>
  </div>;
}
