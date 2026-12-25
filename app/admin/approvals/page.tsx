import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth";
import { isConfigurableTicketType, isTemplateId } from "@/lib/ticket-types";

export default async function ApprovalSettingsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = (await searchParams).type;
  if (isTemplateId(query)) redirect("/admin/ticket-settings/templates/" + query + "?step=rules");
  if (isConfigurableTicketType(query)) redirect("/admin/ticket-settings/rules/" + query + "?section=approval");
  redirect("/admin/ticket-settings?section=approvers");
}
