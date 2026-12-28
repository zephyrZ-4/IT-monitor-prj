import { getAdmin, sameOrigin } from "@/lib/auth";
import { rotateKey, saveManagers, SvnError } from "@/lib/svn/store";

export async function POST(request: Request) {
  if (!await getAdmin()) return Response.json({ error: "请登录管理员账号" }, { status: 401 });
  if (!await sameOrigin()) return Response.json({ error: "请求来源无效" }, { status: 403 });
  try {
    const input = await request.json();
    if (input?.action === "rotate") {
      return Response.json({ secret: await rotateKey() }, { headers: { "Cache-Control": "no-store" } });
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
