import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { AdminSectionLayout, type AdminNavGroup } from "@/components/admin-section-layout";
import { SystemSettings } from "@/components/system-settings";
import { HomepageSettings, type HomepageSection } from "@/components/homepage-settings";
import { PlatformBrandingSettings } from "@/components/platform-branding-settings";
import { getAdmin } from "@/lib/auth";
import { connectionSettings } from "@/lib/connection-settings";
import { homepageAdmin } from "@/lib/homepage";
import { platformBrandingAdmin } from "@/lib/platform-config";
import { SvnSettings } from "@/components/svn/settings";
import { loadSvn } from "@/lib/svn/store";

export const dynamic = "force-dynamic";

const groups: AdminNavGroup[] = [
  { label: "平台外观", items: [
    { id: "branding", label: "平台标识" },
  ] },
  { label: "首页管理", items: [
    { id: "announcements", label: "平台公告" },
    { id: "docs", label: "使用文档" },
    { id: "platforms", label: "内部研发平台" },
  ] },
  { label: "连接配置", items: [
    { id: "polarion", label: "Polarion 连接" },
    { id: "svn", label: "SVN 检查单" },
  ] },
  { label: "SVN 数据", items: [{ id: "svn-management", label: "SVN 管理" }] },
];

const homeSections = new Set<HomepageSection>(["announcements", "docs", "platforms"]);

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ section?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const requested = (await searchParams).section;
  if (requested === "svn-management") {
    const { repos, status, configured } = await loadSvn();
    return <Shell title="平台设置" subtitle="SVN 采集与仓库负责人" admin>
      <AdminSectionLayout groups={groups} current={requested} basePath="/admin/settings">
        <SvnSettings entries={repos.map(({name,manager,employeeId,error,collected}) =>
          ({ name,manager,employeeId,error,collected }))} status={status} configured={configured} initialNow={Date.now()}/>
      </AdminSectionLayout>
    </Shell>;
  }
  const section = requested === "branding" || requested === "polarion" || requested === "svn" || homeSections.has(requested as HomepageSection) ? requested! : "announcements";
  const [settings, homepage, branding] = await Promise.all([connectionSettings(), homepageAdmin(), platformBrandingAdmin()]);
  return <Shell title="平台设置" subtitle="平台标识、首页内容和连接配置分开维护" admin>
    <AdminSectionLayout groups={groups} current={section} basePath="/admin/settings">
      {section === "branding"
        ? <PlatformBrandingSettings initial={branding}/>
        : section === "polarion" || section === "svn"
          ? <SystemSettings key={section} section={section} initial={{ ...settings, updatedAt: new Date(settings.updatedAt).toISOString() }}/>
          : <HomepageSettings key={section} section={section as HomepageSection} initial={homepage}/>}
    </AdminSectionLayout>
  </Shell>;
}
