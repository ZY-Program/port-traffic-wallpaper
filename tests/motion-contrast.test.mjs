import assert from 'node:assert/strict';
import test from 'node:test';
import { Motion } from '../src/motion.ts';
import { createPortView, createTopView } from '../src/ports.ts';

const top = createTopView();
const focus = createPortView(5353, 5353, 1, 1, 3);
const layout = { left: 0, right: 1200, pipeWidth: 1200 };
const bound = Object.freeze({
  port: 5353, tcpConnections: 0, udpEndpoints: 32, connectionCount: 32,
  rxBps: 0, txBps: 0, rxPps: 0, txPps: 0, rxAvgPacketBytes: 0, txAvgPacketBytes: 0,
});
const standard = {
  connected: true, activePorts: [bound], dataSource: 'standard',
  rxBps: 65536, txBps: 16384, rxLevel: 1, txLevel: 0.8,
  adaptivePortBps: 1024 * 1024, adaptivePortPps: 2048,
};
const silent = { ...standard, dataSource: 'etw' };
const packet = { ...bound, rxBps: 640, rxPps: 10, rxAvgPacketBytes: 64 };

test('32 UDP bindings on 5353 stay subdued and old estimates fade after the first ETW frame', () => {
  const motion = new Motion(() => 0.5);
  for (let i = 0; i < 240; i++) motion.step(1 / 60, layout, focus, standard, false);
  for (const direction of ['rx', 'tx']) {
    const waves = motion.portWaves.filter(w => w.direction === direction);
    assert.ok(waves.length >= 1 && waves.length <= 5, direction + ' waves ' + waves.length);
    assert.ok(waves.every(w => w.intensity <= 0.5));
  }
  const original = motion.portWaves[0];
  const initial = original.intensity;
  motion.step(1 / 60, layout, focus, silent, false);
  assert.ok(motion.portWaves.includes(original) && original.intensity < initial);
  for (let i = 0; i < 30; i++) motion.step(1 / 60, layout, focus, silent, false);
  assert.equal(motion.portWaves.length, 0);
});

test('even a single weak ETW sample emits immediately, only on its own port and direction', () => {
  for (const view of [top, focus]) {
    const motion = new Motion(() => 0.5);
    const live = { ...silent, activePorts: [packet, { ...bound, port: 5354 }] };
    const flights = view === top ? motion.particles : motion.portWaves;
    motion.step(1 / 144, layout, view, live, false);
    assert.equal(flights.length, 1);
    const first = flights[0];
    assert.equal(first.port, 5353);
    assert.equal(first.direction, 'rx');
    assert.ok(first.intensity > 0.5);
    assert.ok((view === top ? first.trail : first.length) >= 40);
    for (let i = 0; i < 60; i++) motion.step(1 / 60, layout, view, silent, false);
    assert.deepEqual(flights, [first]);
    motion.step(1 / 60, layout, view, live, false);
    assert.equal(flights.length, 2);
  }
});

test('a packed lane cannot exhaust the pool before a packet crosses a 1880px screen', () => {
  const motion = new Motion(() => 0.5);
  const live = { ...silent, activePorts: Array.from({ length: 200 }, (_, i) => ({
    ...packet, port: 5000 + i, rxBps: 1048576, rxPps: 2048, txBps: 1048576, txPps: 2048,
  })) };
  const wide = { left: 0, right: 1880, pipeWidth: 1880 };
  for (let i = 0; i < 300; i++) motion.step(1 / 60, wide, top, live, false);
  assert.ok(motion.particles.length < 900, String(motion.particles.length));
  assert.ok(motion.particles.some(p => p.direction === 'rx' && p.x >= 1700));
  assert.ok(motion.particles.some(p => p.direction === 'tx' && p.x <= 180));
});

test('a full 64-port leaf keeps both directions moving across a 4K display', () => {
  const view = createPortView(5312, 5375, 64, 1, 2);
  const wide = { left: 0, right: 3760, pipeWidth: 3760 };
  const ports = Array.from({ length: 64 }, (_, i) => ({
    ...packet, port: 5312 + i, rxBps: 1048576, rxPps: 2048, txBps: 1048576, txPps: 2048,
  }));
  for (const dataSource of ['standard', 'etw']) {
    const state = { ...standard, activePorts: ports, dataSource };
    const motion = new Motion(() => 0.5);
    for (let i = 0; i < 660; i++) motion.step(1 / 60, wide, view, state, false);
    assert.ok(motion.portWaves.some(w => w.direction === 'rx' && w.x > 3600), dataSource + ' RX');
    assert.ok(motion.portWaves.some(w => w.direction === 'tx' && w.x < 160), dataSource + ' TX');
    assert.ok(motion.portWaves.length < 512, dataSource + ' reached the pool limit');
  }
});
