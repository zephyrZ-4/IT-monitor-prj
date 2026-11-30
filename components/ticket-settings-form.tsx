"use client";

import { useState } from "react";
import type { TicketOptions } from "@/lib/ticket-types";

const fields = [
  { key: "polarionProjects", label: "Polarion 项目", name: "项目名称", description: "用于密码找回和工作处理的项目选择。" },
  { key: "polarionCategories", label: "Polarion 工作处理类型", name: "类型名称", description: "用于工作处理的问题类型选择。" },
  { key: "clusterApprovers", label: "集群资源调整审批人", name: "审批人姓名", description: "审批在线下完成，工单记录申请人所选的审批人。" },
] as const;

type Editor = { action: "add" } | { action: "edit" | "delete"; index: number };

export function TicketSettingsForm({ initialOptions, initialVersion }: { initialOptions: TicketOptions; initialVersion: number }) {
  const [field, setField] = useState<(typeof fields)[number]>(fields[0]);
  const [options, setOptions] = useState(initialOptions);
  const [version, setVersion] = useState(initialVersion);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const items = options[field.key];

  function openEditor(next: Editor | null) {
    setEditor(next);
    setName(next?.action === "edit" ? items[next.index] : "");
    setMessage("");
    setError("");
  }

  async function save(itemsToSave: string[], feedback: string) {
    setBusy(true);
    setMessage("");
    setError("");
    try {
      const next = { ...options, [field.key]: itemsToSave };
      const response = await fetch("/api/admin/ticket-settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ options: next, version }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "配置保存失败");
      setOptions(next);
      setVersion(result.version);
      setEditor(null);
      setMessage(feedback);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "配置保存失败");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || busy) return;
    if (editor.action === "delete") {
      void save(items.filter((_, index) => index !== editor.index), "已删除选项。");
      return;
    }
    const value = name.trim();
    if (!value) { setError("请输入" + field.name); return; }
    if (items.some((entry, index) => entry === value && (editor.action === "add" || index !== editor.index))) {
      setError("该选项已存在。");
      return;
    }
    if (editor.action === "add") {
      void save([...items, value], "已新增选项。");
    } else {
      void save(items.map((entry, index) => index === editor.index ? value : entry), "已保存修改。");
    }
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    const reordered = [...items];
    [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
    void save(reordered, "已更新选项顺序。");
  }

  return <div className="ticket-settings-layout">
    <nav className="card ticket-settings-categories" aria-label="工单配置类别">
      {fields.map(item => <button key={item.key} type="button" aria-pressed={field.key === item.key} disabled={busy} onClick={() => {
        setField(item);
        openEditor(null);
      }}><span>{item.label}</span><span className="mono muted">{options[item.key].length}</span></button>)}
    </nav>
    <section className="card ticket-settings-list" aria-label={field.label}>
      <div className="card-head">
        <div><h2>{field.label}</h2><p className="muted">{field.description}</p></div>
        <button className="btn primary" type="button" disabled={busy || items.length >= 1000} onClick={() => openEditor({ action: "add" })}>＋ 新增</button>
      </div>
      {(editor || message || error) && <div className="card-body ticket-settings-feedback">
        {editor && <form className="toolbar ticket-query" onSubmit={submit} key={editor.action === "add" ? "add" : editor.action + editor.index}>
          {editor.action === "delete"
            ? <span>删除「{items[editor.index]}」？已提交工单保留原选项。</span>
            : <label className="field"><span>{field.name}</span><input className="input" value={name} onChange={event => { setName(event.target.value); setError(""); }}
              maxLength={200} required disabled={busy} autoFocus/></label>}
          <button className={editor.action === "delete" ? "btn danger" : "btn primary"} type="submit" disabled={busy}>
            {busy ? "保存中…" : editor.action === "delete" ? "确认删除" : "保存"}
          </button>
          <button className="btn" type="button" onClick={() => openEditor(null)} disabled={busy}>取消</button>
        </form>}
        {message && <div className="notice" role="status">{message}</div>}
        {error && <div className="notice error" role="alert">{error}</div>}
      </div>}
      {items.length ? <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">{field.name}</th><th scope="col">顺序</th><th scope="col">操作</th></tr></thead>
          <tbody>{items.map((item, index) => <tr key={item}>
            <td className="ticket-settings-name">{item}</td>
            <td><div className="toolbar">
              <button className="btn ticket-settings-move" type="button" aria-label={`上移 ${item}`} title="上移" disabled={busy || !!editor || index === 0} onClick={() => move(index, -1)}>↑</button>
              <button className="btn ticket-settings-move" type="button" aria-label={`下移 ${item}`} title="下移" disabled={busy || !!editor || index === items.length - 1} onClick={() => move(index, 1)}>↓</button>
            </div></td>
            <td><div className="toolbar">
              <button className="btn" type="button" aria-label={`编辑 ${item}`} disabled={busy} onClick={() => openEditor({ action: "edit", index })}>编辑</button>
              <button className="btn danger" type="button" aria-label={`删除 ${item}`} disabled={busy} onClick={() => openEditor({ action: "delete", index })}>删除</button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div> : <div className="empty">暂无选项，可点击“新增”添加。</div>}
    </section>
  </div>;
}
