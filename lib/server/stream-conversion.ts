export type Progress = (line: string) => void;

// Preserve JSON responses for existing clients. The workbench requests live NDJSON.
export async function streamConversion(request: Request, run: (progress: Progress) => Promise<Response>) {
  if (request.headers.get("accept") !== "application/x-ndjson") return run(() => {});
  const encoder = new TextEncoder();
  let closed = false;
  const body = new ReadableStream({
    async start(controller) {
      const send = (line: string) => {
        if (!closed) controller.enqueue(encoder.encode(line + "\n"));
      };
      const heartbeat = setInterval(() => send("{}"), 10000);
      try {
        const result = await run(send);
        send(JSON.stringify({result: await result.json()}));
      } catch {
        send(JSON.stringify({result:{status:"error",message:"转换服务异常，请重新提交。"}}));
      } finally {
        clearInterval(heartbeat);
        if (!closed) controller.close();
      }
    },
    cancel() { closed = true; },
  });
  return new Response(body, { headers: { "Content-Type":"application/x-ndjson", "Cache-Control":"no-store, no-transform", "X-Accel-Buffering":"no" } });
}
