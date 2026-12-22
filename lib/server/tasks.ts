import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { serverConfig } from "./config";

export type TaskState = {
  id: string;
  status: "processing" | "success" | "needs_confirmation" | "error" | "cancelled";
  originalFileName: string;
  createdAt: string;
  outputName: string;
  includeImages: boolean;
};

const TASK_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isTaskId(value: string) {
  return TASK_ID_PATTERN.test(value);
}

export function taskDirectory(taskId: string) {
  if (!isTaskId(taskId)) throw new Error("任务编号格式无效");
  return path.join(serverConfig.taskRoot, taskId);
}

export function sanitizeFileName(value: string) {
  const base = path.basename(value).replace(/[<>:"/\\|?*\u0000-\u001F]/g, "_").trim();
  return base.slice(0, 180) || "procedure.docx";
}

export async function createTask(originalFileName: string, includeImages = false) {
  const id = randomUUID();
  const directory = taskDirectory(id);
  await mkdir(directory, { recursive: false });
  const cleanName = sanitizeFileName(originalFileName);
  const outputBase = cleanName.replace(/\.docx$/i, "") || "规程转换结果";
  const state: TaskState = {
    id,
    status: "processing",
    originalFileName: cleanName,
    createdAt: new Date().toISOString(),
    outputName: `${outputBase}_转换结果.xlsx`,
    includeImages,
  };
  await saveTask(state);
  return { state, directory };
}

export async function saveTask(state: TaskState) {
  const statePath = path.join(taskDirectory(state.id), "task.json");
  await writeFile(statePath, JSON.stringify(state, null, 2), "utf8");
}

export async function loadTask(taskId: string) {
  const statePath = path.join(taskDirectory(taskId), "task.json");
  return JSON.parse(await readFile(statePath, "utf8")) as TaskState;
}

export async function cleanExpiredTasks() {
  await mkdir(serverConfig.taskRoot, { recursive: true });
  const now = Date.now();
  const entries = await readdir(serverConfig.taskRoot, { withFileTypes: true });
  await Promise.all(entries.filter((entry) => entry.isDirectory() && isTaskId(entry.name)).map(async (entry) => {
    const target = path.join(serverConfig.taskRoot, entry.name);
    try {
      const info = await stat(target);
      if (now - info.mtimeMs > serverConfig.taskRetentionMs) await rm(target, { recursive: true, force: true });
    } catch {
      // Another request may already be removing the same expired task.
    }
  }));
}
