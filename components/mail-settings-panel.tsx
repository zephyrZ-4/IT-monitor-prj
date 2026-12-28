"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ActiveTicketTypeOptions, type TicketTypeOption } from "@/components/active-ticket-type-options";
import type { mailConfiguration } from "@/lib/mail-settings";
import { mailEvents, renderMailTemplate, templateFields, type MailEvent, type MailTemplate } from "@/lib/mail-types";
import type { OaRecipient } from "@/lib/oa-mail";
import { ticketTypeLabel } from "@/lib/ticket-types";

type Config = Awaited<ReturnType<typeof mailConfiguration>>;
const sections = { sender: "发件设置", recipients: "OA 收件人", rules: "工单通知规则", templates: "邮件模板" } as const;
const sharedSections = { sender: "发件设置", recipients: "OA 收件人", templates: "邮件模板", records: "发送记录" } as const;
type SharedSection = keyof typeof sharedSections;

export function MailSettingsPanel({ config, typeOptions, panel, fixedType, shared = false, initialShared = "sender", records }: {
  config: Config; typeOptions?: TicketTypeOption[]; panel?: keyof typeof sections; fixedType?: string;
  shared?: boolean; initialShared?: SharedSection; records?: ReactNode;
}) {
  const router = useRouter();
  const [section, setSection] = useState<keyof typeof sections>(panel ?? "sender");
  const current = panel ?? (shared ? (initialShared === "records" ? "sender" : initialShared) : section);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function run(body: object, success = "", onSuccess?: (result: { people?: OaRecipient[]; mailId?: string }) => void) {
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/admin/mail", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "邮件操作失败");
      onSuccess?.(result);
      setMessage(result.mailId ? `${success} OA 邮件 ID ${result.mailId}` : result.people?.length === 0 ? "未找到匹配的 OA 人员。" : success);
      if (!("people" in result)) router.refresh();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "邮件操作失败"); }
    finally { setBusy(false); }
  }

  const heading = shared ? sharedSections[initialShared] : sections[current];
  const body = shared && initialShared === "records" ? records : <section className="card ticket-settings-list">
      <div className="card-head"><div><h2>{shared ? "邮件通知" : heading}</h2>{shared && <p className="muted">当前维护{heading}。每张工单自己的通知规则从工单目录进入。</p>}</div></div>
      <div className="card-body">
        {error && <p className="notice error" role="alert">{error}</p>}
        {message && <p className="notice" role="status">{message}</p>}
        <fieldset className="ticket-applicants" disabled={busy}>
          {current === "sender" && <SenderSettings config={config} run={run}/>}
          {current === "recipients" && <RecipientSettings config={config} run={run}/>}
          {current === "rules" && <RuleSettings config={config} run={run} typeOptions={typeOptions} fixedType={fixedType}/>}
          {current === "templates" && <TemplateSettings config={config} run={run}/>}
        </fieldset>
      </div>
    </section>;
  if (panel) return body;
  if (shared) return <div>
    <div className="toolbar" style={{ marginBottom: 16 }}>
      {Object.entries(sharedSections).map(([key, label]) => <Link key={key} className={"btn" + (initialShared === key ? " primary" : "")} aria-current={initialShared === key ? "page" : undefined} href={key === "sender" ? "/admin/ticket-settings?section=mail" : "/admin/ticket-settings?section=mail&tab=" + key}>{label}</Link>)}
    </div>
    {body}
  </div>;
  return <div className="ticket-settings-layout">
    <nav className="card ticket-settings-categories" aria-label="邮件通知配置">
      {Object.entries(sections).map(([key, label]) => <button key={key} type="button" aria-pressed={section === key} disabled={busy} onClick={() => {
        setSection(key as keyof typeof sections); setMessage(""); setError("");
      }}>{label}</button>)}
    </nav>
    {body}
  </div>;
}

type Run = (body: object, success?: string, onSuccess?: (data: { people?: OaRecipient[]; mailId?: string }) => void) => Promise<void>;

function RecipientsSelect({ people, selected, change }: { people: OaRecipient[]; selected: string[]; change: (value: string[]) => void }) {
  if (!people.length) return <p className="muted">请先在「OA 收件人」中确认并添加人员。</p>;
  return <div className="field-grid ticket-mail-checks">{people.map(person => <label key={person.id}>
    <input type="checkbox" checked={selected.includes(person.id)} onChange={event => change(event.target.checked ? [...selected, person.id] : selected.filter(id => id !== person.id))}/>
    <span>{person.name} <small>{person.department}</small></span>
  </label>)}</div>;
}

function PersonOptions({ people }: { people: OaRecipient[] }) {
  return people.map(person => <option key={person.id} value={person.id}>{person.name}{person.department ? ` · ${person.department}` : ""}（{person.id}）</option>);
}

