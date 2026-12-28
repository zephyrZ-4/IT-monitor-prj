"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { NavIcon, navIconForHref } from "@/components/nav-icon";
import { resolveNavIcon } from "@/lib/nav-icons";
import { analysisSections, polarionSections, ticketMenuGroups, type TicketMenuGroup } from "@/lib/navigation";

export function SidebarMenu({ admin, pendingTickets = 0, ticketGroups = ticketMenuGroups }: { admin: boolean; pendingTickets?: number; ticketGroups?: TicketMenuGroup[] }) {
  const pathname = usePathname();
  const isApprovalPage = pathname === "/approvals" || pathname.startsWith("/approvals/");
  const currentModule = pathname === "/" ? "home"
    : pathname.startsWith("/polarion") || pathname === "/admin/polarion" ? "polarion"
    : pathname === "/tickets" || pathname.startsWith("/tickets/") ? "tickets"
    : pathname === "/svn" || pathname.startsWith("/svn/") ? "svn"
    : pathname.startsWith("/admin") || isApprovalPage ? "system" : "cluster";
  const modules = [
    { id: "home", label: "首页", groups: [], links: [
      { href: "/", label: "平台首页" },
    ] },
    { id: "tickets", label: "工单", groups: ticketGroups, links: [
      { href: "/tickets/lookup", label: "工单查询" },
    ] },
    { id: "polarion", label: "Polarion数据", groups: [], links: polarionSections },
    { id: "cluster", label: "集群数据", groups: [], links: [
      { href: "/cluster", label: "数据总览" },
      ...analysisSections,
    ] },
    { id: "svn", label: "SVN数据", groups: [], links: [
      { href: "/svn", label: "数据总览" },
      { href: "/svn/repositories", label: "仓库详情" },
      { href: "/svn/users", label: "用户详情" },
    ] },
    { id: "system", label: "系统管理", groups: [], links: [
        { href: "/approvals/login", label: "审批人登录" },
      ...(admin ? [
        { href: "/admin/tickets", label: "工单处理 " + pendingTickets },
        { href: "/admin/ticket-settings", label: "工单配置" },
        { href: "/admin", label: "数据导入" },
        { href: "/admin/settings", label: "平台设置" },
      ] : [
        { href: "/admin/login", label: "管理员登录" },
      ]),
    ] },
  ];

  return <div className="sidebar-menu">
    {modules.map(({ id, label, groups, links }) => <details key={id} className="sidebar-module" open={currentModule === id}>
      <summary className="sidebar-module-title"><span>{label}</span><span className="sidebar-caret" aria-hidden="true">▸</span></summary>
      <nav className="side-nav" aria-label={label}>
        {groups.map((group) => <details key={group.id} className="sidebar-submodule" open>
          <summary className="sidebar-submodule-title">
            <span className="sidebar-submodule-label"><NavIcon name={resolveNavIcon(group.icon, "", group.id)} />{group.label}</span>
            <span className="sidebar-caret" aria-hidden="true">▸</span>
          </summary>
          <nav className="side-nav sidebar-subnav" aria-label={`${group.label}工单`}>
            {group.links.map(({ href, label: text, icon }) => <Link key={href} href={href} className="side-link" aria-current={pathname === href ? "page" : undefined}>
              <NavIcon name={resolveNavIcon(icon, href)} />{text}
            </Link>)}
          </nav>
        </details>)}
        {links.map(({ href, label: text }) => {
          const active = pathname === href.split("?")[0]
            || (href.startsWith("/admin/tickets?") && pathname.startsWith("/admin/tickets/"))
            || (href === "/admin/ticket-settings" && pathname.startsWith("/admin/ticket-settings"))
            || (href === "/approvals/login" && isApprovalPage);
          return <Link key={href} href={href} className="side-link" aria-current={active ? "page" : undefined}>
            <NavIcon name={navIconForHref(href)} />{text}
          </Link>;
        })}
      </nav>
    </details>)}
  </div>;
}
