import {NextRequest,NextResponse} from 'next/server';
import {getAdmin,sameOrigin} from '@/lib/auth';
import {managedKeys,updateManagedKey} from '@/lib/key-management';
export const runtime='nodejs';export const dynamic='force-dynamic';
async function handle(request:NextRequest){
 const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
 const admin=await getAdmin();if(!admin)return json({error:'需要管理员登录'},401);
 if(!(await sameOrigin()))return json({error:'请求来源无效'},403);
 try{
  const body=await request.json();return json(request.method==='PATCH'?await updateManagedKey(body,admin.id):await managedKeys(body));
 }catch(e){return json({error:e instanceof Error?e.message:'操作失败'},400);}
}
export const POST=handle,PATCH=handle;
