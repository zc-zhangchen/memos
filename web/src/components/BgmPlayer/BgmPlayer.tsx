import { Button, Input } from "@usememos/ui";
import {
  Disc3Icon,
  ListMusicIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
  Repeat1Icon,
  RepeatIcon,
  SearchIcon,
  ShuffleIcon,
  SkipBackIcon,
  SkipForwardIcon,
  Volume2Icon,
  VolumeXIcon,
  XIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { type AudioEngineContextValue, type BgmPlayMode, useOptionalAudioEngine } from "@/contexts/AudioEngineContext";
import { useDocumentIdle } from "@/hooks/useDocumentIdle";
import { cn } from "@/lib/utils";
import { useTranslate } from "@/utils/i18n";
import "./BgmPlayer.css";

const SESSION_TIP_KEY = "memos-bgm-tip-seen";
const CANVAS_SIZE = 104;
const DISC_SIZE = 64;

function formatAudioTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) {
    return "0:00";
  }
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function getModeIcon(mode: BgmPlayMode) {
  switch (mode) {
    case "sequence":
      return <RepeatIcon />;
    case "single":
      return <Repeat1Icon />;
    default:
      return <ShuffleIcon />;
  }
}

export const BgmPlayer = () => {
  const engine = useOptionalAudioEngine();
  if (!engine) {
    return null;
  }
  return <BgmPlayerInner engine={engine} />;
};