function SenderSettings({ config, run }: { config: Config; run: Run }) {
  const [sender, setSender] = useState(config.sender);
  const [password, setPassword] = useState("");
  const [testId, setTestId] = useState("");
  return <>
    <form onSubmit={event => { event.preventDefault(); void run({ action: "sender", settings: { ...sender, password } }, "发件设置已保存。", () => setPassword("")); }}>
      <div className="field-grid">
        <label className="field"><span>OA 地址</span><input className="input" type="url" required maxLength={500} placeholder="http://oa.example.local" value={sender.oaUrl} onChange={event => setSender({ ...sender, oaUrl: event.target.value })}/></label>
        <label className="field"><span>平台访问地址（用于邮件链接）</span><input className="input" type="url" required maxLength={500} value={sender.platformUrl} onChange={event => setSender({ ...sender, platformUrl: event.target.value })}/></label>
        <label className="field"><span>发件账号</span><input className="input" required maxLength={120} autoComplete="username" value={sender.username} onChange={event => setSender({ ...sender, username: event.target.value })}/></label>
        <label className="field"><span>发件密码</span><input className="input" type="password" maxLength={400} required={!config.sender.hasPassword} autoComplete="new-password" placeholder={config.sender.hasPassword ? "已保存，留空沿用" : "请输入 OA 账号密码"} value={password} onChange={event => setPassword(event.target.value)}/></label>
      </div>
      <div className="ticket-applicant"><h3 className="section-title">默认管理人员收件人</h3><RecipientsSelect people={config.recipients} selected={sender.defaultRecipients} change={value => setSender({ ...sender, defaultRecipients: value })}/></div>
      <div className="form-actions"><button className="btn primary">保存发件设置</button></div>
    </form>
    <div className="ticket-mail-section">
      <h3 className="section-title">测试已保存的发件设置</h3>
      <div className="form-fields">
        <label className="field"><span>测试收件人</span><select className="select" value={testId} onChange={event => setTestId(event.target.value)} aria-label="测试收件人"><option value="">选择测试收件人</option><PersonOptions people={config.recipients}/></select></label>
      </div>
      <div className="toolbar">
        <button className="btn" type="button" disabled={!config.sender.hasPassword} onClick={() => run({ action: "testLogin" }, "OA 登录成功。")}>测试登录</button>
        <button className="btn" type="button" disabled={!testId || !config.sender.hasPassword} onClick={() => {
          if (window.confirm("确认向选中的 OA 收件人发送一封实际测试邮件？")) void run({ action: "testSend", id: testId }, "OA 已确认发送测试邮件。");
        }}>发送测试邮件</button>
      </div>
    </div>
  </>;
}

function RecipientSettings({ config, run }: { config: Config; run: Run }) {
  const [query, setQuery] = useState("");
  const [people, setPeople] = useState<OaRecipient[]>([]);
  const [approver, setApprover] = useState("");
  const [oaId, setOaId] = useState("");
  return <>
    <form onSubmit={event => {
      event.preventDefault(); setPeople([]); void run({ action: "search", query }, "", result => setPeople(result.people ?? []));
    }}><div className="form-fields"><label className="field"><span>OA 姓名</span><input className="input" aria-label="OA 姓名" placeholder="输入 OA 姓名搜索" required maxLength={100} value={query} onChange={event => setQuery(event.target.value)}/></label></div>
      <div className="toolbar"><button className="btn primary" disabled={!config.sender.hasPassword}>搜索 OA 人员</button></div></form>
    {!config.sender.hasPassword && <p className="muted">请先保存发件设置。</p>}
    {people.length > 0 && <div className="table-wrap ticket-applicant"><table><thead><tr><th>OA 姓名</th><th>部门</th><th>内部 ID</th><th>操作</th></tr></thead><tbody>
      {people.map(person => <tr key={person.id}><td>{person.name}</td><td>{person.department || "—"}</td><td>{person.id}</td><td>
        <button className="btn" type="button" onClick={() => run({ action: "recipient", person }, "已确认并保存收件人。")}>确认此人</button></td></tr>)}
    </tbody></table></div>}
    <div className="ticket-mail-section"><h3 className="section-title">已确认的收件人</h3>
      <div className="table-wrap"><table><thead><tr><th>姓名</th><th>部门</th><th>内部 ID</th><th>操作</th></tr></thead><tbody>
        {config.recipients.map(person => <tr key={person.id}><td>{person.name}</td><td>{person.department || "—"}</td><td>{person.id}</td><td><button className="btn danger" type="button" onClick={() => run({ action: "removeRecipient", id: person.id }, "收件人已移除。")}>移除</button></td></tr>)}
      </tbody></table>{!config.recipients.length && <p className="muted">暂无已确认的收件人。</p>}</div>
    </div>
    <form className="ticket-mail-section" onSubmit={event => { event.preventDefault(); void run({ action: "binding", approverId: approver, oaId }, "审批人绑定已保存。"); }}>
      <h3 className="section-title">审批账号绑定 OA 收件人</h3>
      <div className="field-grid">
        <label className="field"><span>审批账号</span><select className="select" required value={approver} onChange={event => {
          setApprover(event.target.value); setOaId(config.bindings.find(item => item.approver_id === event.target.value)?.oa_id ?? "");
        }}><option value="">请选择</option>{config.accounts.map(account => <option key={account.id} value={account.id}>{account.name}（{account.username}）{account.enabled ? "" : " · 停用"}</option>)}</select></label>
        <label className="field"><span>OA 收件人</span><select className="select" value={oaId} onChange={event => setOaId(event.target.value)}><option value="">不绑定</option><PersonOptions people={config.recipients}/></select></label>
      </div>
      <div className="form-actions"><button className="btn primary" disabled={!approver}>保存绑定</button></div>
    </form>
  </>;
}

