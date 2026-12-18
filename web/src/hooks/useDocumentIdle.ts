import { useEffect, useState } from "react";

/**
 * Tracks whether the document is hidden in a background tab and mirrors that state to
 * `html[data-fx-idle]` so CSS animations and Canvas rAF loops pause while audio keeps playing.
 */
export function useDocumentIdle(): boolean {
  const [isIdle, setIsIdle] = useState<boolean>(() => (typeof document !== "undefined" ? document.hidden : false));

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const sync = () => {
      const hidden = document.hidden;
      setIsIdle(hidden);
      if (hidden) {
        document.documentElement.setAttribute("data-fx-idle", "true");
      } else {
        document.documentElement.removeAttribute("data-fx-idle");
      }
    };

    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      document.documentElement.removeAttribute("data-fx-idle");
    };
  }, []);

  return isIdle;
}
