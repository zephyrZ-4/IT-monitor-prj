import Link from "next/link";
import type { ReactNode } from "react";
import { SidebarMenu } from "@/components/sidebar-menu";
import { LogoutButton } from "@/components/admin-actions";
import { platformConfig } from "@/lib/platform-config";
import { getAdmin } from "@/lib/auth";
import { ticketCounts } from "@/lib/data";
import { publicTicketMenu } from "@/lib/ticket-catalog";
import { ticketMenuGroups, type TicketMenuGroup } from "@/lib/navigation";

export async function Shell({ title, subtitle, children, admin = false, section, actions }: { title: string; subtitle?: string; children: ReactNode; admin?: boolean; section?: string; actions?: ReactNode }) {
  const platform = await platformConfig();
  const authenticated = admin || Boolean(await getAdmin());
  const counts = authenticated ? await ticketCounts() : null;
  let ticketGroups: TicketMenuGroup[] = ticketMenuGroups;
  try { ticketGroups = await publicTicketMenu(); } catch { /* 数据库不可用时沿用内置工单菜单 */ }
  return <div className="app-shell">
    <aside className="sidebar">
      <Link href="/" className="brand" title={platform.name}>
        <img className="brand-mark" src={platform.iconUrl} alt="" width={32} height={32}/>
        <span className="brand-name"><span className="brand-title">{platform.name}</span>{platform.subtitle && <small>{platform.subtitle}</small>}</span>
      </Link>
      <SidebarMenu admin={authenticated} pendingTickets={counts?.pending} ticketGroups={ticketGroups}/>
      <div className="sidebar-foot"><span className="online-dot"/> 内网数据服务</div>
    </aside>
    <div className="main-area">
      <header className="topbar"><div className="crumb">首页 <span>/</span> {section && <>{section}<span>/</span></>}{title}</div><div className="top-right">{authenticated && <LogoutButton className="topbar-logout" iconOnly/>}<span className="avatar" title={platform.name}>{Array.from(platform.name).slice(0, 2).join("")}</span></div></header>
      <main className="content">
        <div className="page-heading"><div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{actions}</div>
        {children}
      </main>
      <footer className="footer">{platform.name} · 集群数据以成功导入的批次为准</footer>
    </div>
  </div>;
}
