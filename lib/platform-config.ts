export function platformConfig() {
  return {
    name: process.env.PLATFORM_NAME?.trim() || "IT监控平台",
    subtitle: process.env.PLATFORM_SUBTITLE === undefined
      ? "IT MONITORING"
      : process.env.PLATFORM_SUBTITLE.trim(),
  };
}
