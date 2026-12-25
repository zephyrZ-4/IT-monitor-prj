import Link from "next/link";
import type { ReactNode } from "react";

export type AdminNavGroup = { label: string; items: { id: string; label: string }[] };

export function AdminSectionLayout({ groups, current, basePath, children }: {
  groups: AdminNavGroup[]; current: string; basePath: string; children: ReactNode;
}) {
  return <div className="ticket-settings-layout">
    <nav className="card ticket-settings-categories" aria-label="页面分区">
      {groups.map(group => <div key={group.label}>
        <div className="admin-section-label">{group.label}</div>
        {group.items.map(item => <Link key={item.id} href={`${basePath}?section=${item.id}`} aria-current={current === item.id ? "page" : undefined}>{item.label}</Link>)}
      </div>)}
    </nav>
    <div className="admin-section-main">{children}</div>
  </div>;
}
