import { NextRequest, NextResponse } from "next/server";
import { sameOrigin } from "@/lib/auth";
import { createTicket, validateTicket } from "@/lib/tickets";
import { readTicketImages } from "@/lib/ticket-images";
import { publicTicketSubmitError } from "@/lib/ticket-submit";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (!(await sameOrigin())) return NextResponse.json({ error: "请求来源无效" }, { status: 403 });
  try {
    if (Number(request.headers.get("content-length")) > 17 * 1024 * 1024) return NextResponse.json({ error: "工单请求过大，每张图片最多 5 MB，最多 3 张" }, { status: 413 });
    const multipart = request.headers.get("content-type")?.startsWith("multipart/form-data");
    const form = multipart ? await request.formData() : null;
    const input = validateTicket(form ? JSON.parse(String(form.get("payload"))) : await request.json());
    if (input.website) return NextResponse.json({ error: "提交失败" }, { status: 400 });
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
    const images = form ? await readTicketImages(form.getAll("images")) : [];
    const result = await createTicket(input, ip, images);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return NextResponse.json({ error: publicTicketSubmitError(error) }, { status: 400 });
  }
}
