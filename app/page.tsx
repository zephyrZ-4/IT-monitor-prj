import Link from "next/link";
import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { HomeAnnouncements } from "@/components/home-announcements";
import { type AnalysisQuery } from "@/lib/activity";
import { homepagePublic } from "@/lib/homepage";
import { clusterKeywordRedirect } from "@/lib/homepage-route";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<AnalysisQuery> }) {
  const target = clusterKeywordRedirect(await searchParams);
  if (target) redirect(target);
  const home = await homepagePublic();
  return <Shell title="平台首页" subtitle="公告、使用文档和常用入口">
    <div className="home-grid">
      <section className="card">
        <div className="card-head"><h2>平台公告</h2></div>
        <div className="card-body"><HomeAnnouncements items={home.announcements}/></div>
      </section>
      <section className="card">
        <div className="card-head"><h2>使用文档</h2></div>
        <div className="card-body">{home.docs.length ? <ul className="home-docs">{home.docs.map(doc => <li key={doc.id}><a className="link" href={doc.url} target="_blank" rel="noopener noreferrer">{doc.title} ↗</a></li>)}</ul> : <div className="empty">暂无文档</div>}</div>
      </section>
    </div>
    <section className="card">
      <div className="card-head"><h2>常用入口</h2></div>
      <div className="card-body home-shortcuts">{home.shortcuts.map(item => <Link key={item.id} className="home-shortcut" href={item.href}>{item.label}</Link>)}</div>
    </section>
  </Shell>;
}
