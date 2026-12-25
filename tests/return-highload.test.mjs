import assert from 'node:assert/strict';
import test from 'node:test';
import { Motion } from '../src/motion.ts';
import { createChildView, createTopView, rangeForLane } from '../src/ports.ts';

// Keep enough traffic in the sibling lanes to overflow the 1,800-particle
// top-level budget when the selected lane returns from its child view.
const layout = {
  left: 0, right: 3840, top: 0, pipeWidth: 3840, pipeHeight: 2160,
  width: 3840, height: 2160, dpr: 1,
};
const selectedStart = 63488;
const selected = Array.from({ length: 14 }, (_, i) => selectedStart + 2 + i);
const siblings = Array.from({ length: 30 }, (_, i) => 4096 + i * 2000);
const row = port => ({
  port, connectionCount: 8,
  rxBps: 1048576, txBps: 1048576, rxPps: 1024, txPps: 1024,
  rxAvgPacketBytes: 64, txAvgPacketBytes: 1500,
});
const rows = [...selected, ...siblings].map(row);
const state = {
  connected: true, dataSource: 'etw', activePorts: rows,
  rxBps: rows.length * 1048576, txBps: rows.length * 1048576,
  rxLevel: 1, txLevel: 1, adaptivePortBps: 1048576, adaptivePortPps: 1024,
};
const top = createTopView();
const child = createChildView(rangeForLane(top, 31), 1);

function advance(motion, view, frames) {
  for (let i = 0; i < frames; i++) motion.step(1 / 144, layout, view, state, false);
}

function siblingFlights(motion) {
  return motion.particles.filter(flight => siblings.includes(flight.port));
}

function signature(motion) {
  return siblingFlights(motion).map(flight => [
    flight.port, flight.direction, flight.viewId, flight.lane,
    flight.x, flight.age, flight.speed, flight.trail, flight.intensity,
  ].map(value => typeof value === 'number' ? Number(value.toFixed(6)) : value))
    .sort((a, b) => String(a).localeCompare(String(b)));
}

test('high-density return preserves every uninterrupted sibling trajectory at 4K/144Hz', () => {
  const random = () => 0.5;
  const control = new Motion(random);
  const returning = new Motion(random);

  advance(control, top, 1000);
  advance(returning, top, 1000);
  assert.ok(siblingFlights(control).length > 1000);

  returning.migrate(child, [], false, null);
  advance(control, top, 1440);
  advance(returning, child, 1440);

  // Make the hidden parent visible for this assertion. The next migration
  // clears the borrowed reference before comparing the returned top layer.
  returning.step(0, layout, child, state, false, true);
  const hiddenParent = returning.parent?.particles.length ?? 0;
  assert.ok(hiddenParent > 1000);
  assert.ok(hiddenParent + returning.particles.length > 1800);
  assert.ok(returning.particles.length > 700);

  returning.migrate(top, [], false, null);
  assert.equal(siblingFlights(returning).length, siblingFlights(control).length);
  assert.deepEqual(signature(returning), signature(control));
});
