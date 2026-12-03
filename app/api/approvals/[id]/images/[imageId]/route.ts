import { NextResponse } from "next/server";
import { getApprover } from "@/lib/approver-auth";
import { pool } from "@/lib/db";
import { isTicketId } from "@/lib/ticket-types";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  const approver = await getApprover();
  if (!approver) return new NextResponse(null, { status: 401 });
  const { id, imageId } = await params;
  if (![id, imageId].every(isTicketId)) return new NextResponse(null, { status: 404 });
  const { rows: [image] } = await pool().query<{ data: Buffer; content_type: string }>(
    `SELECT i.data,i.content_type FROM ticket_images i JOIN tickets t ON t.id=i.ticket_id
     WHERE i.ticket_id=$1 AND i.id=$2 AND t.approval_approver_id=$3`, [id, imageId, approver.id],
  );
  if (!image) return new NextResponse(null, { status: 404 });
  return new Response(new Uint8Array(image.data), { headers: {
    "Content-Type": image.content_type,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
