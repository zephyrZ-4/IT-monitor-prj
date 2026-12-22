import {NextRequest,NextResponse} from 'next/server';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sameOrigin} from '@/lib/auth';
import {parseExpertWorkbook} from '@/lib/expert-assignment';
import {expertDemoEnabled,demoSession,demoContext,createDemoTask,demoTask,selectDemoTask,previewDemoTask,importDemoTask,resetDemoSession} from '@/lib/expert-demo';
export const runtime='nodejs';export const dynamic='force-dynamic';
type Context={params:Promise<{path:string[]}>};
async function handle(request:NextRequest,context:Context){
 const json=(data:unknown,status=200)=>NextResponse.json(data,{status,headers:{'Cache-Control':'no-store'}});
 if(!expertDemoEnabled())return json({error:'本地演示未开启'},404);
 if(request.method!=='GET'&&!(await sameOrigin()))return json({error:'请求来源无效'},403);
 try{
  const {path}=await context.params,{id,session}=demoSession(request.cookies.get('expert_demo_session')?.value);
  function reply(data:unknown){const r=json(data);r.cookies.set('expert_demo_session',id,{httpOnly:true,sameSite:'strict',path:'/',maxAge:3600});return r;}
  if(path.join('/')==='context'&&request.method==='GET')return reply(demoContext(session));
  if(path.join('/')==='reset'&&request.method==='POST'){resetDemoSession(session);return reply({ok:true});}
  if(path.join('/')==='upload'&&request.method==='POST'){
   if(Number(request.headers.get('content-length'))>11*1024*1024)throw Error('演示文件不能超过 10MB');
   const form=await request.formData(),file=form.get('file');if(!(file instanceof File)||!file.name.toLowerCase().endsWith('.xlsx')||!file.size||file.size>10*1024*1024)throw Error('请选择不超过 10MB 的 XLSX 文件');
   const dir=await mkdtemp(join(tmpdir(),'expert-demo-'));
   try{const filename=join(dir,'input.xlsx');await writeFile(filename,Buffer.from(await file.arrayBuffer()));const parsed=await parseExpertWorkbook(filename);return reply(createDemoTask(session,{...parsed,filename:file.name,project:String(form.get('project')||''),document:String(form.get('document')||''),type:String(form.get('type')||'')}));}finally{await rm(dir,{recursive:true,force:true});}
  }
  if(path[0]==='tasks'&&path[1]){
   const task=demoTask(session,path[1]);
   if(path.length===2&&request.method==='GET')return reply(task);
   if(path[2]==='select'&&request.method==='POST')return reply(selectDemoTask(task,await request.json()));
   if(path[2]==='preview'&&request.method==='POST')return reply(previewDemoTask(session,task));
   if(path[2]==='import'&&request.method==='POST')return reply(importDemoTask(session,task));
  }
  return json({error:'接口不存在'},404);
 }catch(e){return json({error:e instanceof Error?e.message:'演示操作失败'},400);}
}
export const GET=handle,POST=handle;
