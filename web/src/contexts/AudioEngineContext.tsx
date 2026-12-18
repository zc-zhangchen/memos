import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  BGM_BOOT_FADE_MS,
  BGM_PAUSE_FADE_MS,
  BGM_PLAY_FADE_MS,
  BGM_SWITCH_FADE_MS,
  cancelAudioFade,
  canUseWebAudioAnalyser,
  clampVolume,
  fadeAudioVolume,
} from "@/components/BgmPlayer/audioFade";
import { useInstance } from "@/contexts/InstanceContext";
import { InstanceSetting_GeneralSetting_BgmPlayMode } from "@/types/proto/api/instance_service_pb";

export type BgmPlayMode = "random" | "sequence" | "single";

export interface ResolvedBgmTrack {
  id: string;
  title: string;
  artist: string;
  audioUrl: string;
  audioAttachmentUid: string;
  coverUrl: string;
  coverAttachmentUid: string;
}

export interface AudioEnergySnapshot {
  /** Low-frequency energy [0..1] (60Hz-250Hz) driving beat scale and aurora pulse. */
  bass: number;
  /** Mid-frequency energy [0..1] (250Hz-2000Hz). */
  mid: number;
  /** High-frequency energy [0..1] (2000Hz-6500Hz). */
  treble: number;
  /** Smoothed beat envelope [0..1] for gentle pulse scaling. */
  beat: number;
  /** 36 mirrored logarithmic frequency bars [0..1] for the radial vinyl visualizer. */
  bins36: Float32Array;
  /** True when audio is actively playing. */
  active: boolean;
  /** Indicates whether data came from real FFT sampling or synthetic 92 BPM fallback. */
  mode: "analyser" | "synthetic";
}

export interface AudioEngineContextValue {
  enabled: boolean;
  tracks: ResolvedBgmTrack[];
  currentTrack: ResolvedBgmTrack | null;
  currentIndex: number;
  isPlaying: boolean;
  isLoading: boolean;
  needsGestureUnlock: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  playMode: BgmPlayMode;
  audioEnergyRef: React.RefObject<AudioEnergySnapshot>;
  /** Updates `audioEnergyRef.current` at most once per animation frame timestamp. */
  sampleAudioEnergy: (frameTimeMs?: number) => AudioEnergySnapshot;
  togglePlay: () => void;
  unlockAndPlay: () => void;
  playTrackAt: (index: number) => void;
  nextTrack: () => void;
  prevTrack: () => void;
  seek: (seconds: number) => void;
  setVolume: (nextVolume: number) => void;
  cyclePlayMode: () => void;
}

const STORAGE_VOLUME_KEY = "memos-bgm-volume";
const STORAGE_MODE_KEY = "memos-bgm-mode";
const STORAGE_USER_PAUSED_KEY = "memos-bgm-user-paused";
const MAX_CONSECUTIVE_ERRORS = 5;
const UNLOCK_DEBOUNCE_MS = 500;
const BAR_COUNT = 36;

function createEmptyEnergySnapshot(): AudioEnergySnapshot {
  return {
    bass: 0,
    mid: 0,
    treble: 0,
    beat: 0,
    bins36: new Float32Array(BAR_COUNT),
    active: false,
    mode: "synthetic",
  };
}

function mapProtoPlayMode(mode: InstanceSetting_GeneralSetting_BgmPlayMode): BgmPlayMode {
  switch (mode) {
    case InstanceSetting_GeneralSetting_BgmPlayMode.SEQUENCE:
      return "sequence";
    case InstanceSetting_GeneralSetting_BgmPlayMode.SINGLE:
      return "single";
    default:
      return "random";
  }
}

function readStoredVolume(fallback: number): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_VOLUME_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (Number.isFinite(parsed)) {
        return clampVolume(parsed);
      }
    }
  } catch {
    // Ignore storage quota / privacy mode errors.
  }
  return clampVolume(fallback > 0 ? fallback : 0.6);
}

