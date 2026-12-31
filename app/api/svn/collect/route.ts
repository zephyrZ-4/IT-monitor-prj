import { receiveSvn, sourceId, SvnError } from "@/lib/svn/store";

export async function POST(request: Request) {
  const signature = request.headers.get("x-svn-signature") ?? "";
  const timestamp = request.headers.get("x-svn-time") ?? "";
  if (!signature || !timestamp) return Response.json({ error: "需要采集签名" }, { status: 401 });
  try {
    const id = sourceId(new URL(request.url).searchParams.get("server") ?? undefined);
    const result = await receiveSvn(Buffer.from(await request.arrayBuffer()), timestamp, signature, id);
    return Response.json(result);
  } catch (error) {
    if (error instanceof SvnError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "采集写入失败，请检查数据库和 SVN 采集配置" }, { status: 500 });
  }
}
