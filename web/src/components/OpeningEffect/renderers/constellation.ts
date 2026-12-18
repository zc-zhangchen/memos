import type { OpeningEffectRenderContext, OpeningEffectRenderer, ResolvedThemeKind } from "./types";

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  depth: number;
  phase: number;
}

interface RippleWave {
  radius: number;
  alpha: number;
}

interface ConstellationPalette {
  bgTop: string;
  bgBottom: string;
  nodeRgb: string;
  accentRgb: string;
  linkRgb: string;
}

const PALETTES: Record<ResolvedThemeKind, ConstellationPalette> = {
  dark: {
    bgTop: "#090d1a",
    bgBottom: "#11182c",
    nodeRgb: "216, 228, 255",
    accentRgb: "129, 140, 248",
    linkRgb: "125, 211, 252",
  },
  light: {
    bgTop: "#eef4f8",
    bgBottom: "#f9fbfc",
    nodeRgb: "51, 84, 118",
    accentRgb: "59, 130, 246",
    linkRgb: "71, 114, 168",
  },
  paper: {
    bgTop: "#efe4d7",
    bgBottom: "#f6eee5",
    nodeRgb: "92, 68, 48",
    accentRgb: "180, 108, 56",
    linkRgb: "128, 98, 72",
  },
};

/**
 * Thought Constellation renderer: depth-weighted starlight nodes blooming from center
 * with synaptic links, cursor gravity, and beat-triggered shockwave ripples.
 */
