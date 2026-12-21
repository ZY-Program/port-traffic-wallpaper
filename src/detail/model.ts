import type { ActivePort, MetricsDataSource, PortConnection } from '../types.ts';

// Rates in helper snapshots are bytes and packets per second, not bits.
export function formatRate(rate: number) {
  const amount = Math.max(0, rate);
  if (!amount) return '0';
  return amount.toFixed(amount >= 100 ? 0 : amount >= 10 ? 1 : 2);
}

export function formatBytes(rate: number) {
  const units = ['B/s', 'KB/s', 'MB/s', 'GB/s'];
  let amount = Math.max(0, rate);
  let index = 0;
  while (amount >= 1024 && index < units.length - 1) {
    amount /= 1024;
    index++;
  }
  return `${index ? formatRate(amount) : amount.toFixed(0)} ${units[index]}`;
}

export function endpoint(address: string, port: number) {
  return `${address.includes(':') ? '[' + address + ']' : address}:${port}`;
}

type ProcessGroup = {
  pid: number;
  processName: string;
  protocols: Set<string>;
  rxBps: number;
  txBps: number;
  pps: number;
  connections: PortConnection[];
};

type Throughput = Pick<PortConnection, 'rxBps' | 'txBps'>;

function busiestFirst(a: Throughput, b: Throughput) {
  return (b.rxBps + b.txBps) - (a.rxBps + a.txBps);
}

export function groupByProcess(port: ActivePort): ProcessGroup[] {
  const groups = new Map<string, ProcessGroup>();
  for (const connection of port.connections) {
    if (connection.localPort !== port.port) continue;
    const {pid, processName} = connection;
    const key = `${pid}:${processName}`;
    let group = groups.get(key);
    if (!group) {
      group = {
        pid, processName, rxBps: 0, txBps: 0, pps: 0,
        protocols: new Set(), connections: [],
      };
      groups.set(key, group);
    }
    group.protocols.add(connection.protocol.toUpperCase());
    group.rxBps += connection.rxBps;
    group.txBps += connection.txBps;
    group.pps += connection.rxPps + connection.txPps;
    group.connections.push(connection);
  }

  // Only sort arrays owned by this projection, never the shared snapshot.
  for (const group of groups.values()) group.connections.sort(busiestFirst);
  return [...groups.values()].sort(busiestFirst);
}

export type DetailSource = MetricsDataSource | 'offline';

// The standard sampler knows socket counts, but cannot measure a particular port.
export function describePort(source: DetailSource, port?: ActivePort) {
  const measured = source === 'etw';
  const offline = source === 'offline';
  const groups = measured && port ? groupByProcess(port) : [];
  const label = offline ? 'PORT · OFFLINE' : measured ? 'PORT · ETW' : 'PORT · ESTIMATED';
  const metrics = [
    ['RX', measured ? formatBytes(port?.rxBps ?? 0) : '—'],
    ['TX', measured ? formatBytes(port?.txBps ?? 0) : '—'],
    ['RX PPS', measured ? formatRate(port?.rxPps ?? 0) : '—'],
    ['TX PPS', measured ? formatRate(port?.txPps ?? 0) : '—'],
    ['TCP', offline ? '—' : port?.tcpConnections ?? 0],
    ['UDP', offline ? '—' : port?.udpEndpoints ?? 0],
    ['PROC', measured ? groups.length : '—'],
  ] as const;

  let empty = 'NO CONNECTION DETAILS';
  if (offline) empty = 'WAITING FOR NETWORK DATA';
  else if (!measured) empty = 'ENABLE ETW FOR PORT RATES AND PROCESSES';
  else if (!port) empty = 'NO CURRENT ACTIVITY';
  else if (port.connectionCount > 0 && !port.rxBps && !port.txBps && !port.rxPps && !port.txPps) {
    empty = 'IDLE · NO PACKETS IN THIS SAMPLE';
  }
  return { label, metrics, groups, empty };
}
