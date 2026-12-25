import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth";

export default async function SubmitterRulesPage() {
  if (!(await getAdmin())) redirect("/admin/login");
  redirect("/admin/ticket-settings?section=catalog");
}
