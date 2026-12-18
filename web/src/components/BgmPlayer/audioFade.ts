/** -80 dB perceptual floor used for logarithmic audio fade curves. */
export const BGM_FADE_FLOOR = 0.0001;
export const BGM_BOOT_FADE_MS = 1500;
export const BGM_PLAY_FADE_MS = 520;
export const BGM_PAUSE_FADE_MS = 420;
export const BGM_SWITCH_FADE_MS = 180;

interface FadeState {
  token: number;
  timerId: number | null;
}

const fadeStates = new WeakMap<HTMLAudioElement, FadeState>();

function getFadeState(audio: HTMLAudioElement): FadeState {
  let state = fadeStates.get(audio);
  if (!state) {
    state = { token: 0, timerId: null };
    fadeStates.set(audio, state);
  }
  return state;
}

/** Clamp a scalar volume value into the valid HTMLMediaElement range `[0, 1]`. */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.max(0, Math.min(1, value));
}

/**
 * Perceptually smooth logarithmic interpolation between two volume levels.
 * Human hearing responds roughly logarithmically to amplitude, so linear fades jump abruptly near zero.
 */
export function computeLogVolume(from: number, to: number, progress: number): number {
  const k = Math.max(0, Math.min(1, progress));
  const safeTo = clampVolume(to);
  if (k >= 1) {
    return safeTo;
  }
  const safeFrom = clampVolume(from);
  if (k <= 0) {
    return safeFrom;
  }
  const logFrom = Math.log(Math.max(safeFrom, BGM_FADE_FLOOR));
  const logTo = Math.log(Math.max(safeTo, BGM_FADE_FLOOR));
  const interpolated = Math.exp(logFrom + (logTo - logFrom) * k);
  return safeTo === 0 && interpolated <= BGM_FADE_FLOOR * 1.1 ? 0 : clampVolume(interpolated);
}

/** Cancel any active fade loop on the given audio element. */
export function cancelAudioFade(audio: HTMLAudioElement): void {
  const state = getFadeState(audio);
  state.token += 1;
  if (state.timerId !== null) {
    window.clearInterval(state.timerId);
    state.timerId = null;
  }
}

/**
 * Smoothly ramps `audio.volume` from its current value to `targetVolume` using a logarithmic curve.
 */
export function fadeAudioVolume(audio: HTMLAudioElement, targetVolume: number, durationMs: number, onComplete?: () => void): number {
  const state = getFadeState(audio);
  cancelAudioFade(audio);
  const token = state.token;
  const startVolume = clampVolume(audio.volume);
  const endVolume = clampVolume(targetVolume);

  if (durationMs <= 0 || Math.abs(endVolume - startVolume) < 0.0005) {
    audio.volume = endVolume;
    onComplete?.();
    return token;
  }

  const startedAt = performance.now();
  const stepMs = 20;

  state.timerId = window.setInterval(() => {
    if (state.token !== token) {
      if (state.timerId !== null) {
        window.clearInterval(state.timerId);
        state.timerId = null;
      }
      return;
    }
    const elapsed = performance.now() - startedAt;
    const progress = Math.min(1, elapsed / durationMs);
    audio.volume = computeLogVolume(startVolume, endVolume, progress);
    if (progress >= 1) {
      if (state.timerId !== null) {
        window.clearInterval(state.timerId);
        state.timerId = null;
      }
      onComplete?.();
    }
  }, stepMs);

  return token;
}

/**
 * Determines whether connecting an audio URL to Web Audio `createMediaElementSource` with
 * `crossOrigin = "anonymous"` is safe. Same-origin, relative, and blob URLs always allow
 * AnalyserNode sampling without risking Chrome's cross-origin silence behavior.
 */
export function canUseWebAudioAnalyser(audioUrl: string, pageOrigin: string): boolean {
  const trimmed = audioUrl.trim();
  if (!trimmed) {
    return false;
  }
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return true;
  }
  if (trimmed.startsWith("blob:")) {
    return true;
  }
  try {
    const parsed = new URL(trimmed, pageOrigin);
    return parsed.origin === pageOrigin;
  } catch {
    return false;
  }
}
