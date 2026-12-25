"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export function useTicketFormReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => { setReady(true); }, []);
  return ready;
}

export function TicketSubmitBar({ ready, busy, unavailable, submitLabel, error }: {
  ready: boolean; busy: boolean; unavailable: boolean; submitLabel: string; error: string;
}) {
  return <>
    <noscript>
      <div className="notice error" role="alert">当前浏览器未启用脚本，无法提交工单。请启用 JavaScript 后刷新页面。</div>
    </noscript>
    {!ready && <div className="notice">正在加载提单功能。如果长时间停留在此提示，请刷新页面。</div>}
    {unavailable && <div className="notice warning">当前没有可用审批人，请联系管理员。</div>}
    {error && <div className="notice error" role="alert">{error}</div>}
    <div className="form-actions">
      <Link className="btn" href="/">取消</Link>
      <button className="btn primary" type="submit" disabled={!ready || busy || unavailable}>
        {!ready ? "正在加载提单功能" : busy ? "提交中…" : submitLabel}
      </button>
    </div>
  </>;
}
