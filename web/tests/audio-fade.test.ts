import { describe, expect, it } from "vitest";
import { BGM_FADE_FLOOR, canUseWebAudioAnalyser, clampVolume, computeLogVolume } from "@/components/BgmPlayer/audioFade";

describe("audioFade", () => {
  it("clamps invalid and out-of-range volumes", () => {
    expect(clampVolume(-0.4)).toBe(0);
    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(Number.NaN)).toBe(0);
    expect(clampVolume(0.65)).toBe(0.65);
  });

  it("interpolates logarithmically so early ramp stays gentle", () => {
    const half = computeLogVolume(0, 1, 0.5);
    expect(half).toBeCloseTo(Math.sqrt(BGM_FADE_FLOOR), 4);
    expect(half).toBeLessThan(0.05);
    expect(computeLogVolume(0, 0.8, 0)).toBe(0);
    expect(computeLogVolume(0, 0.8, 1)).toBe(0.8);
    expect(computeLogVolume(0.8, 0, 1)).toBe(0);
  });

  it("allows Web Audio analyser only for same-origin, relative, and blob audio URLs", () => {
    expect(canUseWebAudioAnalyser("/file/attachments/abc/song.mp3", "https://notes.example.com")).toBe(true);
    expect(canUseWebAudioAnalyser("https://notes.example.com/media/a.mp3", "https://notes.example.com")).toBe(true);
    expect(canUseWebAudioAnalyser("blob:https://notes.example.com/123", "https://notes.example.com")).toBe(true);
    expect(canUseWebAudioAnalyser("https://cdn.other.com/song.mp3", "https://notes.example.com")).toBe(false);
    expect(canUseWebAudioAnalyser("//cdn.other.com/song.mp3", "https://notes.example.com")).toBe(false);
  });
});