const BgmPlayerInner = ({ engine }: { engine: AudioEngineContextValue }) => {
  const t = useTranslate();
  const isIdle = useDocumentIdle();
  const {
    enabled,
    tracks,
    currentTrack,
    currentIndex,
    isPlaying,
    needsGestureUnlock,
    currentTime,
    duration,
    volume,
    playMode,
    sampleAudioEnergy,
    togglePlay,
    unlockAndPlay,
    playTrackAt,
    nextTrack,
    prevTrack,
    seek,
    setVolume,
    cyclePlayMode,
  } = engine;

  const [expanded, setExpanded] = useState(false);
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [showTip, setShowTip] = useState(false);
  const [lastNonZeroVolume, setLastNonZeroVolume] = useState(0.6);

  const rootRef = useRef<HTMLDivElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const visible = enabled && tracks.length > 0;

  // Debounce playlist search input (200ms).
  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(searchInput.trim().toLowerCase()), 200);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Show one-time non-intrusive unlock pill when browser blocks initial autoplay.
  useEffect(() => {
    if (!visible || !needsGestureUnlock) {
      setShowTip(false);
      return;
    }
    try {
      if (window.sessionStorage.getItem(SESSION_TIP_KEY) === "1") {
        return;
      }
      window.sessionStorage.setItem(SESSION_TIP_KEY, "1");
    } catch {
      // Ignore storage errors.
    }
    setShowTip(true);
    const timer = window.setTimeout(() => setShowTip(false), 12000);
    return () => window.clearTimeout(timer);
  }, [needsGestureUnlock, visible]);

  // Close expanded panel on outside click or Escape key.
  useEffect(() => {
    if (!expanded) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setExpanded(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setExpanded(false);
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [expanded]);

  // 36-bar mirrored radial spectrum canvas ring (pauses automatically in background tab or when reduced motion is enabled).
  useEffect(() => {
    if (!visible || isIdle || expanded) {
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return;
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = CANVAS_SIZE * dpr;
    canvas.height = CANVAS_SIZE * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    let rafId = 0;

    const draw = (frameTime: number) => {
      const energy = sampleAudioEnergy(frameTime);
      ctx.clearRect(0, 0, CANVAS_SIZE, CANVAS_SIZE);

      const cx = CANVAS_SIZE / 2;
      const cy = CANVAS_SIZE / 2;
      const innerRadius = DISC_SIZE / 2 + 5;
      const maxBarLen = 14;
      const barCount = energy.bins36.length;

      if (shellRef.current) {
        const beatScale = reducedMotion ? 1 : 1 + energy.beat * 0.075;
        const beatGlow = reducedMotion ? 0.2 : 0.18 + energy.beat * 0.44;
        shellRef.current.style.setProperty("--bgm-beat", beatScale.toFixed(4));
        shellRef.current.style.setProperty("--bgm-beat-glow", beatGlow.toFixed(3));
      }

      if (!reducedMotion) {
        for (let i = 0; i < barCount; i += 1) {
          // Mirror 18 frequency bands symmetrically across left and right hemispheres (12 o'clock low -> 6 o'clock high).
          const half = barCount / 2;
          const mirrorIndex = i < half ? i : barCount - 1 - i;
          const ratio = mirrorIndex / (half - 1);
          const binIndex = Math.min(barCount - 1, Math.floor(ratio * (barCount - 1)));
          const level = energy.bins36[binIndex] ?? 0;

          const angle = -Math.PI / 2 + (i / barCount) * Math.PI * 2;
          const barLen = Math.max(2, level * maxBarLen);
          const hue = 264 - ratio * 76; // Violet 264deg -> Cyan 188deg
          const alpha = energy.active ? 0.35 + level * 0.65 : 0.18;

          const x0 = cx + Math.cos(angle) * innerRadius;
          const y0 = cy + Math.sin(angle) * innerRadius;
          const x1 = cx + Math.cos(angle) * (innerRadius + barLen);
          const y1 = cy + Math.sin(angle) * (innerRadius + barLen);

          ctx.strokeStyle = `hsla(${hue.toFixed(1)}, 82%, 68%, ${alpha.toFixed(3)})`;
          ctx.lineWidth = 2.1;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(x0, y0);
          ctx.lineTo(x1, y1);
          ctx.stroke();
        }
      }

      if (energy.active || energy.beat > 0.005) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);
    return () => {
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, [expanded, isIdle, isPlaying, sampleAudioEnergy, visible]);

  const filteredTracks = useMemo(() => {
    if (!debouncedQuery) {
      return tracks.map((track, idx) => ({ track, idx }));
    }
    return tracks
      .map((track, idx) => ({ track, idx }))
      .filter(({ track }) => `${track.title} ${track.artist}`.toLowerCase().includes(debouncedQuery));
  }, [debouncedQuery, tracks]);

  const modeLabel = playMode === "sequence" ? t("bgm.mode-sequence") : playMode === "single" ? t("bgm.mode-single") : t("bgm.mode-random");

  // Trigger play/pause synchronously inside click so browser user activation is preserved for audio & Web Audio resume.
  const handleDiscClick = () => {
    if (needsGestureUnlock) {
      unlockAndPlay();
    } else {
      togglePlay();
    }
  };

  if (!visible || !currentTrack) {
    return null;
  }

  return (
    <div ref={rootRef} className="fixed bottom-4 end-4 z-40 flex flex-col items-end gap-2 sm:bottom-5 sm:end-5">
      {showTip && !expanded && (
        <button
          type="button"
          onClick={() => {
            setShowTip(false);
            unlockAndPlay();
          }}
          className="mu-focus mu-caption flex items-center gap-1.5 rounded-full border border-mu-line bg-mu-surface/90 px-3 py-1.5 text-mu-text shadow-md backdrop-blur-md transition-colors hover:bg-mu-hover"
        >
          <MusicIcon className="mu-icon-xs text-mu-accent" />
          <span>{t("bgm.gesture-tip")}</span>
        </button>
      )}

      {expanded ? (
        <section
          aria-label={t("bgm.expand-playlist")}
          className="flex w-[min(360px,calc(100vw-2rem))] flex-col gap-3 rounded-mu-lg border border-mu-line bg-mu-surface/92 p-4 text-mu-text shadow-xl backdrop-blur-xl"
        >
          <div className="flex items-center gap-3">
            <div className="relative flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-full border border-mu-line bg-mu-well">
              {currentTrack.coverUrl ? (
                <img
                  src={currentTrack.coverUrl}
                  alt={currentTrack.title}
                  className="bgm-disc-spin size-full object-cover"
                  data-playing={isPlaying ? "true" : "false"}
                />
              ) : (
                <Disc3Icon className="bgm-disc-spin mu-icon text-mu-text-secondary" data-playing={isPlaying ? "true" : "false"} />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="mu-label truncate text-mu-text">{currentTrack.title}</div>
              <div className="mu-caption truncate text-mu-text-secondary">{currentTrack.artist || "—"}</div>
            </div>
            <Button variant="ghost" size="sm" icon={<XIcon />} aria-label={t("bgm.collapse-playlist")} onClick={() => setExpanded(false)} />
          </div>

          <div className="flex flex-col gap-1">
            <input
              type="range"
              min={0}
              max={duration > 0 ? duration : 100}
              step={0.5}
              value={Math.min(currentTime, duration > 0 ? duration : 100)}
              onChange={(event) => seek(Number(event.target.value))}
              aria-label={currentTrack.title}
              className="bgm-range mu-focus w-full border border-transparent"
            />
            <div className="mu-caption flex justify-between tabular-nums text-mu-text-secondary">
              <span>{formatAudioTime(currentTime)}</span>
              <span>{formatAudioTime(duration)}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <Button
                variant="ghost"
                size="sm"
                icon={getModeIcon(playMode)}
                aria-label={modeLabel}
                title={modeLabel}
                onClick={cyclePlayMode}
              />
              <Button variant="ghost" size="sm" icon={<SkipBackIcon />} aria-label={t("bgm.previous")} onClick={prevTrack} />
              <Button
                variant="primary"
                size="sm"
                icon={isPlaying ? <PauseIcon /> : <PlayIcon />}
                aria-label={isPlaying ? t("bgm.pause") : t("bgm.play")}
                onClick={togglePlay}
              />
              <Button variant="ghost" size="sm" icon={<SkipForwardIcon />} aria-label={t("bgm.next")} onClick={nextTrack} />
            </div>

            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                size="sm"
                icon={volume === 0 ? <VolumeXIcon /> : <Volume2Icon />}
                aria-label={t("bgm.volume")}
                onClick={() => {
                  if (volume > 0) {
                    setLastNonZeroVolume(volume);
                    setVolume(0);
                  } else {
                    setVolume(lastNonZeroVolume || 0.6);
                  }
                }}
              />
              <input
                type="range"
                min={0}
                max={1}
                step={0.02}
                value={volume}
                onChange={(event) => setVolume(Number(event.target.value))}
                aria-label={t("bgm.volume")}
                className="bgm-range mu-focus w-20 border border-transparent"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2 border-t border-mu-line pt-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="mu-caption text-mu-text-secondary">{t("bgm.playlist-count", { count: tracks.length })}</span>
              {tracks.length > 4 && (
                <div className="relative w-44">
                  <SearchIcon className="mu-icon-xs pointer-events-none absolute start-2.5 top-1/2 z-10 -translate-y-1/2 text-mu-text-secondary" />
                  <Input
                    value={searchInput}
                    onChange={(event) => setSearchInput(event.target.value)}
                    placeholder={t("bgm.search-placeholder")}
                    className="ps-7"
                  />
                </div>
              )}
            </div>

            <div className="max-h-48 overflow-y-auto pr-1">
              {filteredTracks.length === 0 ? (
                <p className="mu-caption py-4 text-center text-mu-text-secondary">{t("bgm.no-tracks-matched")}</p>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {filteredTracks.map(({ track, idx }) => {
                    const active = idx === currentIndex;
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          onClick={() => playTrackAt(idx)}
                          className={cn(
                            "mu-focus flex w-full items-center justify-between gap-2 rounded-mu-md border border-transparent px-2.5 py-1.5 text-start transition-colors",
                            active ? "bg-mu-selected text-mu-text" : "text-mu-text-secondary hover:bg-mu-hover hover:text-mu-text",
                          )}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="mu-body truncate text-mu-text">{track.title}</div>
                            {track.artist && <div className="mu-caption truncate text-mu-text-secondary">{track.artist}</div>}
                          </div>
                          {active && isPlaying && <MusicIcon className="mu-icon-xs shrink-0 text-mu-accent" />}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>
        </section>
      ) : (
        <div
          ref={shellRef}
          className="bgm-disc-shell group relative flex items-center justify-center"
          style={{ width: `${CANVAS_SIZE}px`, height: `${CANVAS_SIZE}px` }}
        >
          <canvas
            ref={canvasRef}
            width={CANVAS_SIZE}
            height={CANVAS_SIZE}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 size-full"
          />

          <button
            type="button"
            onClick={handleDiscClick}
            onDoubleClick={() => setExpanded(true)}
            aria-label={isPlaying ? t("bgm.pause") : t("bgm.play")}
            title={`${currentTrack.title}${currentTrack.artist ? ` — ${currentTrack.artist}` : ""}`}
            className="bgm-disc-core mu-focus relative flex size-16 items-center justify-center overflow-hidden rounded-full border border-mu-line bg-mu-surface text-mu-text"
          >
            {currentTrack.coverUrl ? (
              <img
                src={currentTrack.coverUrl}
                alt={currentTrack.title}
                className="bgm-disc-spin size-full object-cover"
                data-playing={isPlaying ? "true" : "false"}
              />
            ) : (
              <div
                className="bgm-disc-spin flex size-full items-center justify-center bg-mu-well"
                data-playing={isPlaying ? "true" : "false"}
              >
                <Disc3Icon className="mu-icon text-mu-text-secondary" />
              </div>
            )}
            <span className="absolute inset-0 flex items-center justify-center bg-black/30 text-white opacity-90 transition-opacity group-hover:opacity-100">
              {isPlaying ? <PauseIcon className="mu-icon-sm" /> : <PlayIcon className="mu-icon-sm" />}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label={t("bgm.expand-playlist")}
            className="mu-focus absolute -top-0.5 end-0.5 flex size-7 items-center justify-center rounded-full border border-mu-line bg-mu-surface/95 text-mu-text-secondary shadow-sm transition-all hover:bg-mu-hover hover:text-mu-text sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100"
          >
            <ListMusicIcon className="mu-icon-xs" />
          </button>
        </div>
      )}
    </div>
  );
};
