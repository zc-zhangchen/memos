import { BarChart3Icon } from "lucide-react";
import { useBlogAnalytics } from "@/hooks/useBlogAnalytics";
import { useTranslate } from "@/utils/i18n";

const formatStatNumber = (value: number): string => {
  return value.toLocaleString();
};

const SiteVisitorStats = () => {
  const t = useTranslate();
  const { data: stats } = useBlogAnalytics();

  if (!stats) {
    return null;
  }

  return (
    <section
      aria-label={t("blog.visitor-stats")}
      className="mb-2 shrink-0 rounded-mu-md border border-mu-line/70 bg-mu-surface/75 px-2.5 py-2"
    >
      <div className="mb-1.5 flex items-center gap-1.5 mu-caption font-medium text-mu-text-secondary">
        <BarChart3Icon className="mu-icon-xs text-mu-accent" aria-hidden="true" />
        <span>{t("blog.visitor-stats")}</span>
      </div>
      <div className="grid grid-cols-3 gap-1 text-center">
        <div className="flex flex-col rounded-mu-sm bg-mu-canvas/70 px-1 py-1">
          <span className="mu-label-xs font-semibold tabular-nums text-mu-text">{formatStatNumber(stats.totalPv)}</span>
          <span className="mu-caption text-mu-text-secondary">{t("blog.total-pv")}</span>
        </div>
        <div className="flex flex-col rounded-mu-sm bg-mu-canvas/70 px-1 py-1">
          <span className="mu-label-xs font-semibold tabular-nums text-mu-text">{formatStatNumber(stats.totalUv)}</span>
          <span className="mu-caption text-mu-text-secondary">{t("blog.total-uv")}</span>
        </div>
        <div className="flex flex-col rounded-mu-sm bg-mu-canvas/70 px-1 py-1">
          <span className="mu-label-xs font-semibold tabular-nums text-mu-accent">{formatStatNumber(stats.todayPv)}</span>
          <span className="mu-caption text-mu-text-secondary">{t("blog.today-pv")}</span>
        </div>
      </div>
    </section>
  );
};

export default SiteVisitorStats;
