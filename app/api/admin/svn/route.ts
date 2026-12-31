import { getAdmin, sameOrigin } from "@/lib/auth";
import { rotateKey, saveManagers, saveServer, setEnabled, sourceId, SvnError } from "@/lib/svn/store";

export async function POST(request: Request) {
  if (!await getAdmin()) return Response.json({ error: "请登录管理员账号" }, { status: 401 });
  if (!await sameOrigin()) return Response.json({ error: "请求来源无效" }, { status: 403 });
  try {
    const input = await request.json();
    if (input?.action === "create" || input?.action === "edit") {
      if (input.action === "edit" && input.server === undefined) throw new SvnError("请选择服务器");
      return Response.json({ id: await saveServer(input) });
    }
    if (input?.action === "enabled" && input.server !== undefined && typeof input.enabled === "boolean") {
      await setEnabled(sourceId(input.server),input.enabled);
      return Response.json({ ok: true });
    }
    if (input?.action === "rotate") {
      return Response.json({ secret: await rotateKey(sourceId(input.server)) }, { headers: { "Cache-Control": "no-store" } });
    }
    if (input?.action === "set" || input?.action === "clear") {
      return Response.json({ count: await saveManagers(input) });
    }
    throw new SvnError("操作无效");
  } catch (error) {
    if (error instanceof SvnError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "保存失败，请刷新后重试" }, { status: 500 });
  }
}
