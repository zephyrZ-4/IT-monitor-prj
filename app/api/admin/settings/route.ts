import {NextRequest,NextResponse} from 'next/server';
import {getAdmin,sameOrigin} from '@/lib/auth';
import {connectionSettings,saveConnectionSettings,testConnectionSettings} from '@/lib/connection-settings';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(request:NextRequest){
 const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
 const admin=await getAdmin();if(!admin)return json({error:'需要管理员登录'},401);
 if(request.method==='GET')return json(await connectionSettings());
 if(!(await sameOrigin()))return json({error:'请求来源无效'},403);
 try{
  const input=await request.json();return json(request.method==='PUT'?await saveConnectionSettings(input,admin.id):await testConnectionSettings(input));
 }catch(e){return json({error:e instanceof Error?e.message:'配置操作失败'},400);}
}
export const GET=handle,PUT=handle,POST=handle;
