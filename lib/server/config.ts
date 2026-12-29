import path from "node:path";

function positiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

export const serverConfig = {
  taskRoot: path.resolve(/* turbopackIgnore: true */ (process.env.CONVERSION_TASK_ROOT ?? path.join(process.cwd(), "var", "tasks"))),
  maxUploadBytes: positiveInteger(process.env.MAX_UPLOAD_BYTES, 100 * 1024 * 1024),
  conversionTimeoutMs: positiveInteger(process.env.CONVERSION_TIMEOUT_MS, 120_000),
  taskRetentionMs: positiveInteger(process.env.TASK_RETENTION_MS, 60 * 60 * 1000),
  pythonBin: process.env.PYTHON_BIN ?? (process.platform === "win32" ? "python" : "python3"),
  pythonCli: path.resolve(/* turbopackIgnore: true */ (process.env.PYTHON_CLI ?? path.join(process.cwd(), "python", "converters", "procedure", "cli.py"))),
};
