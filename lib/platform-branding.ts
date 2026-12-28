export const PLATFORM_NAME_MAX = 40;
export const PLATFORM_SUBTITLE_MAX = 40;
export const PLATFORM_ICON_MAX_BYTES = 512 * 1024;
export const PLATFORM_ICON_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export type PlatformConfig = {
  name: string;
  subtitle: string;
  iconUrl: string;
  hasCustomIcon: boolean;
  updatedAt: string | null;
};

export function platformEnvDefaults() {
  return {
    name: process.env.PLATFORM_NAME?.trim() || "IT监控平台",
    subtitle: process.env.PLATFORM_SUBTITLE === undefined ? "IT MONITORING" : process.env.PLATFORM_SUBTITLE.trim(),
  };
}

export function normalizePlatformName(value: unknown) {
  if (typeof value !== "string") throw new Error("请填写平台名称");
  const name = value.trim();
  if (!name || name.length > PLATFORM_NAME_MAX) throw new Error(`平台名称须为 1–${PLATFORM_NAME_MAX} 个字符`);
  return name;
}

export function normalizePlatformSubtitle(value: unknown) {
  if (value == null) return "";
  if (typeof value !== "string") throw new Error("副标题格式无效");
  const subtitle = value.trim();
  if (subtitle.length > PLATFORM_SUBTITLE_MAX) throw new Error(`副标题最多 ${PLATFORM_SUBTITLE_MAX} 个字符`);
  return subtitle;
}

export function detectPlatformIcon(bytes: Buffer) {
  if (!bytes.length || bytes.length > PLATFORM_ICON_MAX_BYTES) throw new Error("图标大小须在 1 字节至 512 KB 之间");
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (["GIF87a", "GIF89a"].includes(bytes.toString("ascii", 0, 6))) return "image/gif";
  throw new Error("图标格式须为 PNG、JPEG、WebP 或 GIF");
}
