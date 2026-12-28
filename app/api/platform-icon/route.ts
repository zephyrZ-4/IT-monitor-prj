import { platformIcon } from "@/lib/platform-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const icon = await platformIcon();
    return new Response(new Uint8Array(icon.bytes), {
      headers: {
        "Content-Type": icon.contentType,
        "Cache-Control": "public, max-age=60",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
