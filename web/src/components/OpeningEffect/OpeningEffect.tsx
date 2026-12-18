import { ChevronDownIcon, MusicIcon, SparklesIcon, Volume2Icon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { type AudioEnergySnapshot, useOptionalAudioEngine } from "@/contexts/AudioEngineContext";
import { useInstance } from "@/contexts/InstanceContext";
import { useDocumentIdle } from "@/hooks/useDocumentIdle";
import { useTypewriter } from "@/hooks/useTypewriter";
import { cn } from "@/lib/utils";
import { ROUTES } from "@/router/routes";
import { InstanceSetting_GeneralSetting_OpeningEffectMode } from "@/types/proto/api/instance_service_pb";
import { useTranslate } from "@/utils/i18n";
import { createAuroraRenderer } from "./renderers/aurora";
import { createConstellationRenderer } from "./renderers/constellation";
import {
  mapProtoOpeningStyle,
  type OpeningEffectRenderer,
  type OpeningEffectStyleKey,
  type OpeningPointerState,
  resolveThemeKind,
} from "./renderers/types";
import { createZenInkRenderer } from "./renderers/zenInk";
import "./OpeningEffect.css";

const SPLASH_SEEN_KEY = "memos-opening-splash-seen";
const REVEAL_DURATION_SEC = 1.25;
const EXIT_DURATION_MS = 620;

function createRenderer(style: OpeningEffectStyleKey): OpeningEffectRenderer {
  switch (style) {
    case "constellation":
      return createConstellationRenderer();
    case "zen_ink":
      return createZenInkRenderer();
    default:
      return createAuroraRenderer();
  }
}

interface OpeningEffectCanvasProps {
  styleKey: OpeningEffectStyleKey;
  paused: boolean;
  exiting?: boolean;
  exitStartMs?: number;
  className?: string;
}

/**
 * Standalone procedural canvas reusable both by the homepage OpeningEffect and
 * by the live preview cards inside the admin Ambience settings page.
 */
const EMPTY_ENERGY: AudioEnergySnapshot = {
  bass: 0,
  mid: 0,
  treble: 0,
  beat: 0,
  bins36: new Float32Array(36),
  active: false,
  mode: "synthetic",
};

export const OpeningEffectCanvas = ({ styleKey, paused, exiting = false, exitStartMs = 0, className }: OpeningEffectCanvasProps) => {
  const engine = useOptionalAudioEngine();
  const sampleAudioEnergy = engine?.sampleAudioEnergy;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointerRef = useRef<OpeningPointerState>({ x: 0.5, y: 0.5, active: false });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const renderer = createRenderer(styleKey);
    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let width = 1;
    let height = 1;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      renderer.resize?.(width, height);
    };

    resize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    observer?.observe(canvas);

    const startTime = performance.now();
    let prevTime = startTime;
    let rafId = 0;

    const tick = (now: number) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - prevTime) / 1000));
      prevTime = now;
      const elapsedSec = (now - startTime) / 1000;
      const reveal = reducedMotion ? 1 : Math.min(1, elapsedSec / REVEAL_DURATION_SEC);
      const exit = exiting && exitStartMs > 0 ? Math.min(1, (now - exitStartMs) / EXIT_DURATION_MS) : 0;
      const energy = sampleAudioEnergy ? sampleAudioEnergy(now) : EMPTY_ENERGY;

      renderer.render({
        ctx,
        width,
        height,
        timeSec: elapsedSec,
        dtSec,
        theme: resolveThemeKind(),
        energy,
        pointer: pointerRef.current,
        reveal,
        exit,
        reducedMotion,
      });

      if (!paused && !reducedMotion) {
        rafId = window.requestAnimationFrame(tick);
      }
    };

    rafId = window.requestAnimationFrame(tick);

    return () => {
      observer?.disconnect();
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [exitStartMs, exiting, paused, sampleAudioEnergy, styleKey]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      onPointerMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          pointerRef.current = {
            x: (event.clientX - rect.left) / rect.width,
            y: (event.clientY - rect.top) / rect.height,
            active: true,
          };
        }
      }}
      onPointerLeave={() => {
        pointerRef.current.active = false;
      }}
      className={cn("size-full block", className)}
    />
  );
};

