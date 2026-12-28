"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format";

type Settings = {
  url: string; itemIdField: string; hasPat: boolean; svnUrl: string; svnUsername: string;
  hasSvnPassword: boolean; version: number; targetVersion: number; updatedAt: string;
};

export function SystemSettings({ initial, section }: { initial: Settings; section: "polarion" | "svn" }) {
  const [settings, setSettings] = useState(initial);
  const [url, setUrl] = useState(initial.url);
  const [field, setField] = useState(initial.itemIdField);
  const [pat, setPat] = useState("");
  const [clearPat, setClearPat] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [svnUrl, setSvnUrl] = useState(initial.svnUrl || "");
  const [svnUsername, setSvnUsername] = useState(initial.svnUsername || "");
  const [svnPassword, setSvnPassword] = useState("");
  const [clearSvnPassword, setClearSvnPassword] = useState(false);
  let derivedSvn = "请先填写 Polarion URL";
  try { derivedSvn = new URL(url).origin + "/repo"; } catch { /* 地址尚未填完整 */ }

  async function submit(test = false, kind = section) {
    setBusy(true); setMessage(""); setError("");
    try {
      const response = await fetch("/api/admin/settings", {
        method: test ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, itemIdField: field, pat, clearPat, svnUrl, svnUsername, svnPassword, clearSvnPassword, kind, version: settings.version }),
        signal: AbortSignal.timeout(30000),
      });
      const result = await response.json();
      if (!response.ok) throw Error(result.error || "操作失败");
      if (test) setMessage(result.message + "；测试不会保存当前修改。");
      else {
        setSettings(result); setUrl(result.url); setField(result.itemIdField); setPat(""); setClearPat(false);
        setSvnUrl(result.svnUrl); setSvnUsername(result.svnUsername); setSvnPassword(""); setClearSvnPassword(false);
        setMessage(section === "svn" ? "SVN 检查单配置已保存。" : "Polarion 连接已保存，意见填写和批量增加专家立即使用新配置。");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "操作失败");
    } finally { setBusy(false); }
  }

  return <section className="card ticket-settings-list">
    <div className="card-head"><div>
      <h2>{section === "polarion" ? "Polarion 连接" : "SVN 检查单"}</h2>
      <p className="muted">{section === "polarion" ? "意见填写和批量增加专家使用这里的地址、PAT 和标识字段。" : "通过 HTTP/HTTPS 读取仓库中的全局检查单模板。"}</p>
    </div></div>
    <div className="card-body"><form onSubmit={event => { event.preventDefault(); void submit(); }}>
      <fieldset className="settings-fieldset" disabled={busy}>
        {section === "polarion" && <>
          <div className="form-fields">
            <div className="field"><label htmlFor="polarion-url">Polarion URL *</label><input id="polarion-url" className="input" type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="http://192.168.200.128/polarion" maxLength={2048} required/><small className="muted">填写 Polarion 访问地址，可包含 /polarion，不需要填写 REST API 路径。</small></div>
            <div className="field"><label htmlFor="polarion-pat">PAT</label><input id="polarion-pat" className="input" type="password" value={pat} onChange={event => { setPat(event.target.value); if (event.target.value) setClearPat(false); }} placeholder={settings.hasPat ? "已配置；留空保持原 PAT" : "请填写 Personal Access Token"} autoComplete="new-password" maxLength={16384}/><small className="muted">{settings.hasPat ? "已保存 PAT，不显示原值。" : "尚未配置 PAT。"} PAT 加密保存；更换时填写新值，留空保持不变。</small></div>
            <div className="field"><label htmlFor="polarion-field">标识字段 ID *</label><input id="polarion-field" className="input" value={field} onChange={event => setField(event.target.value)} maxLength={100} pattern="[A-Za-z][A-Za-z0-9_]*" required/><small className="muted">默认 itemId，区分大小写，用于匹配 Excel 中的需求标识。</small></div>
          </div>
          <label className="settings-checkbox"><input type="checkbox" checked={clearPat} onChange={event => { setClearPat(event.target.checked); if (event.target.checked) setPat(""); }}/>清除已保存 PAT，暂停 Polarion 连接</label>
        </>}
        {section === "svn" && <>
          <p className="muted">默认地址：{derivedSvn}</p>
          <div className="field-grid">
            <label className="field"><span>SVN 账号</span><input className="input" autoComplete="off" value={svnUsername} maxLength={200} onChange={event => setSvnUsername(event.target.value)}/></label>
            <label className="field"><span>SVN 密码</span><input className="input" type="password" autoComplete="new-password" value={svnPassword} maxLength={4096} placeholder={settings.hasSvnPassword ? "已配置；留空保持原密码" : "请输入 SVN 密码"} onChange={event => { setSvnPassword(event.target.value); if (event.target.value) setClearSvnPassword(false); }}/><small>密码加密保存，不显示原值；留空保持不变。</small></label>
            <label className="field"><span>自定义 SVN 地址（选填）</span><input className="input" type="url" value={svnUrl} maxLength={2048} placeholder={derivedSvn} onChange={event => setSvnUrl(event.target.value)}/><small className="muted">留空自动使用 Polarion 所在服务器的 /repo。</small></label>
          </div>
          <label className="settings-checkbox"><input type="checkbox" checked={clearSvnPassword} onChange={event => { setClearSvnPassword(event.target.checked); if (event.target.checked) setSvnPassword(""); }}/>清除已保存 SVN 密码</label>
          <button className="btn" type="button" onClick={() => submit(true, "svn")}>测试 SVN 连接</button>
        </>}
        {section === "polarion" && <p className="muted">任务运行时不能修改连接。修改地址或标识字段后，旧任务需按新连接重新创建；仅更换 PAT 可继续处理原任务。</p>}
        {section === "svn" && <p className="muted">任务运行时不能修改 SVN 连接。</p>}
        {message && <div className="notice" role="status">{message}</div>}
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="polarion-form-row">
          <button className="btn primary" type="submit">{busy ? "处理中…" : "保存设置"}</button>
          {section === "polarion" && <button className="btn" type="button" onClick={() => submit(true, "polarion")}>测试连接</button>}
          <span className="muted">最近保存：{formatDate(settings.updatedAt)}</span>
        </div>
      </fieldset>
    </form></div>
  </section>;
}
