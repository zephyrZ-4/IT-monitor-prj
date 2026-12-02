import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {SvnReader,svnAddress,parseTemplate} from '../lib/checklist/svn.js';
import {normalizeSvn} from '../lib/connection-settings';
test('SVN 默认从 Polarion IP 推导 /repo，自定义地址仅在填写时使用',()=>{
 assert.equal(svnAddress('http://192.168.6.94:8080/polarion'),'http://192.168.6.94:8080/repo');assert.equal(svnAddress('https://host/proxy/polarion','http://other/svn/repo/'),'http://other/svn/repo');
 assert.throws(()=>svnAddress('http://host','http://user:secret@other/repo'),/账号密码/);assert.throws(()=>normalizeSvn({svnUsername:'a:b'}),/账号/);assert.throws(()=>normalizeSvn({svnPassword:'a\nb'}),/密码/);assert.equal(normalizeSvn({svnPassword:' pass word '}).password,' pass word ');
});
test('HTTP Basic 只读全局模板，保留原 UUID、分组和附加字段，错误不回显凭据',async()=>{
 const rows=[{row_type:'group',group:'原分组'},{uuid:'original-uuid',number:'01',checkitem:'第一项',checkpoint:'一\n二',extra:'保留'}];let requests=0;
 const server=http.createServer((req,res)=>{requests++;assert.equal(req.method,'GET');assert.equal(req.headers.authorization,'Basic '+Buffer.from('svn-user:svn-secret').toString('base64'));if(req.url?.endsWith('/redirect')){res.statusCode=302;res.setHeader('Location','http://other.invalid');res.end('svn-secret');return;}if(req.url?.endsWith('/denied')){res.statusCode=403;res.end('svn-secret');return;}if(req.url?.endsWith('/'))res.end('<html>directory</html>');else{assert.equal(req.url,'/repo/.polarion/checklist/templates/1');res.end(JSON.stringify(rows));}});
 await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
 try{const reader=new SvnReader(`http://127.0.0.1:${(server.address() as {port:number}).port}/repo`,'svn-user','svn-secret');assert((await reader.test()).ok);assert.deepEqual(await reader.template('1'),rows);
  for(const id of ['../bad','a/b','a\\b'])await assert.rejects(()=>reader.template(id),/ID 无效/);
  for(const id of ['denied','redirect'])await assert.rejects(()=>reader.template(id),e=>e instanceof Error&&!e.message.includes('svn-secret'));assert.equal(requests,4);
 }finally{await new Promise<void>(r=>server.close(()=>r()));}
 assert.throws(()=>parseTemplate(JSON.stringify([rows[1],rows[1]])),/重复/);assert.throws(()=>parseTemplate('<html>login</html>'),/JSON/);
});
