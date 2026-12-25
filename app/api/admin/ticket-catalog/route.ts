import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import {
  adminTicketCatalog, createTicketTemplate, disableTicketTemplate, moveCatalogCategory,
  publishTicketTemplate, saveCatalogCategory, saveTicketTemplateDraft, setCatalogCategoryEnabled,
} from "@/lib/ticket-catalog";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function handle(request: NextRequest) {
  const json = (value: unknown, status = 200) => NextResponse.json(value, { status, headers: { "Cache-Control": "no-store" } });
  if (!(await getAdmin())) return json({ error: "需要管理员登录" }, 401);
  if (request.method === "GET") {
    try { return json(await adminTicketCatalog()); }
    catch (error) { return json({ error: error instanceof Error ? error.message : "工单配置读取失败" }, 400); }
  }
  if (!(await sameOrigin())) return json({ error: "请求来源无效" }, 403);
  try {
    const input = await request.json() as Record<string, unknown>;
    if (input.action === "saveCategory") return json(await saveCatalogCategory(input));
    if (input.action === "moveCategory") return json(await moveCatalogCategory(input));
    if (input.action === "setCategoryEnabled") return json(await setCatalogCategoryEnabled(input));
    if (input.action === "createTemplate") return json(await createTicketTemplate(input));
    if (input.action === "saveTemplate") return json(await saveTicketTemplateDraft(input));
    if (input.action === "publishTemplate") return json(await publishTicketTemplate(input));
    if (input.action === "disableTemplate") return json(await disableTicketTemplate(input));
    throw new Error("工单配置操作无效");
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "工单配置保存失败" }, 400);
  }
}

export const GET = handle, POST = handle;
