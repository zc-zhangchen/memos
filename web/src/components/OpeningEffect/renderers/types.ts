import type { AudioEnergySnapshot } from "@/contexts/AudioEngineContext";
import { InstanceSetting_GeneralSetting_OpeningEffectStyle } from "@/types/proto/api/instance_service_pb";

export type OpeningEffectStyleKey = "aurora" | "constellation" | "zen_ink";
export type ResolvedThemeKind = "light" | "dark" | "paper";

export interface OpeningPointerState {
  /** Normalized horizontal coordinate [0..1]. */
  x: number;
  /** Normalized vertical coordinate [0..1]. */
  y: number;
  active: boolean;
}

export interface OpeningEffectRenderContext {
  ctx: CanvasRenderingContext2D;
  width: number;
  height: number;
  timeSec: number;
  dtSec: number;
  theme: ResolvedThemeKind;
  energy: AudioEnergySnapshot;
  pointer: OpeningPointerState;
  /** 0 -> 1 opening reveal progress. */
  reveal: number;
  /** 0 -> 1 exit dissolve/warp progress (used by Splash Gate). */
  exit: number;
  reducedMotion: boolean;
}

export interface OpeningEffectRenderer {
  resize?: (width: number, height: number) => void;
  render: (rc: OpeningEffectRenderContext) => void;
}

export function resolveThemeKind(): ResolvedThemeKind {
  if (typeof document === "undefined") {
    return "light";
  }
  const attr = document.documentElement.getAttribute("data-theme");
  if (attr === "dark" || attr === "paper") {
    return attr;
  }
  return "light";
}

export function mapProtoOpeningStyle(style: InstanceSetting_GeneralSetting_OpeningEffectStyle): OpeningEffectStyleKey {
  switch (style) {
    case InstanceSetting_GeneralSetting_OpeningEffectStyle.CONSTELLATION:
      return "constellation";
    case InstanceSetting_GeneralSetting_OpeningEffectStyle.ZEN_INK:
      return "zen_ink";
    default:
      return "aurora";
  }
}
