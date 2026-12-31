import { createInterface } from "node:readline";
import { utimes } from "node:fs/promises";
import path from "node:path";
import { spawn } from "node:child_process";
import { serverConfig } from "./config";

type PythonRun = {
  payload: Record<string, unknown>;
  exitCode: number;
  stderr: string;
};

export function runProcedureCli(args: string[], perMinute: number, progress: (line: string) => void): Promise<PythonRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(serverConfig.pythonBin, [serverConfig.pythonCli, ...args], {
      shell: false,
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CONVERSION_TASK_ROOT: serverConfig.taskRoot, LSKY_UPLOADS_PER_MINUTE: String(perMinute), PYTHONUTF8: "1", PYTHONIOENCODING: "utf-8" },
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const directory = path.dirname(args[args.indexOf("--output")+1]);
    let touched = 0;
    let timer: ReturnType<typeof setTimeout>;
    function arm(ms: number) {
      clearTimeout(timer);
      timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
      }, Math.min(ms, 2147483647));
    }
    arm(serverConfig.conversionTimeoutMs);

    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    createInterface({input: child.stderr}).on("line", line => {
      if (!line.startsWith("UPLOAD ")) { stderr += line + "\n"; return; }
      const event = line.slice(7);
      const {total, done, wait} = JSON.parse(event);
      // Extend the budget only while images remain. A stalled child still times out.
      arm(serverConfig.conversionTimeoutMs + (total-done) * (30000 + 60000/perMinute) + wait*1000);
      if (Date.now()-touched > 30000) {
        touched = Date.now();
        void utimes(directory,new Date(),new Date()).catch(() => {});
      }
      progress(event);
    });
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
