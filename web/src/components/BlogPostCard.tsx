import { timestampDate } from "@bufbuild/protobuf/wkt";
import dayjs from "dayjs";
import { ArrowRightIcon, BookmarkIcon, CalendarIcon, ClockIcon, EyeIcon, FolderIcon, MessageCircleIcon } from "lucide-react";
import { useMemo } from "react";
import { Link, useLocation } from "react-router-dom";
import { createMemoNavigationState } from "@/components/MemoView/navigation";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { getMemoViewCount, useBlogAnalytics } from "@/hooks/useBlogAnalytics";
import { extractBlogPostSummary } from "@/lib/blog-directory";
import { cn } from "@/lib/utils";
import type { Memo } from "@/types/proto/api/memo_service_pb";
import { useTranslate } from "@/utils/i18n";

interface BlogPostCardProps {
  memo: Memo;
  showPinned?: boolean;
  className?: string;
}

export const BlogPostCard = ({ memo, showPinned = false, className }: BlogPostCardProps) => {
  const t = useTranslate();
  const location = useLocation();
  const { addFilter, removeFiltersByFactor } = useMemoFilterContext();
  const { data: analytics } = useBlogAnalytics();
  const viewCount = getMemoViewCount(analytics ?? undefined, memo.name);

  const summary = useMemo(() => extractBlogPostSummary(memo), [memo]);
  const displayDate = useMemo(() => {
    return memo.createTime ? dayjs(timestampDate(memo.createTime)).format("YYYY-MM-DD") : "";
  }, [memo.createTime]);

  const detailState = createMemoNavigationState(`${location.pathname}${location.search}`);

  const handleSelectCategory = (path: string) => {
    removeFiltersByFactor("categoryPrefix");
    removeFiltersByFactor("tagSearch");
    addFilter({ factor: "categoryPrefix", value: path });
  };

  return (
    <article
      className={cn(
        "group relative flex w-full flex-col gap-2.5 rounded-mu-lg border border-mu-line bg-mu-surface px-5 py-4 transition-colors hover:border-mu-control-edge/60",
        className,
      )}
    >
      {/* Top meta row: pinned badge, primary directory breadcrumb, date & reading time */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mu-caption text-mu-text-secondary">
        {showPinned && memo.pinned && (
          <span className="inline-flex items-center gap-1 rounded-full bg-mu-accent/12 px-2 py-0.5 font-medium text-mu-accent">
            <BookmarkIcon className="mu-icon-xs" aria-hidden="true" />
            <span>{t("memo.pinned")}</span>
          </span>
        )}

        {summary.primaryCategory && (
          <button
            type="button"
            onClick={() => handleSelectCategory(summary.primaryCategory!)}
            className="mu-focus inline-flex items-center gap-1 rounded-mu-sm border border-transparent px-1 py-0.5 text-mu-accent transition-colors hover:bg-mu-hover"
          >
            <FolderIcon className="mu-icon-xs" aria-hidden="true" />
            <span>{summary.primaryCategory.split("/").join(" / ")}</span>
          </button>
        )}

        {displayDate && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <CalendarIcon className="mu-icon-xs" aria-hidden="true" />
            <time>{displayDate}</time>
          </span>
        )}

        <span className="inline-flex items-center gap-1 tabular-nums">
          <ClockIcon className="mu-icon-xs" aria-hidden="true" />
          <span>{t("blog.reading-time", { minutes: summary.readingMinutes })}</span>
        </span>

        {analytics && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <EyeIcon className="mu-icon-xs" aria-hidden="true" />
            <span>{t("blog.views-count", { views: viewCount })}</span>
          </span>
        )}
      </div>

      {/* Main row: Title + excerpt on left, optional cover thumbnail on right */}
      <div className="flex items-start justify-between gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <Link
            to={`/${memo.name}`}
            state={detailState}
            viewTransition
            className="mu-focus rounded-mu-sm border border-transparent text-mu-text transition-colors group-hover:text-mu-accent"
          >
            <h2 className="mu-heading line-clamp-2 font-semibold">{summary.title}</h2>
          </Link>
          {summary.excerpt && <p className="mu-body line-clamp-3 text-mu-text-secondary">{summary.excerpt}</p>}
        </div>

        {summary.coverImageUrl && (
          <Link
            to={`/${memo.name}`}
            state={detailState}
            viewTransition
            className="mu-focus hidden shrink-0 overflow-hidden rounded-mu-md border border-mu-line sm:block"
          >
            <img
              src={summary.coverImageUrl}
              alt={summary.title}
              loading="lazy"
              className="h-22 w-32 object-cover transition-transform duration-300 group-hover:scale-105"
            />
          </Link>
        )}
      </div>

      {/* Footer: secondary categories, comments count, Read more link */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <div className="flex flex-wrap items-center gap-1.5">
          {summary.categories.slice(1, 4).map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleSelectCategory(cat)}
              className="mu-focus mu-caption rounded-full border border-mu-line bg-mu-canvas px-2 py-0.5 text-mu-text-secondary transition-colors hover:bg-mu-hover hover:text-mu-text"
            >
              {cat.split("/").join(" / ")}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3 mu-caption text-mu-text-secondary">
          {memo.commentCount > 0 && (
            <span className="inline-flex items-center gap-1 tabular-nums">
              <MessageCircleIcon className="mu-icon-xs" aria-hidden="true" />
              <span>{memo.commentCount}</span>
            </span>
          )}
          <Link
            to={`/${memo.name}`}
            state={detailState}
            viewTransition
            className="mu-focus inline-flex items-center gap-1 rounded-mu-sm border border-transparent font-medium text-mu-accent transition-transform group-hover:translate-x-0.5"
          >
            <span>{t("blog.read-more")}</span>
            <ArrowRightIcon className="mu-icon-xs" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </article>
  );
};

export default BlogPostCard;
