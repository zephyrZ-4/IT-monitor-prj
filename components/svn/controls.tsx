"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SearchSelect } from "@/components/search-select";
import { formatDate } from "@/lib/format";
import { overdue, overdueHours, type CollectionStatus } from "@/lib/svn/status";
import { href } from "@/lib/svn/views";

export function Switcher({ view, selected, options }: { view: "repo" | "user"; selected: string; options: string[] }) {
  const router = useRouter();
  return <SearchSelect label={view === "repo" ? "仓库" : "用户名"} required={false}
    options={options} value={selected} onChange={value => {
      if (value && value !== selected) router.push(href(view, { [view]: value }));
    }}/>;
}

export function Freshness({ status, initialNow }: { status: CollectionStatus; initialNow: number }) {
  const [now, setNow] = useState(initialNow);
  const router = useRouter();
  useEffect(() => {
    // Use elapsed time so a visitor's local clock cannot change the threshold.
    const start = Date.now();
    let lastRefresh = start;
    const check = () => {
      if (document.hidden) return;
      const current = Date.now();
      const serverTime = initialNow + current - start;
      if (current - lastRefresh >= 300000 || (!overdue(status.lastSuccess, initialNow) && overdue(status.lastSuccess, serverTime) && lastRefresh === start)) {
        lastRefresh = current;
        router.refresh();
      }
      setNow(serverTime);
    };
    setNow(initialNow);
    const tick = setInterval(check, 30000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(tick);
      document.removeEventListener("visibilitychange", check);
    };
  }, [initialNow, router, status.lastSuccess]);
  const stale = overdue(status.lastSuccess, now);
  return <span role="status" className={stale || status.failed ? "svn-warn" : "svn-time"}>
    {stale && <b>超过 {overdueHours} 小时未成功采集 · 数据可能已过期　</b>}
    {status.lastSuccess ? "最近成功 " + formatDate(status.lastSuccess) : "暂无成功采集"}
    {status.failed > 0 && " · " + status.failed + " 个仓库异常"}
  </span>;
}

export function CopyUrl({ url }: { url: string }) {
  const [label, setLabel] = useState("复制");
  async function copy() {
    try {
      if (navigator.clipboard) await navigator.clipboard.writeText(url);
      else {
        const input = document.createElement("input");
        input.value = url;
        document.body.append(input);
        input.select();
        try { if (!document.execCommand("copy")) throw Error(); } finally { input.remove(); }
      }
      setLabel("已复制");
    } catch { setLabel("请手动复制"); }
  }
  return <button type="button" className="svn-text" onClick={copy}>{label}</button>;
}

export function ExpandableRow({ cells, details, columns }: { cells: React.ReactNode; details: React.ReactNode; columns: number }) {
  const [open, setOpen] = useState(false);
  return <>
    <tr className={open ? "svn-selected" : ""}>{cells}<td>
      <button type="button" className="svn-text" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? "收起 ▴" : "展开 ▾"}
      </button>
    </td></tr>
    {open && <tr><td className="svn-nested" colSpan={columns + 1}>{details}</td></tr>}
  </>;
}
