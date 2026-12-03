import { NextRequest, NextResponse } from "next/server";
import { sameOrigin } from "@/lib/auth";
import { executeTicketLookup } from "@/lib/tickets";

export async function POST(request: NextRequest) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  try {
    const result = await executeTicketLookup(await request.json());
    return NextResponse.json(result.body, { status: result.status, headers: result.headers ?? { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "查询失败" }, { status: 400 });
  }
}
