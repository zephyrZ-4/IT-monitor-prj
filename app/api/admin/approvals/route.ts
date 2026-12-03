import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { saveApprovalPolicy, saveApprover } from "@/lib/approval-settings";
import { isTicketType, ticketTypes } from "@/lib/ticket-types";

async function authorized() {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  if (!(await getAdmin())) return NextResponse.json({ error: "请先登录管理员账号" }, { status: 401 });
}

export async function PUT(request: NextRequest) {
  const error = await authorized();
  if (error) return error;
  try {
    const body = await request.json();
    const type: unknown = body?.type;
    if (!isTicketType(type) || ticketTypes[type].legacy) throw new Error("请选择有效的工单类型");
    await saveApprovalPolicy(type, body.policy);
    return NextResponse.json({ ok: true });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : "审批配置保存失败" }, { status: 400 });
  }
}

export async function POST(request: NextRequest) {
  const error = await authorized();
  if (error) return error;
  try {
    await saveApprover(await request.json());
    return NextResponse.json({ ok: true });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : "审批账号保存失败" }, { status: 400 });
  }
}
