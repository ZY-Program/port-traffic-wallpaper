import assert from 'node:assert/strict';
import test from 'node:test';
import { Emissions } from '../src/motion/emissions.ts';
import { createTopView } from '../src/ports.ts';

const top = createTopView();
const rows = Array.from({ length: 200 }, (_, port) => ({
  port, tcpConnections: 8, udpEndpoints: 0, connectionCount: 8, rxBps: 4096, txBps: 0, rxPps: 64, txPps: 0,
}));
const sample = {
  connected: true, activePorts: rows, dataSource: 'standard',
  rxBps: 512, txBps: 512, rxLevel: 1, txLevel: 1,
  adaptivePortBps: 4096, adaptivePortPps: 64,
};

function tick(clock, state, dt) {
  const events = [];
  clock.step(dt, top, state, (port, direction, level, count) => {
    for (let i = 0; i < count; i++) events.push({ port: port.port, direction, level });
  });
  return events;
}

test('both directions rotate through 200 saturated ports with independent budgets', () => {
  const clock = new Emissions();
  const next = { rx: 0, tx: 0 };
  const seen = { rx: new Set(), tx: new Set() };
  for (let frame = 0; frame < 5; frame++) {
    // Force all 200 timers past a full credit despite lane compression.
    const emitted = tick(clock, sample, 8);
    for (const direction of ['rx', 'tx']) {
      const ports = emitted.filter(e => e.direction === direction).map(e => e.port);
      assert.equal(ports.length, 90);
      for (const port of new Set(ports)) {
        assert.equal(port, next[direction]);
        seen[direction].add(port);
        next[direction] = (port + 1) % 200;
      }
    }
  }
  assert.equal(seen.rx.size, 200);
  assert.equal(seen.tx.size, 200);
});

test('stopped ETW ports cannot consume debt while another port is still receiving', () => {
  const clock = new Emissions();
  const state = { ...sample, dataSource: 'etw' };
  const first = tick(clock, state, 4);
  assert.equal(first.length, 90);
  assert.ok(first.every(e => e.direction === 'rx' && e.level === 1));
  const silent = rows.map(row => ({ ...row, rxPps: 0 }));
  silent[150].rxPps = 64;
  const second = tick(clock, { ...state, activePorts: silent }, 0.001);
  assert.deepEqual(second, [{ port: 150, direction: 'rx', level: 1 }]);
});

test('a stopped link suppresses the smoothed tail and stalled frames have a per-port cap', () => {
  const clock = new Emissions();
  const state = { ...sample, activePorts: rows.slice(0, 1), targetRxBps: 0 };
  assert.deepEqual(tick(clock, state, 10).map(e => e.direction), Array(5).fill('tx'));
  assert.deepEqual(tick(clock, { ...state, txBps: 511 }, 10), []);
  assert.deepEqual(tick(clock, { ...state, connected: false }, 10), []);
});

test('sampling frequency does not change density below saturation', () => {
  const state = { ...sample, activePorts: rows.slice(0, 1), txBps: 0 };
  for (const fps of [30, 60, 144]) {
    const clock = new Emissions();
    let count = 0;
    for (let i = 0; i < fps * 5; i++) count += tick(clock, state, 1 / fps).length;
    // Eight TCP connections contribute 3.85 events/s plus an initial phase < 1.
    assert.ok(count === 19 || count === 20, String(count));
  }
});
