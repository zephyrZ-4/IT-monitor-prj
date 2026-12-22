import { handleTableConversion } from "@/lib/server/table-conversion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return handleTableConversion(request, "procedure_split_thought");
}