export const OpeningEffect = () => {
  const t = useTranslate();
  const location = useLocation();
  const isIdle = useDocumentIdle();
  const { generalSetting } = useInstance();
  const engine = useOptionalAudioEngine();
  const bgmEnabled = engine?.enabled ?? false;
  const isPlaying = engine?.isPlaying ?? false;
  const currentTrack = engine?.currentTrack ?? null;
  const needsGestureUnlock = engine?.needsGestureUnlock ?? false;
  const unlockAndPlay = engine?.unlockAndPlay;
  const togglePlay = engine?.togglePlay;

  const effect = generalSetting.openingEffectSetting;
  const isHomeOrExplore = (location.pathname === ROUTES.HOME || location.pathname === ROUTES.EXPLORE) && !location.search;
  const isEnabled = Boolean(effect?.enabled && isHomeOrExplore);

  const styleKey = mapProtoOpeningStyle(effect?.style ?? 0);
  const isSplashMode = effect?.displayMode === InstanceSetting_GeneralSetting_OpeningEffectMode.SPLASH_GATE;

  const [splashDismissed, setSplashDismissed] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem(SPLASH_SEEN_KEY) === "1";
    } catch {
      return false;
    }
  });
  const [exitingSplash, setExitingSplash] = useState(false);
  const [exitStartMs, setExitStartMs] = useState(0);
  const bannerRef = useRef<HTMLElement>(null);

  const headline = effect?.headline?.trim() || generalSetting.customProfile?.title?.trim() || "Memos";
  const subtitles = useMemo(() => {
    const configured = (effect?.subtitles ?? []).map((line) => line.trim()).filter(Boolean);
    if (configured.length > 0) {
      return configured;
    }
    return [t("opening-effect.default-subtitle"), t("opening-effect.default-subtitle-2")];
  }, [effect?.subtitles, t]);

  const typedSubtitle = useTypewriter({
    phrases: subtitles,
    paused: isIdle || !isEnabled,
  });

  const dismissSplash = useCallback(
    (withAudio: boolean) => {
      if (exitingSplash || splashDismissed) {
        return;
      }
      if (withAudio && bgmEnabled && !isPlaying) {
        unlockAndPlay?.();
      }
      setExitingSplash(true);
      setExitStartMs(performance.now());
      try {
        window.sessionStorage.setItem(SPLASH_SEEN_KEY, "1");
      } catch {
        // Ignore storage errors.
      }
      window.setTimeout(() => {
        setSplashDismissed(true);
        setExitingSplash(false);
      }, EXIT_DURATION_MS);
    },
    [bgmEnabled, exitingSplash, isPlaying, splashDismissed, unlockAndPlay],
  );

  // Allow wheel-down or Escape to smoothly dismiss Splash Gate.
  useEffect(() => {
    if (!isEnabled || !isSplashMode || splashDismissed) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (event.deltaY > 18) {
        dismissSplash(true);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        dismissSplash(event.key !== "Escape");
      }
    };
    window.addEventListener("wheel", handleWheel, { passive: true });
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("wheel", handleWheel);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [dismissSplash, isEnabled, isSplashMode, splashDismissed]);

  if (!isEnabled) {
    return null;
  }

  if (isSplashMode && splashDismissed) {
    return null;
  }

  const hudLabel = effect?.hudLabel?.trim();

  if (isSplashMode) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={headline}
        className={cn(
          "opening-grain fixed inset-0 z-50 flex h-dvh w-screen flex-col items-center justify-center overflow-hidden transition-opacity duration-500",
          exitingSplash ? "pointer-events-none opacity-0" : "opacity-100",
        )}
      >
        <div className="absolute inset-0">
          <OpeningEffectCanvas styleKey={styleKey} paused={isIdle} exiting={exitingSplash} exitStartMs={exitStartMs} />
        </div>

        <div className="relative z-10 flex max-w-2xl flex-col items-center gap-4 px-6 text-center">
          <h1 className="opening-headline opening-headline--splash font-serif font-semibold tracking-tight text-mu-text">{headline}</h1>
          <p className="mu-body min-h-6 text-mu-text-secondary">
            <span>{typedSubtitle}</span>
            <span className="opening-cursor" aria-hidden="true" />
          </p>
          {hudLabel && (
            <div className="mu-caption border-s-2 border-mu-accent/70 ps-2.5 font-mono tracking-widest text-mu-text-secondary uppercase">
              {hudLabel}
            </div>
          )}

          <button
            type="button"
            onClick={() => dismissSplash(true)}
            className="mu-focus mu-label mt-4 flex items-center gap-2 rounded-full border border-mu-line bg-mu-surface/80 px-6 py-2.5 text-mu-text shadow-lg backdrop-blur-md transition-all hover:scale-[1.02] hover:bg-mu-surface"
          >
            {bgmEnabled ? <Volume2Icon className="mu-icon-sm text-mu-accent" /> : <SparklesIcon className="mu-icon-sm text-mu-accent" />}
            <span>{bgmEnabled ? t("opening-effect.enter-with-music") : t("opening-effect.enter")}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <section
      ref={bannerRef}
      aria-label={headline}
      className="opening-grain relative mb-4 flex h-[42svh] min-h-[260px] max-h-[420px] w-full flex-col items-center justify-center overflow-hidden border-b border-mu-line/60"
    >
      <div className="absolute inset-0">
        <OpeningEffectCanvas styleKey={styleKey} paused={isIdle} />
      </div>

      {/* Soft bottom fade into the page canvas */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-mu-canvas via-mu-canvas/50 to-transparent"
      />

      <div className="relative z-10 flex max-w-2xl flex-col items-center gap-3 px-6 text-center">
        <h1 className="opening-headline opening-headline--banner font-serif font-semibold tracking-tight text-mu-text">{headline}</h1>
        <p className="mu-body min-h-6 text-mu-text-secondary">
          <span>{typedSubtitle}</span>
          <span className="opening-cursor" aria-hidden="true" />
        </p>
        {hudLabel && (
          <div className="mu-caption border-s-2 border-mu-accent/70 ps-2.5 font-mono tracking-widest text-mu-text-secondary uppercase">
            {hudLabel}
          </div>
        )}

        {bgmEnabled && (
          <button
            type="button"
            onClick={() => {
              if (needsGestureUnlock) {
                unlockAndPlay?.();
              } else {
                togglePlay?.();
              }
            }}
            className="mu-focus mu-caption mt-1 flex items-center gap-2 rounded-full border border-mu-line bg-mu-surface/75 px-3.5 py-1.5 text-mu-text shadow-sm backdrop-blur-md transition-colors hover:bg-mu-surface"
          >
            <MusicIcon className={cn("mu-icon-xs", isPlaying ? "text-mu-accent" : "text-mu-text-secondary")} />
            <span className="max-w-52 truncate">
              {isPlaying && currentTrack ? currentTrack.title : needsGestureUnlock ? t("opening-effect.tap-to-start-music") : t("bgm.play")}
            </span>
          </button>
        )}
      </div>

      <button
        type="button"
        aria-label={t("opening-effect.scroll-to-content")}
        onClick={() => {
          const bottom = bannerRef.current?.getBoundingClientRect().bottom ?? 320;
          window.scrollBy({ top: Math.max(120, bottom - 16), behavior: "smooth" });
        }}
        className="opening-chevron mu-focus absolute bottom-3 z-10 flex size-8 items-center justify-center rounded-full border border-transparent text-mu-text-secondary transition-colors hover:text-mu-text"
      >
        <ChevronDownIcon className="mu-icon" />
      </button>
    </section>
  );
};
