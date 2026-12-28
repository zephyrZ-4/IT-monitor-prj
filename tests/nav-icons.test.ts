import assert from "node:assert/strict";
import test from "node:test";
import { boundedNavIcon, isNavIconName, NAV_ICON_NAMES, NAV_ICON_OPTIONS, normalizeNavIcon, resolveNavIcon } from "../lib/nav-icons";

test("内置图标库覆盖选择项，并能识别旧的字符图标", () => {
  assert.equal(NAV_ICON_OPTIONS.length, NAV_ICON_NAMES.length);
  assert.equal(new Set(NAV_ICON_OPTIONS.map(item => item.id)).size, NAV_ICON_NAMES.length);
  assert.equal(isNavIconName("folder"), true);
  assert.equal(isNavIconName("▤"), false);
  assert.equal(normalizeNavIcon("▤"), "ticket");
  assert.equal(normalizeNavIcon("◫"), "server");
  assert.equal(normalizeNavIcon("unknown"), null);
  assert.equal(boundedNavIcon("mail"), "mail");
  assert.throws(() => boundedNavIcon("not-an-icon"), /内置图标/);
  assert.equal(resolveNavIcon("▤", "/tickets/form/tpl_ab12cd34ef56"), "ticket");
  assert.equal(resolveNavIcon("calendar", "/tickets/form/tpl_ab12cd34ef56"), "calendar");
  assert.equal(resolveNavIcon("", "/tickets/cluster/account-application"), "account");
  assert.equal(resolveNavIcon("▦", "", "polarion"), "document");
});
