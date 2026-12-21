import { PORT_MIN, PORT_MAX } from '../constants.ts';
import type { ActivePort, EnhancedModeState, MetricsDataSource, PortConnection } from '../types.ts';

type Row = Record<string, unknown>;

export type Snapshot = {
  status: 'online' | 'offline' | `offline:${string}`;
  adapterName: string;
  targetRxBps: number;
  targetTxBps: number;
  dataSource: MetricsDataSource;
  enhanced: EnhancedModeState;
  activePorts: ActivePort[];
  sampleIntervalMs: number;
};

function record(value: unknown): value is Row {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown, fallback = '') {
  return typeof value === 'string' && value.length ? value : fallback;
}

// Older captures may have serialized rates and port numbers as decimal strings.
function number(value: unknown) {
  if (typeof value === 'string' && value.trim() !== '') value = Number(value);
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= 0 && value <= Number.MAX_SAFE_INTEGER ? value : undefined;
}

function rate(value: unknown) {
  return number(value) ?? 0;
}

function port(value: unknown) {
  const n = number(value);
  return n !== undefined && Number.isInteger(n) && n >= PORT_MIN && n <= PORT_MAX ? n : undefined;
}

function packetSize(value: unknown, bytes: number, packets: number) {
  return rate(value) || rate(bytes / packets);
}

function traffic(row: Row) {
  const rxBps = rate(row.rxBps);
  const txBps = rate(row.txBps);
  const rxPps = rate(row.rxPps);
  const txPps = rate(row.txPps);
  return {
    rxBps, txBps, rxPps, txPps,
    rxAvgPacketBytes: packetSize(row.rxAvgPacketBytes, rxBps, rxPps),
    txAvgPacketBytes: packetSize(row.txAvgPacketBytes, txBps, txPps),
  };
}

function connections(rows: unknown, owner: number): PortConnection[] {
  if (!Array.isArray(rows)) return [];
  const result: PortConnection[] = [];
  for (const row of rows) {
    if (!record(row)) continue;
    const localPort = row.localPort === undefined ? owner : port(row.localPort);
    const remotePort = row.remotePort === undefined ? 0 : port(row.remotePort);
    if (localPort !== owner || remotePort === undefined) continue;
    result.push({
      protocol: text(row.protocol, 'unknown').toLowerCase(),
      processName: text(row.processName, 'unknown'),
      pid: Math.trunc(rate(row.pid)),
      localAddress: text(row.localAddress),
      localPort,
      remoteAddress: text(row.remoteAddress),
      remotePort,
      state: text(row.state, 'active'),
      ...traffic(row),
    });
  }
  return result;
}

function activePorts(rows: unknown[]): ActivePort[] {
  const byPort = new Map<number, ActivePort>();
  for (const row of rows) {
    if (!record(row)) continue;
    const n = port(row.port);
    if (n === undefined) continue;
    const tcpConnections = Math.trunc(rate(row.tcpConnections));
    const udpEndpoints = Math.trunc(rate(row.udpEndpoints));
    const connectionCount = Math.trunc(number(row.connectionCount) ?? (tcpConnections + udpEndpoints));
    const rates = traffic(row);
    if (!connectionCount && !rates.rxBps && !rates.txBps && !rates.rxPps && !rates.txPps) continue;
    byPort.set(n, {
      port: n, tcpConnections, udpEndpoints, connectionCount,
      ...rates,
      connections: connections(row.connections, n),
    });
  }
  return [...byPort.values()].sort((a, b) => a.port - b.port);
}

export function unavailable(error: string): EnhancedModeState {
  return { requested: false, status: 'unavailable', dataSource: 'standard', error };
}

function enhanced(row: unknown, source: MetricsDataSource): EnhancedModeState {
  if (!record(row)) return unavailable('Enhanced mode state is unavailable.');
  const status = row.status;
  if (status !== 'off' && status !== 'starting' && status !== 'live' &&
      status !== 'failed' && status !== 'unavailable') {
    return unavailable('Unknown enhanced mode status.');
  }
  return {
    requested: row.requested === true,
    status,
    dataSource: row.dataSource === 'etw' || row.dataSource === 'standard' ? row.dataSource : source,
    error: text(row.error) || undefined,
  };
}

/** Validate the whole frame before replacing any state. A malformed row is local to that row. */
export function decodeMetrics(raw: unknown): Snapshot | null {
  if (!record(raw)) return null;
  const status = raw.status === undefined ? 'online' : raw.status;
  if (status !== 'online' && status !== 'offline' &&
      !(typeof status === 'string' && /^offline:[A-Za-z][A-Za-z0-9_]*Exception$/.test(status))) return null;
  const rx = number(raw.rxBps);
  const tx = number(raw.txBps);
  if (status === 'online' && (rx === undefined || tx === undefined)) return null;
  const rows = raw.activePorts ?? [];
  if (!Array.isArray(rows)) return null;
  const source = raw.dataSource === 'etw' ? 'etw' : 'standard';
  const interval = number(raw.sampleIntervalMs) ?? 100;
  return {
    status: status as Snapshot['status'],
    adapterName: text(raw.displayName, text(raw.adapterId, 'NETWORK LINK')),
    targetRxBps: status === 'online' ? rx! : 0,
    targetTxBps: status === 'online' ? tx! : 0,
    dataSource: source,
    enhanced: enhanced(raw.enhanced, source),
    activePorts: status === 'online' ? activePorts(rows) : [],
    sampleIntervalMs: Math.max(100, Math.min(5000, interval)),
  };
}
