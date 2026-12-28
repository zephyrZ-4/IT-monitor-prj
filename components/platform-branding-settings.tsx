"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PLATFORM_ICON_ACCEPT, PLATFORM_NAME_MAX, PLATFORM_SUBTITLE_MAX, type PlatformConfig } from "@/lib/platform-branding";

export function PlatformBrandingSettings({ initial }: { initial: PlatformConfig }) {
  const router = useRouter();
  const [settings, setSettings] = useState(initial);
  const [name, setName] = useState(initial.name);
  const [subtitle, setSubtitle] = useState(initial.subtitle);
  const [icon, setIcon] = useState<File | null>(null);
  const [preview, setPreview] = useState(initial.iconUrl);
  const [restoreIcon, setRestoreIcon] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function chooseIcon(file: File | null) {
    setIcon(file);
    setRestoreIcon(false);
    setPreview(file ? URL.createObjectURL(file) : settings.iconUrl);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setMessage(""); setError("");
    try {
      const body = new FormData();
      body.set("name", name);
      body.set("subtitle", subtitle);
      if (restoreIcon) body.set("restoreIcon", "true");
      else if (icon) body.set("icon", icon);
      const response = await fetch("/api/admin/platform-branding", { method: "PUT", body, signal: AbortSignal.timeout(30000) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "保存失败");
      setSettings(result);
      setName(result.name);
      setSubtitle(result.subtitle);
      setIcon(null);
      setRestoreIcon(false);
      setPreview(result.iconUrl);
      setMessage("平台标识已保存，左上角图标和名称会立即更新。");
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "保存失败");
    } finally {
      setBusy(false);
    }
  }

  return <section className="card ticket-settings-list">
    <div className="card-head"><div>
      <h2>平台标识</h2>
      <p className="muted">左上角图标和名称、浏览器标题、页脚以及导出文件作者都会使用这里的配置。</p>
    </div></div>
    <div className="card-body">
      <form className="homepage-admin-form" onSubmit={event => { void submit(event); }}>
        <div className="platform-brand-preview" aria-hidden="true">
          <img src={preview} alt="" width={32} height={32}/>
          <span><strong>{name || "平台名称"}</strong>{subtitle ? <small>{subtitle}</small> : null}</span>
        </div>
        <div className="form-fields">
          <label className="field"><span>平台名称 *</span><input className="input" value={name} maxLength={PLATFORM_NAME_MAX} onChange={event => setName(event.target.value)} required/></label>
          <label className="field"><span>左上角副标题</span><input className="input" value={subtitle} maxLength={PLATFORM_SUBTITLE_MAX} onChange={event => setSubtitle(event.target.value)} placeholder="留空则不显示"/></label>
        </div>
        <label className="field"><span>平台图标</span>
          <input className="input" type="file" accept={PLATFORM_ICON_ACCEPT} onChange={event => chooseIcon(event.target.files?.[0] ?? null)}/>
          <small className="muted">支持 PNG、JPEG、WebP、GIF，最大 512 KB。不选文件则保持当前图标。</small>
        </label>
        {(settings.hasCustomIcon || restoreIcon) && <label className="settings-checkbox">
          <input type="checkbox" checked={restoreIcon} onChange={event => { setRestoreIcon(event.target.checked); if (event.target.checked) { setIcon(null); setPreview("/platform-icon.png"); } else setPreview(icon ? preview : settings.iconUrl); }}/>
          恢复内置图标
        </label>}
        {message && <div className="notice" role="status">{message}</div>}
        {error && <div className="notice error" role="alert">{error}</div>}
        <div className="toolbar"><button className="btn primary" type="submit" disabled={busy}>{busy ? "保存中…" : "保存平台标识"}</button></div>
      </form>
    </div>
  </section>;
}
