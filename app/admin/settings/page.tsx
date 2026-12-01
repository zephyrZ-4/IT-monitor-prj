import {redirect} from 'next/navigation';
import {Shell} from '@/components/shell';
import {SystemSettings} from '@/components/system-settings';
import {getAdmin} from '@/lib/auth';
import {connectionSettings} from '@/lib/connection-settings';
export const dynamic='force-dynamic';
export default async function SettingsPage(){
 if(!(await getAdmin()))redirect('/admin/login');
 const settings=await connectionSettings();
 return <Shell title="设置" subtitle="配置 Polarion 服务连接，保存后立即生效" admin><SystemSettings initial={{...settings,updatedAt:new Date(settings.updatedAt).toISOString()}}/></Shell>;
}
