import { Button } from "@usememos/ui";
import { ArchiveIcon, BookOpenTextIcon, ChevronRightIcon, FolderIcon, ScrollTextIcon, XIcon } from "lucide-react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useInstance } from "@/contexts/InstanceContext";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useSpaceContext } from "@/contexts/SpaceContext";
import { useView } from "@/contexts/ViewContext";
import { useFilteredMemoStats } from "@/hooks/useFilteredMemoStats";
import { useCommentScopeFilter } from "@/hooks/useMemoFilters";
import { buildCategoryDirectoryTree, type CategoryDirectoryNode } from "@/lib/blog-directory";
import { combineCELFilters } from "@/lib/cel-filter";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";
import { useTranslate } from "@/utils/i18n";

function findCategoryNode(nodes: CategoryDirectoryNode[], path: string): CategoryDirectoryNode | undefined {
  for (const node of nodes) {
    if (node.path === path) return node;
    const nested = findCategoryNode(node.children, path);
    if (nested) return nested;
  }
  return undefined;
}

export const BlogCategoryBar = () => {
  const t = useTranslate();
  const { isInitialized: authInitialized } = useAuth();
  const { isInitialized: instanceInitialized } = useInstance();
  const { memoFilter } = useSpaceContext();
  const { feedStyle, setFeedStyle } = useView();
  const { getFiltersByFactor, addFilter, removeFiltersByFactor } = useMemoFilterContext();
  const commentScopeFilter = useCommentScopeFilter();
  const statsFilter = combineCELFilters(memoFilter, commentScopeFilter);

  const { tags } = useFilteredMemoStats({
    context: "collection",
    filter: statsFilter,
    enabled: authInitialized && instanceInitialized,
  });

  const tree = useMemo(() => buildCategoryDirectoryTree(tags), [tags]);
  const activeCategory = getFiltersByFactor("categoryPrefix")[0]?.value ?? getFiltersByFactor("tagSearch")[0]?.value;
  const activeArchive = getFiltersByFactor("archivePeriod")[0]?.value;

  const activeTopSegment = activeCategory ? activeCategory.split("/")[0] : undefined;
  const activeNode = useMemo(() => (activeCategory ? findCategoryNode(tree, activeCategory) : undefined), [activeCategory, tree]);
  const breadcrumbSegments = useMemo(() => (activeCategory ? activeCategory.split("/").filter(Boolean) : []), [activeCategory]);

  const selectCategory = (path?: string) => {
    removeFiltersByFactor("categoryPrefix");
    removeFiltersByFactor("tagSearch");
    if (path) {
      addFilter({ factor: "categoryPrefix", value: path });
    }
  };

  return (
    <div className="mb-4 flex w-full flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-mu-line/80 pb-2.5">
        <nav aria-label={t("blog.categories")} className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
          <button
            type="button"
            onClick={() => {
              selectCategory(undefined);
              removeFiltersByFactor("archivePeriod");
            }}
            className={cn(
              "mu-focus mu-label-sm shrink-0 rounded-full border px-3 py-1 transition-colors",
              !activeCategory && !activeArchive
                ? "border-mu-primary bg-mu-primary text-mu-on-primary"
                : "border-mu-line bg-mu-surface text-mu-text-secondary hover:bg-mu-hover hover:text-mu-text",
            )}
          >
            {t("blog.all-posts")}
          </button>

          {tree.map((node) => {
            const active = activeTopSegment === node.segment;
            return (
              <button
                key={node.path}
                type="button"
                onClick={() => selectCategory(activeCategory === node.path ? undefined : node.path)}
                className={cn(
                  "mu-focus mu-label-sm inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 transition-colors",
                  active
                    ? "border-mu-primary bg-mu-primary text-mu-on-primary"
                    : "border-mu-line bg-mu-surface text-mu-text-secondary hover:bg-mu-hover hover:text-mu-text",
                )}
              >
                <FolderIcon className="mu-icon-xs" aria-hidden="true" />
                <span>{node.segment}</span>
                <span className={cn("mu-caption tabular-nums", active ? "opacity-85" : "text-mu-text-secondary/75")}>
                  {node.totalCount}
                </span>
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          <Link
            to={ROUTES.ARCHIVES}
            className="mu-focus mu-caption inline-flex items-center gap-1 rounded-mu-md border border-mu-line bg-mu-surface px-2.5 py-1 text-mu-text-secondary transition-colors hover:bg-mu-hover hover:text-mu-text"
          >
            <ArchiveIcon className="mu-icon-xs" aria-hidden="true" />
            <span>{t("blog.archives-short")}</span>
          </Link>
          <Button
            variant="ghost"
            size="sm"
            icon={feedStyle === "blog" ? <ScrollTextIcon /> : <BookOpenTextIcon />}
            aria-label={feedStyle === "blog" ? t("blog.feed-style-stream") : t("blog.feed-style-blog")}
            title={feedStyle === "blog" ? t("blog.feed-style-stream") : t("blog.feed-style-blog")}
            onClick={() => setFeedStyle(feedStyle === "blog" ? "stream" : "blog")}
          />
        </div>
      </div>

      {/* Active directory breadcrumb + child subdirectory quick tabs */}
      {activeCategory && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-mu-md border border-mu-line/70 bg-mu-surface/70 px-3 py-2">
          <div className="flex flex-wrap items-center gap-1 mu-caption text-mu-text-secondary">
            <button
              type="button"
              onClick={() => selectCategory(undefined)}
              className="mu-focus rounded-mu-sm border border-transparent px-1 hover:text-mu-text"
            >
              {t("blog.all-posts")}
            </button>
            {breadcrumbSegments.map((seg, idx) => {
              const path = breadcrumbSegments.slice(0, idx + 1).join("/");
              const isLast = idx === breadcrumbSegments.length - 1;
              return (
                <span key={path} className="inline-flex items-center gap-1">
                  <ChevronRightIcon className="mu-icon-xs text-mu-text-secondary/50" aria-hidden="true" />
                  <button
                    type="button"
                    onClick={() => selectCategory(path)}
                    className={cn(
                      "mu-focus rounded-mu-sm border border-transparent px-1",
                      isLast ? "font-medium text-mu-text" : "hover:text-mu-text",
                    )}
                  >
                    {seg}
                  </button>
                </span>
              );
            })}
          </div>

          {activeNode && activeNode.children.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              {activeNode.children.map((child) => (
                <button
                  key={child.path}
                  type="button"
                  onClick={() => selectCategory(child.path)}
                  className="mu-focus mu-caption inline-flex items-center gap-1 rounded-full border border-mu-line bg-mu-canvas px-2.5 py-0.5 text-mu-text-secondary transition-colors hover:border-mu-primary/50 hover:text-mu-text"
                >
                  <span>{child.segment}</span>
                  <span className="tabular-nums opacity-70">{child.totalCount}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {activeArchive && (
        <div className="flex items-center justify-between gap-2 rounded-mu-md border border-mu-line/70 bg-mu-surface/70 px-3 py-2">
          <div className="flex items-center gap-2 mu-caption text-mu-text">
            <ArchiveIcon className="mu-icon-xs text-mu-accent" aria-hidden="true" />
            <span>{t("blog.archive-filter-banner", { period: activeArchive })}</span>
          </div>
          <Button
            variant="ghost"
            size="xs"
            icon={<XIcon />}
            aria-label={t("common.clear")}
            onClick={() => removeFiltersByFactor("archivePeriod")}
          />
        </div>
      )}
    </div>
  );
};

export default BlogCategoryBar;
