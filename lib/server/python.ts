import { spawn } from "node:child_process";
import { serverConfig } from "./config";

type PythonRun = {
  payload: Record<string, unknown>;
  exitCode: number;
  stderr: string;
};

export function runProcedureCli(args: string[]): Promise<PythonRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(serverConfig.pythonBin, [serverConfig.pythonCli, ...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, serverConfig.conversionTimeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (timedOut) {
        reject(new Error("转换超时，请检查文档大小或结构。"));
        return;
      }
      const line = stdout.trim().split(/\r?\n/).filter(Boolean).at(-1);
      if (!line) {
        reject(new Error(stderr.trim() || "转换程序未返回结果。"));
        return;
      }
      try {
        resolve({ payload: JSON.parse(line) as Record<string, unknown>, exitCode: code ?? 1, stderr });
      } catch {
        reject(new Error(stderr.trim() || "转换程序返回了无法识别的结果。"));
      }
    });
  });
}
