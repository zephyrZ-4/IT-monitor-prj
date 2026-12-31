import { streamConversion, type Progress } from "@/lib/server/stream-conversion";
import { limits } from "@/lib/server/conversion-settings";
import { rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { runProcedureCli } from "./python";
import { cleanExpiredTasks, createTask, saveTask } from "./tasks";

export type TableConverterKind = "procedure_v1" | "procedure_split_thought" | "report" | "report_v1";

export async function handleTableConversion(request: Request, kind: TableConverterKind) {
  return streamConversion(request, progress => convert(request, progress, kind));
}

async function convert(request: Request, progress: Progress, kind: TableConverterKind) {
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
      return NextResponse.json({ status: "error", message: "请选择一个 DOCX 或 DOCM 文件。" }, { status: 400 });
    }
    if (!/\.(docx|docm)$/i.test(upload.name)) {
      return NextResponse.json({ status: "error", message: "仅支持 DOCX 或 DOCM 格式的 Word 文档。" }, { status: 415 });
    }
    if (upload.size === 0) {
      return NextResponse.json({ status: "error", message: "文件是空的，请保存文档后重新选择。" }, { status: 400 });
    }
    if (upload.size > config.maxBytes) {
      return NextResponse.json({ status: "error", message: `文件超过 ${(config.maxBytes / 1024 / 1024).toFixed(0)} MB 上限，请压缩图片或拆分文档。` }, { status: 413 });
    }

    const created = await createTask(upload.name, includeImages);
    taskDirectory = created.directory;
    const extension = upload.name.toLowerCase().endsWith(".docm") ? ".docm" : ".docx";
    const sourcePath = path.join(taskDirectory, `source${extension}`);
    const outputPath = path.join(taskDirectory, "output.xlsx");
    const intermediatePath = path.join(taskDirectory, "intermediate.json");
    await writeFile(sourcePath, Buffer.from(await upload.arrayBuffer()), { flag: "wx" });
    const cliArgs = [
      "convert-table", "--kind", kind,
      "--input", sourcePath,
      "--output", outputPath,
      "--intermediate", intermediatePath,
    ];
    if (includeImages) cliArgs.push("--include-images");
    if (kind === "procedure_split_thought") cliArgs.push("--word-output", path.join(taskDirectory, "split-output.word"));
    const run = await runProcedureCli(cliArgs, config.perMinute, progress);
    const status = String(run.payload.status ?? "error") as typeof created.state.status;
    created.state.status = status;
    await saveTask(created.state);
    return NextResponse.json(
      { ...run.payload, taskId: created.state.id, fileName: created.state.originalFileName },
      { status: status === "error" ? 422 : 200 },
    );
  } catch (error) {
    if (taskDirectory) await rm(path.join(taskDirectory, "output.xlsx"), { force: true }).catch(() => undefined);
    const message = error instanceof Error ? error.message : "转换服务发生异常。";
    return NextResponse.json({ status: "error", message }, { status: 500 });
  }
}
