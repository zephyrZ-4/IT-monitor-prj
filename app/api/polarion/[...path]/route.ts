import { NextRequest,NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAdmin,sameOrigin } from "@/lib/auth";
import { pool,ensureSchema } from "@/lib/db";
import {globalChecklistTypes,globalChecklistTemplate} from '@/lib/checklist-templates';
import { KEY_COOKIE,loginOpinionKey,opinionSession,tokenHash } from "@/lib/opinion-keys";
import { readOpinionSpeed,saveOpinionSpeed,createOpinionJob,deleteOpinionJob,opinionJobItems,opinionRules,ownedJob,saveOpinionRules,selectOpinionItems,startOpinionJob,opinionProjects,opinionDocuments,opinionDocumentScope } from "@/lib/opinions";
export const runtime="nodejs";
export const dynamic="force-dynamic";
const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
type Context={params:Promise<{path:string[]}>};
async function handle(request:NextRequest,context:Context){
 try{
  const {path}=await context.params,method=request.method;
  if(method!=='GET'&&!(await sameOrigin()))return json({error:'请求来源无效'},403);
  if(path.join('/')==='templates'&&method==='GET'){
   if(!(await getAdmin())&&!(await opinionSession()))return json({error:'请先验证密钥或登录管理员'},401);
   const id=request.nextUrl.searchParams.get('id'),refresh=request.nextUrl.searchParams.get('refresh')==='1';
   return json(id?{id,rows:await globalChecklistTemplate(id,refresh)}:{types:await globalChecklistTypes(refresh)});
  }
  if(path.join('/')==='speed'){
   if(!(await getAdmin()))return json({error:'需要管理员登录'},401);
   if(method==='GET')return json(await readOpinionSpeed());
   if(method==='PUT')return json(await saveOpinionSpeed((await request.json())?.speed));
   return json({error:'方法不支持'},405);
  }
  if(path.join('/')==='rules'){
   if(!(await getAdmin()))return json({error:'需要管理员登录'},401);
   if(method==='GET')return json(await opinionRules());
   if(method==='PUT')return json(await saveOpinionRules(await request.json()));
   return json({error:'方法不支持'},405);
  }
  if(path.join('/')==='login'&&method==='POST'){
   const body=await request.json();const token=await loginOpinionKey(body.key,request.headers.get('x-forwarded-for')?.split(',')[0]||'unknown');
   const response=json({ok:true});response.cookies.set(KEY_COOKIE,token,{httpOnly:true,sameSite:'lax',secure:process.env.COOKIE_SECURE==='true',path:'/',maxAge:8*3600});return response;
  }
  const session=await opinionSession();if(!session)return json({error:'请先填写已批准的密钥'},401);
  if(path.join('/')==='projects'&&method==='GET')return json(await opinionProjects());
  if(path.join('/')==='documents'&&method==='GET')return json(await opinionDocuments(request.nextUrl.searchParams.get('project')||'',{search:request.nextUrl.searchParams.get('search')||'',offset:Number(request.nextUrl.searchParams.get('offset'))||0,refresh:request.nextUrl.searchParams.get('refresh')==='1'}));
  if(path.join('/')==='document-scope'&&method==='GET'){
   return json(await opinionDocumentScope(request.nextUrl.searchParams.get('project')||'',request.nextUrl.searchParams.get('document')||''));
  }
  if(path.join('/')==='session'&&method==='GET')return json(session);
  if(path.join('/')==='logout'&&method==='POST'){
   const token=(await cookies()).get(KEY_COOKIE)?.value;if(token)await pool().query('DELETE FROM opinion_sessions WHERE token_hash=$1',[tokenHash(token)]);
   const response=json({ok:true});response.cookies.set(KEY_COOKIE,'',{httpOnly:true,sameSite:'lax',path:'/',maxAge:0});return response;
  }
  if(path.join('/')==='jobs'&&method==='GET'&&request.nextUrl.searchParams.has('requestId')){
   const requestId=request.nextUrl.searchParams.get('requestId');
   const result=await pool().query('SELECT id FROM opinion_jobs WHERE key_id=$1 AND request_id::text=$2 AND deleted_at IS NULL',[session.id,requestId]);
   return json(result.rows[0]||null);
  }
  if(path.join('/')==='jobs'&&method==='GET')return json((await pool().query('SELECT id,request_id,project,document,document_title,checklist_type,checklist_title,filename,state,error,charged,row_count,created_at FROM opinion_jobs WHERE key_id=$1 AND deleted_at IS NULL ORDER BY created_at DESC LIMIT 100',[session.id])).rows);
  if(path.join('/')==='upload'&&method==='POST'){
   const length=Number(request.headers.get('content-length'));if(length>51*1024*1024)throw Error('文件超过 50MB');
   const form=await request.formData(),file=form.get('file');if(!(file instanceof File)||!file.size||file.size>50*1024*1024)throw Error('请选择不超过 50MB 的 XLSX 文件');
   return json(await createOpinionJob(session.id,String(form.get('project')||'').trim(),file.name,Buffer.from(await file.arrayBuffer()),String(form.get('requestId')||''),String(form.get('document')||''),(request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()||'unknown').slice(0,64),form.get('templateMode')==='auto'?null:String(form.get('checklistType')||'')));
  }
  if(path[0]==='jobs'&&path[1]){
   const id=path[1],action=path[2];const job=await ownedJob(session.id,id);
   if(!action&&method==='DELETE'){await deleteOpinionJob(session.id,id);return json({ok:true});}
   if(action==='items'&&method==='GET'){const page=Math.max(0,Math.min(10000,Math.floor(Number(request.nextUrl.searchParams.get('page'))||0)));return json(await opinionJobItems(session.id,id,page,request.nextUrl.searchParams.get("match")==="failed",request.nextUrl.searchParams.get("type")||"",request.nextUrl.searchParams.get("match")==="errors"));}
   if(action==='select'&&method==='POST'){await selectOpinionItems(session.id,id,await request.json());return json({ok:true});}
   if(['preview','import','match'].includes(action)&&method==='POST'){const raw=await request.text();const filter=raw?JSON.parse(raw):{};await startOpinionJob(session.id,id,action as 'preview'|'import'|'match',filter);return json({ok:true});}
   if(action==='cancel'&&method==='POST'){if(!['预览中','导入中'].includes(job.state))throw Error('仅可暂停预览或导入');await pool().query('UPDATE opinion_jobs SET cancelled=true WHERE id=$1',[id]);return json({ok:true});}
   if(action==='diff'&&method==='GET'){
    const r=await pool().query('SELECT preview,error FROM opinion_items WHERE job=$1 AND item=$2',[id,request.nextUrl.searchParams.get('item')]);
    if(!r.rowCount)throw Error('工作项不存在');if(r.rows[0].preview===null)throw Error(r.rows[0].error||'尚未生成有效预览');
    const offset=Math.max(0,Math.floor(Number(request.nextUrl.searchParams.get('offset'))||0));return json({total:r.rows[0].preview.length,diffs:r.rows[0].preview.slice(offset,offset+100)});
   }
   if(action==='report'&&method==='GET'){
    const errorsOnly=request.nextUrl.searchParams.get('errors')==='1';
    const data=(await pool().query('SELECT item,id,matched_type,matched_title,status,state,error FROM opinion_items WHERE job=$1 AND (NOT $2 OR error IS NOT NULL) ORDER BY item',[id,errorsOnly])).rows;
    return new Response(data.map(row=>JSON.stringify(row)).join('\n'),{headers:{'Content-Type':'application/x-ndjson; charset=utf-8','Content-Disposition':`attachment; filename="${id}-${errorsOnly?"errors":"report"}.jsonl"`,'Cache-Control':'no-store'}});
   }
  }
  return json({error:'接口不存在'},404);
 }catch(e){return json({error:e instanceof Error?e.message:'操作失败'},400);}
}
export const GET=handle,POST=handle,PUT=handle,DELETE=handle;
