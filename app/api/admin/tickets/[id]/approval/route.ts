import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { reassignApproval } from "@/lib/ticket-approvals";
import { isTicketId } from "@/lib/ticket-types";

export async function PATCH(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  const admin = await getAdmin();
  if (!admin) return NextResponse.json({ error: "请先登录管理员账号" }, { status: 401 });
  const { id } = await params;
  if (!isTicketId(id)) return NextResponse.json({ error: "工单不存在" }, { status: 404 });
  try {
    const body = await request.json();
    await reassignApproval(id, body?.approverId, admin);
    return NextResponse.json({ ok: true });
  } catch (cause) {
    return NextResponse.json({ error: cause instanceof Error ? cause.message : "改派失败" }, { status: 400 });
  }
}
