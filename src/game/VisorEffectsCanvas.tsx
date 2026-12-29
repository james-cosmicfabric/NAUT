import { MutableRefObject, useEffect, useRef } from 'react';
import { FieldTool, ResolvedWeatherState } from '../types/naut';

interface VisorEffectsCanvasProps {
  weather: ResolvedWeatherState;
  isSheltered: boolean;
  activeTool: FieldTool;
  rainbowStrength: number;
  lightningFlashRef: MutableRefObject<number>;
  shutterFlashRef: MutableRefObject<number>;
  viewfinderLockLabel: string | null;
}

interface Drop {
  x: number;
  y: number;
  r: number;
  vy: number;
  vx: number;
  alpha: number;
  trail: number;
}

/**
 * Full-screen pointer-events-none Canvas2D sensory overlay updated at 60fps via rAF:
 * - Realistic raindrops beading/streaking across lens when exposed in rain (drains under shelter!)
 * - Subtle crystalline frost vignette in sub-zero snowstorms
 * - Lightning atmospheric flash veil synced to 3D StormFXSystem
 * - 35mm optical viewfinder reticle + phenomenon lock banner when Camera tool [4] is active
 */
export function VisorEffectsCanvas({
  weather,
  isSheltered,
  activeTool,
  rainbowStrength,
  lightningFlashRef,
  shutterFlashRef,
  viewfinderLockLabel,
}: VisorEffectsCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dropsRef = useRef<Drop[]>([]);
  const frostRef = useRef(0);

  const propsRef = useRef({
    weather,
    isSheltered,
    activeTool,
    rainbowStrength,
    viewfinderLockLabel,
  });
  propsRef.current = { weather, isSheltered, activeTool, rainbowStrength, viewfinderLockLabel };

  useEffect(() => {
    let raf = 0;
    let lastTs = performance.now();

    const loop = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;

      const canvas = canvasRef.current;
      if (canvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = window.innerWidth;
        const h = window.innerHeight;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          ctx.clearRect(0, 0, w, h);

          const p = propsRef.current;
          const rain = p.weather.effectiveRainIntensity;
          const snow = p.weather.effectiveSnowIntensity;
          const exposed = !p.isSheltered;

          // 1. Raindrops on lens
          const drops = dropsRef.current;
          const windPush = (p.weather.windSpeedKmh / 45) * 45;
          if (exposed && rain > 0.06) {
            const targetMax = Math.floor(14 + rain * 52);
            if (drops.length < targetMax && Math.random() < rain * 0.85) {
              drops.push({
                x: Math.random() * w,
                y: Math.random() * h * 0.92,
                r: 2.2 + Math.random() * (3.6 + rain * 2.5),
                vy: 14 + Math.random() * 44,
                vx: (Math.random() - 0.5) * 14 + windPush * 0.2,
                alpha: 0.22 + Math.random() * 0.34,
                trail: 1.5 + Math.random() * 2.2,
              });
            }
          }

          for (let i = drops.length - 1; i >= 0; i--) {
            const d = drops[i];
            d.y += d.vy * dt * (p.isSheltered ? 1.8 : 1.0);
            d.x += d.vx * dt;
            if (p.isSheltered || rain <= 0.06) {
              d.alpha -= dt * 0.42;
            } else {
              d.alpha -= dt * 0.05;
            }
            if (d.alpha <= 0.01 || d.y > h + 30) {
              drops.splice(i, 1);
              continue;
            }

            // Elongated water bead + soft refraction highlight
            ctx.save();
            ctx.translate(d.x, d.y);
            ctx.globalAlpha = Math.max(0, d.alpha);

            // Faint vertical streak trail
            const tg = ctx.createLinearGradient(0, -d.r * d.trail * 2.2, 0, d.r);
            tg.addColorStop(0, 'rgba(200, 224, 240, 0)');
            tg.addColorStop(1, 'rgba(215, 232, 245, 0.22)');
            ctx.strokeStyle = tg;
            ctx.lineWidth = d.r * 0.72;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(0, -d.r * d.trail * 2.2);
            ctx.lineTo(0, 0);
            ctx.stroke();

            // Lens bead body
            ctx.fillStyle = 'rgba(185, 215, 235, 0.16)';
            ctx.strokeStyle = 'rgba(235, 246, 255, 0.42)';
            ctx.lineWidth = 0.85;
            ctx.beginPath();
            ctx.ellipse(0, 0, d.r, d.r * 1.28, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Top specular glint
            ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
            ctx.beginPath();
            ctx.arc(-d.r * 0.28, -d.r * 0.38, Math.max(0.9, d.r * 0.26), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          }

          // 2. Subtle crystalline frost vignette in sub-zero snowstorms
          const frostTarget =
            exposed && p.weather.temperatureC <= 0 && snow > 0.25
              ? Math.min(0.68, snow * 0.72)
              : 0;
          frostRef.current += (frostTarget - frostRef.current) * Math.min(1, dt * 1.2);
          if (frostRef.current > 0.02) {
            const fg = ctx.createRadialGradient(
              w * 0.5,
              h * 0.5,
              Math.min(w, h) * 0.32,
              w * 0.5,
              h * 0.5,
              Math.hypot(w, h) * 0.58
            );
            fg.addColorStop(0, 'rgba(220, 238, 255, 0)');
            fg.addColorStop(0.75, `rgba(210, 232, 250, ${(frostRef.current * 0.18).toFixed(3)})`);
            fg.addColorStop(1, `rgba(225, 242, 255, ${(frostRef.current * 0.52).toFixed(3)})`);
            ctx.fillStyle = fg;
            ctx.fillRect(0, 0, w, h);
          }

          // 3. Lightning flash veil
          if (lightningFlashRef.current > 0.01) {
            ctx.fillStyle = `rgba(218, 238, 255, ${(lightningFlashRef.current * 0.36).toFixed(3)})`;
            ctx.fillRect(0, 0, w, h);
            lightningFlashRef.current = Math.max(0, lightningFlashRef.current - dt * 3.4);
          }

          // 4. 35mm Storm Camera optical viewfinder
          if (p.activeTool === 'camera') {
            const padX = Math.max(64, w * 0.14);
            const padY = Math.max(64, h * 0.14);
            const fw = w - padX * 2;
            const fh = h - padY * 2;
            const locked = Boolean(p.viewfinderLockLabel);
            const frameColor = locked ? 'rgba(255, 198, 108, 0.92)' : 'rgba(244, 241, 234, 0.62)';

            // Subtle outer matte
            ctx.fillStyle = 'rgba(5, 8, 12, 0.28)';
            ctx.fillRect(0, 0, w, padY);
            ctx.fillRect(0, h - padY, w, padY);
            ctx.fillRect(0, padY, padX, fh);
            ctx.fillRect(w - padX, padY, padX, fh);

            // Corner brackets
            const br = 28;
            ctx.strokeStyle = frameColor;
            ctx.lineWidth = locked ? 2.2 : 1.5;
            const corners: Array<[number, number, number, number]> = [
              [padX, padY, 1, 1],
              [w - padX, padY, -1, 1],
              [padX, h - padY, 1, -1],
              [w - padX, h - padY, -1, -1],
            ];
            for (const [cx, cy, dx, dy] of corners) {
              ctx.beginPath();
              ctx.moveTo(cx + dx * br, cy);
              ctx.lineTo(cx, cy);
              ctx.lineTo(cx, cy + dy * br);
              ctx.stroke();
            }

            // Rule-of-thirds subtle crosshair
            ctx.strokeStyle = 'rgba(244, 241, 234, 0.16)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(w / 2 - 14, h / 2);
            ctx.lineTo(w / 2 + 14, h / 2);
            ctx.moveTo(w / 2, h / 2 - 14);
            ctx.lineTo(w / 2, h / 2 + 14);
            ctx.stroke();

            // Corner telemetry text
            ctx.font = '500 11px "IBM Plex Mono", monospace';
            ctx.fillStyle = 'rgba(244, 241, 234, 0.85)';
            ctx.fillText('REC ● 35MM RAW', padX + 12, padY - 10);
            ctx.fillText(
              `ISO ${p.weather.isDayFlag ? '200' : '1600'} · ${Math.round(p.weather.windSpeedKmh)} KM/H`,
              w - padX - 150,
              padY - 10
            );

            // Phenomenon lock indicator badge
            if (p.viewfinderLockLabel) {
              ctx.font = '600 11px "IBM Plex Mono", monospace';
              const text = p.viewfinderLockLabel;
              const tw = ctx.measureText(text).width + 24;
              const bx = w / 2 - tw / 2;
              const by = padY + 14;
              ctx.fillStyle = 'rgba(18, 22, 26, 0.84)';
              ctx.fillRect(bx, by, tw, 24);
              ctx.strokeStyle = 'rgba(255, 198, 108, 0.82)';
              ctx.lineWidth = 1;
              ctx.strokeRect(bx, by, tw, 24);
              ctx.fillStyle = '#ffd58a';
              ctx.fillText(text, bx + 12, by + 16);
            }
          }

          // 5. Crisp white camera shutter flash
          if (shutterFlashRef.current > 0.01) {
            ctx.fillStyle = `rgba(255, 252, 246, ${(shutterFlashRef.current * 0.88).toFixed(3)})`;
            ctx.fillRect(0, 0, w, h);
            shutterFlashRef.current = Math.max(0, shutterFlashRef.current - dt * 4.5);
          }
        }
      }

      raf = window.requestAnimationFrame(loop);
    };

    raf = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(raf);
  }, [lightningFlashRef, shutterFlashRef]);

  return (
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-15"
      style={{ zIndex: 15 }}
      aria-hidden="true"
    />
  );
}
