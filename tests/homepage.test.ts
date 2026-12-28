import assert from "node:assert/strict";
import test from "node:test";
import { clusterKeywordRedirect } from "../lib/homepage-route";
import { homepageShortcutCatalog, normalizeDocUrl, normalizePlatformUrl, normalizeShortcutIds, resolveShortcuts, sortPublicAnnouncements } from "../lib/homepage";

test("Docmost 分享链接保留路径和查询参数，并拒绝非 HTTP 地址", () => {
  assert.equal(normalizeDocUrl("http://docmost.local/share/abc?token=xyz"), "http://docmost.local/share/abc?token=xyz");
  assert.equal(normalizeDocUrl(" https://docs.local/s/1 "), "https://docs.local/s/1");
  for (const url of ["", "docmost.local/share", "javascript:alert(1)", "http://user:pass@docs.local/share"]) {
    assert.throws(() => normalizeDocUrl(url), /链接|地址/);
  }
});

test("其他平台地址只接受完整的 HTTP 或 HTTPS 地址", () => {
  assert.equal(normalizePlatformUrl(" http://rd.local/portal "), "http://rd.local/portal");
  for (const url of ["", "rd.local", "javascript:alert(1)", "http://user:pass@rd.local"]) {
    assert.throws(() => normalizePlatformUrl(url), /平台地址/);
  }
});

test("常用入口只能选择公开功能，最多四个且不能重复", () => {
  assert.deepEqual(normalizeShortcutIds(["tickets", "lookup", "cluster", "opinions"]), ["tickets", "lookup", "cluster", "opinions"]);
  assert.deepEqual(resolveShortcuts([]).map(item => item.id), ["tickets", "lookup", "cluster", "opinions"]);
  assert.equal(homepageShortcutCatalog[0].href, "/tickets");
  assert.throws(() => normalizeShortcutIds(["tickets", "tickets"]), /重复/);
  assert.throws(() => normalizeShortcutIds(["tickets", "lookup", "cluster", "opinions", "analysis"]), /最多/);
  assert.throws(() => normalizeShortcutIds(["admin"]), /公开功能/);
});

test("首页公告置顶优先，同组按发布时间从新到旧", () => {
  const rows = sortPublicAnnouncements([
    { id: "1", pinned: false, publishedAt: "2026-12-20T00:00:00.000Z" },
    { id: "2", pinned: true, publishedAt: "2026-12-18T00:00:00.000Z" },
    { id: "3", pinned: false, publishedAt: "2026-12-24T00:00:00.000Z" },
    { id: "4", pinned: true, publishedAt: "2026-12-22T00:00:00.000Z" },
  ]);
  assert.deepEqual(rows.map(item => item.id), ["4", "2", "3", "1"]);
});

test("旧集群搜索链接跳到 /cluster 并保留关键词", () => {
  assert.equal(clusterKeywordRedirect({}), "");
  assert.equal(clusterKeywordRedirect({ q: "  测试关键词  " }), "/cluster?q=" + encodeURIComponent("测试关键词"));
});
