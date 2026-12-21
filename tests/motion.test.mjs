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
  motion.step(0.05, layout, top, sample, false);
  const inbound = motion.particles.find(p => p.direction === 'rx');
  const outbound = motion.particles.find(p => p.direction === 'tx');
  assert.equal(inbound.x, 35.5);
  assert.equal(outbound.x, 984.5);
  assert.equal(inbound.speed, 510);
  assert.equal(inbound.portT, 80 / 2047);
  assert.equal(inbound.trail, 98);
  const count = motion.particles.length;
  motion.step(0.05, layout, top, sample, true);
  assert.equal(motion.particles.length, count);
  assert.equal(inbound.x, 61);
  motion.step(0.05, layout, top, { ...sample, connected: false }, false);
  assert.equal(motion.particles.length, count);
  assert.equal(outbound.x, 933.5);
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
  assert.equal(motion.portWaves.find(w => w.direction === 'rx').length, 23);
  assert.equal(motion.portWaves.find(w => w.direction === 'tx').length, 109);
});

test('saturated frames retain at most 1800 dots or 512 waves', () => {
  const state = { ...sample, activePorts: Array.from({ length: 256 }, (_, n) => ({ ...port, port: n })) };
  for (const [view, count] of [[top, 1800], [leaf, 512]]) {
    const motion = new Motion(() => 0.5);
    for (let frame = 0; frame < 15; frame++) motion.step(0.05, layout, view, state, false);
    const flights = [...motion.particles, ...motion.portWaves];
    assert.equal(flights.length, count);
    assert.equal(new Set(flights).size, count);
    assert.ok(flights.every(f => f.port >= view.start && f.port <= view.end));
  }
});
