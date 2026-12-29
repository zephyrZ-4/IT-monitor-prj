import { getAdmin, sameOrigin } from "@/lib/auth";
import { limits } from "@/lib/server/conversion-settings";

export async function GET() {
  return Response.json({ ...await limits(), admin: Boolean(await getAdmin()) }, {headers: {"Cache-Control":"no-store"}});
}
export async function PUT(request: Request) {
  if (!await sameOrigin() || !await getAdmin()) return Response.json({}, {status:403});
  const {maxBytes, perMinute} = await request.json().catch(() => null) ?? {};
  if (!Number.isInteger(maxBytes) || maxBytes < 1048576 || maxBytes > 524288000 ||
      !Number.isInteger(perMinute) || perMinute < 1 || perMinute > 60)
    return Response.json({}, {status:400});
  return Response.json(await limits({maxBytes, perMinute}));
}
