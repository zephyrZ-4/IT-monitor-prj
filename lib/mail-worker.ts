import { processOneMail } from "@/lib/mail-queue";

declare global {
  var oaMailWorkerStarted: boolean | undefined;
}

export function startMailWorker() {
  if (globalThis.oaMailWorkerStarted) return;
  globalThis.oaMailWorkerStarted = true;
  const work = async () => {
    let delay = 5_000;
    try {
      if (await processOneMail()) delay = 250;
    } catch {
      console.error("邮件通知任务暂不可用，将重新检查队列");
      delay = 15_000;
    } finally {
      setTimeout(work, delay).unref();
    }
  };
  setTimeout(work, 2_000).unref();
}
