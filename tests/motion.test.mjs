import assert from 'node:assert/strict';
import test from 'node:test';
import { Motion } from '../src/motion.ts';
import { createPortView, createTopView } from '../src/ports.ts';

const top = createTopView();
const leaf = createPortView(64, 127, 64, 1, 2);
const detail = createPortView(80, 80, 1, 1, 3);
const layout = { left: 10, right: 1010, pipeWidth: 1000 };
const port = {
  port: 80, connectionCount: 8, rxBps: 4096, txBps: 4096, rxPps: 64, txPps: 64,
  rxAvgPacketBytes: 64, txAvgPacketBytes: 1500,
};
const sample = {
  connected: true, activePorts: [port], dataSource: 'standard',
  rxBps: 1024, txBps: 1024, rxLevel: 1, txLevel: 1,
  adaptivePortBps: 4096, adaptivePortPps: 64,
};

test('at full speed both directions advance 25.5px per 50ms and drain after disconnect', () => {
  const motion = new Motion(() => 0.5);
  // Let both staggered clocks fire, then track the distance for a single frame.
  for (let i = 0; i < 4; i++) motion.step(0.05, layout, top, sample, false);
  const inbound = motion.particles.find(p => p.direction === 'rx');
  const outbound = motion.particles.find(p => p.direction === 'tx');
  const initialRx = inbound.x;
  const initialTx = outbound.x;
  motion.step(0.05, layout, top, sample, false);
  assert.equal(inbound.x, initialRx + 25.5);
  assert.equal(outbound.x, initialTx - 25.5);
  assert.equal(inbound.speed, 510);
  assert.equal(inbound.portT, 80 / 2047);
  assert.equal(inbound.trail, 98);
  const count = motion.particles.length;
  motion.step(0.05, layout, top, sample, true);
  assert.equal(motion.particles.length, count);
  assert.equal(inbound.x, initialRx + 51);
  motion.step(0.05, layout, top, { ...sample, connected: false }, false);
  assert.equal(motion.particles.length, count);
  assert.equal(outbound.x, initialTx - 76.5);
  motion.step(2.1, layout, top, { ...sample, connected: false }, false);
  assert.equal(motion.particles.length, 0);
});

test('ETW waves use per-port throughput and directional packet sizes in the selected port', () => {
  const motion = new Motion(() => 0.5);
  const etw = {
    ...sample, dataSource: 'etw', rxLevel: 0, txLevel: 0, rxBps: 0, txBps: 0,
    activePorts: [port, { ...port, port: 81 }],
  };
  motion.step(0.125, layout, detail, etw, false);
  assert.equal(motion.particles.length, 0);
  assert.ok(motion.portWaves.every(w => w.port === 80 && w.lane === 0 && w.speed === 510));
  assert.equal(motion.portWaves.find(w => w.direction === 'rx').length, 47);
  assert.equal(motion.portWaves.find(w => w.direction === 'tx').length, 109);
});

test('saturated frames retain at most 1800 dots or 512 waves', () => {
  // Repeated bursts from different groups of five ports force new ETW leading
  // pulses even when a steady load would stay far below the hard pool limit.
  const groups = [0, 5].map(offset => ({ ...sample, dataSource: 'etw',
    activePorts: Array.from({ length: 5 }, (_, n) => ({ ...port, port: 64 + offset + n })),
  }));
  for (const [view, count] of [[top, 1800], [leaf, 512]]) {
    const motion = new Motion(() => 0.5);
    for (let frame = 0; frame < 200; frame++) motion.step(1 / 144, layout, view, groups[frame % 2], false);
    const flights = [...motion.particles, ...motion.portWaves];
    assert.equal(flights.length, count);
    assert.equal(new Set(flights).size, count);
    assert.ok(flights.every(f => f.port >= view.start && f.port <= view.end));
  }
});

