import type { OpeningEffectRenderContext, OpeningEffectRenderer, ResolvedThemeKind } from "./types";

interface ZenPalette {
  skyTop: string;
  skyBottom: string;
  celestial: string;
  celestialHalo: string;
  ridges: [string, string, string, string, string];
  mist: string;
}

const PALETTES: Record<ResolvedThemeKind, ZenPalette> = {
  dark: {
    skyTop: "#0e1520",
    skyBottom: "#1b2736",
    celestial: "rgba(232, 240, 250, 0.88)",
    celestialHalo: "rgba(162, 198, 224, 0.22)",
    ridges: ["#1b2c3d", "#162534", "#121f2c", "#0e1823", "#0a111a"],
    mist: "rgba(182, 212, 232, 0.08)",
  },
  light: {
    skyTop: "#d7e8e2",
    skyBottom: "#f2f7f4",
    celestial: "rgba(244, 180, 122, 0.9)",
    celestialHalo: "rgba(244, 180, 122, 0.26)",
    ridges: ["#b7cfc7", "#97b8ae", "#769c91", "#577e74", "#3d6259"],
    mist: "rgba(255, 255, 255, 0.28)",
  },
  paper: {
    skyTop: "#e6d8c3",
    skyBottom: "#f5ede4",
    celestial: "rgba(210, 126, 78, 0.84)",
    celestialHalo: "rgba(218, 152, 96, 0.25)",
    ridges: ["#cfbda7", "#b59f87", "#967e67", "#745e4b", "#503f32"],
    mist: "rgba(251, 246, 240, 0.34)",
  },
};

function ridgeNoise(x: number, seed: number): number {
  return (
    Math.sin(x * 1.15 + seed) * 0.5 +
    Math.sin(x * 2.45 - seed * 1.7) * 0.28 +
    Math.cos(x * 4.6 + seed * 0.8) * 0.14 +
    Math.sin(x * 8.2 - seed * 2.1) * 0.08
  );
}

/**
 * Zen Ink Soundscape renderer: five parallax mountain ridges and a breathing sun/moon
 * that subtly ripple with treble (distant peaks), mid (middle range), and bass (near shore).
 */
export function createZenInkRenderer(): OpeningEffectRenderer {
  let drift = 0;

  return {
    render(rc: OpeningEffectRenderContext) {
      const { ctx, width, height, dtSec, theme, energy, pointer, reveal, exit, reducedMotion } = rc;
      const palette = PALETTES[theme];

      if (!reducedMotion) {
        drift += dtSec * (0.28 + energy.mid * 0.35);
      }
      const easeReveal = 1 - Math.pow(1 - Math.min(1, Math.max(0, reveal)), 3);
      const fadeOut = 1 - Math.min(1, Math.max(0, exit));

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, height);
      sky.addColorStop(0, palette.skyTop);
      sky.addColorStop(1, palette.skyBottom);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      ctx.save();
      ctx.globalAlpha = fadeOut;

      // Breathing sun / moon with gentle halo
      const px = pointer.active ? (pointer.x - 0.5) * 18 : 0;
      const py = pointer.active ? (pointer.y - 0.5) * 10 : 0;
      const sunX = width * 0.74 - px * 0.5;
      const sunY = height * (0.34 - 0.06 * easeReveal) - py * 0.4;
      const sunR = Math.min(width, height) * (0.075 + energy.beat * 0.012);

      const halo = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 3.8);
      halo.addColorStop(0, palette.celestialHalo);
      halo.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * 3.8, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.celestial;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR * easeReveal, 0, Math.PI * 2);
      ctx.fill();

      // 5 parallax ridges (0 = furthest, 4 = nearest)
      const steps = 48;
      for (let layer = 0; layer < 5; layer += 1) {
        const layerReveal = Math.min(1, Math.max(0, (reveal - layer * 0.08) / 0.68));
        const easedLayer = 1 - Math.pow(1 - layerReveal, 3);
        const riseOffset = (1 - easedLayer) * height * 0.24;

        const baseY = height * (0.48 + layer * 0.095) + riseOffset;
        const baseAmp = height * (0.085 - layer * 0.008);
        const audioBand = layer <= 1 ? energy.treble : layer <= 3 ? energy.mid : energy.bass;
        const parallaxX = px * (0.35 + layer * 0.4);
        const speed = drift * (0.25 + layer * 0.14);

        ctx.beginPath();
        ctx.moveTo(0, height);
        for (let i = 0; i <= steps; i += 1) {
          const u = i / steps;
          const x = u * width;
          const binIdx = Math.min(energy.bins36.length - 1, Math.floor(u * (energy.bins36.length - 1)));
          const localBin = energy.active ? (energy.bins36[binIdx] ?? 0) : 0;
          const n = ridgeNoise(u * (3.6 + layer * 0.7) + speed + parallaxX * 0.004, layer * 2.3 + 1.1);
          const audioLift = (audioBand * 0.65 + localBin * 0.35) * height * 0.055 * Math.sin(u * Math.PI);
          const y = baseY - n * baseAmp - audioLift;
          ctx.lineTo(x, y);
        }
        ctx.lineTo(width, height);
        ctx.closePath();
        ctx.fillStyle = palette.ridges[layer];
        ctx.fill();

        // Thin drifting mist ribbon between mountain layers
        if (layer === 1 || layer === 3) {
          const mistGrad = ctx.createLinearGradient(0, baseY - 22, 0, baseY + 34);
          mistGrad.addColorStop(0, "rgba(0, 0, 0, 0)");
          mistGrad.addColorStop(0.5, palette.mist);
          mistGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
          ctx.fillStyle = mistGrad;
          ctx.fillRect(0, baseY - 22, width, 56);
        }
      }

      ctx.restore();
    },
  };
}
