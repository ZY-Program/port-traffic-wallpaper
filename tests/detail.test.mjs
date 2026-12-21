import test from 'node:test';
import assert from 'node:assert/strict';
import { endpoint, formatRate, formatBytes, groupByProcess } from '../src/detail/model.ts';

function row(pid, name, protocol, rxBps, txBps, localPort = 443) {
  return Object.freeze({
    pid, processName: name, protocol, localPort, rxBps, txBps, rxPps: 2, txPps: 0.5,
  });
}

test('detail totals by process include both directions and exclude unrelated local ports', () => {
  const connections = Object.freeze([
    row(1, 'web', 'tcp', 10, 0),
    row(1, 'worker', 'udp', 1, 0),
    row(2, 'web', 'tcp', 0, 80),
    row(1, 'web', 'udp', 1, 90),
    row(2, 'web', 'tcp', 500, 400, 444),
  ]);
  const groups = groupByProcess({ port: 443, connections });
  assert.deepEqual(groups.map(g => [g.pid, g.processName, g.rxBps, g.txBps, g.pps]), [
    [1, 'web', 11, 90, 5],
    [2, 'web', 0, 80, 2.5],
    [1, 'worker', 1, 0, 2.5],
  ]);
  assert.deepEqual(groups[0].connections, [connections[3], connections[0]]);
  assert.deepEqual(groups[0].protocols, new Set(['TCP', 'UDP']));
});

test('endpoint display preserves port zero and separates IPv6 port suffix', () => {
  assert.equal(endpoint('192.0.2.2', 0), '192.0.2.2:0');
  assert.equal(endpoint('2001:db8::42', 65535), '[2001:db8::42]:65535');
  assert.deepEqual(groupByProcess({port: 0, connections: []}), []);
});

test('detail formatter keeps binary rate thresholds and legacy precision', () => {
  assert.deepEqual([0, 1, 1023, 1024, 1536, 10 * 2**20, 100 * 2**30].map(formatBytes),
    ['0 B/s', '1 B/s', '1023 B/s', '1.00 KB/s', '1.50 KB/s', '10.0 MB/s', '100 GB/s']);
  assert.deepEqual([0, 0.75, 23.41, 140].map(formatRate), ['0', '0.75', '23.4', '140']);
});
