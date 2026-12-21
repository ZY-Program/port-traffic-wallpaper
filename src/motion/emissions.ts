import {
  ACTIVITY_THRESHOLD_BPS,
  MAX_SPAWNS_PER_DIRECTION_FRAME,
  MAX_SPAWNS_PER_PORT_FRAME,
} from '../constants.ts';
import { clamp, seededFraction } from '../math.ts';
import { portToLaneInView } from '../ports.ts';
import type { ActivePort, Direction, MetricsDataSource, PortView } from '../types.ts';

export type MotionInput = {
  connected: boolean;
  dataSource: MetricsDataSource;
  activePorts: readonly ActivePort[];
  rxBps: number;
  txBps: number;
  targetRxBps?: number;
  targetTxBps?: number;
  rxLevel: number;
  txLevel: number;
  adaptivePortBps: number;
  adaptivePortPps: number;
};

type Clock = { row: ActivePort; rx: number; tx: number };
type Spawn = (port: ActivePort, direction: Direction, level: number, count: number) => void;

export function logLevel(value: number, scale: number) {
  return clamp(Math.log1p(Math.max(0, value)) / Math.log1p(Math.max(1, scale)), 0, 1);
}

function linkActive(state: MotionInput, direction: Direction) {
  const rx = direction === 'rx';
  const target = rx ? state.targetRxBps : state.targetTxBps;
  const smoothed = rx ? state.rxBps : state.txBps;
  return target !== 0 && smoothed >= ACTIVITY_THRESHOLD_BPS;
}

// One clock per visible port. Each direction has its own phase and frame budget.
export class Emissions {
  private clocks = new Map<number, Clock>();
  private visible: Clock[] = [];
  private rows?: readonly ActivePort[];
  private viewId?: string;
  private source?: MetricsDataSource;
  private cursor = { rx: 0, tx: 0 };

  reset() {
    this.rows = undefined;
    this.visible.length = 0;
    this.clocks.clear();
    this.cursor.rx = this.cursor.tx = 0;
  }

  private refresh(view: PortView, rows: readonly ActivePort[]) {
    // The metrics boundary publishes a new array for each sample.
    if (this.viewId === view.id && this.rows === rows) return;
    this.rows = rows;
    this.viewId = view.id;
    this.visible.length = 0;
    const next = new Map<number, Clock>();
    for (const row of rows) {
      const port = row.port;
      if (portToLaneInView(port, view) === null || next.has(port)) continue;
      const clock = this.clocks.get(port) ?? {
        row, rx: seededFraction(port, 'rx'), tx: seededFraction(port, 'tx'),
      };
      clock.row = row;
      next.set(port, clock);
      this.visible.push(clock);
    }
    this.clocks = next;
  }

  step(delta: number, view: PortView, state: MotionInput, spawn: Spawn) {
    if (!state.connected || this.source !== state.dataSource) this.reset();
    if (!state.connected || delta <= 0) return;
    this.source = state.dataSource;
    this.refresh(view, state.activePorts);
    this.schedule('rx', delta, state, spawn);
    this.schedule('tx', delta, state, spawn);
  }

  private schedule(direction: Direction, delta: number, state: MotionInput, spawn: Spawn) {
    const size = this.visible.length;
    if (!size) return;
    const etw = state.dataSource === 'etw';
    const rx = direction === 'rx';
    const linkLevel = rx ? state.rxLevel : state.txLevel;
    const linkRate = linkActive(state, direction) ? 0.22 + linkLevel * 3.8 : 0;

    const start = this.cursor[direction] % size;
    let budget = MAX_SPAWNS_PER_DIRECTION_FRAME;
    for (let offset = 0; offset < size; offset++) {
      const index = (start + offset) % size;
      const clock = this.visible[index];
      const port = clock.row;
      const pps = rx ? port.rxPps : port.txPps;
      const rate = etw
        ? (pps > 0 ? 0.32 + 9.4 * logLevel(pps, state.adaptivePortPps) : 0)
        : linkRate * clamp(port.connectionCount, 1, 8);

      if (rate === 0) {
        // Drop pending work immediately, even if other ports still have traffic.
        if (clock[direction] >= 1) clock[direction] = seededFraction(port.port, direction);
        continue;
      }
      const due = clock[direction] + rate * delta;
      const count = Math.min(budget, MAX_SPAWNS_PER_PORT_FRAME, Math.floor(due));
      // Retain at most one pending emission. Resume at the first unserved port.
      clock[direction] = Math.min(1, due - count);
      if (!count) continue;
      const level = etw
        ? logLevel(rx ? port.rxBps : port.txBps, state.adaptivePortBps)
        : linkLevel;
      spawn(port, direction, level, count);
      budget -= count;
      this.cursor[direction] = index + 1;
    }
  }
}
