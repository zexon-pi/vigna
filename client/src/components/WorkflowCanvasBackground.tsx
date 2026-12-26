import { useEffect, useRef } from 'react';

interface IsoHub {
  gx: number;
  gy: number;
  size: number;
  hasBlock: boolean;
  phase: number;
}

interface IsoBus {
  waypoints: Array<[number, number]>;
  lanes: number;
  speed: number;
  offset: number;
  tint: 'lime' | 'mint';
}

const HUBS: IsoHub[] = [
  // Primary 3D processor blocks
  { gx: 0, gy: 0, size: 22, hasBlock: true, phase: 0.0 },
  { gx: -4, gy: 1, size: 18, hasBlock: true, phase: 1.2 },
  { gx: 4, gy: -1, size: 17, hasBlock: true, phase: 2.5 },
  { gx: -2, gy: -3, size: 15, hasBlock: true, phase: 3.7 },
  { gx: 3, gy: 3, size: 16, hasBlock: true, phase: 4.8 },
  { gx: -5, gy: -4, size: 14, hasBlock: true, phase: 0.9 },
  { gx: 5, gy: 4, size: 14, hasBlock: true, phase: 2.1 },
  // Secondary & outer circuit nodes
  { gx: -6, gy: -2, size: 11, hasBlock: false, phase: 1.9 },
  { gx: 6, gy: 1, size: 12, hasBlock: false, phase: 5.3 },
  { gx: 1, gy: -5, size: 11, hasBlock: false, phase: 0.7 },
  { gx: -3, gy: 4, size: 12, hasBlock: false, phase: 3.1 },
  { gx: -8, gy: 2, size: 10, hasBlock: false, phase: 4.2 },
  { gx: 8, gy: -2, size: 10, hasBlock: false, phase: 1.5 },
  { gx: 2, gy: -7, size: 9, hasBlock: false, phase: 2.8 },
  { gx: -7, gy: -5, size: 9, hasBlock: false, phase: 5.0 },
  { gx: -1, gy: 6, size: 10, hasBlock: false, phase: 3.9 },
  { gx: 7, gy: 5, size: 9, hasBlock: false, phase: 0.4 },
];

const BUSES: IsoBus[] = [
  // Main central cross-buses (3 parallel lanes)
  { waypoints: [[-4, 1], [-1, 1], [-1, 0], [0, 0]], lanes: 3, speed: 0.00018, offset: 0.1, tint: 'lime' },
  { waypoints: [[0, 0], [2, 0], [2, -1], [4, -1]], lanes: 3, speed: 0.00016, offset: 0.45, tint: 'lime' },
  { waypoints: [[0, 0], [0, -2], [-2, -2], [-2, -3]], lanes: 2, speed: 0.00015, offset: 0.7, tint: 'mint' },
  { waypoints: [[0, 0], [0, 2], [3, 2], [3, 3]], lanes: 3, speed: 0.00017, offset: 0.25, tint: 'lime' },
  // Mid-ring interconnections
  { waypoints: [[-6, -2], [-4, -2], [-4, 1]], lanes: 2, speed: 0.00014, offset: 0.6, tint: 'mint' },
  { waypoints: [[4, -1], [6, -1], [6, 1]], lanes: 2, speed: 0.00015, offset: 0.15, tint: 'mint' },
  { waypoints: [[-2, -3], [1, -3], [1, -5]], lanes: 2, speed: 0.00013, offset: 0.8, tint: 'mint' },
  { waypoints: [[-4, 1], [-4, 4], [-3, 4]], lanes: 2, speed: 0.00014, offset: 0.35, tint: 'lime' },
  { waypoints: [[3, 3], [6, 3], [6, 1]], lanes: 2, speed: 0.00013, offset: 0.55, tint: 'mint' },
  // Extended outer & diagonal feeder circuits
  { waypoints: [[-5, -4], [-2, -4], [-2, -3]], lanes: 2, speed: 0.00014, offset: 0.22, tint: 'lime' },
  { waypoints: [[-5, -4], [-6, -4], [-6, -2]], lanes: 1, speed: 0.00012, offset: 0.67, tint: 'mint' },
  { waypoints: [[-7, -5], [-5, -5], [-5, -4]], lanes: 1, speed: 0.00013, offset: 0.41, tint: 'mint' },
  { waypoints: [[1, -5], [4, -5], [4, -1]], lanes: 2, speed: 0.00015, offset: 0.18, tint: 'lime' },
  { waypoints: [[1, -5], [2, -5], [2, -7]], lanes: 1, speed: 0.00011, offset: 0.74, tint: 'mint' },
  { waypoints: [[4, -1], [8, -1], [8, -2]], lanes: 2, speed: 0.00014, offset: 0.52, tint: 'lime' },
  { waypoints: [[6, 1], [8, 1], [8, -2]], lanes: 1, speed: 0.00012, offset: 0.09, tint: 'mint' },
  { waypoints: [[-4, 1], [-8, 1], [-8, 2]], lanes: 2, speed: 0.00015, offset: 0.63, tint: 'lime' },
  { waypoints: [[-8, 2], [-8, 4], [-3, 4]], lanes: 1, speed: 0.00012, offset: 0.29, tint: 'mint' },
  { waypoints: [[-3, 4], [-1, 4], [-1, 6]], lanes: 2, speed: 0.00014, offset: 0.85, tint: 'mint' },
  { waypoints: [[-1, 6], [3, 6], [3, 3]], lanes: 1, speed: 0.00013, offset: 0.47, tint: 'lime' },
  { waypoints: [[3, 3], [5, 3], [5, 4]], lanes: 2, speed: 0.00016, offset: 0.19, tint: 'lime' },
  { waypoints: [[5, 4], [7, 4], [7, 5]], lanes: 1, speed: 0.00012, offset: 0.71, tint: 'mint' },
];

