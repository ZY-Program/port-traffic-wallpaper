import type { ActivePort, PortConnection } from '../types.ts';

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
