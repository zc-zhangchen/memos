import { type ReactNode, useState } from "react";
import SidebarSectionHeader from "./SidebarSectionHeader";

// 16px between sections: with the header on a 28px row box, a section break is clearly more than a row gap.
export const SIDEBAR_SECTION_STACK_CLASSES = "flex flex-col gap-4";
export const SIDEBAR_SECTION_CONTENT_CLASSES = "flex flex-col gap-0.5";

interface Props {
  label?: ReactNode;
  ariaLabel?: string;
  children: ReactNode;
  action?: ReactNode;
  collapsible?: boolean;
  defaultOpen?: boolean;
  storageKey?: string;
}

function readSectionOpen(storageKey: string | undefined, defaultOpen: boolean): boolean {
  if (!storageKey) return defaultOpen;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === "1") return true;
    if (raw === "0") return false;
  } catch {
    // Ignore storage errors.
  }
  return defaultOpen;
}

const SidebarSection = ({ label, ariaLabel, children, action, collapsible = false, defaultOpen = true, storageKey }: Props) => {
  const [open, setOpen] = useState<boolean>(() => (collapsible ? readSectionOpen(storageKey, defaultOpen) : true));

  const handleToggle = () => {
    setOpen((prev) => {
      const next = !prev;
      if (storageKey) {
        try {
          window.localStorage.setItem(storageKey, next ? "1" : "0");
        } catch {
          // Ignore storage errors.
        }
      }
      return next;
    });
  };

  return (
    <section className="w-full" aria-label={ariaLabel}>
      {label !== undefined && (
        <SidebarSectionHeader action={action} collapsible={collapsible} open={open} onToggle={handleToggle}>
          {label}
        </SidebarSectionHeader>
      )}
      {/* Flex gap keeps popup focus guards from affecting the visible row rhythm. */}
      {(!collapsible || open) && <div className={SIDEBAR_SECTION_CONTENT_CLASSES}>{children}</div>}
    </section>
  );
};

export default SidebarSection;
