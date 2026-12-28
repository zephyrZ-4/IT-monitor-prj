import { SvnDashboard } from "@/components/svn/dashboard";
import type { Params } from "@/lib/svn/views";

export default function Page({searchParams}: {searchParams: Params}) {
  return <SvnDashboard view="overview" params={searchParams}/>;
}
