import { Button, Tooltip } from "@usememos/ui";
import { ArchiveIcon, CalendarRangeIcon, ChevronRightIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useMemoFilterContext } from "@/contexts/MemoFilterContext";
import useCurrentUser from "@/hooks/useCurrentUser";
import { buildArchiveYearTree } from "@/lib/blog-directory";
import { cn } from "@/lib/utils";
import { collectionNavigationPath, ROUTES } from "@/router/routes";
import { useTranslate } from "@/utils/i18n";
import {
  SIDEBAR_ROW_BOX_CLASSES,
  SIDEBAR_ROW_LABEL_CLASSES,
  SIDEBAR_ROW_SLOT_BUTTON_CLASSES,
  sidebarRowStateAttributes,
  sidebarRowStateClasses,
} from "./SidebarRow";
import SidebarSection from "./SidebarSection";

interface Props {
  activityStats: Record<string, number>;
  onSelect?: () => void;
}

const ArchiveLogsSection = ({ activityStats, onSelect }: Props) => {
  const t = useTranslate();
  const { i18n } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const currentUser = useCurrentUser();
  const { getFiltersByFactor, addFilter, removeFiltersByFactor } = useMemoFilterContext();

  const years = useMemo(() => buildArchiveYearTree(activityStats), [activityStats]);
  const activePeriod = getFiltersByFactor("archivePeriod")[0]?.value;

  // Latest year starts expanded; older years stay collapsed until clicked.
  const [expandedYears, setExpandedYears] = useState<Record<string, boolean>>({});
  const isYearOpen = (year: string, index: number) => {
    if (year in expandedYears) return expandedYears[year];
    if (activePeriod?.startsWith(year)) return true;
    return index === 0;
  };

  if (years.length === 0) {
    return null;
  }

  const isOnHomeFeed = location.pathname === ROUTES.HOME || location.pathname === ROUTES.EXPLORE;
  const homePath = collectionNavigationPath(currentUser ? ROUTES.HOME : ROUTES.EXPLORE, location, currentUser?.username);

  const handleSelectPeriod = (period: string) => {
    if (activePeriod === period && isOnHomeFeed) {
      removeFiltersByFactor("archivePeriod");
    } else if (!isOnHomeFeed) {
      const params = new URLSearchParams({ filter: `archivePeriod:${encodeURIComponent(period)}` });
      navigate(`${homePath}?${params.toString()}`);
    } else {
      removeFiltersByFactor("archivePeriod");
      removeFiltersByFactor("displayTime");
      addFilter({ factor: "archivePeriod", value: period });
    }
    onSelect?.();
  };

  const formatMonthLabel = (monthNumber: number): string => {
    try {
      const formatted = new Intl.DateTimeFormat(i18n.language || undefined, { month: "long" }).format(new Date(2024, monthNumber - 1, 1));
      if (formatted) return formatted;
    } catch {
      // Fall back to translation key below.
    }
    return t("blog.archive-month-label", { month: monthNumber });
  };

  const toggleYear = (year: string, currentlyOpen: boolean) => {
    setExpandedYears((prev) => ({ ...prev, [year]: !currentlyOpen }));
  };

  return (
    <SidebarSection
      label={t("blog.archive-logs")}
      collapsible
      defaultOpen
      storageKey="sidebar-section:archive-logs"
      action={
        <Tooltip.Root>
          <Tooltip.Trigger
            render={
              <Link to={ROUTES.ARCHIVES} onClick={onSelect} aria-label={t("blog.archives-page-title")} className="inline-flex">
                <Button variant="ghost" size="xs" icon={<ArchiveIcon />} tabIndex={-1} aria-hidden="true" />
              </Link>
            }
          />
          <Tooltip.Popup side="top">{t("blog.archives-page-title")}</Tooltip.Popup>
        </Tooltip.Root>
      }
    >
      <div role="tree" aria-label={t("blog.archive-logs")} className="flex w-full flex-col gap-0.5">
        {years.map((yearNode, index) => {
          const open = isYearOpen(yearNode.year, index);
          const yearActive = activePeriod === yearNode.year;
          const yearState = yearActive ? "checked" : "idle";

          return (
            <div key={yearNode.year} className="w-full min-w-0">
              <div
                role="treeitem"
                aria-level={1}
                aria-expanded={open}
                aria-selected={yearActive || undefined}
                {...sidebarRowStateAttributes(yearState)}
                className={cn(
                  SIDEBAR_ROW_BOX_CLASSES,
                  "rounded-mu-md px-1.5",
                  yearActive ? "bg-mu-accent/12 text-mu-accent font-medium" : sidebarRowStateClasses(yearState),
                )}
              >
                <button
                  type="button"
                  aria-label={`${open ? t("common.collapse") : t("common.expand")} ${yearNode.year}`}
                  aria-expanded={open}
                  className={SIDEBAR_ROW_SLOT_BUTTON_CLASSES}
                  onClick={() => toggleYear(yearNode.year, open)}
                >
                  <ChevronRightIcon
                    aria-hidden="true"
                    className={cn("mu-icon-xs text-mu-text-secondary/75 transition-transform duration-150", open && "rotate-90")}
                  />
                </button>
                <button
                  type="button"
                  className={SIDEBAR_ROW_LABEL_CLASSES}
                  aria-pressed={yearActive || undefined}
                  onClick={() => handleSelectPeriod(yearNode.year)}
                >
                  <span className="min-w-0 flex-1 truncate text-start font-medium">{yearNode.year}</span>
                  <span
                    className={cn(
                      "ms-1 shrink-0 rounded-full px-1.5 py-px mu-caption tabular-nums",
                      yearActive ? "bg-mu-accent/18 text-mu-accent" : "bg-mu-well/80 text-mu-text-secondary",
                    )}
                  >
                    {yearNode.count}
                  </span>
                </button>
              </div>

              {open && (
                <div role="group" className="ms-3.5 mt-0.5 flex flex-col gap-0.5 border-s border-mu-line/80 ps-2">
                  {yearNode.months.map((monthNode) => {
                    const monthActive = activePeriod === monthNode.month;
                    const monthState = monthActive ? "checked" : "idle";
                    return (
                      <button
                        key={monthNode.month}
                        type="button"
                        role="treeitem"
                        aria-level={2}
                        aria-selected={monthActive || undefined}
                        aria-pressed={monthActive || undefined}
                        {...sidebarRowStateAttributes(monthState)}
                        className={cn(
                          SIDEBAR_ROW_BOX_CLASSES,
                          "w-full rounded-mu-md px-1.5",
                          monthActive ? "bg-mu-accent/12 text-mu-accent font-medium" : sidebarRowStateClasses(monthState),
                        )}
                        onClick={() => handleSelectPeriod(monthNode.month)}
                      >
                        <CalendarRangeIcon
                          className={cn("mu-icon-xs shrink-0", monthActive ? "text-mu-accent" : "text-mu-text-secondary/65")}
                          aria-hidden="true"
                        />
                        <span className="min-w-0 flex-1 truncate text-start">{formatMonthLabel(monthNode.monthNumber)}</span>
                        <span
                          className={cn(
                            "ms-1 shrink-0 rounded-full px-1.5 py-px mu-caption tabular-nums",
                            monthActive ? "bg-mu-accent/18 text-mu-accent" : "bg-mu-well/80 text-mu-text-secondary",
                          )}
                        >
                          {monthNode.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </SidebarSection>
  );
};

export default ArchiveLogsSection;
