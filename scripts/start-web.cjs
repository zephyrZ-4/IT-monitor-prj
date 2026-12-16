require("./server.js");

// Start polling even when a restarted container receives no HTTP requests.
if (process.env.MAIL_WORKER_ENABLED !== "false") require("./mail-worker.cjs").startMailWorker();
