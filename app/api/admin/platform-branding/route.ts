import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { PLATFORM_ICON_MAX_BYTES } from "@/lib/platform-branding";
import { platformBrandingAdmin, savePlatformBranding } from "@/lib/platform-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });

export async function GET() {
  if (!(await getAdmin())) return json({ error: "需要管理员登录" }, 401);
  try { return json(await platformBrandingAdmin()); }
  catch (error) { return json({ error: error instanceof Error ? error.message : "平台标识读取失败" }, 400); }
}

export async function PUT(request: NextRequest) {
  if (!(await getAdmin())) return json({ error: "需要管理员登录" }, 401);
  if (!(await sameOrigin())) return json({ error: "请求来源无效" }, 403);
  try {
    const form = await request.formData();
    const file = form.get("icon");
    let icon: Buffer | undefined;
    if (file instanceof File && file.size) {
      if (file.size > PLATFORM_ICON_MAX_BYTES) throw new Error("图标大小须在 1 字节至 512 KB 之间");
      icon = Buffer.from(await file.arrayBuffer());
    }
    return json(await savePlatformBranding({
      name: form.get("name"),
      subtitle: form.get("subtitle"),
      icon,
      restoreIcon: form.get("restoreIcon") === "true",
    }));
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "平台标识保存失败" }, 400);
  }
}
