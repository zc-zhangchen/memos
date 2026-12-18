import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { useContext, useEffect, useRef } from "react";

export interface BlogAnalyticsSummary {
  totalPv: number;
  totalUv: number;
  todayPv: number;
  todayUv: number;
  memoViews: Record<string, number>;
}

const ANALYTICS_QUERY_KEY = ["blog-analytics", "summary"] as const;
const MEMO_PATH_RE = /^\/memos\/([A-Za-z0-9_-]{1,64})(?:\/|$)/;
const IGNORED_VISIT_PREFIXES = ["/auth", "/setting", "/inbox"];

export const extractMemoUidFromPath = (pathname: string): string | undefined => {
  const match = pathname.match(MEMO_PATH_RE);
  return match?.[1];
};

export const extractMemoUidFromName = (memoName: string): string => {
  if (memoName.startsWith("memos/")) {
    return memoName.slice("memos/".length);
  }
  return memoName;
};

export const getMemoViewCount = (summary: BlogAnalyticsSummary | undefined, memoName: string): number => {
  if (!summary?.memoViews) return 0;
  const uid = extractMemoUidFromName(memoName);
  return summary.memoViews[uid] ?? 0;
};

const isValidSummary = (data: unknown): data is BlogAnalyticsSummary => {
  if (!data || typeof data !== "object") return false;
  const obj = data as Record<string, unknown>;
  return (
    typeof obj.totalPv === "number" &&
    typeof obj.totalUv === "number" &&
    typeof obj.todayPv === "number" &&
    typeof obj.todayUv === "number" &&
    typeof obj.memoViews === "object" &&
    obj.memoViews !== null
  );
};

async function fetchBlogAnalytics(): Promise<BlogAnalyticsSummary | null> {
  try {
    const resp = await fetch("/analytics/summary", {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
    if (!resp.ok) return null;
    const data: unknown = await resp.json();
    return isValidSummary(data) ? data : null;
  } catch {
    return null;
  }
}

export function useBlogAnalytics() {
  return useQuery({
    queryKey: ANALYTICS_QUERY_KEY,
    queryFn: fetchBlogAnalytics,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: false,
  });
}

export function useRecordBlogVisit(pathname: string, enabled = true) {
  const queryClient = useContext(QueryClientContext);
  const lastRecordedRef = useRef<string>("");

  useEffect(() => {
    if (!enabled || !queryClient) return;
    const cleanPath = pathname.trim() || "/";
    if (IGNORED_VISIT_PREFIXES.some((prefix) => cleanPath === prefix || cleanPath.startsWith(`${prefix}/`))) {
      return;
    }
    if (lastRecordedRef.current === cleanPath) {
      return;
    }
    lastRecordedRef.current = cleanPath;

    const memoUid = extractMemoUidFromPath(cleanPath) ?? "";
    let cancelled = false;

    void (async () => {
      try {
        const resp = await fetch("/analytics/visit", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ path: cleanPath, memoUid }),
          cache: "no-store",
        });
        if (!resp.ok || cancelled) return;
        const data: unknown = await resp.json();
        if (isValidSummary(data) && !cancelled) {
          queryClient.setQueryData(ANALYTICS_QUERY_KEY, data);
        }
      } catch {
        // Ignore offline or test-environment network errors cleanly.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pathname, enabled, queryClient]);
}
