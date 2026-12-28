import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { homepageAdmin, moveHomepageDoc, moveHomepagePlatform, saveHomepageAnnouncement, saveHomepageDoc, saveHomepagePlatform, saveHomepageShortcuts, setHomepageAnnouncementState } from "@/lib/homepage";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: NextRequest) {
  const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
  if (!(await getAdmin())) return json({ error: "需要管理员登录" }, 401);
  if (request.method === "GET") {
    try { return json(await homepageAdmin()); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "首页配置读取失败" }, 400); }
  }
  if (!(await sameOrigin())) return json({ error: "请求来源无效" }, 403);
  try {
    const input = await request.json() as Record<string, unknown>;
    if (input.action === "saveAnnouncement") return json(await saveHomepageAnnouncement(input));
    if (input.action === "setAnnouncement") return json(await setHomepageAnnouncementState(input));
    if (input.action === "saveDoc") return json(await saveHomepageDoc(input));
    if (input.action === "moveDoc") return json(await moveHomepageDoc(input));
    if (input.action === "savePlatform") return json(await saveHomepagePlatform(input));
    if (input.action === "movePlatform") return json(await moveHomepagePlatform(input));
    if (input.action === "saveShortcuts") return json(await saveHomepageShortcuts(input));
    throw new Error("首页配置操作无效");
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "首页配置保存失败" }, 400);
  }
}

export const GET = handle, POST = handle;
