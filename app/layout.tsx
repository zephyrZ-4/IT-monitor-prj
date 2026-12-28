import type { Metadata } from "next";
import { platformConfig } from "@/lib/platform-config";
import "./globals.css";
import "./analysis.css";
import "./enhancements.css";
import "./surface.css";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  const { name } = platformConfig();
  return {
    title: name,
    description: `${name} · 数据查询、分析与工单服务`,
    icons: { icon: { url: "/platform-icon.png", type: "image/png", sizes: "64x64" } },
  };
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="zh-CN"><body>{children}</body></html>;
}
