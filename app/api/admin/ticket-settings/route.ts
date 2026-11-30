import { NextRequest, NextResponse } from "next/server";
import { getAdmin, sameOrigin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { validateTicketOptions } from "@/lib/ticket-settings";

export async function PUT(request: NextRequest) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  if (!(await getAdmin())) return NextResponse.json({ error: "请先登录管理员账号" }, { status: 401 });
  try {
    const input = await request.json();
    const options = validateTicketOptions(input.options);
    if (!Number.isSafeInteger(input.version) || input.version < 1) throw new Error("配置版本无效，请刷新页面");
    const result = await pool().query<{ version: number }>("UPDATE ticket_settings SET options=$1,version=version+1 WHERE id=1 AND version=$2 RETURNING version", [JSON.stringify(options), input.version]);
    if (!result.rowCount) return NextResponse.json({ error: "配置已被其他管理员更新，请刷新页面后重试" }, { status: 409 });
    return NextResponse.json({ ok: true, version: result.rows[0].version });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "配置保存失败" }, { status: 400 });
  }
}
