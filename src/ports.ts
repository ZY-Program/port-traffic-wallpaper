import {
  DRILL_LANE_COUNT,
  FINAL_LANE_COUNT,
  PORT_MAX,
  PORT_MIN,
  TOP_LANE_COUNT,
  TOP_PORTS_PER_LANE,
} from './constants.ts';
import { clamp } from './math.ts';
import type { LaneRange, PortView } from './types.ts';

export function createTopView(): PortView {
  return createPortView(PORT_MIN, PORT_MAX, TOP_LANE_COUNT, TOP_PORTS_PER_LANE, 0);
}

export function createChildView(parentLane: LaneRange, depth: number): PortView {
  const portCount = parentLane.end - parentLane.start + 1;
  const laneCount = Math.min(
    portCount <= FINAL_LANE_COUNT ? FINAL_LANE_COUNT : DRILL_LANE_COUNT,
    portCount,
  );
  const portsPerLane = Math.ceil(portCount / laneCount);
  return createPortView(parentLane.start, parentLane.end, laneCount, portsPerLane, depth);
}

export function createPortView(
  start: number,
  end: number,
  laneCount: number,
  portsPerLane: number,
  depth: number,
): PortView {
  return {
    id: `${depth}:${start}-${end}`,
    depth,
    laneCount,
    portsPerLane,
    start,
    end,
  };
}

export function rangeForLane(view: PortView, lane: number): LaneRange {
  if (!Number.isInteger(lane) || lane < 0 || lane >= view.laneCount) throw new RangeError('invalid lane');
  const start = Math.min(view.end, view.start + lane * view.portsPerLane);
  return {
    start,
    end: Math.min(view.end, start + view.portsPerLane - 1),
  };
}

export function portToLaneInView(port: number, view: PortView) {
  if (!Number.isInteger(port) || port < view.start || port > view.end) {
    return null;
  }

  return clamp(
    Math.floor((port - view.start) / view.portsPerLane),
    0,
    view.laneCount - 1,
  );
}

export function usesPortWaves(view: PortView) {
  return view.portsPerLane === 1;
}

export function formatRange(range: LaneRange) {
  return range.start === range.end ? String(range.start) : `${range.start}-${range.end}`;
}
