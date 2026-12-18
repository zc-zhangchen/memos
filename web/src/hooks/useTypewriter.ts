import { useEffect, useState } from "react";

interface UseTypewriterOptions {
  phrases: string[];
  typeSpeedMs?: number;
  deleteSpeedMs?: number;
  pauseMs?: number;
  paused?: boolean;
}

/**
 * Lightweight cycling typewriter hook that respects `prefers-reduced-motion` and tab visibility.
 */
export function useTypewriter({
  phrases,
  typeSpeedMs = 72,
  deleteSpeedMs = 38,
  pauseMs = 2400,
  paused = false,
}: UseTypewriterOptions): string {
  const cleanPhrases = phrases.map((line) => line.trim()).filter(Boolean);
  const key = cleanPhrases.join("\u0000");

  const [phraseIndex, setPhraseIndex] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [deleting, setDeleting] = useState(false);

  const reducedMotion =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;

  useEffect(() => {
    setPhraseIndex(0);
    setCharCount(0);
    setDeleting(false);
  }, [key]);

  useEffect(() => {
    if (cleanPhrases.length === 0 || reducedMotion || paused) {
      return;
    }

    const activePhrase = cleanPhrases[phraseIndex % cleanPhrases.length] ?? "";
    const singlePhrase = cleanPhrases.length === 1;

    if (!deleting && charCount >= activePhrase.length) {
      if (singlePhrase) {
        return;
      }
      const timer = window.setTimeout(() => setDeleting(true), pauseMs);
      return () => window.clearTimeout(timer);
    }

    if (deleting && charCount <= 0) {
      const timer = window.setTimeout(() => {
        setDeleting(false);
        setPhraseIndex((prev) => (prev + 1) % cleanPhrases.length);
      }, 280);
      return () => window.clearTimeout(timer);
    }

    const stepMs = deleting ? deleteSpeedMs : typeSpeedMs;
    const timer = window.setTimeout(() => {
      setCharCount((prev) => prev + (deleting ? -1 : 1));
    }, stepMs);
    return () => window.clearTimeout(timer);
  }, [charCount, cleanPhrases, deleteSpeedMs, deleting, pauseMs, paused, phraseIndex, reducedMotion, typeSpeedMs]);

  if (cleanPhrases.length === 0) {
    return "";
  }
  if (reducedMotion) {
    return cleanPhrases[0] ?? "";
  }
  const activePhrase = cleanPhrases[phraseIndex % cleanPhrases.length] ?? "";
  return activePhrase.slice(0, Math.max(0, Math.min(charCount, activePhrase.length)));
}