export function createConstellationRenderer(): OpeningEffectRenderer {
  let particles: StarParticle[] = [];
  let ripples: RippleWave[] = [];
  let prevBeat = 0;
  let lastWidth = 0;
  let lastHeight = 0;

  const seedParticles = (width: number, height: number) => {
    lastWidth = width;
    lastHeight = height;
    const targetCount = Math.max(48, Math.min(135, Math.floor((width * height) / 7200)));
    particles = Array.from({ length: targetCount }, (_, i) => {
      const depth = 0.45 + ((i * 37) % 100) / 140;
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 26 * depth,
        vy: (Math.random() - 0.5) * 26 * depth,
        size: 1.1 + depth * 1.9,
        depth,
        phase: Math.random() * Math.PI * 2,
      };
    });
  };

  return {
    resize(width, height) {
      if (Math.abs(width - lastWidth) > 40 || Math.abs(height - lastHeight) > 40 || particles.length === 0) {
        seedParticles(width, height);
      }
    },
    render(rc: OpeningEffectRenderContext) {
      const { ctx, width, height, timeSec, dtSec, theme, energy, pointer, reveal, exit, reducedMotion } = rc;
      if (particles.length === 0) {
        seedParticles(width, height);
      }
      const palette = PALETTES[theme];
      const cx = width * 0.5;
      const cy = height * 0.5;
      const easeReveal = 1 - Math.pow(1 - Math.min(1, Math.max(0, reveal)), 3);
      const warp = Math.min(1, Math.max(0, exit));

      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, 0, height);
      bg.addColorStop(0, palette.bgTop);
      bg.addColorStop(1, palette.bgBottom);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Spawn ripple on beat peaks
      if (!reducedMotion && energy.active && energy.beat > 0.42 && energy.beat - prevBeat > 0.03 && ripples.length < 4) {
        ripples.push({ radius: 18, alpha: 0.45 });
      }
      prevBeat = energy.beat;

      // Draw expanding beat ripples
      const maxRadius = Math.hypot(width, height) * 0.55;
      const nextRipples: RippleWave[] = [];
      for (const ripple of ripples) {
        ripple.radius += dtSec * (210 + energy.bass * 180);
        ripple.alpha *= Math.pow(0.28, dtSec);
        if (ripple.radius < maxRadius && ripple.alpha > 0.015) {
          ctx.beginPath();
          ctx.arc(cx, cy, ripple.radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(${palette.accentRgb}, ${(ripple.alpha * (1 - warp)).toFixed(3)})`;
          ctx.lineWidth = 1.4;
          ctx.stroke();
          nextRipples.push(ripple);
        }
      }
      ripples = nextRipples;

      const px = pointer.x * width;
      const py = pointer.y * height;
      const linkDist = Math.min(125, Math.max(82, width * 0.1));
      const linkDistSq = linkDist * linkDist;

      // Update positions & compute projected coordinates (bloom from center on reveal, warp outward on exit)
      const projected: Array<{ x: number; y: number; boost: number; p: StarParticle }> = [];
      const speedScale = 1 + energy.bass * 0.8;

      for (const p of particles) {
        if (!reducedMotion) {
          p.x += p.vx * dtSec * speedScale;
          p.y += p.vy * dtSec * speedScale;
          if (p.x < -16) p.x = width + 16;
          if (p.x > width + 16) p.x = -16;
          if (p.y < -16) p.y = height + 16;
          if (p.y > height + 16) p.y = -16;

          if (pointer.active) {
            const dx = px - p.x;
            const dy = py - p.y;
            const distSq = dx * dx + dy * dy;
            if (distSq > 25 && distSq < 26000) {
              const pull = (1 - Math.sqrt(distSq) / 162) * 18 * dtSec;
              p.x += (dx / Math.sqrt(distSq)) * pull;
              p.y += (dy / Math.sqrt(distSq)) * pull;
            }
          }
        }

        const scaleFactor = (0.15 + 0.85 * easeReveal) * (1 + warp * 1.8 * p.depth);
        const rx = cx + (p.x - cx) * scaleFactor;
        const ry = cy + (p.y - cy) * scaleFactor;
        let boost = 0;
        const distCenter = Math.hypot(rx - cx, ry - cy);
        for (const ripple of ripples) {
          const band = Math.abs(distCenter - ripple.radius);
          if (band < 36) {
            boost = Math.max(boost, (1 - band / 36) * ripple.alpha * 1.4);
          }
        }
        projected.push({ x: rx, y: ry, boost, p });
      }

      // Draw synaptic lines between neighboring particles
      ctx.lineWidth = 0.85;
      for (let i = 0; i < projected.length; i += 1) {
        const a = projected[i];
        for (let j = i + 1; j < projected.length; j += 1) {
          const b = projected[j];
          const dx = a.x - b.x;
          const dy = a.y - b.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < linkDistSq) {
            const ratio = 1 - Math.sqrt(d2) / linkDist;
            const alpha = ratio * (0.24 + energy.mid * 0.22 + (a.boost + b.boost) * 0.35) * easeReveal * (1 - warp);
            ctx.strokeStyle = `rgba(${palette.linkRgb}, ${Math.min(0.8, alpha).toFixed(3)})`;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        }
      }

      // Draw nodes (and warp streaks on Splash Gate exit)
      for (const item of projected) {
        const twinkle = 0.6 + 0.4 * Math.sin(timeSec * (1.8 + item.p.depth) + item.p.phase);
        const alpha = Math.min(1, (0.45 + twinkle * 0.4 + energy.treble * 0.25 + item.boost) * easeReveal * (1 - warp * 0.85));
        const radius = item.p.size * (1 + energy.beat * 0.22 + item.boost * 0.5);

        if (warp > 0.02) {
          const prevScale = 1 + Math.max(0, warp - 0.14) * 1.8 * item.p.depth;
          const tx = cx + (item.p.x - cx) * prevScale;
          const ty = cy + (item.p.y - cy) * prevScale;
          ctx.strokeStyle = `rgba(${palette.nodeRgb}, ${alpha.toFixed(3)})`;
          ctx.lineWidth = radius;
          ctx.beginPath();
          ctx.moveTo(tx, ty);
          ctx.lineTo(item.x, item.y);
          ctx.stroke();
        } else {
          ctx.fillStyle =
            item.boost > 0.18 ? `rgba(${palette.accentRgb}, ${alpha.toFixed(3)})` : `rgba(${palette.nodeRgb}, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(item.x, item.y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    },
  };
}
