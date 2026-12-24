import {
  ACTIVITY_THRESHOLD_BPS,
  MAX_PARTICLES,
  MAX_PORT_WAVES,
  MAX_SPAWNS_PER_DIRECTION_FRAME,
  MAX_SPAWNS_PER_PORT_FRAME,
  PARTICLE_SPEED_SCALE,
} from '../constants.ts';
import { clamp, seededFraction } from '../math.ts';
import { portToLaneInView, usesPortWaves } from '../ports.ts';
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

type Phase = { credit: number; active: boolean; share: number; logBps: number; logPps: number };
type Clock = { row: ActivePort; lane: number; rx: Phase; tx: Phase };
type Spawn = (port: ActivePort, direction: Direction, level: number, count: number) => void;

export function logLevel(value: number, scale: number) {
  return clamp(Math.log1p(Math.max(0, value)) / Math.log1p(Math.max(1, scale)), 0, 1);
}

export function travelSpeed(level: number) {
  return (90 + level * 760) * PARTICLE_SPEED_SCALE;
}

function linkActive(state: MotionInput, direction: Direction) {
  const rx = direction === 'rx';
  const target = rx ? state.targetRxBps : state.targetTxBps;
  const smoothed = rx ? state.rxBps : state.txBps;
  return target !== 0 && smoothed >= ACTIVITY_THRESHOLD_BPS;
}

function phase(port: number, direction: Direction): Phase {
  return { credit: seededFraction(port, direction), active: false, share: 1, logBps: 0, logPps: 0 };
}

// Bound sockets tell us where traffic might be, never how many packets crossed.
// Several listeners for the same UDP port still represent a single candidate.
function estimateWeight(row: ActivePort) {
  if (!row.connectionCount) return 0;
  const tcp = row.tcpConnections ?? row.connectionCount;
  return tcp > 0 ? 1 + 0.25 * Math.log2(Math.min(tcp, 8)) : 0.7;
}

// One clock per visible port. Each direction has its own phase and frame budget.
export class Emissions {
  private clocks = new Map<number, Clock>();
  private visible: Clock[] = [];
  private rows?: readonly ActivePort[];
  private viewId?: string;
  private source?: MetricsDataSource;
  private fieldWeight = { rx: 0, tx: 0 };
  private cursor = { rx: 0, tx: 0 };

  // Inherit the selected ports' phases without sharing any mutable timers.
  // Otherwise even an isolated ETW packet gets a second leading pulse on drill.
  fork(view: PortView) {
    const child = new Emissions();
    child.source = this.source;
    for (const [port, clock] of this.clocks) {
      if (port < view.start || port > view.end) continue;
      child.clocks.set(port, { ...clock, rx: { ...clock.rx }, tx: { ...clock.tx } });
    }
    return child;
  }

  reset() {
    this.rows = undefined;
    this.visible.length = 0;
    this.clocks.clear();
    this.cursor.rx = this.cursor.tx = 0;
  }

  private refresh(view: PortView, rows: readonly ActivePort[]) {
    if (this.viewId === view.id && this.rows === rows) return;
    this.rows = rows;
    this.viewId = view.id;
    this.visible.length = 0;
    const next = new Map<number, Clock>();
    for (const row of rows) {
      const port = row.port;
      const lane = portToLaneInView(port, view);
      if (lane === null || next.has(port)) continue;
      const clock = this.clocks.get(port) ?? { row, lane, rx: phase(port, 'rx'), tx: phase(port, 'tx') };
      clock.row = row;
      clock.lane = lane;
      next.set(port, clock);
      this.visible.push(clock);
    }
    this.clocks = next;
    this.balance(view, 'rx');
    this.balance(view, 'tx');
  }

