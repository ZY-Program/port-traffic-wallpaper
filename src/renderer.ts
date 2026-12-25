import { clipTo, mapViewport, outline, paintBackground, pipes } from './canvas/surface.ts';
import { paintParticle, paintWave } from './canvas/light.ts';
import { planScene, type Layer, type ViewState } from './canvas/scene.ts';
import { pipeAreaRect } from './layout.ts';
import { usesPortWaves } from './ports.ts';
import type { Layout, Particle, PortView, PortWave } from './types.ts';

type Traffic = {
  particles: readonly Particle[];
  portWaves: readonly PortWave[];
};

export type RenderState = ViewState & Traffic & {
  parent?: Traffic & { view: PortView };
};

function highlight(layer: Layer, flow: Particle | PortWave) {
  if (layer.flow === 'migrating') {
    return flow.transitionSourceHoverAmount * (1 - (layer.progress ?? 0));
  }
  if (layer.focus !== flow.lane) return 0;
  return layer.flow === 'deferred' ? 1 : layer.strength;
}

function particleY(layout: Layout, layer: Layer, point: Particle) {
  const row = layer.rows[point.lane];
  const inset = Math.min(2, Math.max(0.35, row.height * 0.08));
  const y = row.y + inset + point.portT * Math.max(1, row.height - inset * 2);
  if (point.transitionFromY === null || layer.progress === undefined) return y;

  // Interpolate in screen space, then undo the layer's pending transform.
  const screenY = point.transitionFromY + (y - point.transitionFromY) * layer.progress;
  const viewport = layer.viewport;
  return viewport ? layout.top + (screenY - viewport.y) * layout.pipeHeight / viewport.height : screenY;
}

function traffic(ctx: CanvasRenderingContext2D, state: RenderState, layer: Layer) {
  if (layer.flow === 'hidden') return;
  const { view, rows } = layer;
  const { layout, parent } = state;
  const siblings = parent?.view.id === view.id ? parent : undefined;
  const source = layer.flow === 'parent' ? siblings : state;
  if (!source) return;
  const { particles, portWaves } = source;
  ctx.save();
  try {
    clipTo(ctx, pipeAreaRect(layout));
    ctx.globalCompositeOperation = 'screen';
    if (usesPortWaves(view)) {
      for (const wave of portWaves) {
        if (wave.viewId !== view.id || !rows[wave.lane] || wave.port === layer.hiddenPort) continue;
        paintWave(ctx, wave, rows[wave.lane], highlight(layer, wave));
      }
    } else {
      // During zoom a CSS row no longer maps directly to device pixels.
      const pixelRatio = layer.viewport ? 0 : layout.dpr;
      const layerAlpha = layer.alpha;
      const baseAlpha = ctx.globalAlpha;
      for (const point of particles) {
        if (point.viewId !== view.id || !rows[point.lane]) continue;
        // Return transitions reunite selected child particles with the parent
        // layer. They already had their full brightness before the return, so
        // the parent layer's fade must not dim them for the first frame.
        const migrated = layer.flow === 'migrating' && point.transitionFromY !== null;
        ctx.globalAlpha = migrated && layerAlpha > 0
          ? Math.min(1, baseAlpha / layerAlpha)
          : baseAlpha;
        paintParticle(ctx, point, particleY(layout, layer, point), highlight(layer, point), pixelRatio);
        ctx.globalAlpha = baseAlpha;
      }
    }
  } finally {
    ctx.restore();
  }
}

function paintLayer(ctx: CanvasRenderingContext2D, state: RenderState, layer: Layer) {
  const { viewport, rows, alpha, focus, strength } = layer;
  if (alpha <= 0 || (viewport && (viewport.width <= 0 || viewport.height <= 0))) return;
  ctx.save();
  try {
    if (viewport) mapViewport(ctx, state.layout, viewport);
    ctx.globalAlpha *= alpha;
    // Zoomed sibling rows can extend past the canvas pipe area. Clip their
    // backgrounds and rules as well as the traffic drawn inside `pipes()`.
    clipTo(ctx, pipeAreaRect(state.layout));
    pipes(ctx, state.layout, rows, focus, strength, () => traffic(ctx, state, layer));
  } finally {
    ctx.restore();
  }
}

export function drawFrame(ctx: CanvasRenderingContext2D, state: RenderState, now = performance.now()) {
  const { layout } = state;
  const scene = planScene(state, now);
  ctx.save();
  try {
    ctx.setTransform(layout.dpr, 0, 0, layout.dpr, 0, 0);
    paintBackground(ctx, layout);
    if (layout.pipeWidth > 0 && layout.pipeHeight > 0) {
      for (const layer of scene.layers) paintLayer(ctx, state, layer);
      if (scene.outline) outline(ctx, scene.outline.area, scene.outline.strength);
    }
    return scene.rows;
  } finally {
    ctx.restore();
  }
}
