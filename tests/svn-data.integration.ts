import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ensureSchema, pool } from "../lib/db";
import { loadSvn, rotateKey, saveManagers } from "../lib/svn/store";
import { POST } from "../app/api/svn/collect/route";
import { GET } from "../app/api/svn/export/route";

async function main() {
  assert.ok(!process.env.DATABASE_URL && /^cluster_monitor_test_svn_/.test(process.env.DB_NAME ?? ""));
  await ensureSchema();
  const db = pool();
  assert.match((await db.query("SELECT current_database() AS name")).rows[0].name,/^cluster_monitor_test_svn_/);
  const dir = await mkdtemp(join(tmpdir(),"svn-inventory-"));
  const root = join(dir,"root"), config = join(dir,"config.json");
  const script = "scripts/svn-collector/svn_collect.py";
  const python = process.env.PYTHON_BIN || "python";
  const collect = () => promisify(execFile)(python,[script,"--config",config]);
  let replay: Request | undefined;
  const server = createServer(async (req,res) => {
    const raw: Buffer[] = [];
    for await (const chunk of req) raw.push(chunk);
    const body = Buffer.concat(raw);
    assert.ok(!body.toString().includes("hidden-secret"));
    const request = new Request("http://localhost/api/svn/collect",{method:"POST", headers:{
      "x-svn-time": String(req.headers["x-svn-time"]), "x-svn-signature": String(req.headers["x-svn-signature"]),
    },body});
    replay = request.clone();
    const response = await POST(request);
    res.writeHead(response.status);
    res.end(await response.text());
  });
  try {
    await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    await writeFile(config, JSON.stringify({root,endpoint:"http://127.0.0.1:"+addr.port+"/api/svn/collect",secret:await rotateKey()}));
    for (const name of ["A","B"]) {
      const folder = join(root,name,"conf");
      await mkdir(folder,{recursive:true});
      await writeFile(join(folder,"svnserve.conf"),"[general]\nanon-access=read\nauth-access=write\npassword-db=passwd\nauthz-db=authz\n");
      await writeFile(join(folder,"passwd"),"[users]\n#disabled=hidden-secret\nalice=hidden-secret\nbob=hidden-secret\n");
      await writeFile(join(folder,"authz"),"[groups]\nteam=alice\n[/]\n*=r\n[/dev]\n@team=wr\n");
    }
    const first = await collect();
    assert.match(first.stdout,/accepted=2, failed=0/);
    assert.ok(!first.stdout.includes("hidden-secret"));
    assert.ok(replay);
    assert.equal((await POST(replay)).status,409);
    assert.equal((await POST(new Request("http://localhost",{method:"POST",headers:{
      "x-svn-time":String(Date.now()),"x-svn-signature":"0".repeat(64)}}))).status,401);
    await saveManagers({action:"set",names:["A","B"],manager:"负责人",employeeId:"0099"});
    await collect();
    const good = await loadSvn();
    assert.equal(good.repos.length,2);
    assert.equal(good.repos[0].inventory!.accounts.length,2);
    assert.equal(good.repos[1].employeeId,"0099");
    assert.equal(good.repos[1].inventory!.accounts[0].level,"部分读写");
    const response = await GET(new Request("http://localhost/api/svn/export?view=repo&repo=A&tab=paths&path=/dev"));
    assert.ok((await response.arrayBuffer()).byteLength > 1000);
    await writeFile(join(root,"A/conf/authz"),"[groups]\nloop=@loop\n");
    await assert.rejects(collect());
    const partial = await loadSvn();
    assert.equal(partial.status.failed,1);
    assert.equal(partial.repos[0].collected,good.repos[0].collected);
    assert.equal(partial.repos[0].inventory!.accounts.length,2);
    await writeFile(join(root,"B/conf/passwd"),"[users]\ninvalid-hidden-secret\n");
    await assert.rejects(collect());
    const failed = await loadSvn();
    assert.equal(failed.status.failed,2);
    assert.equal(failed.status.lastSuccess,partial.status.lastSuccess);
    assert.equal(failed.repos[1].employeeId,"0099");
    await saveManagers({action:"clear",names:["A"]});
    assert.equal((await loadSvn()).repos[0].manager,"");
    console.log("SVN integration OK");
  } finally {
    server.close();
    await rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>pool().end());
