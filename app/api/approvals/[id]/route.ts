import { NextRequest, NextResponse } from "next/server";
import { sameOrigin } from "@/lib/auth";
import { approverToken } from "@/lib/approver-auth";
import { decideApproval, parseApprovalDecision } from "@/lib/ticket-approvals";
import { isTicketId } from "@/lib/ticket-types";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  const token = await approverToken();
  if (!token) return NextResponse.json({ error: "请先登录审批账号" }, { status: 401 });
  const { id } = await params;
  if (!isTicketId(id)) return NextResponse.json({ error: "工单不存在" }, { status: 404 });
  try {
    const result = await decideApproval(id, token, parseApprovalDecision(await request.json()));
    if (result === "unauthorized") return NextResponse.json({ error: "请重新登录审批账号" }, { status: 401 });
    if (result === "not-found") return NextResponse.json({ error: "工单不存在或已改派" }, { status: 404 });
    if (result === "conflict") return NextResponse.json({ error: "工单已审批，请刷新查看结果" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "审批失败" }, { status: 400 });
  }
}
