import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth";

export default async function MailPage({ searchParams }: { searchParams: Promise<{ section?: string; page?: string }> }) {
  if (!(await getAdmin())) redirect("/admin/login");
  const query = await searchParams;
  const page = query.page ? "&page=" + encodeURIComponent(query.page) : "";
  redirect(query.section === "history" ? "/admin/ticket-settings?section=mail&tab=records" + page : "/admin/ticket-settings?section=mail");
}
