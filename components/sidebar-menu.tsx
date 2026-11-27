"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { analysisSections } from "@/lib/navigation";
import { ticketTypeEntries } from "@/lib/ticket-types";
import { LogoutButton } from "@/components/admin-actions";

export function SidebarMenu({ admin,pending=0 }: { admin: boolean;pending?:number }) {
  const pathname = usePathname();
  const ticketRoute = pathname.startsWith("/tickets/");
  const currentModule = ticketRoute ? "tickets" : pathname.startsWith("/polarion")||pathname==="/admin/polarion" ? "polarion" : pathname.startsWith("/admin") ? "system" : "cluster";
  const modules = [
    {id:"polarion",label:"Polarion",links:[{href:"/polarion/opinions",label:"意见填写",icon:"✎"}]},
    { id: "tickets", label: "工单", links: [
      ...ticketTypeEntries.map(([, { href, label, icon }]) => ({ href, label, icon })),
      { href: "/tickets/lookup", label: "工单查询", icon: "⌕" },
    ] },
    { id: "cluster", label: "集群数据", links: [
      { href: "/", label: "数据总览", icon: "◫" },
      ...analysisSections,
    ] },
    { id: "system", label: "系统管理", links: [
      { href: admin ? "/admin" : "/admin/login", label: admin ? "数据导入" : "管理员登录", icon: "⇧" },
      ...(admin?[{href:"/admin/tickets?status=待处理",label:`待处理工单 ${pending}`,icon:"☑"},{href:"/admin/history",label:"处理历史记录",icon:"◷"}]:[]),
    ] },
  ];

  return <div className="sidebar-menu">
    {modules.map(({ id, label, links }) => <details key={id} className="sidebar-module" open={currentModule === id}>
      <summary className="sidebar-module-title"><span>{label}</span><span className="sidebar-caret" aria-hidden="true">▸</span></summary>
      <nav className="side-nav" aria-label={label}>
        {links.map(({ href, label: text, icon }) => <Link key={href} href={href} className="side-link" aria-current={pathname === href.split('?')[0] ? "page" : undefined}>
          <span aria-hidden="true">{icon}</span>{text}
        </Link>)}
        {id==='system'&&admin&&<LogoutButton className="side-link side-action"/>}
      </nav>
    </details>)}
  </div>;
}
