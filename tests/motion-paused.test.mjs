import assert from 'node:assert/strict';
import test from 'node:test';
import { Motion } from '../src/motion.ts';
import { createChildView, createPortView, createTopView } from '../src/ports.ts';

const layout = { left: 20, right: 1020, pipeWidth: 1000 };
const row = {
  port: 80, connectionCount: 8, rxBps: 4096, txBps: 4096, rxPps: 64, txPps: 64,
  rxAvgPacketBytes: 64, txAvgPacketBytes: 1500,
};
const state = {
  connected: true, dataSource: 'etw', activePorts: [row],
  rxBps: 0, txBps: 0, rxLevel: 0, txLevel: 0,
  adaptivePortBps: 4096, adaptivePortPps: 64,
};

function views() {
  return {
    top: createTopView(),
    group: createChildView({ start: 0, end: 2047 }, 1),
    leaf: createPortView(64, 127, 64, 1, 2),
    detail: createPortView(80, 80, 1, 1, 3),
  };
}

test('paused deferred return does not emit new child waves', () => {
  const { top, group, leaf, detail } = views();
  const motion = new Motion(() => 0.5);
  for (let i = 0; i < 20; i++) motion.step(1 / 60, layout, top, state, false);
  motion.migrate(group, [], false, null);
  motion.migrate(leaf, [], false, null);
  motion.migrate(detail, [], false, null);
  for (let i = 0; i < 20; i++) motion.step(1 / 60, layout, detail, state, false);
  const before = motion.portWaves.length;
  assert.ok(before > 0);

  // During a deferred wave return, the child remains visible while its parent
  // is shown underneath. Existing child waves may move and expire, but the
  // paused scheduler must not create new waves.
  for (let i = 0; i < 60; i++) motion.step(1 / 60, layout, leaf, state, true, true);
  assert.ok(motion.portWaves.length <= before);
});
