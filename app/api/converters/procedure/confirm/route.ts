import { streamConversion, type Progress } from "@/lib/server/stream-conversion";
import { limits } from "@/lib/server/conversion-settings";
import { rm } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { runProcedureCli } from "@/lib/server/python";
import { isTaskId, loadTask, saveTask, taskDirectory } from "@/lib/server/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return streamConversion(request, progress => convert(request, progress));
}

async function convert(request: Request, progress: Progress) {
  const config = await limits();
  try {
    const body = await request.json() as { taskId?: string; decision?: string };
    if (!body.taskId || !isTaskId(body.taskId)) {
      return NextResponse.json({ status: "error", message: "任务编号无效。" }, { status: 400 });
    }
    const state = await loadTask(body.taskId);
    if (state.status !== "needs_confirmation") {
      return NextResponse.json({ status: "error", message: "当前任务不需要确认。" }, { status: 409 });
    }
    const directory = taskDirectory(body.taskId);
    if (body.decision === "cancel") {
      await rm(path.join(directory, "intermediate.json"), { force: true });
      await rm(path.join(directory, "output.xlsx"), { force: true });
      state.status = "cancelled";
      await saveTask(state);
      return NextResponse.json({ status: "cancelled", taskId: state.id, message: "转换已取消。" });
    }
    if (body.decision !== "copy_all") {
      return NextResponse.json({ status: "error", message: "请选择有效的处理方式。" }, { status: 400 });
    }
    const run = await runProcedureCli([
      "finalize",
      "--input", path.join(directory, "source.docx"),
      "--output", path.join(directory, "output.xlsx"),
      "--intermediate", path.join(directory, "intermediate.json"),
    ], config.perMinute, progress);
    const succeeded = run.payload.status === "success";
    state.status = succeeded ? "success" : "error";
    await saveTask(state);
    return NextResponse.json({ ...run.payload, taskId: state.id, fileName: state.originalFileName }, { status: succeeded ? 200 : 422 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "确认操作失败。";
    return NextResponse.json({ status: "error", message }, { status: 500 });
  }
}
