import type { Direction, RgbColor } from '../types.ts';
import { RX_COLOR, TX_COLOR, RX_CORE_COLOR, TX_CORE_COLOR } from '../constants.ts';

export const colors = {
  rx: { glow: RX_COLOR, core: RX_CORE_COLOR },
  tx: { glow: TX_COLOR, core: TX_CORE_COLOR },
} as const;

export function tint({ r, g, b }: RgbColor, alpha = 1) {
  return `rgba(${r},${g},${b},${alpha})`;
}

function sprite(doc: Document, width: number, height: number) {
  const bitmap = doc.createElement('canvas');
  bitmap.width = width;
  bitmap.height = height;
  const ctx = bitmap.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D is unavailable');
  return ctx;
}

function stroke(
  ctx: CanvasRenderingContext2D, from: number, to: number,
  paint: string | CanvasGradient, width: number, alpha: number,
) {
  const y = ctx.canvas.height / 2;
  ctx.lineCap = 'round';
  ctx.strokeStyle = paint;
  ctx.lineWidth = width;
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(from, y);
  ctx.lineTo(to, y);
  ctx.stroke();
}

function burst(
  ctx: CanvasRenderingContext2D, x: number, sx: number, sy: number, radius: number,
  direction: Direction, brightness: number,
) {
  const { glow, core } = colors[direction];
  ctx.save();
  ctx.translate(x, ctx.canvas.height / 2);
  ctx.scale(sx, sy);
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  halo.addColorStop(0, tint(core, brightness));
  halo.addColorStop(0.4, tint(core, 0.25));
  halo.addColorStop(1, tint(glow, 0));
  ctx.fillStyle = halo;
  ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
  ctx.restore();
}

function createPair(doc: Document, direction: Direction) {
  const { glow, core } = colors[direction];
  const trail = sprite(doc, 256, 30);
  const [from, to] = direction === 'rx' ? [6, 249] : [250, 7];
  const paint = trail.createLinearGradient(from, 15, to, 15);
  paint.addColorStop(0, tint(glow, 0));
  paint.addColorStop(0.42, tint(glow, 0.06));
  paint.addColorStop(0.76, tint(glow, 0.32));
  paint.addColorStop(0.96, tint(core, 0.72));
  paint.addColorStop(1, tint(core, 0.78));
  stroke(trail, from, to, paint, 10, 0.22);
  stroke(trail, from, to, paint, 4.5, 0.56);
  stroke(trail, from, to, paint, 1.45, 0.98);
  burst(trail, to, 2.8, 0.48, 7.4, direction, 0.58);
  stroke(trail, to + (direction === 'rx' ? -13 : 13), to, tint(core, 0.74), 1.2, 1);

  const head = sprite(doc, 96, 28);
  burst(head, 48, 3.2, 0.72, 14, direction, 0.7);
  const spark = head.createLinearGradient(0, 14, 96, 14);
  spark.addColorStop(0, tint(core, 0));
  spark.addColorStop(0.46, tint(core, 0.66));
  spark.addColorStop(0.54, tint(core, 0.66));
  spark.addColorStop(1, tint(core, 0));
  stroke(head, 21, 75, spark, 1.5, 1);
  return { trail: trail.canvas, head: head.canvas };
}

const cache = new WeakMap<Document, Partial<Record<Direction, ReturnType<typeof createPair>>>>();

export function sprites(doc: Document, direction: Direction) {
  let pairs = cache.get(doc);
  if (!pairs) {
    pairs = {};
    cache.set(doc, pairs);
  }
  return pairs[direction] ??= createPair(doc, direction);
}
