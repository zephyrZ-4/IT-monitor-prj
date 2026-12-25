"use client";

import { useState } from "react";
import { ActiveTicketTypeOptions, type TicketTypeOption } from "@/components/active-ticket-type-options";
import type { SubmitterRule } from "@/lib/submitter-rules";
export function SubmitterRulesForm({ rules, typeOptions, lockType = false, initialType = "cluster-adjustment" }: { rules: Array<SubmitterRule & { ticket_type: string }>; typeOptions?: TicketTypeOption[]; lockType?: boolean; initialType?: string }) {
  const [type, setType] = useState(initialType);
  const [configs, setConfigs] = useState(() => new Map(rules.map(rule => [rule.ticket_type, { restricted: rule.restricted, people: rule.people }])));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const rule = configs.get(type) ?? { restricted: false, people: [] };

  function change(next: SubmitterRule) {
    setConfigs(current => new Map(current).set(type, next));
    setError(""); setMessage("");
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setMessage("");
    try {
      const saved = rule.restricted ? rule : { ...rule, people: rule.people.filter(person => person.name.trim() && person.employeeId.trim()) };
      const response = await fetch("/api/admin/submitter-rules", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, rule: saved }) });
      if (!response.ok) throw new Error((await response.json()).error || "名单保存失败");
      setConfigs(current => new Map(current).set(type, saved));
      setMessage("提单限制已保存。");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "名单保存失败"); }
    finally { setBusy(false); }
  }

  return <form className="card" onSubmit={submit}>
    <div className="card-head"><h2>{lockType ? "提单人" : "按工单类型配置"}</h2></div>
    <div className="card-body"><fieldset className="ticket-applicants" disabled={busy}>
      <div className="field-grid">
        {!lockType && <label className="field"><span>工单类型</span><select className="select" value={type} onChange={event => { setType(event.target.value); setError(""); setMessage(""); }}><ActiveTicketTypeOptions options={typeOptions}/></select></label>}
        <label className="field"><span>提单范围</span><select className="select" value={rule.restricted ? "people" : "all"} onChange={event => change({ ...rule, restricted: event.target.value === "people" })}>
          <option value="all">不限人员</option><option value="people">仅指定人员</option>
        </select></label>
      </div>
      {rule.restricted && <section className="ticket-applicant" aria-label="允许提单的人员">
        <p className="muted">请录入姓名和工号。多人申请时按首位申请人检查名单。</p>
        {rule.people.map((person, index) => <div className="ticket-applicant-row" key={index}>
          <span>第 {index + 1} 人</span><div className="ticket-applicant-fields">
            <label className="field"><span>姓名</span><input className="input" required maxLength={60} value={person.name} onChange={event => change({ ...rule, people: rule.people.map((item, i) => i === index ? { ...item, name: event.target.value } : item) })}/></label>
            <label className="field"><span>工号</span><input className="input" required maxLength={60} value={person.employeeId} onChange={event => change({ ...rule, people: rule.people.map((item, i) => i === index ? { ...item, employeeId: event.target.value } : item) })}/></label>
          </div><button className="btn danger" type="button" onClick={() => change({ ...rule, people: rule.people.filter((_, i) => i !== index) })}>移除</button>
        </div>)}
        <div className="ticket-applicant-footer"><button className="btn" type="button" onClick={() => change({ ...rule, people: [...rule.people, { name: "", employeeId: "" }] })} disabled={rule.people.length >= 1000}>＋ 添加人员</button></div>
      </section>}
      {error && <p className="notice error ticket-applicant" role="alert">{error}</p>}
      {message && <p className="notice ticket-applicant" role="status">{message}</p>}
      <div className="form-actions"><button className="btn primary">{busy ? "保存中…" : "保存提单限制"}</button></div>
    </fieldset></div>
  </form>;
}
