import { VIEW_TRANSITION_MS as durationMs } from './constants.ts';
import { computeLaneRects, laneRectToRect, normalizeWeights, pipeAreaRect,
  targetLaneWeights, uniformWeights } from './layout.ts';
import { clamp, easeInOutCubic, lerp, lerpRect } from './math.ts';
import { createChildView, createPortView, createTopView, portToLaneInView,
  rangeForLane, usesPortWaves } from './ports.ts';
import type { Layout, PortDetailViewState, ViewTransition } from './types.ts';
import type { Motion } from './motion.ts';

type Traffic = Pick<Motion, 'clearHints' | 'migrate'>;

function focus(layout: Layout) {
  return { ...pipeAreaRect(layout), y: layout.top + layout.pipeHeight * 0.08,
    height: clamp(layout.pipeHeight * 0.14, 72, 132) };
}

function progress(d: PortDetailViewState, now: number) {
  return d.mode === 'open' ? 1 : easeInOutCubic(clamp((now - d.startedAt) / durationMs, 0, 1));
}

// The view stack owns navigation. Motion only receives a migration when its target changes.
export class Navigation {
  private stack = [createTopView()];
  private traffic: Traffic;
  private pointer?: {x: number; y: number};
  layout: Layout;
  laneWeights = uniformWeights(this.currentView.laneCount);
  hoverLane: number | null = null;
  transition: ViewTransition | null = null;
  detailView: PortDetailViewState | null = null;

  constructor(layout: Layout, traffic: Traffic) {
    this.layout = layout;
    this.traffic = traffic;
  }

  get currentView() { return this.stack[this.stack.length - 1]; }
  get target() { return this.detailView?.view ?? this.currentView; }
  get rows() { return computeLaneRects(this.layout, this.currentView, this.laneWeights); }

  move(x: number, y: number) {
    this.pointer = { x, y };
    this.hoverLane = this.hit();
  }

  leave() {
    this.pointer = undefined;
    this.hoverLane = null;
  }

  private hit() {
    const {left, right, top, pipeHeight} = this.layout;
    const p = this.pointer;
    if (!p || this.transition || this.detailView || p.x < left || p.x > right ||
        p.y < top || p.y > top + pipeHeight) return null;
    return this.rows.find(row => p.y <= row.y + row.height)?.lane ?? null;
  }

  private reset() {
    this.hoverLane = null;
    this.laneWeights = uniformWeights(this.currentView.laneCount);
  }

  select(startedAt: number) {
    const lane = this.hoverLane;
    if (lane === null || this.transition || this.detailView) return;
    const fromView = this.currentView;
    const range = rangeForLane(fromView, lane);
    const startRect = laneRectToRect(this.layout, this.rows[lane]);
    if (usesPortWaves(fromView)) {
      const view = createPortView(range.start, range.end, 1, 1, fromView.depth + 1);
      this.traffic.migrate(view, this.rows, true, lane);
      this.detailView = {
        port: range.start, view, sourceView: fromView, sourceWeights: this.laneWeights,
        sourceLane: lane, sourceRect: startRect, focusRect: focus(this.layout),
        sourceHoverLane: lane, mode: 'entering', startedAt, durationMs,
        returnRect: laneRectToRect(this.layout,
          computeLaneRects(this.layout, fromView, uniformWeights(fromView.laneCount))[lane]),
      };
    } else {
      const toView = createChildView(range, fromView.depth + 1);
      this.transition = {
        kind: 'drill', fromView, toView, fromWeights: this.laneWeights, startedAt,
        durationMs, startRect, endRect: pipeAreaRect(this.layout), sourceHoverLane: lane,
      };
      this.traffic.migrate(toView, this.rows, true, lane);
      this.stack.push(toView);
    }
    this.reset();
  }

  back(startedAt: number) {
    const d = this.detailView;
    if (d) {
      if (d.mode === 'exiting') return;
      d.focusRect = lerpRect(d.sourceRect, d.focusRect, progress(d, startedAt));
      d.mode = 'exiting';
      d.startedAt = startedAt;
      return;
    }
    if (this.transition || this.stack.length === 1) return;
    const fromView = this.currentView;
    const toView = this.stack[this.stack.length - 2];
    const lane = portToLaneInView(fromView.start, toView)!;
    const deferFlowMigration = usesPortWaves(fromView);
    if (!deferFlowMigration) this.traffic.migrate(toView, this.rows, true, this.hoverLane);
    const fromWeights = this.laneWeights;
    const sourceHoverLane = this.hoverLane;
    this.stack.pop();
    this.reset();
    this.transition = {
      kind: 'return', fromView, toView, fromWeights, startedAt, durationMs,
      startRect: pipeAreaRect(this.layout), endRect: laneRectToRect(this.layout, this.rows[lane]),
      deferFlowMigration, sourceHoverLane,
    };
  }

  visibility(now: number) {
    const d = this.detailView;
    if (!d) return 0;
    const t = progress(d, now);
    return d.mode === 'exiting' ? 1 - t : Math.max(0, 2 * t - 1);
  }

  resize(layout: Layout) {
    this.layout = layout;
    const d = this.detailView;
    if (d) {
      d.sourceRect = laneRectToRect(layout,
        computeLaneRects(layout, d.sourceView, d.sourceWeights)[d.sourceLane]);
      d.returnRect = laneRectToRect(layout, this.rows[d.sourceLane]);
      d.focusRect = focus(layout);
    }
    // A zoom's screen coordinates are obsolete. Settle before the next hit test.
    this.settleZoom();
  }

  private settleZoom() {
    if (!this.transition) return;
    if (this.transition.deferFlowMigration) this.traffic.migrate(this.currentView, [], false, null);
    this.traffic.clearHints();
    this.transition = null;
  }

  tick(now: number, delta: number) {
    if (this.transition && now - this.transition.startedAt >= durationMs) this.settleZoom();
    const d = this.detailView;
    if (d && now - d.startedAt >= durationMs) {
      if (d.mode === 'entering') d.mode = 'open';
      if (d.mode === 'exiting') {
        this.traffic.migrate(this.currentView, [], false, null);
        this.traffic.clearHints();
        this.detailView = null;
      }
    }
    if (this.detailView || this.transition) return;
    this.hoverLane = this.hit();
    const weights = targetLaneWeights(this.currentView, this.hoverLane, false);
    const alpha = 1 - Math.exp(-10 * delta);
    this.laneWeights = normalizeWeights(this.laneWeights.map((w, i) => lerp(w, weights[i], alpha)));
  }
}
