import { clipTo, paintBackground, pipes } from './canvas/surface.ts';
import { paintParticle, paintWave } from './canvas/light.ts';
import { computeLaneRects, pipeAreaRect } from './layout.ts';
import { usesPortWaves } from './ports.ts';
import type { LaneRect, Layout, Particle, PortView, PortWave } from './types.ts';

export type RenderState = {
  layout: Layout;
  currentView: PortView;
  laneWeights: number[];
  hoverLane: number | null;
  particles: readonly Particle[];
  portWaves: readonly PortWave[];
};

function traffic(ctx: CanvasRenderingContext2D, state: RenderState, rows: LaneRect[]) {
  const { currentView, layout, particles, portWaves, hoverLane } = state;
  ctx.save();
  try {
    clipTo(ctx, pipeAreaRect(layout));
    ctx.globalCompositeOperation = 'screen';
    if (usesPortWaves(currentView)) {
      for (const wave of portWaves) {
        if (wave.viewId !== currentView.id || !rows[wave.lane]) continue;
        paintWave(ctx, wave, rows[wave.lane], wave.lane === hoverLane ? 1 : 0);
      }
    } else {
      for (const point of particles) {
        const row = rows[point.lane];
        if (point.viewId !== currentView.id || !row) continue;
        const inset = Math.min(2, Math.max(0.35, row.height * 0.08));
        const y = row.y + inset + point.portT * Math.max(1, row.height - inset * 2);
        paintParticle(ctx, point, y, point.lane === hoverLane ? 1 : 0);
      }
    }
  } finally {
    ctx.restore();
  }
}

export function drawFrame(ctx: CanvasRenderingContext2D, state: RenderState) {
  const { layout, currentView, laneWeights, hoverLane } = state;
  const rows = computeLaneRects(layout, currentView, laneWeights);
  ctx.save();
  try {
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    paintBackground(ctx, layout);
    pipes(ctx, layout, rows, hoverLane, 1, () => traffic(ctx, state, rows));
    return rows;
  } finally {
    ctx.restore();
  }
}
