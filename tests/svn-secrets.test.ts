import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openSecret, sealSecret } from "../lib/svn/secrets";

test("SVN · 首次并发初始化、密文隔离、文件缺失或受损时不覆盖密钥",async()=>{
  const previous = process.cwd();
  const temp = await mkdtemp(join(tmpdir(),"svn-secrets-"));
  const directory = join(temp,"var","svn-keys");
  const key = join(directory,"master.key");
  try {
    process.chdir(temp);
    const secret = "a".repeat(64);
    const [first,second] = await Promise.all([sealSecret(1,secret),sealSecret(2,secret)]);
    assert.deepEqual(await readdir(directory),["master.key"]);
    assert.equal(await openSecret(1,first),secret);
    assert.equal(await openSecret(2,second),secret);
    await assert.rejects(openSecret(2,first));
    const saved = await readFile(key);
    await rm(key);
    await assert.rejects(openSecret(1,first));
    assert.deepEqual(await readdir(directory),[]);
    await writeFile(key,"invalid");
    await assert.rejects(sealSecret(1,secret));
    assert.equal(await readFile(key,"utf8"),"invalid");
    await writeFile(key,saved);
    assert.equal(await openSecret(1,first),secret);
  } finally {
    process.chdir(previous);
    await rm(temp,{recursive:true,force:true});
  }
});
