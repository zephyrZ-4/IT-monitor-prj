import { queryValue, type AnalysisQuery } from "@/lib/activity";

export function clusterKeywordRedirect(query: AnalysisQuery) {
  const keyword = queryValue(query, "q").slice(0, 200);
  return keyword ? "/cluster?q=" + encodeURIComponent(keyword) : "";
}