function sampleIsoPath(
  pts: Array<[number, number]>,
  tNorm: number,
): [number, number] {
  const segLens: number[] = [];
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const len = Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
    segLens.push(len);
    total += len;
  }
  if (total === 0) return pts[0];
  let dist = Math.max(0, Math.min(1, tNorm)) * total;
  for (let i = 0; i < segLens.length; i++) {
    if (dist <= segLens[i] || i === segLens.length - 1) {
      const localT = segLens[i] > 0 ? dist / segLens[i] : 0;
      return [
        pts[i][0] + (pts[i + 1][0] - pts[i][0]) * localT,
        pts[i][1] + (pts[i + 1][1] - pts[i][1]) * localT,
      ];
    }
    dist -= segLens[i];
  }
  return pts[pts.length - 1];
}

interface NeuralParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  tint: 'lime' | 'mint';
}

function createNeuralParticles(width: number, height: number, count = 16): NeuralParticle[] {
  return Array.from({ length: count }, (_, i) => ({
    x: ((i * 0.61803398875) % 1) * Math.max(width, 400),
    y: ((i * 0.38196601125 + 0.08) % 1) * Math.max(height, 400),
    vx: ((i % 3) - 1) * 0.14 + 0.06,
    vy: (((i + 1) % 3) - 1) * 0.11 - 0.05,
    r: i % 3 === 0 ? 1.8 : 1.25,
    alpha: 0.22 + (i % 4) * 0.07,
    tint: i % 3 === 0 ? 'lime' : 'mint',
  }));
}

