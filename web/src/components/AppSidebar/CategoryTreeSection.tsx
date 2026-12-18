import { Button, Tooltip } from "@usememos/ui";
import { ChevronRightIcon, ChevronsDownUpIcon, ChevronsUpDownIcon, FolderIcon, FolderOpenIcon, LayersIcon } from "lucide-react";
import { useEffect, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import { useLocalStorage, useOverflowTitle } from "@/hooks";
import useCurrentUser from "@/hooks/useCurrentUser";
import { buildCategoryDirectoryTree, type CategoryDirectoryNode, collectBranchPaths, parentCategoryPaths } from "@/lib/blog-directory";
import { cn } from "@/lib/utils";
import { collectionNavigationPath, ROUTES } from "@/router/routes";
import { useTranslate } from "@/utils/i18n";
import {
  SIDEBAR_ROW_BOX_CLASSES,
  SIDEBAR_ROW_LABEL_CLASSES,
  SIDEBAR_ROW_SLOT_BUTTON_CLASSES,
  SIDEBAR_ROW_SLOT_CLASSES,
  sidebarRowStateAttributes,
  sidebarRowStateClasses,
} from "./SidebarRow";
import SidebarSection from "./SidebarSection";

interface Props {
  tagCount: Record<string, number>;
  totalPostCount: number;
  scope: string;
  /** Optional category path to highlight & auto-expand when reading a post detail page. */
  highlightPath?: string;
  onSelect?: () => void;
}

interface DirectoryNodeRowProps {
  node: CategoryDirectoryNode;
  depth: number;
  activePath?: string;
  collapsed: ReadonlySet<string>;
  onSelectCategory: (path: string) => void;
  onToggleExpand: (path: string) => void;
}

const DirectoryNodeRow = ({ node, depth, activePath, collapsed, onSelectCategory, onToggleExpand }: DirectoryNodeRowProps) => {
  const t = useTranslate();
  const hasChildren = node.children.length > 0;
  const isOpen = hasChildren && !collapsed.has(node.path);
  const isActive = activePath === node.path;
  const isAncestor = Boolean(activePath && activePath.startsWith(`${node.path}/`));
  const state = isActive ? "checked" : "idle";
  const { ref, title } = useOverflowTitle<HTMLSpanElement>(node.path);

  return (
    <div className="w-full min-w-0">
      <div
        role="treeitem"
        aria-level={depth + 1}
        aria-selected={isActive || undefined}
        aria-expanded={hasChildren ? isOpen : undefined}
        {...sidebarRowStateAttributes(state)}
        className={cn(
          SIDEBAR_ROW_BOX_CLASSES,
          "relative rounded-mu-md px-1.5",
          isActive
            ? "bg-mu-accent/12 text-mu-accent font-medium"
            : cn(sidebarRowStateClasses(state), isAncestor && "text-mu-text font-medium"),
        )}
      >
        {hasChildren ? (
          <button
            type="button"
            aria-label={`${isOpen ? t("common.collapse") : t("common.expand")} ${node.segment}`}
            aria-expanded={isOpen}
            className={SIDEBAR_ROW_SLOT_BUTTON_CLASSES}
            onClick={() => onToggleExpand(node.path)}
          >
            <ChevronRightIcon
              aria-hidden="true"
              className={cn("mu-icon-xs text-mu-text-secondary/75 transition-transform duration-150", isOpen && "rotate-90")}
            />
          </button>
        ) : (
          <span className={SIDEBAR_ROW_SLOT_CLASSES} aria-hidden="true">
            <FolderIcon className={cn("mu-icon-xs", isActive ? "text-mu-accent" : "text-mu-text-secondary/65")} />
          </span>
        )}

        <button
          type="button"
          title={title}
          aria-pressed={isActive || undefined}
          className={SIDEBAR_ROW_LABEL_CLASSES}
          onClick={() => onSelectCategory(node.path)}
        >
          {hasChildren && (
            <span className={cn("shrink-0", isActive || isAncestor ? "text-mu-accent" : "text-mu-text-secondary/80")} aria-hidden="true">
              {isOpen ? <FolderOpenIcon className="mu-icon-xs" /> : <FolderIcon className="mu-icon-xs" />}
            </span>
          )}
          <span ref={ref} className={cn("min-w-0 flex-1 truncate text-start", depth === 0 && !isActive && "font-medium text-mu-text/90")}>
            {node.segment}
          </span>
          <span
            className={cn(
              "ms-1 shrink-0 rounded-full px-1.5 py-px mu-caption tabular-nums",
              isActive ? "bg-mu-accent/18 text-mu-accent" : "bg-mu-well/80 text-mu-text-secondary",
            )}
          >
            {node.totalCount}
          </span>
        </button>
      </div>

      {isOpen && (
        <div className="ms-3.5 mt-0.5 flex min-w-0 flex-col gap-0.5 border-s border-mu-line/80 ps-2" role="group">
          {node.children.map((child) => (
            <DirectoryNodeRow
              key={child.path}
              node={child}
              depth={depth + 1}
              activePath={activePath}
              collapsed={collapsed}
              onSelectCategory={onSelectCategory}
              onToggleExpand={onToggleExpand}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const CategoryTreeSection = ({ tagCount, totalPostCount, scope, highlightPath, onSelect }: Props) => {
  const t = useTranslate();
  const location = useLocation();
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const { getFiltersByFactor, addFilter, removeFilter, removeFiltersByFactor } = useMemoFilterContext();

  const tree = useMemo(() => buildCategoryDirectoryTree(tagCount), [tagCount]);
  const allBranches = useMemo(() => collectBranchPaths(tree), [tree]);

  const activeCategory = getFiltersByFactor("categoryPrefix")[0]?.value ?? getFiltersByFactor("tagSearch")[0]?.value;
  const effectiveHighlight = activeCategory ?? highlightPath;

  // Store explicitly collapsed folders so every branch opens cleanly by default even as async tags arrive.
  const [collapsedList, setCollapsedList] = useLocalStorage<string[]>(`blog-dir-collapsed:${scope}`, []);
  const collapsed = useMemo(() => new Set(collapsedList), [collapsedList]);

  // Auto-open ancestor folders when selecting or reading an article inside a nested directory.
  useEffect(() => {
    if (!effectiveHighlight) return;
    const needed = new Set(parentCategoryPaths(effectiveHighlight));
    if (needed.size === 0) return;
    setCollapsedList((prev) => {
      const next = prev.filter((item) => !needed.has(item));
      return next.length !== prev.length ? next : prev;
    });
  }, [effectiveHighlight, setCollapsedList]);

  const isOnHomeFeed = location.pathname === ROUTES.HOME || location.pathname === ROUTES.EXPLORE;
  const homePath = collectionNavigationPath(currentUser ? ROUTES.HOME : ROUTES.EXPLORE, location, currentUser?.username);

  const handleSelectAll = () => {
    removeFiltersByFactor("categoryPrefix");
    removeFiltersByFactor("tagSearch");
    removeFiltersByFactor("archivePeriod");
    if (!isOnHomeFeed) {
      navigate(homePath);
    }
    onSelect?.();
  };

  const handleSelectCategory = (path: string) => {
    const alreadyActive = activeCategory === path && isOnHomeFeed;
    if (alreadyActive) {
      removeFilter((f) => (f.factor === "categoryPrefix" || f.factor === "tagSearch") && f.value === path);
    } else if (!isOnHomeFeed) {
      const params = new URLSearchParams({ filter: `categoryPrefix:${encodeURIComponent(path)}` });
      navigate(`${homePath}?${params.toString()}`);
    } else {
      removeFiltersByFactor("categoryPrefix");
      removeFiltersByFactor("tagSearch");
      addFilter({ factor: "categoryPrefix", value: path });
    }
    onSelect?.();
  };

  const handleToggleExpand = (path: string) => {
    setCollapsedList((prev) => (prev.includes(path) ? prev.filter((item) => item !== path) : [...prev, path]));
  };

  const allExpanded = allBranches.length > 0 && allBranches.every((p) => !collapsed.has(p));
  const toggleExpandAll = () => {
    setCollapsedList(allExpanded ? allBranches : []);
  };

  const allPostsActive = isOnHomeFeed && !activeCategory && getFiltersByFactor("archivePeriod").length === 0;

  return (
    <SidebarSection
      label={t("blog.categories")}
      collapsible
      defaultOpen
      storageKey="sidebar-section:directories"
      action={
        allBranches.length > 0 ? (
          <Tooltip.Root>
            <Tooltip.Trigger
              render={
                <Button
                  variant="ghost"
                  size="xs"
                  icon={allExpanded ? <ChevronsDownUpIcon /> : <ChevronsUpDownIcon />}
                  aria-label={allExpanded ? t("blog.collapse-all") : t("blog.expand-all")}
                  onClick={toggleExpandAll}
                />
              }
            />
            <Tooltip.Popup side="top">{allExpanded ? t("blog.collapse-all") : t("blog.expand-all")}</Tooltip.Popup>
          </Tooltip.Root>
        ) : undefined
      }
    >
      <button
        type="button"
        {...sidebarRowStateAttributes(allPostsActive ? "current" : "idle")}
        className={cn(
          SIDEBAR_ROW_BOX_CLASSES,
          "w-full rounded-mu-md px-1.5",
          allPostsActive ? "bg-mu-accent/12 text-mu-accent font-medium" : sidebarRowStateClasses("idle"),
        )}
        onClick={handleSelectAll}
      >
        <span className={SIDEBAR_ROW_SLOT_CLASSES} aria-hidden="true">
          <LayersIcon className="mu-icon-xs" />
        </span>
        <span className="min-w-0 flex-1 truncate text-start">{t("blog.all-posts")}</span>
        {totalPostCount > 0 && (
          <span
            className={cn(
              "ms-1 shrink-0 rounded-full px-1.5 py-px mu-caption tabular-nums",
              allPostsActive ? "bg-mu-accent/18 text-mu-accent" : "bg-mu-well/80 text-mu-text-secondary",
            )}
          >
            {totalPostCount}
          </span>
        )}
      </button>

      {tree.length === 0 ? (
        <p className="px-2 py-1.5 mu-caption text-mu-text-secondary/75">{t("blog.no-categories-yet")}</p>
      ) : (
        <div role="tree" aria-label={t("blog.categories")} className="flex w-full flex-col gap-0.5">
          {tree.map((node) => (
            <DirectoryNodeRow
              key={node.path}
              node={node}
              depth={0}
              activePath={effectiveHighlight}
              collapsed={collapsed}
              onSelectCategory={handleSelectCategory}
              onToggleExpand={handleToggleExpand}
            />
          ))}
        </div>
      )}
    </SidebarSection>
  );
};

export default CategoryTreeSection;
