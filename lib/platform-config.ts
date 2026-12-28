import { readFile } from "node:fs/promises";
import path from "node:path";
import { ensureSchema, pool } from "@/lib/db";
import {
  detectPlatformIcon,
  normalizePlatformName,
  normalizePlatformSubtitle,
  platformEnvDefaults,
  type PlatformConfig,
} from "@/lib/platform-branding";

export type { PlatformConfig };
export {
  PLATFORM_ICON_ACCEPT,
  PLATFORM_ICON_MAX_BYTES,
  PLATFORM_NAME_MAX,
  PLATFORM_SUBTITLE_MAX,
  detectPlatformIcon,
  normalizePlatformName,
  normalizePlatformSubtitle,
} from "@/lib/platform-branding";

export type PlatformIcon = { bytes: Buffer; contentType: string };

function iconUrl(updatedAt: string | null) {
  return updatedAt ? `/api/platform-icon?v=${encodeURIComponent(updatedAt)}` : "/platform-icon.png";
}

function fallbackConfig(): PlatformConfig {
  const defaults = platformEnvDefaults();
  return { ...defaults, iconUrl: "/platform-icon.png", hasCustomIcon: false, updatedAt: null };
}

export async function platformConfig(): Promise<PlatformConfig> {
  try {
    await ensureSchema();
    const { rows: [row] } = await pool().query<{ name: string; subtitle: string; has_icon: boolean; updated_at: Date }>(
      "SELECT name, subtitle, icon_bytes IS NOT NULL AS has_icon, updated_at FROM platform_branding WHERE id=1",
    );
    if (!row) return fallbackConfig();
    const updatedAt = row.updated_at.toISOString();
    return { name: row.name, subtitle: row.subtitle, iconUrl: iconUrl(updatedAt), hasCustomIcon: row.has_icon, updatedAt };
  } catch {
    return fallbackConfig();
  }
}

export async function platformBrandingAdmin() {
  return platformConfig();
}

export async function platformIcon(): Promise<PlatformIcon> {
  try {
    await ensureSchema();
    const { rows: [row] } = await pool().query<{ icon_bytes: Buffer | null; icon_content_type: string | null }>(
      "SELECT icon_bytes, icon_content_type FROM platform_branding WHERE id=1",
    );
    if (row?.icon_bytes && row.icon_content_type) return { bytes: row.icon_bytes, contentType: row.icon_content_type };
  } catch { /* 数据库不可用时退回内置图标 */ }
  return { bytes: await readFile(path.join(process.cwd(), "public", "platform-icon.png")), contentType: "image/png" };
}

export async function savePlatformBranding(input: { name: unknown; subtitle: unknown; icon?: Buffer | null; restoreIcon?: boolean }) {
  const name = normalizePlatformName(input.name);
  const subtitle = normalizePlatformSubtitle(input.subtitle);
  await ensureSchema();
  if (input.restoreIcon) {
    await pool().query(
      "UPDATE platform_branding SET name=$1, subtitle=$2, icon_bytes=NULL, icon_content_type=NULL, updated_at=now() WHERE id=1",
      [name, subtitle],
    );
  } else if (input.icon) {
    const contentType = detectPlatformIcon(input.icon);
    await pool().query(
      "UPDATE platform_branding SET name=$1, subtitle=$2, icon_bytes=$3, icon_content_type=$4, updated_at=now() WHERE id=1",
      [name, subtitle, input.icon, contentType],
    );
  } else {
    await pool().query("UPDATE platform_branding SET name=$1, subtitle=$2, updated_at=now() WHERE id=1", [name, subtitle]);
  }
  return platformConfig();
}
