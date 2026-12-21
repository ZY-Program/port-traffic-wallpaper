import type { Layout, LaneRect, Rect } from '../types.ts';
import { lerp } from '../math.ts';

type Context = CanvasRenderingContext2D;

export function paintBackground(ctx: Context, { width, height }: Layout) {
  const gradient = ctx.createLinearGradient(0, 0, width, height);
  gradient.addColorStop(0, '#020305');
  gradient.addColorStop(0.5, '#071014');
  gradient.addColorStop(1, '#030306');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);

  const x = width / 2;
  const y = height / 2;
  const vignette = ctx.createRadialGradient(
    x, y, Math.min(width, height) * 0.18,
    x, y, Math.max(width, height) * 0.7,
  );
  vignette.addColorStop(0, 'rgba(56,178,211,0.08)');
  vignette.addColorStop(0.55, 'rgba(4,9,12,0)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.64)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, width, height);
}

export function clipTo(ctx: Context, { x, y, width, height }: Rect) {
  ctx.beginPath();
  ctx.rect(x, y, width, height);
  ctx.clip();
}

export function mapViewport(ctx: Context, layout: Layout, rect: Rect) {
  clipTo(ctx, rect);
  const sx = rect.width / layout.pipeWidth;
  const sy = rect.height / layout.pipeHeight;
  ctx.transform(sx, 0, 0, sy, rect.x - layout.left * sx, rect.y - layout.top * sy);
}

export function outline(ctx: Context, area: Rect, strength: number) {
  rule(ctx, area.x, area.width, area.y, strength);
  rule(ctx, area.x, area.width, area.y + area.height, strength);
}

function rule(ctx: Context, left: number, width: number, y: number, strength: number) {
  const lineY = Math.round(y) + 0.5;
  ctx.beginPath();
  ctx.moveTo(left, lineY);
  ctx.lineTo(left + width, lineY);
  if (strength > 0.01) {
    ctx.strokeStyle = `rgba(14,18,19,${0.72 * strength})`;
    ctx.lineWidth = 3;
    ctx.stroke();
  }
  const r = Math.round(lerp(58, 188, strength));
  const g = Math.round(lerp(68, 198, strength));
  const b = Math.round(lerp(72, 200, strength));
  ctx.strokeStyle = `rgba(${r},${g},${b},${lerp(0.12, 0.86, strength)})`;
  ctx.lineWidth = lerp(1, 1.7, strength);
  ctx.stroke();
}

export function pipes(
  ctx: Context, layout: Layout, rows: LaneRect[],
  focus: number | null, strength: number, paintContents: () => void,
) {
  const { left, pipeWidth } = layout;
  for (const row of rows) {
    const amount = row.lane === focus ? strength : 0;
    ctx.fillStyle = `rgba(4,16,21,${0.23 + amount * 0.08})`;
    ctx.fillRect(left, Math.round(row.y), pipeWidth, Math.max(1, Math.round(row.height)));
  }
  paintContents();
  for (const row of rows) {
    const lit = row.lane === focus || row.lane - 1 === focus;
    rule(ctx, left, pipeWidth, row.y, lit ? strength : 0);
  }
  const last = rows[rows.length - 1];
  rule(ctx, left, pipeWidth, last.y + last.height, last.lane === focus ? strength : 0);
}
