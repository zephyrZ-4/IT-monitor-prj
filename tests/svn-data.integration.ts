import assert from "node:assert/strict";
import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ensureSchema, pool } from "../lib/db";
import { loadSvn, rotateKey, saveManagers, saveServer, setEnabled } from "../lib/svn/store";
import { POST } from "../app/api/svn/collect/route";
import { GET } from "../app/api/svn/export/route";
import { openSecret } from "../lib/svn/secrets";

async function main() {
  assert.ok(!process.env.DATABASE_URL && /^cluster_monitor_test_svn_/.test(process.env.DB_NAME ?? ""));
  delete process.env.POLARION_SETTINGS_KEY;

  const db = pool();
  assert.match((await db.query("SELECT current_database() AS name")).rows[0].name,/^cluster_monitor_test_svn_/);
  // Upgrade a populated single-source database and run initialization twice.
  await db.query(`
    CREATE TABLE svn_collection (id INTEGER PRIMARY KEY CHECK (id=1), secret_encrypted TEXT NOT NULL DEFAULT '',
      last_timestamp BIGINT NOT NULL DEFAULT 0, last_success timestamptz, last_attempt timestamptz,
      accepted INTEGER DEFAULT 0, failed INTEGER DEFAULT 0);
    INSERT INTO svn_collection(id,accepted,last_timestamp,secret_encrypted) VALUES(1,1,999,'legacy-data');
    CREATE TABLE svn_repositories (name TEXT PRIMARY KEY, active BOOLEAN DEFAULT TRUE,inventory jsonb,
      error TEXT DEFAULT '', collected_at timestamptz, manager TEXT DEFAULT '', employee_id TEXT DEFAULT '');
    INSERT INTO svn_repositories(name,manager,employee_id) VALUES('A','甲','001');
  `);
  await ensureSchema();
  const migrated = await loadSvn();
  assert.equal(migrated.servers[0].status.accepted,1);
  assert.equal(migrated.servers[0].legacy,true);
  assert.equal(migrated.repos[0].server.id,1);
  assert.equal(migrated.repos[0].employeeId,"001");
  const dir = await mkdtemp(join(tmpdir(),"svn-inventory-"));
  const root = join(dir,"root"), config = join(dir,"config.json");
  const previous = process.cwd();
  const script = join(previous,"scripts/svn-collector/svn_collect.py");
  const python = process.env.PYTHON_BIN || "python";
  const collect = (file=config) => promisify(execFile)(python,[script,"--config",file]);
  let replay: Request | undefined;
  const server = createServer(async (req,res) => {
    const raw: Buffer[] = [];
    for await (const chunk of req) raw.push(chunk);
    const body = Buffer.concat(raw);
    assert.ok(!body.toString().includes("hidden-secret"));
    const request = new Request("http://localhost"+req.url,{method:"POST", headers:{
      "x-svn-time": String(req.headers["x-svn-time"]), "x-svn-signature": String(req.headers["x-svn-signature"]),
    },body});
    replay = request.clone();
    const response = await POST(request);
    res.writeHead(response.status);
    res.end(await response.text());
  });
  try {
    process.chdir(dir);
    await new Promise<void>(resolve=>server.listen(0,"127.0.0.1",resolve));
    const addr = server.address();
    assert.ok(addr && typeof addr === "object");
    const secret = await rotateKey();
    const stored = (await db.query("SELECT secret_encrypted FROM svn_collection WHERE id=1")).rows[0].secret_encrypted;
    assert.equal(stored.includes(secret),false);
    assert.equal(await openSecret(1,stored),secret);
    assert.equal((await loadSvn()).servers[0].legacy,false);
    await writeFile(config, JSON.stringify({root,endpoint:"http://127.0.0.1:"+addr.port+"/api/svn/collect",secret}));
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
    assert.equal((await loadSvn()).repos[0].manager,"甲");
    await saveManagers({action:"set",names:["A","B"],manager:"负责人",employeeId:"0099"});
    await collect();
    const good = await loadSvn();
    assert.equal(good.repos.length,2);
    assert.equal(good.repos[0].inventory!.accounts.length,2);
    assert.equal(good.repos[1].employeeId,"0099");
    assert.equal(good.repos[1].inventory!.accounts[0].level,"部分读写");
    const response = await GET(new Request("http://localhost/api/svn/export?view=repo&repo=A&tab=paths&path=/dev"));
    assert.ok((await response.arrayBuffer()).byteLength > 1000);
    const second = await saveServer({action:"create",label:"设计库",baseUrl:"svn://design:3691/repos/"});
    const config2 = join(dir,"second.json");
    const folder2 = join(dir,"root2","A","conf");
    await mkdir(folder2,{recursive:true});
    await writeFile(join(folder2,"svnserve.conf"),"[general]\nauth-access=write\npassword-db=passwd\nauthz-db=authz\n");
    await writeFile(join(folder2,"passwd"),"[users]\nalice=hidden-secret\n");
    await writeFile(join(folder2,"authz"),"[/]\nalice=r\n");
    const endpoint = "http://127.0.0.1:"+addr.port+"/api/svn/collect?server="+second;
    const secondConfig = {root:join(dir,"root2"),endpoint,secret:await rotateKey(second)};
    await writeFile(config2,JSON.stringify(secondConfig));
    await Promise.all([collect(),collect(config2)]);
    await saveManagers({action:"set",server:second,names:["A"],manager:"乙",employeeId:"008"});
    await saveServer({action:"edit",server:second,label:"新设计库",baseUrl:"svn2:3691/repos/"});
    global.clusterSchemaReady = undefined;
    await ensureSchema();
    await collect(config2);
    const both = await loadSvn();
    assert.equal(both.servers.length,2);
    assert.deepEqual(both.repos.map(r=>[r.name,r.employeeId,r.inventory?.accounts.length]),
      [["A","0099",2],["B","0099",2],["A","008",1]]);
    assert.equal(both.repos[2].server.baseUrl,"svn://svn2:3691/repos");
    assert.equal(both.repos[2].inventory?.accounts[0].level,"全库只读");
    assert.equal(both.servers[1].status.accepted,1);
    await assert.rejects(saveServer({action:"create",label:"重复",baseUrl:"svn2:3691/repos"}),/已存在/);
    await writeFile(config2,JSON.stringify({...secondConfig,endpoint:endpoint.split("?")[0]}));
    await assert.rejects(collect(config2),/401/);
    await writeFile(config2,JSON.stringify(secondConfig));
    await setEnabled(second,false);
    await assert.rejects(collect(config2),/401/);
    assert.equal((await loadSvn()).repos.length,2);
    assert.equal((await loadSvn(true)).repos.length,3);
    await setEnabled(second,true);
    process.env.POLARION_SETTINGS_KEY = "a".repeat(64);
    await collect(config2);
    delete process.env.POLARION_SETTINGS_KEY;
    await writeFile(join(root,"A/conf/authz"),"[groups]\nloop=@loop\n");
    await assert.rejects(collect());
    const partial = await loadSvn();
    assert.equal(partial.servers[0].status.failed,1);
    assert.equal(partial.repos[0].collected,both.repos[0].collected);
    assert.equal(partial.repos[0].inventory!.accounts.length,2);
    await writeFile(join(root,"B/conf/passwd"),"[users]\ninvalid-hidden-secret\n");
    await assert.rejects(collect());
    const failed = await loadSvn();
    assert.equal(failed.servers[0].status.failed,2);
    assert.equal(failed.servers[0].status.lastSuccess,partial.servers[0].status.lastSuccess);
    assert.equal(failed.repos[1].employeeId,"0099");
    await saveManagers({action:"clear",names:["A"]});
    assert.equal((await loadSvn()).repos[0].manager,"");
    const final = await loadSvn();
    assert.equal(final.servers[1].status.failed,0);
    assert.equal(final.repos[2].employeeId,"008");
    await rotateKey(second);
    await assert.rejects(collect(config2),/401/);
    console.log("SVN integration OK");
  } finally {
    process.chdir(previous);
    server.close();
    await rm(dir,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>pool().end());
