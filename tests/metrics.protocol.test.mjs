import assert from 'node:assert/strict';
import test from 'node:test';
import { decodeMetrics } from '../src/metrics/protocol.ts';
import standard from './fixtures/metrics/standard.json' with { type: 'json' };
import etw from './fixtures/metrics/enhanced.json' with { type: 'json' };

test('documented minimal frame needs no metadata or per-port traffic', () => {
  const frame = decodeMetrics(standard);
  assert.equal(frame.status, 'online');
  assert.equal(frame.targetRxBps, 128000);
  assert.equal(frame.targetTxBps, 32000);
  assert.equal(frame.dataSource, 'standard');
  assert.equal(frame.enhanced.status, 'unavailable');
  assert.deepEqual(frame.activePorts, [{
    port: 443, tcpConnections: 3, udpEndpoints: 0, connectionCount: 3,
    rxBps: 0, txBps: 0, rxPps: 0, txPps: 0, rxAvgPacketBytes: 0, txAvgPacketBytes: 0, connections: [],
  }]);
});

test('enhanced rows preserve supplied means and derive missing means from bytes / packets', () => {
  const frame = decodeMetrics(etw);
  assert.equal(frame.adapterName, 'Test link');
  assert.equal(frame.enhanced.status, 'live');
  assert.deepEqual(frame.activePorts.map(p => p.port), [0, 65535]);
  const [rx, tx] = frame.activePorts;
  assert.equal(rx.rxAvgPacketBytes, 700);
  assert.equal(tx.txAvgPacketBytes, 64);
  assert.equal(rx.connections[0].rxAvgPacketBytes, 700);
  assert.equal(rx.connections[0].protocol, 'tcp');
  assert.equal(rx.connections[0].remotePort, 443);
  assert.equal(frame.sampleIntervalMs, 5000);
});

test('reject malformed envelopes before publishing any rows', () => {
  for (const bad of [null, {}, [], { ...standard, status: 'garbage' }, { ...standard, rxBps: 'Infinity' },
    { ...standard, txBps: true }, { ...standard, activePorts: {} }]) {
    assert.equal(decodeMetrics(bad), null);
  }
});

test('drop invalid siblings, prevent duplicate lanes and isolate foreign connection rows', () => {
  const activePorts = [
    ...[undefined, null, false, {}, -1, -0.2, 0.9, 65536, Infinity, ''].map(port => ({ port, txBps: 1 })),
    null, [], { port: 5, txBps: 'Infinity' }, { port: 7, txBps: 16 },
    { port: '7', udpEndpoints: 1, txBps: -1, connections: [null, { localPort: 8 }] },
  ];
  const frame = decodeMetrics({ ...standard, activePorts, enhanced: { status: 'future' } });
  assert.equal(frame.enhanced.status, 'unavailable');
  assert.deepEqual(frame.activePorts.map(p => [p.port, p.connectionCount, p.txBps, p.connections]), [[7, 1, 0, []]]);
});

test('helper-reported offline preserves collector controls without exposing stale traffic', () => {
  const frame = decodeMetrics({ ...etw, status: 'offline' });
  assert.deepEqual(frame.activePorts, []);
  assert.equal(frame.targetRxBps, 0);
  assert.equal(frame.enhanced.requested, true);
});

test('adapter exceptions are valid offline frames and keep the helper controls available', () => {
  const status = 'offline:NetworkInformationException';
  const frame = decodeMetrics({ ...etw, status });
  assert.ok(frame);
  assert.equal(frame.status, status);
  assert.equal(frame.enhanced.status, 'live');
  assert.deepEqual(frame.activePorts, []);
  assert.equal(frame.targetRxBps + frame.targetTxBps, 0);
  for (const invalid of ['offline:', 'offline:network failure', 'online:Error']) {
    assert.equal(decodeMetrics({ ...etw, status: invalid }), null);
  }
});
