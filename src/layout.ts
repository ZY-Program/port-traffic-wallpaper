import { FINAL_HOVER_SHARE, FINAL_LANE_COUNT, HOVER_SHARE } from './constants.ts';
import { clamp } from './math.ts';
import { rangeForLane } from './ports.ts';
import type { LaneRect, Layout, PortView, Rect } from './types.ts';

export function computeLayout(): Layout {
  const width = Math.max(1, window.innerWidth);
  const height = Math.max(1, window.innerHeight);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const horizontalMargin = clamp(width * 0.035, 22, 64);
  const top = clamp(height * 0.045, 18, 46);
  const bottom = clamp(height * 0.08, 46, 76);
  const left = horizontalMargin;
  const right = width - horizontalMargin;
  const pipeHeight = Math.max(1, height - top - bottom);

  return {
    width,
    height,
    dpr,
    left,
    right,
    top,
    bottom,
    pipeWidth: right - left,
    pipeHeight,
  };
}

export function computeLaneRects(
  layout: Layout,
  view: PortView,
  weights: number[],
) {
  const normalized = normalizeWeights(
    weights.length === view.laneCount ? weights : uniformWeights(view.laneCount),
  );
  const rects: LaneRect[] = [];
  let y = layout.top;

  for (let lane = 0; lane < view.laneCount; lane += 1) {
    const range = rangeForLane(view, lane);
    const isLast = lane === view.laneCount - 1;
    const height = isLast
      ? layout.top + layout.pipeHeight - y
      : layout.pipeHeight * normalized[lane];
    rects.push({
      lane,
      y,
      height,
      start: range.start,
      end: range.end,
    });
    y += height;
  }

  return rects;
}

export function targetLaneWeights(
  view: PortView,
  hoverLane: number | null,
  transitionActive: boolean,
) {
  if (hoverLane === null || transitionActive) {
    return uniformWeights(view.laneCount);
  }

  const weights = new Array<number>(view.laneCount);
  const hoverShare = view.laneCount === FINAL_LANE_COUNT
    ? FINAL_HOVER_SHARE
    : HOVER_SHARE;
  const otherShare = (1 - hoverShare) / Math.max(1, view.laneCount - 1);
  for (let lane = 0; lane < view.laneCount; lane += 1) {
    weights[lane] = lane === hoverLane ? hoverShare : otherShare;
  }
  return weights;
}

export function uniformWeights(count: number) {
  return new Array<number>(count).fill(1 / count);
}

export function normalizeWeights(weights: number[]) {
  const sum = weights.reduce((total, weight) => total + Math.max(0, weight), 0);
  if (sum <= 0) {
    return uniformWeights(weights.length);
  }
  return weights.map((weight) => Math.max(0, weight) / sum);
}

export function pipeAreaRect(layout: Layout): Rect {
  return {
    x: layout.left,
    y: layout.top,
    width: layout.pipeWidth,
    height: layout.pipeHeight,
  };
}

export function laneRectToRect(layout: Layout, rect: LaneRect): Rect {
  return {
    x: layout.left,
    y: rect.y,
    width: layout.pipeWidth,
    height: rect.height,
  };
}
