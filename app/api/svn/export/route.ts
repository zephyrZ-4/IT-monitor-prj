import { platformConfig } from "@/lib/platform-config";
import { exportSvn } from "@/lib/svn/export";
import { loadSvn } from "@/lib/svn/store";
import { queryOf, titles } from "@/lib/svn/views";

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const view = params.get("view");
  if (view !== "overview" && view !== "user" && view !== "repo")
    return Response.json({ error: "未知的 SVN 页面" }, { status: 400 });
  const { repos } = await loadSvn();
  const data = await exportSvn(repos, view, queryOf(Object.fromEntries(params)), (await platformConfig()).name);
  return new Response(data, { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": "attachment; filename=svn.xlsx; filename*=UTF-8''" + encodeURIComponent("SVN-" + titles[view] + ".xlsx"),
    "Cache-Control": "no-store",
  } });
}
