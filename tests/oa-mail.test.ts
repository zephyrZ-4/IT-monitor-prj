import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import { OaMailClient } from "../lib/oa-mail";

test("OA 登录接受带有 HTML 类型的 JSON，406 错误标明具体阶段", async () => {
  const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rsa_pub = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  let failAt = "";
  const server = createServer((request, response) => {
    const publicKeyRequest = request.url?.startsWith("/rsa/weaver.rsa.GetRsaInfo?");
    const loginRequest = request.url === "/api/hrm/login/checkLogin";
    const validHeaders = request.headers.accept === "*/*" && /^python-requests\//.test(request.headers["user-agent"] ?? "")
      && !request.headers.origin && !request.headers["sec-fetch-mode"];
    if (!validHeaders || (publicKeyRequest && failAt === "key") || (loginRequest && failAt === "login")) {
      request.resume();
      response.writeHead(406).end();
      return;
    }
    if (publicKeyRequest) {
      response.writeHead(200, { "Content-Type": "text/html; charset=UTF-8" });
      response.end(JSON.stringify({ rsa_pub, rsa_code: "test", rsa_flag: "--" }));
    } else if (loginRequest) {
      request.resume();
      response.writeHead(200, { "Content-Type": "text/html; charset=UTF-8", "Set-Cookie": "JSESSIONID=fixture; Path=/" });
      response.end(JSON.stringify({ msgcode: "0", loginstatus: "true" }));
    } else response.writeHead(404).end();
  });
  await new Promise<void>((resolve, reject) => server.listen(0, "127.0.0.1", resolve).once("error", reject));
  try {
    const client = new OaMailClient({ oaUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, username: "fixture", password: "fixture-only", version: 1 });
    await client.login();
    failAt = "key";
    await assert.rejects(client.login(), /获取登录公钥时 OA 返回 HTTP 406/);
    failAt = "login";
    await assert.rejects(client.login(), /提交登录请求时 OA 返回 HTTP 406/);
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
