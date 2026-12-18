import type { OpeningEffectRenderContext, OpeningEffectRenderer, ResolvedThemeKind } from "./types";

interface AuroraPalette {
  bgTop: string;
  bgBottom: string;
  ribbons: [string, string, string, string];
  orbColors: [string, string];
  blend: GlobalCompositeOperation;
}

const PALETTES: Record<ResolvedThemeKind, AuroraPalette> = {
  dark: {
    bgTop: "#0b0f1e",
    bgBottom: "#12172b",
    ribbons: ["rgba(124, 92, 255, 0.42)", "rgba(45, 212, 191, 0.34)", "rgba(99, 102, 241, 0.32)", "rgba(56, 189, 248, 0.28)"],
    orbColors: ["rgba(139, 92, 246, 0.32)", "rgba(34, 211, 238, 0.26)"],
    blend: "screen",
  },
  light: {
    bgTop: "#edf5f2",
    bgBottom: "#f8faf9",
    ribbons: ["rgba(45, 168, 152, 0.22)", "rgba(79, 134, 224, 0.2)", "rgba(139, 114, 235, 0.16)", "rgba(56, 178, 172, 0.18)"],
    orbColors: ["rgba(79, 134, 224, 0.16)", "rgba(45, 168, 152, 0.18)"],
    blend: "source-over",
  },
  paper: {
    bgTop: "#efe4d6",
    bgBottom: "#f5ede4",
    ribbons: ["rgba(198, 128, 68, 0.22)", "rgba(164, 108, 74, 0.18)", "rgba(104, 134, 128, 0.16)", "rgba(216, 162, 92, 0.2)"],
    orbColors: ["rgba(210, 142, 72, 0.2)", "rgba(116, 146, 138, 0.14)"],
    blend: "source-over",
  },
};

/**
 * Aurora Silk renderer: layered flowing silk ribbons and drifting soft orbs driven by
 * cursor pull and live low/high audio energy.
 */
export function createAuroraRenderer(): OpeningEffectRenderer {
  let flowPhase = 0;

  return {
    render(rc: OpeningEffectRenderContext) {
      const { ctx, width, height, dtSec, theme, energy, pointer, reveal, exit, reducedMotion } = rc;
      const palette = PALETTES[theme];

      if (!reducedMotion) {
        flowPhase += dtSec * (0.42 + energy.bass * 0.95);
      }
      const easeReveal = 1 - Math.pow(1 - Math.min(1, Math.max(0, reveal)), 3);
      const fadeOut = 1 - Math.min(1, Math.max(0, exit));

      // Background wash
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, palette.bgTop);
      bg.addColorStop(1, palette.bgBottom);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = 1;
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalCompositeOperation = palette.blend;
      ctx.globalAlpha = easeReveal * fadeOut;

      const px = pointer.active ? (pointer.x - 0.5) * width * 0.12 : 0;
      const py = pointer.active ? (pointer.y - 0.5) * height * 0.12 : 0;

      // Ambient drifting glow orbs
      const orbRadius = Math.max(width, height) * (0.34 + energy.beat * 0.08);
      for (let i = 0; i < 2; i += 1) {
        const ox = width * (0.28 + i * 0.44) + Math.sin(flowPhase * (0.65 + i * 0.25) + i * 2) * width * 0.12 + px * (i === 0 ? 1 : -0.8);
        const oy = height * (0.36 + i * 0.14) + Math.cos(flowPhase * 0.52 + i * 1.6) * height * 0.1 + py * 0.8;
        const grad = ctx.createRadialGradient(ox, oy, 0, ox, oy, orbRadius);
        grad.addColorStop(0, palette.orbColors[i]);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      }

      // 4 flowing silk aurora ribbons
      const segments = 28;
      for (let layer = 0; layer < 4; layer += 1) {
        const baseY = height * (0.28 + layer * 0.14) + py * (0.18 + layer * 0.12);
        const bandHeight = height * (0.16 + layer * 0.035 + energy.bass * 0.08) * easeReveal;
        const amp = height * (0.045 + layer * 0.012 + energy.mid * 0.045 + energy.treble * 0.02);
        const freq = 1.6 + layer * 0.45;
        const speed = flowPhase * (0.85 + layer * 0.18);

        const grad = ctx.createLinearGradient(0, baseY - bandHeight, 0, baseY + bandHeight);
        grad.addColorStop(0, "rgba(0, 0, 0, 0)");
        grad.addColorStop(0.5, palette.ribbons[layer]);
        grad.addColorStop(1, "rgba(0, 0, 0, 0)");

        ctx.beginPath();
        for (let s = 0; s <= segments; s += 1) {
          const u = s / segments;
          const x = u * width;
          const pointerDist = pointer.active ? Math.exp(-Math.pow((u - pointer.x) * 3.2, 2)) : 0;
          const wave =
            Math.sin(u * Math.PI * freq + speed + layer * 1.1) * amp +
            Math.cos(u * Math.PI * (freq * 1.7) - speed * 0.7) * amp * 0.45 +
            pointerDist * (pointer.y - 0.5) * height * 0.12;
          const y = baseY + wave - bandHeight * 0.5;
          if (s === 0) {
            ctx.moveTo(x, y);
          } else {
            ctx.lineTo(x, y);
          }
        }
        for (let s = segments; s >= 0; s -= 1) {
          const u = s / segments;
          const x = u * width;
          const wave =
            Math.sin(u * Math.PI * freq + speed + layer * 1.1 + 0.5) * amp * 0.85 +
            Math.cos(u * Math.PI * (freq * 1.5) - speed * 0.6) * amp * 0.35;
          ctx.lineTo(x, baseY + wave + bandHeight * 0.55);
        }
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.fill();
      }

      ctx.restore();
    },
  };
}
