import {Shell} from '@/components/shell';
import {getAdmin} from '@/lib/auth';
import {ExpertWorkbench} from '@/components/expert-workbench';
import {PolarionAdminTools} from '@/components/polarion-admin-tools';
export const dynamic='force-dynamic';
export default async function Experts(){
 const admin=await getAdmin();return <Shell title="批量增加专家" subtitle="按文档映射 Excel 分配，保留已有专家并检查角色冲突" admin={!!admin}>{admin&&<PolarionAdminTools kind="experts"/>}<div className="polarion-workbench"><ExpertWorkbench/></div></Shell>;
}
