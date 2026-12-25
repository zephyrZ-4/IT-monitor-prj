import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { SystemSettings } from "@/components/system-settings";
import { HomepageSettings } from "@/components/homepage-settings";
import { getAdmin } from "@/lib/auth";
import { connectionSettings } from "@/lib/connection-settings";
import { homepageAdmin } from "@/lib/homepage";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  if (!(await getAdmin())) redirect("/admin/login");
  const [settings, homepage] = await Promise.all([connectionSettings(), homepageAdmin()]);
  return <Shell title="平台设置" subtitle="维护 Polarion 连接和首页公告、文档与常用入口" admin>
    <SystemSettings initial={{ ...settings, updatedAt: new Date(settings.updatedAt).toISOString() }}/>
    <HomepageSettings initial={homepage}/>
  </Shell>;
}