function RuleSettings({ config, run, typeOptions, fixedType }: { config: Config; run: Run; typeOptions?: TicketTypeOption[]; fixedType?: string }) {
  const [type, setType] = useState(fixedType ?? "cluster-adjustment");
  const [rules, setRules] = useState(() => new Map(config.rules.map(rule => [rule.ticket_type, { enabled: rule.enabled, recipients: rule.recipient_ids }])));
  const rule = rules.get(type) ?? { enabled: false, recipients: [] };
  const setRule = (value: typeof rule) => setRules(current => new Map(current).set(type, value));
  return <form onSubmit={event => { event.preventDefault(); void run({ action: "rule", type, rule }, "工单通知规则已保存。"); }}>
    <div className="field-grid">
      {!fixedType && <label className="field"><span>工单类型</span><select className="select" value={type} onChange={event => setType(event.target.value)}><ActiveTicketTypeOptions options={typeOptions}/></select></label>}
      <label className="field"><span>邮件通知</span><select className="select" value={rule.enabled ? "on" : "off"} onChange={event => setRule({ ...rule, enabled: event.target.value === "on" })}><option value="off">关闭</option><option value="on">启用</option></select></label>
    </div>
    {rule.enabled && <div className="ticket-applicant"><h3 className="section-title">管理人员收件人</h3><p className="muted">留空时使用默认管理人员。在线审批提醒发给所选审批人绑定的 OA 邮箱。</p>
      <RecipientsSelect people={config.recipients} selected={rule.recipients} change={recipients => setRule({ ...rule, recipients })}/>
    </div>}
    <div className="form-actions"><button className="btn primary">保存工单通知规则</button></div>
  </form>;
}

function TemplateSettings({ config, run }: { config: Config; run: Run }) {
  const [event, setEvent] = useState<MailEvent>("approval");
  const [templates, setTemplates] = useState(config.templates);
  const template = templates[event];
  const setTemplate = (value: MailTemplate) => setTemplates({ ...templates, [event]: value });
  const preview = renderMailTemplate(template, {
    工单类型: ticketTypeLabel("cluster-adjustment"), 状态: mailEvents[event], 提交时间: "2026/01/01 09:30",
    处理链接: (config.sender.platformUrl || "http://platform.example.local") + (event === "approval" ? "/approvals/示例工单" : "/admin/tickets/示例工单"),
  });
  return <form onSubmit={submit => { submit.preventDefault(); void run({ action: "template", event, template }, "邮件模板已保存。"); }}>
    <div className="field-grid">
      <label className="field"><span>通知类型</span><select className="select" value={event} onChange={change => setEvent(change.target.value as MailEvent)}>{Object.entries(mailEvents).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      <label className="field"><span>标题</span><input className="input" value={template.subject} required maxLength={150} onChange={change => setTemplate({ ...template, subject: change.target.value })}/></label>
    </div>
    <label className="field ticket-applicant"><span>正文</span><textarea className="textarea" required maxLength={3000} value={template.body} onChange={change => setTemplate({ ...template, body: change.target.value })}/></label>
    <p className="muted">可用变量 {templateFields.map(name => `{{${name}}}`).join("、")}</p>
    <div className="ticket-mail-section"><h3 className="section-title">预览</h3><strong>{preview.subject}</strong><p className="ticket-description-text">{preview.body}</p></div>
    <div className="form-actions"><button className="btn primary">保存邮件模板</button></div>
  </form>;
}
