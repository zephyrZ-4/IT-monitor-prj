import {NextRequest,NextResponse} from 'next/server';
import {randomBytes} from 'node:crypto';
import {cookies} from 'next/headers';
import {sameOrigin} from '@/lib/auth';
import {pool,ensureSchema} from '@/lib/db';
import {tokenHash} from '@/lib/opinion-keys';
import {expertClient,expertScope,createExpertJob,expertTask,selectExperts,startExpertJob} from '@/lib/experts';
export const runtime='nodejs';export const dynamic='force-dynamic';
const cookieName='expert_assignment_session';
type Context={params:Promise<{path:string[]}>};
async function handle(request:NextRequest,context:Context){
 const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
 if(request.method!=='GET'&&!(await sameOrigin()))return json({error:'请求来源无效'},403);
 try{
  await ensureSchema();const {path}=await context.params,key=path.join('/'),method=request.method;
  const token=(await cookies()).get(cookieName)?.value;
  let owner=token?tokenHash(token):'';
  const session=owner?(await pool().query('SELECT 1 FROM expert_sessions WHERE token_hash=$1 AND expires_at>now()',[owner])).rowCount:0;
  if(key==='session'&&method==='GET'){
   if(session)return json({ok:true});
   const next=randomBytes(32).toString('base64url');owner=tokenHash(next);
   await pool().query("INSERT INTO expert_sessions VALUES($1,now()+interval '8 hours')",[owner]);
   const result=json({ok:true});result.cookies.set(cookieName,next,{httpOnly:true,sameSite:'strict',secure:process.env.COOKIE_SECURE==='true',path:'/',maxAge:8*3600});return result;
  }
  if(!session)return json({error:'操作会话已失效，请刷新页面'},401);
  if(key==='projects'&&method==='GET')return json(await (await expertClient()).projects());
  if(key==='documents'&&method==='GET')return json(await (await expertClient()).documents(request.nextUrl.searchParams.get('project')||'',{search:request.nextUrl.searchParams.get('search')||'',offset:Number(request.nextUrl.searchParams.get('offset'))||0,refresh:request.nextUrl.searchParams.get('refresh')==='1'}));
  if(key==='scope'&&method==='GET')return json(await expertScope(request.nextUrl.searchParams.get('project')||'',request.nextUrl.searchParams.get('document')||''));
  if(key==='upload'&&method==='POST'){
   if(Number(request.headers.get('content-length'))>11*1024*1024)throw Error('文件不能超过 10MB');
   const form=await request.formData(),file=form.get('file');if(!(file instanceof File)||!file.size||file.size>10*1024*1024)throw Error('请选择不超过 10MB 的 XLSX 文件');
   return json(await createExpertJob(owner,{project:String(form.get('project')||''),document:String(form.get('document')||''),type:String(form.get('type')||''),employeeId:form.get('employeeId'),reason:form.get('reason'),filename:file.name,bytes:Buffer.from(await file.arrayBuffer()),requestId:String(form.get('requestId')||''),clientIp:(request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown').slice(0,64)}));
  }
  if(path[0]==='jobs'&&path[1]){
   if(path.length===2&&method==='GET')return json(await expertTask(owner,path[1],Number(request.nextUrl.searchParams.get('page'))||0));
   if(path[2]==='select'&&method==='POST'){await selectExperts(owner,path[1],await request.json());return json({ok:true});}
   if(['preview','import'].includes(path[2])&&method==='POST'){await startExpertJob(owner,path[1],path[2] as 'preview'|'import');return json({ok:true});}
  }
  return json({error:'接口不存在'},404);
 }catch(e){return json({error:e instanceof Error?e.message:'操作失败'},400);}
}
export const GET=handle,POST=handle;