  // Recompute only on a new sample or zoom. Compress crowded lanes first, then
  // the visible field. Idle ETW bindings never dilute a real packet's share.
  private balance(view: PortView, direction: Direction) {
    const measured = this.source === 'etw';
    const weights = new Float64Array(view.laneCount);
    for (const clock of this.visible) {
      const row = clock.row;
      const packets = direction === 'rx' ? row.rxPps : row.txPps;
      const weight = measured ? Number(packets > 0) : estimateWeight(row);
      const timer = clock[direction];
      timer.share = weight;
      // Samples change far less often than frames. Only the adaptive scales
      // need recalculating each tick, even when several ancestors are active.
      if (measured && weight) {
        timer.logBps = Math.log1p(Math.max(0, direction === 'rx' ? row.rxBps : row.txBps));
        timer.logPps = Math.log1p(packets);
      }
      weights[clock.lane] += weight;
    }
    const laneLimit = measured ? 5 : 12;
    const fieldLimit = measured ? (usesPortWaves(view) ? 6 : 14) : 36;
    let total = 0;
    for (const weight of weights) total += Math.min(weight, laneLimit);
    this.fieldWeight[direction] = Math.min(total, fieldLimit);
    const scale = fieldLimit / Math.max(fieldLimit, total);
    for (const clock of this.visible) {
      clock[direction].share *= scale * laneLimit / Math.max(laneLimit, weights[clock.lane]);
    }
  }

  step(delta: number, view: PortView, state: MotionInput, spawn: Spawn, pipeWidth = 0) {
    if (!state.connected || this.source !== state.dataSource) this.reset();
    if (!state.connected || delta <= 0) return;
    this.source = state.dataSource;
    this.refresh(view, state.activePorts);
    // Steady occupancy is emission rate times travel time. Budget 42% of
    // the pool per direction, reserving the rest for bursts and speed jitter.
    const limit = usesPortWaves(view) ? MAX_PORT_WAVES : MAX_PARTICLES;
    const capacityPerPixel = limit * 0.42 / (pipeWidth + 80);
    this.schedule('rx', delta, state, spawn, capacityPerPixel);
    this.schedule('tx', delta, state, spawn, capacityPerPixel);
  }

  private schedule(direction: Direction, delta: number, state: MotionInput, spawn: Spawn, capacityPerPixel: number) {
    const size = this.visible.length;
    if (!size) return;
    const etw = state.dataSource === 'etw';
    const rx = direction === 'rx';
    const linkLevel = rx ? state.rxLevel : state.txLevel;
    const linkRate = linkActive(state, direction) ? 0.25 + linkLevel * 1.95 : 0;
    const bpsScale = etw ? Math.log1p(Math.max(1, state.adaptivePortBps)) : 1;
    const ppsScale = etw ? Math.log1p(Math.max(1, state.adaptivePortPps)) : 1;

    const space = capacityPerPixel / Math.max(1, this.fieldWeight[direction]);
    const start = this.cursor[direction] % size;
    let budget = MAX_SPAWNS_PER_DIRECTION_FRAME;
    for (let offset = 0; offset < size; offset++) {
      const index = (start + offset) % size;
      const clock = this.visible[index];
      const port = clock.row;
      const timer = clock[direction];
      if (!timer.share || (!etw && !linkRate)) {
        if (timer.credit >= 1) timer.credit = seededFraction(port.port, direction);
        timer.active = false;
        continue;
      }
      // A short, isolated ETW burst may last only one snapshot. Give it an
      // immediate leading pulse. In a crowd keep the staggered port phases.
      if (etw && !timer.active && timer.share === 1) timer.credit = 1;
      timer.active = true;
      const level = etw ? Math.min(1, timer.logBps / bpsScale) : linkLevel;
      const requested = etw ? 2 + 9 * Math.min(1, timer.logPps / ppsScale) : linkRate;
      const rate = timer.share * Math.min(requested, space * travelSpeed(level));
      const due = timer.credit + rate * delta;
      const count = Math.min(budget, MAX_SPAWNS_PER_PORT_FRAME, Math.floor(due));
      timer.credit = Math.min(1, due - count);
      if (!count) continue;
      spawn(port, direction, level, count);
      budget -= count;
      this.cursor[direction] = index + 1;
    }
  }
}
