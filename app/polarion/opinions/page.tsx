import { Shell } from "@/components/shell";
import { OpinionWorkbench } from "@/components/opinion-workbench";
import { OpinionSettings } from "@/components/opinion-settings";
import { PolarionHistory } from "@/components/polarion-history";
import { getAdmin } from "@/lib/auth";
export const dynamic='force-dynamic';
export default async function Opinions({searchParams}:{searchParams:Promise<{settings?:string}>}){const admin=await getAdmin();const query=await searchParams;return <Shell title="意见填写" subtitle="使用已批准的密钥，批量填写 Polarion 检查单意见" admin={!!admin}>{admin&&<><OpinionSettings initiallyOpen={query.settings==='1'}/><PolarionHistory kind="opinions"/></>}<OpinionWorkbench/></Shell>;}
