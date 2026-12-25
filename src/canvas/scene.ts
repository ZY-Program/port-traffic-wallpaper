import type { LaneRect, Layout, PortDetailViewState, PortView, Rect, ViewTransition } from '../types.ts';
import { computeLaneRects } from '../layout.ts';
import { portToLaneInView } from '../ports.ts';
import { clamp, easeInOutCubic, lerpRect } from '../math.ts';

export type ViewState = {
  layout: Layout;
  currentView: PortView;
  laneWeights: number[];
  hoverLane: number | null;
  transition: ViewTransition | null;
  detailView: PortDetailViewState | null;
};

export type Layer = {
  view: PortView;
  rows: LaneRect[];
  alpha: number;
  viewport?: Rect;
  focus: number | null;
  strength: number;
  flow: 'hidden' | 'parent' | 'fixed' | 'migrating' | 'deferred';
  progress?: number;
  hiddenPort?: number;
};

/**
 * Map a parent view's rows into the expanding selected lane. The selected row
 * grows into `viewport`, while rows above and below move away using the same
 * vertical scale.
 */
export function zoomRows(rows: LaneRect[], selectedLane: number | null, viewport: Rect) {
  if (selectedLane === null || !rows[selectedLane]) return rows;
  const source = rows[selectedLane];
  // Tiny surfaces can produce positive subpixel lanes, so keep their true ratio.
  const scale = viewport.height / Math.max(1e-6, source.height);
  const sourceBottom = source.y + source.height;
  return rows.map(row => {
    if (row.lane === selectedLane) return { ...row, y: viewport.y, height: viewport.height };
    if (row.y + row.height <= source.y) {
      return { ...row, y: viewport.y - (source.y - row.y) * scale, height: row.height * scale };
    }
    return {
      ...row,
      y: viewport.y + viewport.height + (row.y - sourceBottom) * scale,
      height: row.height * scale,
    };
  });
}

type Scene = {
  rows: LaneRect[];
  layers: Layer[];
  outline?: { area: Rect; strength: number };
};

function progressOf({ startedAt, durationMs }: { startedAt: number; durationMs: number }, now: number) {
  return durationMs > 0 ? easeInOutCubic(clamp((now - startedAt) / durationMs, 0, 1)) : 1;
}

// A dot-to-dot return has already reunited siblings in the active view.
export function needsParentTraffic(transition: ViewTransition | null, detail: PortDetailViewState | null) {
  return transition?.kind === 'drill' || !!transition?.deferFlowMigration ||
    detail?.mode === 'entering' || detail?.mode === 'exiting';
}

export function planScene(state: ViewState, now: number): Scene {
  const { layout, currentView, laneWeights, hoverLane, transition, detailView } = state;
  const rows = computeLaneRects(layout, currentView, laneWeights);
  const current: Layer = {
    view: currentView, rows, alpha: 1, focus: hoverLane, strength: 1, flow: 'fixed',
  };
  if (transition) return planZoom(layout, current, transition, now);
  if (detailView) return planDetail(layout, current, detailView, now);
  return { rows, layers: [current] };
}

function planZoom(layout: Layout, current: Layer, change: ViewTransition, now: number): Scene {
  const { rows } = current;
  const { fromView, fromWeights, sourceHoverLane, deferFlowMigration, kind } = change;
  const t = progressOf(change, now);
  const viewport = lerpRect(change.startRect, change.endRect, t);
  // sourceHoverLane always belongs to fromView. On return, the selected parent
  // lane is a different index and must be derived from the child's port range.
  const parentLane = kind === 'return'
    ? portToLaneInView(fromView.start, change.toView)
    : sourceHoverLane;
  const old: Layer = {
    view: fromView, rows: computeLaneRects(layout, fromView, fromWeights),
    alpha: 1 - t, focus: null, strength: 0, flow: 'hidden',
  };
  const next: Layer = {
    ...current, alpha: 0.38 + 0.62 * t, focus: null, progress: t, flow: 'migrating',
  };

  let area = viewport;
  let layers: Layer[];
  if (kind === 'drill') {
    old.flow = 'parent';
    old.rows = zoomRows(old.rows, sourceHoverLane, viewport);
    old.alpha *= 0.36;
    next.viewport = viewport;
    next.alpha = 0.35 + t * 0.65;
    layers = [old, next];
  } else {
    old.viewport = viewport;
    next.rows = zoomRows(next.rows, parentLane, viewport);
    if (deferFlowMigration) {
      next.flow = 'parent';
      next.progress = undefined;
      old.alpha = 1;
      old.flow = 'deferred';
      old.focus = sourceHoverLane;
    }
    layers = [next, old];
    if (sourceHoverLane !== null && old.rows[sourceHoverLane]) {
      const source = old.rows[sourceHoverLane];
      const scale = viewport.height / layout.pipeHeight;
      area = {
        ...viewport,
        y: viewport.y + (source.y - layout.top) * scale,
        height: source.height * scale,
      };
    }
  }
  const outline = sourceHoverLane === null || t >= 0.99 ? undefined : { area, strength: 1 - t };
  return { rows, layers, outline };
}

function planDetail(layout: Layout, current: Layer, detail: PortDetailViewState, now: number): Scene {
  const { rows } = current;
  const { view, sourceView, sourceWeights, mode, sourceRect, returnRect, focusRect } = detail;
  const t = progressOf(detail, now);
  const selected: Layer = {
    view, rows: computeLaneRects(layout, view, [1]), alpha: 1, focus: 0,
    strength: 1, flow: 'fixed', viewport: focusRect,
  };
  if (mode === 'open') return { rows, layers: [selected] };
  if (mode === 'entering') {
    selected.viewport = lerpRect(sourceRect, focusRect, t);
    selected.alpha = 0.35 + t * 0.65;
    const previous: Layer = {
      view: sourceView, rows: computeLaneRects(layout, sourceView, sourceWeights),
      alpha: 0.36 * (1 - t), focus: null, strength: 0, flow: 'parent', hiddenPort: detail.port,
    };
    return { rows, layers: [previous, selected] };
  }
  selected.strength = 1 - t;
  selected.viewport = lerpRect(focusRect, returnRect, t);
  return {
    rows,
    layers: [
      { ...current, flow: 'parent', focus: null, alpha: 0.38 + t * 0.62, hiddenPort: detail.port },
      selected,
    ],
  };
}