test('returning from a saturated child preserves every parent sibling trajectory', () => {
  const wide = { left: 10, right: 3840, pipeWidth: 3830 };
  const parent = createTopView();
  const child = createPortView(0, 2047, 32, 64, 1);
  const row = portNumber => ({
    port: portNumber, connectionCount: 8,
    rxBps: 1024 * 1024, txBps: 1024 * 1024,
    rxPps: 1024, txPps: 1024,
    rxAvgPacketBytes: 64, txAvgPacketBytes: 1500,
  });
  const selected = Array.from({ length: 14 }, (_, index) => row(index * 100 + 80));
  const siblings = Array.from({ length: 14 }, (_, index) => row(4096 + index * 100));
  const state = {
    ...sample, dataSource: 'etw', rxBps: 28 * 1024 * 1024, txBps: 28 * 1024 * 1024,
    activePorts: [...selected, ...siblings],
  };
  const control = new Motion(() => 0.5);
  const active = new Motion(() => 0.5);
  const advance = (motion, view, frames) => {
    for (let frame = 0; frame < frames; frame++) motion.step(1 / 144, wide, view, state, false);
  };
  advance(control, parent, 1440);
  advance(active, parent, 1440);
  active.migrate(child, [], false, null);
  advance(control, parent, 1440);
  advance(active, child, 1440);
  active.migrate(parent, [], false, null);
  active.step(1 / 144, wide, parent, state, false);
  control.step(1 / 144, wide, parent, state, false);

  const signature = motion => motion.particles
    .filter(flight => flight.port >= 4096)
    .map(flight => [flight.port, flight.direction, flight.x, flight.speed, flight.age,
      flight.trail, flight.intensity].join('|'))
    .sort();
  assert.deepEqual(signature(active), signature(control));
  assert.equal(active.particles.length, 1800);
  assert.ok(active.particles.some(flight => flight.port < 2048));
});

test('zoom preserves a flight through group, wave and detail and back to a particle', () => {
  const motion = new Motion(() => 0.5);
  const group = createPortView(0, 2047, 32, 64, 1);
  const state = { ...sample, activePorts: [port, { ...port, port: 81 }, { ...port, port: 2048 }] };
  motion.step(0.05, layout, top, state, false);
  const original = motion.particles.find(p => p.port === 80);
  const { age, x, speed, life, intensity, trail, radius } = original;
  motion.migrate(group, [{ y: 40, height: 50 }], true, 0);
  assert.ok(motion.particles.every(p => p.port !== 2048));
  assert.equal(original.lane, 1);
  assert.equal(original.portT, 16 / 63);
  assert.equal(original.transitionFromY, 42 + 80 / 2047 * 46);
  assert.equal(original.transitionSourceHoverAmount, 1);
  motion.clearHints();
  assert.equal(original.transitionFromY, null);
  assert.equal(original.transitionSourceHoverAmount, 0);

  motion.migrate(leaf, [], true, 1);
  assert.equal(motion.particles.length, 0);
  assert.ok(motion.portWaves.includes(original));
  assert.equal(original.lane, 16);
  assert.equal(original.transitionSourceHoverAmount, 1);
  assert.equal(original.length, trail);
  motion.migrate(detail, [], true, 16);
  assert.ok(motion.portWaves.every(w => w.port === 80 && w.lane === 0));
  assert.equal(original.viewId, '3:80-80');
  motion.migrate(leaf, [], false, null);
  motion.migrate(group, [], false, null);
  assert.equal(motion.portWaves.length, 0);
  assert.ok(motion.particles.includes(original));
  assert.equal(original.viewId, '1:0-2047');
  assert.equal(original.transitionFromY, null);
  assert.equal(original.transitionSourceHoverAmount, 0);
  assert.deepEqual([original.age, original.x, original.speed, original.life, original.intensity,
    original.trail, original.radius], [age, x, speed, life, intensity, trail, radius]);
});

test('migration trims overflow immediately and reused flights forget the old hover', () => {
  const motion = new Motion(() => 0.5);
  const rows = Array.from({ length: 64 }, (_, n) => ({ ...port, port: n + 64 }));
  const state = { ...sample, activePorts: rows };
  for (let i = 0; i < 64; i++) {
    const start = i % 2 ? 5 : 0;
    motion.step(1 / 60, layout, top,
      { ...state, dataSource: 'etw', activePorts: rows.slice(start, start + 5) }, false);
  }
  assert.ok(motion.particles.length > 512);
  motion.migrate(leaf, [], false, 0);
  assert.equal(motion.portWaves.length, 512);
  assert.ok(motion.portWaves.every(w => w.transitionSourceHoverAmount === 1));
  motion.step(5, layout, leaf, state, true);
  assert.equal(motion.portWaves.length, 0);
  motion.step(0.05, layout, leaf, state, false);
  assert.ok(motion.portWaves.length > 0);
  assert.ok(motion.portWaves.every(w => w.transitionSourceHoverAmount === 0));
});
