import {NextRequest,NextResponse} from 'next/server';
import {getAdmin,sameOrigin} from '@/lib/auth';
import {polarionHistory} from '@/lib/polarion-history';
export const runtime='nodejs';export const dynamic='force-dynamic';
export async function POST(request:NextRequest){
 const json=(value:unknown,status=200)=>NextResponse.json(value,{status,headers:{'Cache-Control':'no-store'}});
 if(!(await getAdmin()))return json({error:'需要管理员登录'},401);
 if(!(await sameOrigin()))return json({error:'请求来源无效'},403);
 try{return json(await polarionHistory(await request.json()));}catch(e){return json({error:e instanceof Error?e.message:'查询失败'},400);}
}
