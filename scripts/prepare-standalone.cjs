const { cpSync, mkdirSync } = require("node:fs");
const { buildSync } = require("esbuild");

buildSync({
  entryPoints: ["lib/mail-worker.ts"],
  bundle: true,
  platform: "node",
  target: "node24",
  format: "cjs",
  external: ["pg"],
  outfile: ".next/standalone/mail-worker.cjs",
});

cpSync(".next/static", ".next/standalone/.next/static", { recursive: true });
cpSync("public", ".next/standalone/public", { recursive: true });
cpSync("scripts/start-web.cjs", ".next/standalone/start-web.cjs");
mkdirSync(".next/standalone/scripts", { recursive: true });
cpSync("scripts/oa-request.py", ".next/standalone/scripts/oa-request.py");

cpSync("python", ".next/standalone/python", { recursive: true });
