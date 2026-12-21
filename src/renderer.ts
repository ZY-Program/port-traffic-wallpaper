import { paintBackground, pipes } from './canvas/surface.ts';
import { computeLaneRects } from './layout.ts';
import type { Layout, PortView } from './types.ts';

export type RenderState = {
  layout: Layout;
  currentView: PortView;
  laneWeights: number[];
  hoverLane: number | null;
};

export function drawFrame(ctx: CanvasRenderingContext2D, state: RenderState) {
  const { layout, currentView, laneWeights, hoverLane } = state;
  const rows = computeLaneRects(layout, currentView, laneWeights);
  ctx.save();
  try {
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    paintBackground(ctx, layout);
    pipes(ctx, layout, rows, hoverLane, 1, () => {});
    return rows;
  } finally {
    ctx.restore();
  }
}