function readStoredPlayMode(fallback: BgmPlayMode): BgmPlayMode {
  try {
    const raw = window.localStorage.getItem(STORAGE_MODE_KEY);
    if (raw === "random" || raw === "sequence" || raw === "single") {
      return raw;
    }
  } catch {
    // Ignore storage errors.
  }
  return fallback;
}

function readUserPausedPreference(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_USER_PAUSED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeUserPausedPreference(paused: boolean): void {
  try {
    if (paused) {
      window.localStorage.setItem(STORAGE_USER_PAUSED_KEY, "1");
    } else {
      window.localStorage.removeItem(STORAGE_USER_PAUSED_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

const AudioEngineContext = createContext<AudioEngineContextValue | null>(null);

export function AudioEngineProvider({ children }: { children: ReactNode }) {
  const { generalSetting } = useInstance();
  const bgmSetting = generalSetting.bgmSetting;

  const tracks = useMemo<ResolvedBgmTrack[]>(() => {
    const list = bgmSetting?.tracks ?? [];
    const resolved: ResolvedBgmTrack[] = [];
    for (let i = 0; i < list.length; i += 1) {
      const item = list[i];
      const audioAttachmentUid = item.audioAttachmentUid.trim();
      const audioUrl = item.audioUrl.trim() || (audioAttachmentUid ? `/file/attachments/${audioAttachmentUid}` : "");
      if (!audioUrl) {
        continue;
      }
      const coverAttachmentUid = item.coverAttachmentUid.trim();
      const coverUrl = item.coverUrl.trim() || (coverAttachmentUid ? `/file/attachments/${coverAttachmentUid}` : "");
      resolved.push({
        id: item.id.trim() || `track-${i}`,
        title: item.title.trim() || `Track ${i + 1}`,
        artist: item.artist.trim(),
        audioUrl,
        audioAttachmentUid,
        coverUrl,
        coverAttachmentUid,
      });
    }
    return resolved;
  }, [bgmSetting?.tracks]);

  const enabled = Boolean(bgmSetting?.enabled && tracks.length > 0);
  const autoplayOnInteraction = Boolean(bgmSetting?.autoplayOnInteraction);
  const configuredDefaultVolume = bgmSetting?.defaultVolume ? clampVolume(bgmSetting.defaultVolume) : 0.6;
  const configuredDefaultMode = mapProtoPlayMode(bgmSetting?.defaultPlayMode ?? InstanceSetting_GeneralSetting_BgmPlayMode.RANDOM);

  const [currentIndex, setCurrentIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [needsGestureUnlock, setNeedsGestureUnlock] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState<number>(() => readStoredVolume(configuredDefaultVolume));
  const [playMode, setPlayModeState] = useState<BgmPlayMode>(() => readStoredPlayMode(configuredDefaultMode));

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceNodeConnectedRef = useRef(false);
  const fftBufferRef = useRef<Uint8Array<ArrayBuffer> | null>(null);
  const analyserUsableRef = useRef(false);
  const audioEnergyRef = useRef<AudioEnergySnapshot>(createEmptyEnergySnapshot());
  const lastSampleFrameRef = useRef(-1);

  const volumeRef = useRef(volume);
  const playModeRef = useRef(playMode);
  const tracksRef = useRef(tracks);
  const currentIndexRef = useRef(currentIndex);
  const isPlayingRef = useRef(isPlaying);
  const consecutiveErrorsRef = useRef(0);
  const bootUnlockAtRef = useRef(0);
  const bootAttemptedRef = useRef(false);
  const currentTrackIdRef = useRef<string | null>(null);

  volumeRef.current = volume;
  playModeRef.current = playMode;
  tracksRef.current = tracks;
  currentIndexRef.current = currentIndex;
  isPlayingRef.current = isPlaying;

  // Keep default volume/mode in sync when user has no local override.
  useEffect(() => {
    setVolumeState(readStoredVolume(configuredDefaultVolume));
  }, [configuredDefaultVolume]);

  useEffect(() => {
    setPlayModeState(readStoredPlayMode(configuredDefaultMode));
  }, [configuredDefaultMode]);

  // Hot-sync playlist edits without interrupting the currently playing track when still present.
  useEffect(() => {
    if (tracks.length === 0) {
      currentTrackIdRef.current = null;
      setCurrentIndex(0);
      return;
    }
    const existingId = currentTrackIdRef.current;
    if (existingId) {
      const nextIdx = tracks.findIndex((track) => track.id === existingId);
      if (nextIdx >= 0) {
        setCurrentIndex(nextIdx);
        return;
      }
    }
    const initialIdx = playModeRef.current === "random" ? Math.floor(Math.random() * tracks.length) : 0;
    currentTrackIdRef.current = tracks[initialIdx]?.id ?? null;
    setCurrentIndex(initialIdx);
  }, [tracks]);

  const ensureAudioElement = useCallback((): HTMLAudioElement => {
    if (!audioRef.current) {
      const audio = new Audio();
      audio.preload = "metadata";
      audio.volume = 0;
      audioRef.current = audio;
    }
    return audioRef.current;
  }, []);

  const ensureAnalyser = useCallback(async (audio: HTMLAudioElement, audioUrl: string, allowConnect: boolean) => {
    const pageOrigin = typeof window !== "undefined" ? window.location.origin : "";
    const corsSafe = canUseWebAudioAnalyser(audioUrl, pageOrigin);
    if (!corsSafe) {
      analyserUsableRef.current = false;
      return;
    }

    const AudioCtxCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtxCtor) {
      analyserUsableRef.current = false;
      return;
    }

    try {
      if (!audioCtxRef.current) {
        if (!allowConnect) {
          analyserUsableRef.current = false;
          return;
        }
        audioCtxRef.current = new AudioCtxCtor();
      }
      if (audioCtxRef.current.state === "suspended") {
        await audioCtxRef.current.resume().catch(() => undefined);
      }
      // Critical: NEVER connect createMediaElementSource while AudioContext is suspended,
      // otherwise Chromium detaches <audio> from hardware output and mutes playback completely.
      if (audioCtxRef.current.state !== "running") {
        analyserUsableRef.current = false;
        return;
      }
      if (!sourceNodeConnectedRef.current) {
        const source = audioCtxRef.current.createMediaElementSource(audio);
        const analyser = audioCtxRef.current.createAnalyser();
        analyser.fftSize = 2048;
        analyser.smoothingTimeConstant = 0.55;
        analyser.minDecibels = -84;
        analyser.maxDecibels = -18;
        source.connect(analyser);
        analyser.connect(audioCtxRef.current.destination);
        analyserRef.current = analyser;
        fftBufferRef.current = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        sourceNodeConnectedRef.current = true;
      }
      analyserUsableRef.current = true;
    } catch {
      analyserUsableRef.current = false;
    }
  }, []);

  const loadTrackSource = useCallback(
    (track: ResolvedBgmTrack) => {
      const audio = ensureAudioElement();
      const pageOrigin = typeof window !== "undefined" ? window.location.origin : "";
      const corsSafe = canUseWebAudioAnalyser(track.audioUrl, pageOrigin);

      // Avoid setting `crossOrigin = "anonymous"` on non-CORS third-party URLs unless
      // the element was already wired into Web Audio (in which case Chrome requires it).
      if (corsSafe) {
        audio.crossOrigin = "anonymous";
      } else if (!sourceNodeConnectedRef.current) {
        audio.removeAttribute("crossorigin");
      }

      const resolvedSrc = new URL(track.audioUrl, pageOrigin || "http://localhost").href;
      if (audio.src !== resolvedSrc) {
        audio.src = track.audioUrl;
        audio.load();
      }
      currentTrackIdRef.current = track.id;
      return audio;
    },
    [ensureAudioElement],
  );

  const startPlaybackWithFade = useCallback(
    async (track: ResolvedBgmTrack, fadeMs: number, fromUserGesture = false) => {
      const audio = loadTrackSource(track);
      setIsLoading(true);

      // Create/resume AudioContext synchronously inside user gestures so transient activation is preserved,
      // while deferring createMediaElementSource until state === "running" inside ensureAnalyser.
      if (fromUserGesture) {
        const pageOrigin = typeof window !== "undefined" ? window.location.origin : "";
        if (canUseWebAudioAnalyser(track.audioUrl, pageOrigin)) {
          const AudioCtxCtor =
            window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AudioCtxCtor && !audioCtxRef.current) {
            try {
              audioCtxRef.current = new AudioCtxCtor();
            } catch {
              // Ignore restricted AudioContext environments.
            }
          }
          if (audioCtxRef.current?.state === "suspended") {
            void audioCtxRef.current.resume().catch(() => undefined);
          }
        }
      }

      audio.muted = false;
      cancelAudioFade(audio);
      audio.volume = 0;

      let fadeStarted = false;
      const beginFade = () => {
        if (fadeStarted) {
          return;
        }
        fadeStarted = true;
        audio.removeEventListener("playing", beginFade);
        audio.removeEventListener("timeupdate", beginFade);
        setIsLoading(false);
        setIsPlaying(true);
        setNeedsGestureUnlock(false);
        consecutiveErrorsRef.current = 0;
        const target = volumeRef.current > 0 ? volumeRef.current : 0.55;
        fadeAudioVolume(audio, target, fadeMs);
      };
      audio.addEventListener("playing", beginFade, { once: true });
      audio.addEventListener("timeupdate", beginFade, { once: true });

      try {
        await audio.play();
        if (fromUserGesture) {
          bootUnlockAtRef.current = Date.now();
        }
        // Only wire Web Audio AnalyserNode after playback succeeds and inside a running AudioContext.
        void ensureAnalyser(audio, track.audioUrl, fromUserGesture);
        if (!audio.paused) {
          beginFade();
        }
        return true;
      } catch {
        audio.removeEventListener("playing", beginFade);
        audio.removeEventListener("timeupdate", beginFade);
        cancelAudioFade(audio);
        audio.volume = 0;
        audio.pause();
        setIsLoading(false);
        setIsPlaying(false);
        return false;
      }
    },
    [ensureAnalyser, loadTrackSource],
  );

  const pickNextIndex = useCallback((direction: 1 | -1): number => {
    const list = tracksRef.current;
    if (list.length <= 1) {
      return 0;
    }
    const mode = playModeRef.current;
    if (mode === "random") {
      let next = Math.floor(Math.random() * list.length);
      if (next === currentIndexRef.current) {
        next = (next + 1) % list.length;
      }
      return next;
    }
    return (currentIndexRef.current + direction + list.length) % list.length;
  }, []);

  const playTrackAt = useCallback(
    (index: number) => {
      const list = tracksRef.current;
      if (list.length === 0) {
        return;
      }
      const safeIndex = ((index % list.length) + list.length) % list.length;
      const track = list[safeIndex];
      if (!track) {
        return;
      }
      writeUserPausedPreference(false);
      setCurrentIndex(safeIndex);
      setCurrentTime(0);
      setDuration(0);

      const audio = ensureAudioElement();
      if (!audio.paused && audio.volume > 0.01) {
        fadeAudioVolume(audio, 0, BGM_SWITCH_FADE_MS, () => {
          void startPlaybackWithFade(track, BGM_PLAY_FADE_MS, true);
        });
      } else {
        void startPlaybackWithFade(track, BGM_PLAY_FADE_MS, true);
      }
    },
    [ensureAudioElement, startPlaybackWithFade],
  );

  const nextTrack = useCallback(() => {
    playTrackAt(pickNextIndex(1));
  }, [pickNextIndex, playTrackAt]);

  const prevTrack = useCallback(() => {
    playTrackAt(pickNextIndex(-1));
  }, [pickNextIndex, playTrackAt]);

  const unlockAndPlay = useCallback(() => {
    const track = tracksRef.current[currentIndexRef.current];
    if (!track || !enabled) {
      return;
    }
    writeUserPausedPreference(false);
    setNeedsGestureUnlock(false);
    void startPlaybackWithFade(track, BGM_BOOT_FADE_MS, true);
  }, [enabled, startPlaybackWithFade]);

  const togglePlay = useCallback(() => {
    if (!enabled) {
      return;
    }
    // Debounce right after a capture-phase gesture unlock so clicking the disc to wake audio doesn't immediately pause it.
    if (Date.now() - bootUnlockAtRef.current < UNLOCK_DEBOUNCE_MS) {
      return;
    }
    const audio = ensureAudioElement();
    const track = tracksRef.current[currentIndexRef.current];
    if (!track) {
      return;
    }
    if (!audio.paused) {
      writeUserPausedPreference(true);
      setNeedsGestureUnlock(false);
      setIsPlaying(false);
      fadeAudioVolume(audio, 0, BGM_PAUSE_FADE_MS, () => {
        audio.pause();
      });
    } else {
      writeUserPausedPreference(false);
      void startPlaybackWithFade(track, BGM_PLAY_FADE_MS, true);
    }
  }, [enabled, ensureAudioElement, startPlaybackWithFade]);

  const seek = useCallback((seconds: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(seconds)) {
      return;
    }
    const maxTime = Number.isFinite(audio.duration) ? audio.duration : seconds;
    const clamped = Math.max(0, Math.min(maxTime, seconds));
    audio.currentTime = clamped;
    setCurrentTime(clamped);
  }, []);

  const setVolume = useCallback((nextVolume: number) => {
    const clamped = clampVolume(nextVolume);
    setVolumeState(clamped);
    volumeRef.current = clamped;
    try {
      window.localStorage.setItem(STORAGE_VOLUME_KEY, clamped.toString());
    } catch {
      // Ignore storage errors.
    }
    const audio = audioRef.current;
    if (audio && !audio.paused) {
      cancelAudioFade(audio);
      audio.volume = clamped;
    }
  }, []);

  const cyclePlayMode = useCallback(() => {
    setPlayModeState((prev) => {
      const next: BgmPlayMode = prev === "random" ? "sequence" : prev === "sequence" ? "single" : "random";
      try {
        window.localStorage.setItem(STORAGE_MODE_KEY, next);
      } catch {
        // Ignore storage errors.
      }
      return next;
    });
  }, []);

  // Wire persistent HTMLAudioElement events.
  useEffect(() => {
    const audio = ensureAudioElement();

    const handleTimeUpdate = () => {
      setCurrentTime(audio.currentTime || 0);
    };
    const handleLoadedMetadata = () => {
      if (Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    };
    const handleEnded = () => {
      if (playModeRef.current === "single") {
        audio.currentTime = 0;
        void audio.play().catch(() => undefined);
        return;
      }
      playTrackAt(pickNextIndex(1));
    };
    const handleError = () => {
      setIsLoading(false);
      if (!isPlayingRef.current) {
        return;
      }
      consecutiveErrorsRef.current += 1;
      if (consecutiveErrorsRef.current < MAX_CONSECUTIVE_ERRORS && tracksRef.current.length > 1) {
        playTrackAt(pickNextIndex(1));
      } else {
        setIsPlaying(false);
      }
    };

    audio.addEventListener("timeupdate", handleTimeUpdate);
    audio.addEventListener("loadedmetadata", handleLoadedMetadata);
    audio.addEventListener("durationchange", handleLoadedMetadata);
    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      audio.removeEventListener("timeupdate", handleTimeUpdate);
      audio.removeEventListener("loadedmetadata", handleLoadedMetadata);
      audio.removeEventListener("durationchange", handleLoadedMetadata);
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
    };
  }, [ensureAudioElement, pickNextIndex, playTrackAt]);

  // Stop playback cleanly if admin disables BGM.
  useEffect(() => {
    if (!enabled) {
      const audio = audioRef.current;
      if (audio) {
        cancelAudioFade(audio);
        audio.pause();
      }
      setIsPlaying(false);
      setNeedsGestureUnlock(false);
      bootAttemptedRef.current = false;
    }
  }, [enabled]);

  // Autoplay attempt + graceful first-gesture unlock when blocked by browser policy.
  useEffect(() => {
    if (!enabled || !autoplayOnInteraction || bootAttemptedRef.current || readUserPausedPreference()) {
      return;
    }
    const track = tracks[currentIndex];
    if (!track) {
      return;
    }
    bootAttemptedRef.current = true;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) {
        return;
      }
      void startPlaybackWithFade(track, BGM_BOOT_FADE_MS).then((started) => {
        if (!started && !cancelled) {
          setNeedsGestureUnlock(true);
        }
      });
    }, 450);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [autoplayOnInteraction, currentIndex, enabled, startPlaybackWithFade, tracks]);

  useEffect(() => {
    if (!needsGestureUnlock || !enabled) {
      return;
    }
    const onFirstGesture = () => {
      const track = tracksRef.current[currentIndexRef.current];
      if (!track) {
        return;
      }
      setNeedsGestureUnlock(false);
      void startPlaybackWithFade(track, BGM_BOOT_FADE_MS, true);
    };

    window.addEventListener("pointerdown", onFirstGesture, { once: true, capture: true });
    window.addEventListener("keydown", onFirstGesture, { once: true, capture: true });
    window.addEventListener("touchstart", onFirstGesture, { once: true, capture: true });
    return () => {
      window.removeEventListener("pointerdown", onFirstGesture, { capture: true });
      window.removeEventListener("keydown", onFirstGesture, { capture: true });
      window.removeEventListener("touchstart", onFirstGesture, { capture: true });
    };
  }, [enabled, needsGestureUnlock, startPlaybackWithFade]);

  // Shared 60fps audio energy sampler (deduplicated per frame timestamp; zero React re-renders).
  const sampleAudioEnergy = useCallback((frameTimeMs?: number): AudioEnergySnapshot => {
    const snap = audioEnergyRef.current;
    const now = frameTimeMs ?? performance.now();
    if (lastSampleFrameRef.current === now) {
      return snap;
    }
    lastSampleFrameRef.current = now;

    const audio = audioRef.current;
    const playing = Boolean(audio && !audio.paused && isPlayingRef.current);
    snap.active = playing;

    if (!playing) {
      // Smooth exponential decay to rest when paused.
      snap.bass *= 0.88;
      snap.mid *= 0.88;
      snap.treble *= 0.88;
      snap.beat *= 0.88;
      for (let i = 0; i < BAR_COUNT; i += 1) {
        snap.bins36[i] *= 0.85;
      }
      return snap;
    }

    const analyser = analyserRef.current;
    const fft = fftBufferRef.current;
    const sampleRate = audioCtxRef.current?.sampleRate ?? 44100;

    if (analyserUsableRef.current && analyser && fft) {
      analyser.getByteFrequencyData(fft);
      // Detect silent/tainted zero output and fall back to synthetic envelope if needed.
      let sum = 0;
      for (let i = 1; i < 64; i += 1) {
        sum += fft[i];
      }
      if (sum > 0) {
        snap.mode = "analyser";
        const nyquist = sampleRate / 2;
        const binCount = fft.length;
        const minFreq = 100;
        const maxFreq = 6500;
        const logMin = Math.log(minFreq);
        const logSpan = Math.log(maxFreq) - logMin;

        let bassAcc = 0;
        let midAcc = 0;
        let trebleAcc = 0;

        for (let i = 0; i < BAR_COUNT; i += 1) {
          const f0 = Math.exp(logMin + (logSpan * i) / BAR_COUNT);
          const f1 = Math.exp(logMin + (logSpan * (i + 1)) / BAR_COUNT);
          const b0 = Math.max(1, Math.floor((f0 / nyquist) * binCount));
          const b1 = Math.min(binCount - 1, Math.max(b0, Math.ceil((f1 / nyquist) * binCount)));
          let peak = 0;
          for (let b = b0; b <= b1; b += 1) {
            if (fft[b] > peak) {
              peak = fft[b];
            }
          }
          const normalized = Math.pow(peak / 255, 1.15);
          snap.bins36[i] = snap.bins36[i] * 0.45 + normalized * 0.55;
          if (i < 9) {
            bassAcc += snap.bins36[i];
          } else if (i < 24) {
            midAcc += snap.bins36[i];
          } else {
            trebleAcc += snap.bins36[i];
          }
        }
        snap.bass = bassAcc / 9;
        snap.mid = midAcc / 15;
        snap.treble = trebleAcc / 12;
        snap.beat = snap.beat * 0.72 + Math.min(1, snap.bass * 1.25) * 0.28;
        return snap;
      }
    }

    // Synthetic 92 BPM kick/swell envelope for non-CORS external audio URLs.
    snap.mode = "synthetic";
    const t = now * 0.001;
    const bpmPhase = (t * (92 / 60)) % 1;
    const kick = Math.exp(-bpmPhase * 6.5);
    const swell = 0.5 + 0.5 * Math.sin(t * 1.4);
    for (let i = 0; i < BAR_COUNT; i += 1) {
      const ratio = i / (BAR_COUNT - 1);
      const wave = 0.42 + 0.36 * Math.sin(t * (2.6 + ratio * 3.1) + i * 0.55);
      const lowBoost = (1 - ratio) * kick * 0.55;
      const target = Math.max(0.08, Math.min(1, wave * (0.55 + 0.35 * swell) + lowBoost));
      snap.bins36[i] = snap.bins36[i] * 0.6 + target * 0.4;
    }
    snap.bass = Math.min(1, 0.25 + kick * 0.72);
    snap.mid = 0.32 + 0.25 * swell;
    snap.treble = 0.24 + 0.2 * (0.5 + 0.5 * Math.cos(t * 3.2));
    snap.beat = snap.beat * 0.75 + snap.bass * 0.25;
    return snap;
  }, []);

  const currentTrack = tracks[currentIndex] ?? null;

  const value = useMemo<AudioEngineContextValue>(
    () => ({
      enabled,
      tracks,
      currentTrack,
      currentIndex,
      isPlaying,
      isLoading,
      needsGestureUnlock,
      currentTime,
      duration,
      volume,
      playMode,
      audioEnergyRef,
      sampleAudioEnergy,
      togglePlay,
      unlockAndPlay,
      playTrackAt,
      nextTrack,
      prevTrack,
      seek,
      setVolume,
      cyclePlayMode,
    }),
    [
      currentIndex,
      currentTime,
      currentTrack,
      cyclePlayMode,
      duration,
      enabled,
      isLoading,
      isPlaying,
      needsGestureUnlock,
      nextTrack,
      playMode,
      playTrackAt,
      prevTrack,
      sampleAudioEnergy,
      seek,
      setVolume,
      togglePlay,
      tracks,
      unlockAndPlay,
      volume,
    ],
  );

  return <AudioEngineContext.Provider value={value}>{children}</AudioEngineContext.Provider>;
}

export function useOptionalAudioEngine(): AudioEngineContextValue | null {
  return useContext(AudioEngineContext);
}

export function useAudioEngine(): AudioEngineContextValue {
  const ctx = useContext(AudioEngineContext);
  if (!ctx) {
    throw new Error("useAudioEngine must be used within an AudioEngineProvider");
  }
  return ctx;
}
