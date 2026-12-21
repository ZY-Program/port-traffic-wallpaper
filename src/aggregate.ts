import { portToLaneInView } from './ports.ts';
import type { ActivePort, PortView } from './types.ts';

export function aggregate(view: PortView, ports: ActivePort[]) {
  const rows = Array.from({length: view.laneCount}, (_, lane) => ({
    lane, activityCount: 0, rxBps: 0, txBps: 0,
  }));
  let total = 0;
  for (const port of ports) {
    // Standard shares always use the whole adapter, even inside a child view.
    total += port.connectionCount;
    const lane = portToLaneInView(port.port, view);
    if (lane === null) continue;
    const row = rows[lane];
    row.activityCount += port.connectionCount;
    row.rxBps += port.rxBps;
    row.txBps += port.txBps;
  }
  return { rows, total };
}

export function displayRates(
  data: { dataSource: string; rxBps: number; txBps: number },
  totals: ReturnType<typeof aggregate>, lane: number | null,
) {
  if (lane === null) return data;
  const row = totals.rows[lane];
  if (data.dataSource === 'etw') return row;
  const ratio = totals.total ? row.activityCount / totals.total : 0;
  return { rxBps: data.rxBps * ratio, txBps: data.txBps * ratio };
}
