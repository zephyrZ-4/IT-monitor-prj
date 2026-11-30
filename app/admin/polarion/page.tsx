import { redirect } from "next/navigation";
import { getAdmin } from "@/lib/auth";
export const dynamic='force-dynamic';
export default async function Config(){if(!(await getAdmin()))redirect('/admin/login');redirect('/polarion/opinions?settings=1');}
