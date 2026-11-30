import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { TicketSettingsForm } from "@/components/ticket-settings-form";
import { getAdmin } from "@/lib/auth";
import { ticketSettings } from "@/lib/ticket-settings";

export default async function TicketSettingsPage() {
  if (!(await getAdmin())) redirect("/admin/login");
  const settings = await ticketSettings();
  return <Shell title="工单配置" admin>
    <TicketSettingsForm initialOptions={settings.options} initialVersion={settings.version} key={settings.version}/>
  </Shell>;
}
