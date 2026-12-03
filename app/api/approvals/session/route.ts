import { NextRequest, NextResponse } from "next/server";
import { sameOrigin } from "@/lib/auth";
import { approverCookie, approverToken, signInApprover, signOutApprover } from "@/lib/approver-auth";

export async function POST(request: NextRequest) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  try {
    const ip = request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
    const result = await signInApprover(await request.json().catch(() => null), ip);
    if (result.status !== 200) return NextResponse.json({ error: result.error }, { status: result.status });
    await signOutApprover(await approverToken());
    const response = NextResponse.json({ ok: true });
    response.cookies.set(approverCookie(result.token));
    return response;
  } catch (error) {
    console.error("approver login failed", error);
    return NextResponse.json({ error: "登录失败，请稍后重试" }, { status: 500 });
  }
}

export async function DELETE() {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  await signOutApprover(await approverToken());
  const response = NextResponse.json({ ok: true });
  response.cookies.set(approverCookie(""));
  return response;
}
