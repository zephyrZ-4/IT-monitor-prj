import { NextResponse } from "next/server";
import { getAdmin } from "@/lib/auth";
import { pool } from "@/lib/db";
import { isTicketId } from "@/lib/ticket-types";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  if (!(await getAdmin())) return NextResponse.json({ error: "请先登录管理员账号" }, { status: 401 });
  const { id, imageId } = await params;
  if (![id, imageId].every(isTicketId)) return new NextResponse(null, { status: 404 });
  const result = await pool().query<{ data: Buffer; content_type: string }>("SELECT data,content_type FROM ticket_images WHERE ticket_id=$1 AND id=$2", [id, imageId]);
  const image = result.rows[0];
  if (!image) return new NextResponse(null, { status: 404 });
  return new Response(new Uint8Array(image.data), { headers: {
    "Content-Type": image.content_type,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