export function WorkflowCanvasBackground({ intensity = 1, reducedMotion = false }: { intensity?: number; reducedMotion?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const alphaScale = Math.max(0.2, Math.min(1, intensity));

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const parent = canvas.parentElement;
    if (!parent) return;

    let width = 0;
    let height = 0;
    let dpr = 1;
    let rafId: number | null = null;
    let mouseX = -9999;
    let mouseY = -9999;
    let smoothMx = -9999;
    let smoothMy = -9999;
    let hasMouse = false;
    let particles: NeuralParticle[] = [];

    const reducedMotionQuery = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let isReducedMotion = reducedMotion || Boolean(reducedMotionQuery?.matches);

    const resize = () => {
      const rect = parent.getBoundingClientRect();
      width = Math.max(1, Math.floor(rect.width));
      height = Math.max(1, Math.floor(rect.height));
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (particles.length === 0) {
        particles = createNeuralParticles(width, height, 16);
      }
    };

    const drawFrame = (now: number) => {
      ctx.clearRect(0, 0, width, height);

      if (hasMouse && !isReducedMotion) {
        if (smoothMx < -1000) {
          smoothMx = mouseX;
          smoothMy = mouseY;
        } else {
          smoothMx += (mouseX - smoothMx) * 0.08;
          smoothMy += (mouseY - smoothMy) * 0.08;
        }
      }

      const px = hasMouse && !isReducedMotion ? ((smoothMx / Math.max(1, width)) - 0.5) * 14 : 0;
      const py = hasMouse && !isReducedMotion ? ((smoothMy / Math.max(1, height)) - 0.5) * 10 : 0;

      const originX = width * 0.5 + px;
      const originY = height * 0.56 + py;
      const scale = Math.max(42, Math.min(72, Math.min(width, height) * 0.085));

      const iso = (gx: number, gy: number): [number, number] => [
        originX + (gx - gy) * scale,
        originY + (gx + gy) * (scale * 0.48),
      ];

      // 1. Subtle Isometric 3D Obsidian Blocks beneath major hubs
      for (const hub of HUBS) {
        if (!hub.hasBlock) continue;
        const [cx, cy] = iso(hub.gx, hub.gy);
        const bw = scale * 0.92;
        const bh = bw * 0.48;
        const depth = 16;

        // Top face
        ctx.fillStyle = 'rgba(20, 27, 23, 0.85)';
        ctx.beginPath();
        ctx.moveTo(cx, cy - bh);
        ctx.lineTo(cx + bw, cy);
        ctx.lineTo(cx, cy + bh);
        ctx.lineTo(cx - bw, cy);
        ctx.closePath();
        ctx.fill();

        // Subtle rim highlight on top face
        ctx.strokeStyle = 'rgba(201, 255, 60, 0.14)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // Left face
        ctx.fillStyle = 'rgba(11, 15, 13, 0.9)';
        ctx.beginPath();
        ctx.moveTo(cx - bw, cy);
        ctx.lineTo(cx, cy + bh);
        ctx.lineTo(cx, cy + bh + depth);
        ctx.lineTo(cx - bw, cy + depth);
        ctx.closePath();
        ctx.fill();

        // Right face
        ctx.fillStyle = 'rgba(15, 20, 17, 0.9)';
        ctx.beginPath();
        ctx.moveTo(cx + bw, cy);
        ctx.lineTo(cx, cy + bh);
        ctx.lineTo(cx, cy + bh + depth);
        ctx.lineTo(cx + bw, cy + depth);
        ctx.closePath();
        ctx.fill();
      }

      // 2. Multi-Lane Isometric Glowing PCB Buses & Energy Pulses
      for (const bus of BUSES) {
        const rgb = bus.tint === 'lime' ? '201, 255, 60' : '69, 214, 160';
        const laneSpacing = 4.5;

        for (let lane = 0; lane < bus.lanes; lane++) {
          const laneShift = (lane - (bus.lanes - 1) / 2) * laneSpacing;
          const pts = bus.waypoints.map(([gx, gy]) => {
            const [sx, sy] = iso(gx, gy);
            return [sx, sy + laneShift] as [number, number];
          });

          // Soft outer trace glow
          ctx.strokeStyle = `rgba(${rgb}, ${((lane === 0 ? 0.16 : 0.11) * alphaScale).toFixed(3)})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
          ctx.stroke();

          // Crisp inner trace
          ctx.strokeStyle = `rgba(${rgb}, ${((lane === 0 ? 0.42 : 0.26) * alphaScale).toFixed(3)})`;
          ctx.lineWidth = 1;
          ctx.stroke();

          // Energy pulse racing along center/primary lane
          if (!isReducedMotion && (lane === 0 || bus.lanes === 3)) {
            const t = (now * bus.speed + bus.offset + lane * 0.28) % 1;
            const alpha = Math.sin(t * Math.PI) * alphaScale;
            const tailSteps = 8;
            const tailSpan = 0.11;

            for (let s = tailSteps; s >= 1; s--) {
              const st = Math.max(0, t - (s / tailSteps) * tailSpan);
              const [tx, ty] = sampleIsoPath(pts, st);
              const ratio = 1 - s / (tailSteps + 1);
              ctx.fillStyle = `rgba(${rgb}, ${(0.55 * ratio * alpha).toFixed(3)})`;
              ctx.beginPath();
              ctx.arc(tx, ty, 1.1 + ratio * 0.9, 0, Math.PI * 2);
              ctx.fill();
            }

            const [hx, hy] = sampleIsoPath(pts, t);
            const halo = ctx.createRadialGradient(hx, hy, 0, hx, hy, 12);
            halo.addColorStop(0, `rgba(240, 255, 190, ${(0.8 * alpha).toFixed(3)})`);
            halo.addColorStop(0.4, `rgba(${rgb}, ${(0.45 * alpha).toFixed(3)})`);
            halo.addColorStop(1, `rgba(${rgb}, 0)`);
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(hx, hy, 12, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // 3. Glowing Isometric Processor Hubs
      for (const hub of HUBS) {
        const [cx, cy] = iso(hub.gx, hub.gy);
        const pulse = isReducedMotion
          ? 0.6
          : 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(now * 0.0014 + hub.phase));

        const bloomR = hub.size * (2.1 + pulse * 0.5);
        const bloom = ctx.createRadialGradient(cx, cy, 0, cx, cy, bloomR);
        bloom.addColorStop(0, `rgba(235, 255, 175, ${(0.55 * pulse * alphaScale).toFixed(3)})`);
        bloom.addColorStop(0.35, `rgba(201, 255, 60, ${(0.28 * pulse * alphaScale).toFixed(3)})`);
        bloom.addColorStop(0.7, `rgba(69, 214, 160, ${(0.1 * pulse * alphaScale).toFixed(3)})`);
        bloom.addColorStop(1, 'rgba(16, 20, 18, 0)');
        ctx.fillStyle = bloom;
        ctx.beginPath();
        ctx.arc(cx, cy, bloomR, 0, Math.PI * 2);
        ctx.fill();

        // Isometric chip diamond + glowing inner core
        const hw = hub.size;
        const hh = hub.size * 0.48;
        ctx.fillStyle = `rgba(201, 255, 60, ${((0.35 + pulse * 0.4) * alphaScale).toFixed(3)})`;
        ctx.strokeStyle = `rgba(235, 255, 180, ${((0.65 + pulse * 0.3) * alphaScale).toFixed(3)})`;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - hh);
        ctx.lineTo(cx + hw, cy);
        ctx.lineTo(cx, cy + hh);
        ctx.lineTo(cx - hw, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Inner bright core & expanding isometric shockwave on primary blocks
        if (hub.hasBlock) {
          const cw = hw * 0.45;
          const ch = hh * 0.45;
          ctx.fillStyle = `rgba(244, 255, 210, ${((0.55 + pulse * 0.4) * alphaScale).toFixed(3)})`;
          ctx.beginPath();
          ctx.moveTo(cx, cy - ch);
          ctx.lineTo(cx + cw, cy);
          ctx.lineTo(cx, cy + ch);
          ctx.lineTo(cx - cw, cy);
          ctx.closePath();
          ctx.fill();

          if (!isReducedMotion) {
            const wave = (now * 0.00038 + hub.phase) % 1;
            const rw = hw * (1 + wave * 1.9);
            const rh = rw * 0.48;
            ctx.strokeStyle = `rgba(201, 255, 60, ${((1 - wave) * 0.34 * alphaScale).toFixed(3)})`;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(cx, cy - rh);
            ctx.lineTo(cx + rw, cy);
            ctx.lineTo(cx, cy + rh);
            ctx.lineTo(cx - rw, cy);
            ctx.closePath();
            ctx.stroke();
          }
        }
      }

      // Lightweight mouse-responsive neural particles
      for (const p of particles) {
        if (!isReducedMotion) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < 0) p.x = width;
          if (p.x > width) p.x = 0;
          if (p.y < 0) p.y = height;
          if (p.y > height) p.y = 0;
        }
        let drawX = p.x;
        let drawY = p.y;
        let boost = 1;
        if (hasMouse && !isReducedMotion) {
          const dx = drawX - smoothMx;
          const dy = drawY - smoothMy;
          const dist = Math.hypot(dx, dy);
          if (dist > 1 && dist < 160) {
            const pull = (1 - dist / 160) * 14;
            drawX += (dx / dist) * pull;
            drawY += (dy / dist) * pull;
            boost = 1.65;
          }
        }
        const pRgb = p.tint === 'lime' ? '201, 255, 60' : '69, 214, 160';
        ctx.fillStyle = `rgba(${pRgb}, ${Math.min(0.8, p.alpha * boost * alphaScale).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(drawX, drawY, p.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Subtle interactive cursor spotlight over the isometric board
      if (hasMouse && !isReducedMotion) {
        const spot = ctx.createRadialGradient(smoothMx, smoothMy, 0, smoothMx, smoothMy, 220);
        spot.addColorStop(0, `rgba(201, 255, 60, ${(0.065 * alphaScale).toFixed(3)})`);
        spot.addColorStop(0.5, `rgba(69, 214, 160, ${(0.025 * alphaScale).toFixed(3)})`);
        spot.addColorStop(1, 'rgba(16, 20, 18, 0)');
        ctx.fillStyle = spot;
        ctx.fillRect(0, 0, width, height);
      }

      // 4. Horizon Fade into Deep Obsidian (#101412) so nodes stay 100% readable
      const horizon = ctx.createLinearGradient(0, 0, 0, height);
      horizon.addColorStop(0, 'rgba(16, 20, 18, 0.88)');
      horizon.addColorStop(0.28, 'rgba(16, 20, 18, 0.22)');
      horizon.addColorStop(0.85, 'rgba(16, 20, 18, 0.12)');
      horizon.addColorStop(1, 'rgba(16, 20, 18, 0.65)');
      ctx.fillStyle = horizon;
      ctx.fillRect(0, 0, width, height);
    };

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const startLoop = () => {
      stopLoop();
      if (isReducedMotion || document.visibilityState === 'hidden') {
        drawFrame(performance.now());
        return;
      }
      let lastDraw = -Infinity;
      const tick = (now: number) => {
        // Decorative layer, not the editor: keep the graph's frame budget free.
        if (now - lastDraw >= 1000 / 30 - 1) {
          drawFrame(now);
          lastDraw = now;
        }
        rafId = window.requestAnimationFrame(tick);
      };
      rafId = window.requestAnimationFrame(tick);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (isReducedMotion || width <= 0 || height <= 0) return;
      const rect = parent.getBoundingClientRect();
      if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) {
        hasMouse = false;
        smoothMx = smoothMy = -9999;
        return;
      }
      hasMouse = true;
      mouseX = e.clientX - rect.left;
      mouseY = e.clientY - rect.top;
    };

    const onPointerLeave = () => {
      hasMouse = false;
      smoothMx = smoothMy = -9999;
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') stopLoop();
      else startLoop();
    };

    const onMotionChange = (e: MediaQueryListEvent) => {
      isReducedMotion = reducedMotion || e.matches;
      startLoop();
    };

    resize();
    startLoop();

    const ro = new ResizeObserver(() => {
      resize();
      if (isReducedMotion || document.visibilityState === 'hidden') {
        drawFrame(performance.now());
      }
    });
    ro.observe(parent);

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    parent.addEventListener('pointerleave', onPointerLeave);
    window.addEventListener('blur', onPointerLeave);
    document.addEventListener('visibilitychange', onVisibilityChange);
    reducedMotionQuery?.addEventListener?.('change', onMotionChange);

    return () => {
      stopLoop();
      ro.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      parent.removeEventListener('pointerleave', onPointerLeave);
      window.removeEventListener('blur', onPointerLeave);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery?.removeEventListener?.('change', onMotionChange);
    };
  }, [alphaScale, reducedMotion]);

  return (
    <div className={`canvas-ai-bg${reducedMotion ? ' canvas-ai-bg--still' : ''}`} style={{ opacity: alphaScale }} aria-hidden="true">
      <div className="canvas-ai-bg__ambient" />
      <canvas ref={canvasRef} className="canvas-ai-bg__canvas" />
    </div>
  );
}
