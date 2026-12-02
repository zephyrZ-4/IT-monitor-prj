import assert from 'node:assert/strict';
import http from 'node:http';
import {randomUUID} from 'node:crypto';
import {pool,ensureSchema} from '../lib/db';
import {connectionSettings,saveConnectionSettings,testConnectionSettings,polarionClient,requireConnectionVersion} from '../lib/connection-settings';
async function main(){
 assert.match(process.env.DB_NAME||'',/^cluster_monitor_test_/);await ensureSchema();
 const server=http.createServer((req,res)=>{res.setHeader('Content-Type','application/json');if(req.url?.startsWith('/repo/')){if(req.headers.authorization!=='Basic '+Buffer.from('svn-reader:svn-test-secret').toString('base64')){res.statusCode=401;res.end('svn-test-secret');}else res.end('[]');return;}if(req.headers.authorization!=='Bearer secret-for-test'){res.statusCode=401;res.end(JSON.stringify({errors:[{detail:String(req.headers.authorization)}]}));}else res.end(JSON.stringify({data:[{id:'test',attributes:{name:'测试项目'}}]}));});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 const url=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
 try{
  const admin=(await pool().query('SELECT id::text FROM admins LIMIT 1')).rows[0].id;
  let value=await connectionSettings();assert(!JSON.stringify(value).includes('pat_encrypted'));
  value=await saveConnectionSettings({url,itemIdField:'itemId',pat:'secret-for-test',version:value.version},admin);
  assert(value.hasPat);assert(!JSON.stringify(value).includes('secret-for-test'));
  const db=(await pool().query('SELECT pat_encrypted FROM polarion_connection_settings WHERE id=1')).rows[0];assert(!db.pat_encrypted.includes('secret-for-test'));
  assert((await testConnectionSettings({url,itemIdField:'itemId',version:value.version})).ok);
  const unchanged=await connectionSettings();assert.equal(unchanged.version,value.version);
  await assert.rejects(()=>testConnectionSettings({url,itemIdField:'itemId',pat:'do-not-echo-this',version:value.version}),e=>e instanceof Error&&!e.message.includes('do-not-echo-this'));
  value=await saveConnectionSettings({url,itemIdField:'itemId',version:value.version},admin);assert(value.hasPat);
  const priorTarget=value.targetVersion;
  value=await saveConnectionSettings({url,itemIdField:'itemId',svnUsername:'svn-reader',svnPassword:'svn-test-secret',svnUrl:'',version:value.version},admin);
  assert.equal(value.effectiveSvnUrl,url+'/repo');assert(value.hasSvnPassword);assert.equal(value.targetVersion,priorTarget);assert(!JSON.stringify(value).includes('svn-test-secret'));
  const svnStored=(await pool().query('SELECT svn_password_encrypted FROM polarion_connection_settings WHERE id=1')).rows[0].svn_password_encrypted;assert(svnStored);assert(!svnStored.includes('svn-test-secret'));
  assert((await testConnectionSettings({url,itemIdField:'itemId',kind:'svn',version:value.version})).ok);
  await assert.rejects(()=>testConnectionSettings({url,itemIdField:'itemId',kind:'svn',svnPassword:'different-password',version:value.version}),e=>e instanceof Error&&!e.message.includes('svn-test-secret')&&!e.message.includes('different-password'));
  value=await saveConnectionSettings({url,itemIdField:'itemId',svnPassword:'',version:value.version},admin);assert(value.hasSvnPassword);assert.equal((await pool().query('SELECT svn_password_encrypted FROM polarion_connection_settings WHERE id=1')).rows[0].svn_password_encrypted,svnStored);
  const target=value.targetVersion;
  value=await saveConnectionSettings({url,itemIdField:'itemId',pat:'replacement-secret',version:value.version},admin);assert.equal(value.targetVersion,target);
  await assert.rejects(()=>saveConnectionSettings({url,itemIdField:'itemId',version:value.version-1},admin),/被更新/);
  const session=randomUUID(),job=randomUUID();await pool().query("INSERT INTO expert_sessions VALUES($1,now()+interval '1 hour')",[session]);
  await pool().query("INSERT INTO expert_jobs(id,owner_hash,request_id,employee_id,reason,client_ip,project,document,document_title,target_type,filename,digest,state) VALUES($1,$2,$3,'SETTINGS','运行中保护测试','test','test','_default/Test','Test','hardwareRequirement','test.xlsx','test','预览中')",[job,session,randomUUID()]);
  await assert.rejects(()=>saveConnectionSettings({url,itemIdField:'itemId',version:value.version},admin),/正在运行/);await pool().query("UPDATE expert_jobs SET state='失败' WHERE id=$1",[job]);
  value=await saveConnectionSettings({url,itemIdField:'differentId',version:value.version},admin);assert(value.targetVersion>target);await assert.rejects(()=>requireConnectionVersion(target),/重新创建/);
  value=await saveConnectionSettings({url,itemIdField:'differentId',clearPat:true,version:value.version},admin);assert.equal(value.hasPat,false);await assert.rejects(()=>polarionClient(),/设置/);
  value=await saveConnectionSettings({url,itemIdField:'differentId',clearSvnPassword:true,version:value.version},admin);assert.equal(value.hasSvnPassword,false);
  console.log('Connection settings passed: encrypted PAT, redacted responses/errors, unsaved connection test, blank preservation, token rotation, clear token, optimistic conflicts and target-version guard.');
 }finally{await new Promise<void>(r=>server.close(()=>r()));await pool().end();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
