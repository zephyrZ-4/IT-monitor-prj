#!/usr/bin/env bash
set -eu
mode=${1:-preview}
case "$mode" in
  preview) set -- ;;
  --delete) set -- -it ;;
  *) echo 'Usage: bash clear-lsky.sh [--delete]'; exit 2 ;;
esac
docker exec "$@" "${WEB_CONTAINER:-cluster-monitor-web-1}" node -e "$(cat <<'JS'
const sleep = require("node:timers/promises").setTimeout;
const env = process.env;
let done = 0;
async function main() {
  const token = env.LSKY_API_TOKEN?.trim().replace(/^Bearer\s+/i,"");
  if (!token || !env.LSKY_BASE_URL) throw Error("Web 容器缺少 LSKY_BASE_URL 或 LSKY_API_TOKEN");
  const url = new URL(env.LSKY_BASE_URL);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || url.search || url.hash) throw Error("图床地址格式异常");
  const base = url.href.replace(/\/+$/,"").replace(/\/api\/v1(?:\/upload)?$/,"") + "/api/v1/images";
  console.log("图床接口", base);
  async function request(path, method="GET") {
    for (let i=0; i<4; i++) {
      const res = await fetch(base+path,{method,redirect:"error",signal:AbortSignal.timeout(30000),
        headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
      if (res.status===429) {
        await res.body?.cancel();
        console.log("接口限流，等待后重试");
        await sleep(1000*Math.max(5,Number(res.headers.get("retry-after")) || 60));
        continue;
      }
      if (!res.ok) throw Error(method+" HTTP "+res.status);
      const json = await res.json().catch(()=>{throw Error("接口未返回 JSON");});
      if (json.status!==true) throw Error(method+" 图床未确认成功，请检查权限和存储状态");
      return json.data;
    }
    throw Error("持续限流，请稍后重试");
  }
  const first = await request("?page=1");
  const total = first?.total;
  if (!Number.isSafeInteger(total) || total<0 || !Array.isArray(first.data)) throw Error("无法确认图片总数");
  console.log("当前 Token 账号共",total,"张图片，包含手动上传及其他业务图片。");
  if (!total || process.argv[1]!=="delete") return console.log("未执行删除");
  const removed = new Set();
  function batch(list) {
    if (list?.total!==total-done || list.current_page!==1 || !Array.isArray(list.data) || !list.data.length || list.data.length>list.total)
      throw Error("首页或剩余数量异常，预计剩余 "+(total-done)+"，实际 "+list?.total+"。请暂停其他上传及删除");
    const keys = new Set();
    for (const [index,item] of list.data.entries()) {
      const key = item?.key;
      const pos = "首页第 "+(index+1)+" 条";
      if (typeof key!=="string" || !key.trim() || key==="." || key===".." || /[\\/\x00-\x1f\x7f]/.test(key))
        throw Error(pos+" 缺少有效 key，类型 "+typeof key);
      if (removed.has(key)) throw Error(pos+" 仍返回已删除的图片，请检查图床缓存或删除权限");
      keys.add(key);
    }
    return keys;
  }
  const initial = batch(first);
  console.log("清理期间请暂停该账号的所有上传和其他删除操作。");
  const rl = require("node:readline/promises").createInterface({input:process.stdin,output:process.stdout});
  const confirm = "DELETE "+total;
  const answer = await rl.question("永久删除上述账号的全部清单图片，旧链接将失效。输入 "+confirm+" 确认，其他输入取消 > ").finally(()=>rl.close());
  if (answer.trim()!==confirm) return console.log("已取消");
  // Equal upload timestamps can make offset pagination return duplicate keys.
  while (done<total) {
    const keys = batch(await request("?page=1"));
    if (!done && (keys.size!==initial.size || [...keys].some(k=>!initial.has(k))))
      throw Error("确认期间首页图片发生变化");
    for (const key of keys) {
      await request("/"+encodeURIComponent(key),"DELETE");
      removed.add(key);
      done++;
      if (done%25===0 || done===total) console.log("接口已确认",done,"/",total);
      await sleep(350);
    }
  }
  const remaining = (await request("?page=1"))?.total;
  if (remaining!==0) throw Error("复查未确认清空，剩余数量 "+remaining+"，请重新统计");
  console.log("复查完成，当前账号剩余 0 张");
}
main().catch(e=>{console.error("已停止，接口已确认删除",done,"张。",e.message,"请重新统计。");process.exitCode=1;});
JS
)" "${mode#--}"
