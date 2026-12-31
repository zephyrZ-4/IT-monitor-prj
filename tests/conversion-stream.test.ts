import {test} from "node:test";
import assert from "node:assert/strict";
import {streamConversion} from "../lib/server/stream-conversion";
import {serverConfig} from "../lib/server/config";

test("转换接口为网页推送进度，保留原客户端 JSON 和状态码", async () => {
  const run = async (progress: (s:string)=>void) => {
    progress(JSON.stringify({done:1,total:2,reused:1,wait:4}));
    return Response.json({status:"error",message:"测试错误"},{status:422});
  };
  const url = "http://localhost/api/converters/report";
  const legacy = await streamConversion(new Request(url),run);
  assert.equal(legacy.status,422);
  const live = await streamConversion(new Request(url,{headers:{Accept:"application/x-ndjson"}}),run);
  const events = (await live.text()).trim().split("\n").map(line=>JSON.parse(line));
  assert.equal(events[0].wait,4);
  assert.deepEqual(events[1].result, await legacy.json());
});

test("转换默认允许 100 MB 文件", () => {
  if (!process.env.MAX_UPLOAD_BYTES) assert.equal(serverConfig.maxUploadBytes,104857600);
});
