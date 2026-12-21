export type PortView = {
  start: number; end: number; depth: number; laneCount: number; portsPerLane: number; id: string;
};

export function createTopView(): PortView {
  return { start: 0, end: 65535, depth: 0, laneCount: 32, portsPerLane: 2048, id: '0:0-65535' };
}

export function portToLaneInView(port: number, view: PortView) {
  return Number.isInteger(port) && port >= view.start && port <= view.end
    ? Math.floor((port - view.start) / view.portsPerLane) : null;
}
