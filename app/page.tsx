import { redirect } from "next/navigation";
import { Shell } from "@/components/shell";
import { HomeAnnouncements } from "@/components/home-announcements";
import { NavIcon } from "@/components/nav-icon";
import { type AnalysisQuery } from "@/lib/activity";
import { homepagePublic } from "@/lib/homepage";
import { clusterKeywordRedirect } from "@/lib/homepage-route";

export const dynamic = "force-dynamic";

export default async function Home({ searchParams }: { searchParams: Promise<AnalysisQuery> }) {
  const target = clusterKeywordRedirect(await searchParams);
  if (target) redirect(target);
  const home = await homepagePublic();
  return <Shell title="平台首页" subtitle="内部研发平台、公告和使用文档">
    <section className="card home-panel home-platforms">
      <div className="card-head"><div className="card-head-title"><span className="card-head-icon"><NavIcon name="platform"/></span><div><h2>内部研发平台</h2><p className="muted">打开后在新标签访问</p></div></div></div>
      <div className="card-body home-shortcuts">{home.platforms.length ? home.platforms.map(item => <a key={item.id} className="home-shortcut" href={item.url} target="_blank" rel="noopener noreferrer"><NavIcon name="link"/>{item.title}</a>) : <div className="empty">暂无内部研发平台</div>}</div>
    </section>
    <div className="home-grid">
      <section className="card home-panel">
        <div className="card-head"><div className="card-head-title"><span className="card-head-icon"><NavIcon name="notice"/></span><div><h2>平台公告</h2><p className="muted">近期通知，点击标题查看正文</p></div></div></div>
        <div className="card-body"><HomeAnnouncements items={home.announcements}/></div>
      </section>
      <section className="card home-panel">
        <div className="card-head"><div className="card-head-title"><span className="card-head-icon"><NavIcon name="document"/></span><div><h2>使用文档</h2><p className="muted">打开后在新标签查看</p></div></div></div>
        <div className="card-body">{home.docs.length ? <ul className="home-docs">{home.docs.map(doc => <li key={doc.id}><a className="link" href={doc.url} target="_blank" rel="noopener noreferrer">{doc.title} ↗</a></li>)}</ul> : <div className="empty">暂无文档</div>}</div>
      </section>
    </div>
  </Shell>;
}
