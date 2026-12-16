import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { saveSubmitterRule } from "@/lib/submitter-rules";
import { isTicketType, ticketTypes } from "@/lib/ticket-types";

export async function PUT(request: NextRequest) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  if (!(await getAdmin())) return NextResponse.json({ error: "请先登录管理员账号" }, { status: 401 });
  try {
    const body = await request.json();
    const type: unknown = body?.type;
    if (!isTicketType(type) || ticketTypes[type].legacy) throw new Error("请选择有效的工单类型");
    await saveSubmitterRule(type, body.rule);
    return NextResponse.json({ ok: true });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : "名单保存失败" }, { status: 400 });
  }
}
