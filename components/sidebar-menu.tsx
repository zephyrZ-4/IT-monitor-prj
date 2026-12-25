"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { analysisSections, polarionSections, ticketMenuGroups } from "@/lib/navigation";

export function SidebarMenu({ admin, pendingTickets = 0 }: { admin: boolean; pendingTickets?: number }) {
  const pathname = usePathname();
  const isApprovalPage = pathname === "/approvals" || pathname.startsWith("/approvals/");
  const currentModule = pathname === "/" ? "home"
    : pathname.startsWith("/polarion") || pathname === "/admin/polarion" ? "polarion"
    : pathname === "/tickets" || pathname.startsWith("/tickets/") ? "tickets"
    : pathname.startsWith("/admin") || isApprovalPage ? "system" : "cluster";
  const modules = [
    { id: "home", label: "首页", groups: [], links: [
      { href: "/", label: "平台首页", icon: "⌂" },
    ] },
    { id: "tickets", label: "工单", groups: ticketMenuGroups, links: [
      { href: "/tickets/lookup", label: "工单查询", icon: "⌕" },
    ] },
    { id: "polarion", label: "Polarion数据", groups: [], links: polarionSections },
    { id: "cluster", label: "集群数据", groups: [], links: [
      { href: "/cluster", label: "数据总览", icon: "◫" },
      ...analysisSections,
    ] },
    { id: "system", label: "系统管理", groups: [], links: [
      { href: admin ? "/admin" : "/admin/login", label: admin ? "数据导入" : "管理员登录", icon: "⇧" },
      { href: "/approvals/login", label: "审批人登录", icon: "☑" },
      ...(admin ? [
        { href: "/admin/tickets?status=" + encodeURIComponent("待处理"), label: "待处理工单 " + pendingTickets, icon: "☑" },
        { href: "/admin/ticket-settings", label: "工单配置", icon: "⚙" },
        { href: "/admin/approvals", label: "审批配置", icon: "☑" },
        { href: "/admin/submitter-rules", label: "提单人限制", icon: "♙" },
        { href: "/admin/mail", label: "邮件通知", icon: "✉" },
        { href: "/admin/settings", label: "平台设置", icon: "⚙" },
      ] : []),
    ] },
  ];

  return <div className="sidebar-menu">
    {modules.map(({ id, label, groups, links }) => <details key={id} className="sidebar-module" open={currentModule === id}>
      <summary className="sidebar-module-title"><span>{label}</span><span className="sidebar-caret" aria-hidden="true">▸</span></summary>
      <nav className="side-nav" aria-label={label}>
        {groups.map((group) => <details key={group.id} className="sidebar-submodule" open>
          <summary className="sidebar-submodule-title">
            <span className="sidebar-submodule-label"><span aria-hidden="true">{group.icon}</span>{group.label}</span>
            <span className="sidebar-caret" aria-hidden="true">▸</span>
          </summary>
          <nav className="side-nav sidebar-subnav" aria-label={`${group.label}工单`}>
            {group.links.map(({ href, label: text, icon }) => <Link key={href} href={href} className="side-link" aria-current={pathname === href ? "page" : undefined}>
              <span aria-hidden="true">{icon}</span>{text}
            </Link>)}
          </nav>
        </details>)}
        {links.map(({ href, label: text, icon }) => {
          const active = pathname === href.split("?")[0]
            || (href.startsWith("/admin/tickets?") && pathname.startsWith("/admin/tickets/"))
            || (href === "/approvals/login" && isApprovalPage);
          return <Link key={href} href={href} className="side-link" aria-current={active ? "page" : undefined}>
            <span aria-hidden="true">{icon}</span>{text}
          </Link>;
        })}
      </nav>
    </details>)}
  </div>;
}
