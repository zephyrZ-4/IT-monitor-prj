"use client";

import { useState } from "react";
import { formatDate } from "@/lib/format";

export function HomeAnnouncements({ items }: { items: { id: string; title: string; body: string; pinned: boolean; publishedAt: string | null }[] }) {
  const [open, setOpen] = useState("");
  if (!items.length) return <div className="empty">暂无公告</div>;
  return <div className="home-list">
    {items.map(item => <article key={item.id} className="home-announcement">
      <button type="button" className="home-announcement-title" aria-expanded={open === item.id} onClick={() => setOpen(current => current === item.id ? "" : item.id)}>
        {item.pinned && <span className="tag warning">置顶</span>}
        <span>{item.title}</span>
        <small>{item.publishedAt ? formatDate(item.publishedAt) : ""}</small>
      </button>
      {open === item.id && <p className="home-announcement-body">{item.body}</p>}
    </article>)}
  </div>;
}
