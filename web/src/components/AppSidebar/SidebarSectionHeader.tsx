import { ChevronRightIcon } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

interface Props {
  children: ReactNode;
  action?: ReactNode;
  collapsible?: boolean;
  open?: boolean;
  onToggle?: () => void;
}

const SidebarSectionHeader = ({ children, action, collapsible = false, open = true, onToggle }: Props) => (
  // The header sits on the same 28px box as a row, so every list keeps one 30px pitch. Its
  // 20px action ends 16px from the edge, centred on the rail's action axis (see sidebar-layout).
  <div className="mb-0.5 flex h-7 min-w-0 items-center justify-between gap-1 pe-1">
    {collapsible ? (
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="mu-focus flex min-w-0 flex-1 items-center gap-1 rounded-mu-sm border border-transparent px-1.5 py-0.5 text-start mu-label-xs text-mu-text-secondary transition-colors hover:bg-mu-hover/70 hover:text-mu-text select-none"
      >
        <ChevronRightIcon
          aria-hidden="true"
          className={cn("mu-icon-xs shrink-0 text-mu-text-secondary/70 transition-transform duration-150", open && "rotate-90")}
        />
        <span className="min-w-0 truncate">{children}</span>
      </button>
    ) : (
      /* Sentence case, one type step below the 13px medium rows it labels: it reads apart by
         size and space, not by capitals or a darker ink. */
      <h2 className="min-w-0 truncate ps-2 mu-label-xs text-mu-text-secondary select-none">{children}</h2>
    )}
    {action}
  </div>
);

export default SidebarSectionHeader;
