import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Button, Skeleton } from "@usememos/ui";
import dayjs from "dayjs";
import { ArchiveIcon, ChevronRightIcon, FolderIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useInfiniteMemos } from "@/hooks/useMemoQueries";
import { extractBlogPostSummary } from "@/lib/blog-directory";
import { TOP_LEVEL_MEMO_FILTER } from "@/lib/cel-filter";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";
import { State } from "@/types/proto/api/common_pb";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";

interface YearArchiveGroup {
  year: string;
  items: Array<{ memo: Memo; date: Date; title: string; primaryCategory?: string }>;
}

const Archives = () => {
  const t = useTranslate();
  const { data, isLoading, hasNextPage, isFetchingNextPage, fetchNextPage } = useInfiniteMemos({
    state: State.NORMAL,
    pageSize: 60,
    orderBy: "create_time desc",
    filter: TOP_LEVEL_MEMO_FILTER,
  });

  const memos = useMemo(() => data?.pages.flatMap((page) => page.memos) ?? [], [data]);
  const [collapsedYears, setCollapsedYears] = useState<Record<string, boolean>>({});

  const yearGroups = useMemo<YearArchiveGroup[]>(() => {
    const map = new Map<string, YearArchiveGroup["items"]>();
    for (const memo of memos) {
      const date = memo.createTime ? timestampDate(memo.createTime) : new Date();
      const year = String(date.getFullYear());
      const summary = extractBlogPostSummary(memo);
      const list = map.get(year) ?? [];
      list.push({ memo, date, title: summary.title, primaryCategory: summary.primaryCategory });
      map.set(year, list);
    }
    return [...map.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([year, items]) => ({ year, items }));
  }, [memos]);

  const toggleYear = (year: string) => {
    setCollapsedYears((prev) => ({ ...prev, [year]: !prev[year] }));
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 pb-12">
      <header className="flex items-center justify-between border-b border-mu-line pb-4">
        <div className="flex items-center gap-2.5">
          <ArchiveIcon className="mu-icon text-mu-accent" />
          <div>
            <h1 className="mu-heading text-mu-text">{t("blog.archives-page-title")}</h1>
            <p className="mu-caption text-mu-text-secondary">{t("blog.archives-total-count", { count: memos.length })}</p>
          </div>
        </div>
      </header>

      {isLoading ? (
        <div className="flex flex-col gap-3">
          <Skeleton width="25%" height={20} />
          <Skeleton width="90%" height={16} />
          <Skeleton width="80%" height={16} />
        </div>
      ) : yearGroups.length === 0 ? (
        <p className="mu-body py-12 text-center text-mu-text-secondary">{t("memo.no-memos-yet")}</p>
      ) : (
        <div className="flex flex-col gap-6">
          {yearGroups.map((group) => {
            const collapsed = Boolean(collapsedYears[group.year]);
            return (
              <section key={group.year} className="flex flex-col gap-2">
                <button
                  type="button"
                  aria-expanded={!collapsed}
                  onClick={() => toggleYear(group.year)}
                  className="mu-focus flex items-center gap-2 self-start rounded-mu-md border border-transparent px-1.5 py-1 text-mu-text hover:bg-mu-hover"
                >
                  <ChevronRightIcon className={cn("mu-icon-sm text-mu-text-secondary transition-transform", !collapsed && "rotate-90")} />
                  <span className="mu-label font-semibold tabular-nums">{group.year}</span>
                  <span className="mu-caption rounded-full bg-mu-well px-2 py-0.5 tabular-nums text-mu-text-secondary">
                    {group.items.length}
                  </span>
                </button>

                {!collapsed && (
                  <ol className="ms-3 flex flex-col border-s border-mu-line ps-4">
                    {group.items.map((item) => (
                      <li key={item.memo.name} className="relative py-2">
                        <span
                          aria-hidden="true"
                          className="absolute -start-[21px] top-4 size-2 rounded-full border border-mu-canvas bg-mu-accent/70"
                        />
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <div className="flex min-w-0 flex-1 items-baseline gap-3">
                            <time className="mu-caption shrink-0 font-mono tabular-nums text-mu-text-secondary">
                              {dayjs(item.date).format("MM-DD")}
                            </time>
                            <Link
                              to={`/${item.memo.name}`}
                              className="mu-focus mu-body min-w-0 truncate rounded-mu-sm border border-transparent text-mu-text transition-colors hover:text-mu-accent"
                            >
                              {item.title}
                            </Link>
                          </div>
                          {item.primaryCategory && (
                            <Link
                              to={`${ROUTES.EXPLORE}?filter=${encodeURIComponent(`categoryPrefix:${item.primaryCategory}`)}`}
                              className="mu-focus mu-caption inline-flex shrink-0 items-center gap-1 rounded-full border border-mu-line bg-mu-surface px-2 py-0.5 text-mu-text-secondary transition-colors hover:bg-mu-hover hover:text-mu-text"
                            >
                              <FolderIcon className="mu-icon-xs" />
                              <span>{item.primaryCategory.split("/").join(" / ")}</span>
                            </Link>
                          )}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            );
          })}
        </div>
      )}

      {hasNextPage && (
        <div className="flex justify-center pt-2">
          <Button variant="neutral" disabled={isFetchingNextPage} onClick={() => void fetchNextPage()}>
            {t("blog.load-more")}
          </Button>
        </div>
      )}
    </div>
  );
};

export default Archives;
