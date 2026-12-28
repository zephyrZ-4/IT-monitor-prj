import assert from "node:assert/strict";
import test from "node:test";
import { detectPlatformIcon, normalizePlatformName, normalizePlatformSubtitle } from "../lib/platform-branding";

test("平台名称去掉首尾空格，并限制长度", () => {
  assert.equal(normalizePlatformName("  IT工作平台  "), "IT工作平台");
  assert.throws(() => normalizePlatformName("   "), /平台名称/);
  assert.throws(() => normalizePlatformName("一".repeat(41)), /平台名称/);
});

test("副标题允许留空，超长拒绝", () => {
  assert.equal(normalizePlatformSubtitle("  IT SERVICE  "), "IT SERVICE");
  assert.equal(normalizePlatformSubtitle(""), "");
  assert.throws(() => normalizePlatformSubtitle("A".repeat(41)), /副标题/);
});

test("平台图标按文件内容识别，并拒绝伪装文件", () => {
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 0]);
  assert.equal(detectPlatformIcon(png), "image/png");
  assert.throws(() => detectPlatformIcon(Buffer.from("not-an-image")), /图标格式/);
  assert.throws(() => detectPlatformIcon(Buffer.alloc(0)), /图标大小/);
});
