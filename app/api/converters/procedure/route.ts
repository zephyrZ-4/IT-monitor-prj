import { streamConversion, type Progress } from "@/lib/server/stream-conversion";
import { limits } from "@/lib/server/conversion-settings";
import { writeFile, rm } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { runProcedureCli } from "@/lib/server/python";
import { cleanExpiredTasks, createTask, saveTask } from "@/lib/server/tasks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return streamConversion(request, progress => convert(request, progress));
}

async function convert(request: Request, progress: Progress) {
  const config = await limits();
  await cleanExpiredTasks();
  let taskDirectory = "";
  try {
    if (Number(request.headers.get("content-length")) > config.maxBytes + 1048576)
      return NextResponse.json({status:"error", message:"文件超过当前上限 " + config.maxBytes/1048576 + " MB，请压缩图片或拆分文档。"}, {status:413});
    const formData = await request.formData();
    const upload = formData.get("file");
    const includeImagesValue = formData.get("includeImages");
    if (includeImagesValue !== null && includeImagesValue !== "true" && includeImagesValue !== "false") {
      return NextResponse.json({ status: "error", message: "图片解析选项无效。" }, { status: 400 });
    }
    const includeImages = includeImagesValue === "true";
    if (!(upload instanceof File)) {
      return NextResponse.json({ status: "error", message: "请选择一个 DOCX 文件。" }, { status: 400 });
    }
    if (!upload.name.toLowerCase().endsWith(".docx")) {
      return NextResponse.json({ status: "error", message: "仅支持 DOCX 格式的 Word 文档。" }, { status: 415 });
    }
    if (upload.size === 0) {
      return NextResponse.json({ status: "error", message: "文件是空的，请保存文档后重新选择。" }, { status: 400 });
    }
    if (upload.size > config.maxBytes) {
      return NextResponse.json({ status: "error", message: `文件超过 ${(config.maxBytes / 1024 / 1024).toFixed(0)} MB 上限，请压缩图片或拆分文档。` }, { status: 413 });
    }

    const created = await createTask(upload.name, includeImages);
    taskDirectory = created.directory;
    const sourcePath = path.join(taskDirectory, "source.docx");
    const outputPath = path.join(taskDirectory, "output.xlsx");
    const intermediatePath = path.join(taskDirectory, "intermediate.json");
    await writeFile(sourcePath, Buffer.from(await upload.arrayBuffer()), { flag: "wx" });

    const cliArgs = ["convert", "--input", sourcePath, "--output", outputPath, "--intermediate", intermediatePath];
    if (includeImages) cliArgs.push("--include-images");
    const run = await runProcedureCli(cliArgs, config.perMinute, progress);
    const status = String(run.payload.status ?? "error") as typeof created.state.status;
    created.state.status = status;
    await saveTask(created.state);
    const httpStatus = status === "error" ? 422 : 200;
    return NextResponse.json({ ...run.payload, taskId: created.state.id, fileName: created.state.originalFileName }, { status: httpStatus });
  } catch (error) {
    if (taskDirectory) await rm(path.join(taskDirectory, "output.xlsx"), { force: true }).catch(() => undefined);
    const message = error instanceof Error ? error.message : "转换服务发生异常。";
    return NextResponse.json({ status: "error", message }, { status: 500 });
  }
}
