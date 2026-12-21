import type { Direction, LaneRect, Particle, PortWave } from '../types.ts';
import { clamp, lerp } from '../math.ts';
import { colors, sprites, tint } from './sprites.ts';

type Context = CanvasRenderingContext2D;

export function paintParticle(ctx: Context, point: Particle, y: number, hover: number, dpr = 1) {
  if (point.age >= point.life) return;
  // Even a slow packet must be visible on entry. Keep the last fade short in wall time.
  const phase = clamp(point.age / point.life, 0, 1);
  const progress = Math.sin(phase * Math.PI);
  const pulse = 0.78 + 0.22 * progress;
  const exit = Math.min(1, (point.life - point.age) / 0.24);
  const fade = pulse * exit * point.intensity * lerp(0.8, 1, hover);
  if (fade < 0.015) return;

  // Keep thin incoming streaks off pixel boundaries. Release the alignment
  // by mid-flight without rounding horizontal motion or moving the port itself.
  if (phase < 0.5 && dpr > 0) {
    const center = (Math.floor(y * dpr) + 0.5) / dpr;
    y = lerp(center, y, progress);
  }

  const { direction, x } = point;
  const { head, trail } = sprites(ctx.canvas.ownerDocument, direction);
  const radius = point.radius * lerp(1, 1.35, hover);
  const length = point.trail * lerp(1, 1.12, hover);
  const height = clamp(radius * lerp(3.6, 4.6, hover), 3.4, lerp(8.5, 12, hover));
  const left = direction === 'rx' ? x - length : x;
  // The elongated sprite carries the light. Keep the solid glint much smaller.
  const w = clamp(radius * lerp(7.2, 9.5, hover), 5.4, lerp(12, 18, hover));
  const h = clamp(radius * lerp(2.8, 3.6, hover), 2.6, lerp(5.2, 7.5, hover));

  const alpha = ctx.globalAlpha;
  ctx.globalAlpha = alpha * clamp(fade * lerp(0.9, 1.12, hover), 0, lerp(0.96, 1, hover));
  ctx.drawImage(trail, left, y - height / 2, length, height);
  if (hover > 0.01) {
    ctx.globalAlpha = alpha * clamp(fade * 0.24 * hover, 0, 0.34);
    ctx.drawImage(trail, left, y - height / 2, length, height);
  }
  ctx.globalAlpha = alpha * clamp(fade * lerp(1, 1.2, hover), 0, 1);
  ctx.drawImage(head, x - w / 2, y - h / 2, w, h);
  if (hover > 0.01) {
    ctx.globalAlpha = alpha * clamp(fade * 0.32 * hover, 0, 0.42);
    ctx.drawImage(head, x - w / 2, y - h / 2, w, h);
  }
  ctx.globalAlpha = alpha * clamp(fade * lerp(0.74, 0.95, hover), 0, lerp(0.86, 0.98, hover));
  ctx.fillStyle = tint(colors[direction].core);
  ctx.beginPath();
  ctx.arc(x, y, Math.max(0.28, radius * lerp(0.16, 0.22, hover)), 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = alpha;
}

export function waveBand(row: LaneRect, direction: Direction, hover: number) {
  const split = row.height * 0.5 * hover;
  return {
    y: row.y + (direction === 'tx' ? split : 0),
    height: row.height - split,
  };
}

export function paintWave(ctx: Context, wave: PortWave, row: LaneRect, hover: number) {
  const { y, height } = waveBand(row, wave.direction, hover);
  const { glow, core } = colors[wave.direction];
  const head = wave.x;
  const forward = wave.direction === 'rx';
  const tail = head + (forward ? -wave.length : wave.length);
  const inset = Math.min(lerp(1, 2, hover), height * 0.12);
  const top = y + inset;
  const size = height - inset * 2;
  const saved = ctx.globalAlpha;
  const alpha = saved * lerp(wave.intensity, Math.min(0.92, wave.intensity * 1.22), hover);
  const fill = ctx.createLinearGradient(tail, y, head, y);
  fill.addColorStop(0, tint(glow, 0));
  fill.addColorStop(0.22, tint(glow, lerp(0.035, 0.05, hover)));
  fill.addColorStop(0.58, tint(glow, lerp(0.1, 0.14, hover)));
  fill.addColorStop(0.86, tint(glow, lerp(0.18, 0.26, hover)));
  fill.addColorStop(1, tint(core, lerp(0.32, 0.44, hover)));
  ctx.globalAlpha = alpha * lerp(0.46, 0.56, hover);
  ctx.fillStyle = fill;
  ctx.fillRect(Math.min(tail, head), top, wave.length, size);

  const face = Math.min(wave.length, clamp(height * 0.16, 5, 12));
  ctx.globalAlpha = alpha * lerp(0.16, 0.22, hover);
  ctx.fillStyle = tint(glow, lerp(0.24, 0.34, hover));
  ctx.fillRect(forward ? head - face : head, top, face, size);

  const halo = Math.min(wave.length, clamp(height * 0.32, 8, 18));
  const edge = ctx.createLinearGradient(head + (forward ? -halo : halo), y, head, y);
  edge.addColorStop(0, tint(glow, 0));
  edge.addColorStop(0.66, tint(glow, lerp(0.13, 0.18, hover)));
  edge.addColorStop(1, tint(core, lerp(0.42, 0.58, hover)));
  ctx.globalAlpha = alpha * lerp(0.36, 0.46, hover);
  ctx.fillStyle = edge;
  ctx.fillRect(forward ? head - halo : head, top, halo, size);

  const line = clamp(height * 0.055, 2.5, 5);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = tint(core, lerp(0.82, 0.96, hover));
  ctx.fillRect(forward ? head - line : head, top, line, size);
  ctx.globalAlpha = saved;
}
