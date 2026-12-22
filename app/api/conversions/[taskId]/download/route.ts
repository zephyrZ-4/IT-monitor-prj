import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { isTaskId, loadTask, taskDirectory } from "@/lib/server/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{ taskId: string }> }) {
  const { taskId } = await context.params;
  if (!isTaskId(taskId)) return NextResponse.json({ message: "任务编号无效。" }, { status: 400 });
  try {
    const state = await loadTask(taskId);
    if (state.status !== "success") return NextResponse.json({ message: "转换结果尚未生成。" }, { status: 409 });
    const word = new URL(request.url).searchParams.get("format") === "word";
    const extension = /\.docm$/i.test(state.originalFileName) ? "docm" : "docx";
    const outputPath = path.join(taskDirectory(taskId), word ? "split-output.word" : "output.xlsx");
    await stat(outputPath);
    const data = await readFile(outputPath);
    const outputName = word
      ? `${state.originalFileName.replace(/\.doc[xm]$/i, "")}_验证思路剥离.${extension}`
      : state.outputName;
    const encodedName = encodeURIComponent(outputName);
    const contentType = word
      ? extension === "docm"
        ? "application/vnd.ms-word.document.macroEnabled.12"
        : "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
      : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="procedure-result.${word ? extension : "xlsx"}"; filename*=UTF-8''${encodedName}`,
        "Cache-Control": "no-store",
        "Content-Length": String(data.byteLength),
      },
    });
  } catch {
    return NextResponse.json({ message: "转换文件已过期或不存在，请重新转换。" }, { status: 404 });
  }
}
