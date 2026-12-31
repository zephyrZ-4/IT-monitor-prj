export type CollectionStatus = {
  lastSuccess: string | null; lastAttempt: string | null; accepted: number; failed: number;
};
export type SvnServer = {
  id: number; label: string; baseUrl: string; enabled: boolean; configured: boolean;
  status: CollectionStatus; legacy: boolean;
};
export const intervalHours = 12;
export const overdueHours = 24;
export function overdue(last: string | null, now = Date.now()) {
  return !!last && now - Date.parse(last) > overdueHours * 3600000;
}
