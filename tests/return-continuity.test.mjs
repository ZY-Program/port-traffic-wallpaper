import assert from 'node:assert/strict';
import test from 'node:test';
import { Motion } from '../src/motion.ts';
import { Navigation } from '../src/navigation.ts';

const layout = { width: 1000, height: 700, top: 20, left: 20, right: 980, pipeHeight: 640, pipeWidth: 960, dpr: 1 };
// A drill into port 80 leaves one busy sibling behind at each depth.
const siblings = [50000, 443, 81];

function sample(ports = [80, ...siblings], dataSource = 'etw') {
  return {
    connected: true, dataSource, rxBps: 8192, txBps: 8192, rxLevel: 1, txLevel: 1,
    adaptivePortBps: 4096, adaptivePortPps: 64,
    activePorts: ports.map(port => ({
      port, connectionCount: 8, rxBps: 4096, txBps: 4096, rxPps: 64, txPps: 64,
      rxAvgPacketBytes: 64, txAvgPacketBytes: 1500,
    })),
  };
}

function viewer() {
  let seed = 17;
  const motion = new Motion(() => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  });
  const nav = new Navigation(layout, motion);
  let now = 0;
  return {
    nav, motion,
    down() {
      const row = nav.rows.find(r => r.start <= 80 && r.end >= 80);
      nav.move(500, row.y + row.height / 2);
      nav.select(now);
      nav.leave();
    },
    back() { nav.back(now); },
    advance(ms, state) {
      for (let elapsed = 0; elapsed < ms; elapsed += 25) {
        now += 25;
        nav.tick(now, 0.025);
        const deferred = !!nav.transition?.deferFlowMigration;
        const showParent = nav.transition?.kind === 'drill' || deferred ||
          nav.detailView?.mode === 'entering' || nav.detailView?.mode === 'exiting';
        motion.step(0.025, layout, nav.target, state, deferred, showParent);
      }
    },
  };
}

function pair() {
  const control = viewer();
  const active = viewer();
  function advance(ms, state) {
    control.advance(ms, state);
    active.advance(ms, state);
  }
  return { control, active, advance };
}

function flights(layer, port) {
  return [...layer.particles, ...layer.portWaves].filter(p => p.port === port);
}

function compare(actual, control, port) {
  // Ignore order and subpixel rounding between accumulated and time-derived positions.
  const signature = layer => flights(layer, port).map(p => [
    p.viewId, p.lane, p.direction,
    ...[p.x, p.age, p.speed, p.trail ?? p.length, p.intensity].map(n => n.toFixed(6)),
  ]).sort();
  const expected = signature(control);
  assert.ok(expected.length > 0, 'the reference lane must carry traffic');
  assert.equal(flights(actual, port).length, expected.length, 'sibling count at port ' + port);
  assert.deepEqual(signature(actual), expected, 'sibling trajectories at port ' + port);
}

for (const [mode, wait] of [['standard', 600], ['etw', 1300], ['etw', 30 * 60 * 1000]]) {
  test(`top-level siblings match uninterrupted ${mode} traffic after ${wait}ms in a group`, () => {
    const state = sample(undefined, mode);
    const { control, active, advance } = pair();
    advance(3000, state);
    active.down();
    advance(wait, state);
    assert.equal(active.nav.target.depth, 1);
    assert.equal(active.motion.parent, undefined);
    assert.equal(flights(active.motion, 50000).length, 0);
    active.back();
    advance(25, state);
    assert.equal(active.nav.target.depth, 0);
    compare(active.motion, control.motion, 50000);
    assert.ok(flights(active.motion, 50000).some(p => p.x > 340 && p.x < 660));
    advance(500, state);
    compare(active.motion, control.motion, 50000);
  });
}

test('each return restores siblings on the first frame and after the zoom without doubling the child', () => {
  // Three controls stop descending at the top, the group and the wave view respectively.
  const controls = siblings.map(viewer);
  const active = viewer();
  const state = sample();
  function advance(ms) {
    for (const v of [...controls, active]) v.advance(ms, state);
  }
  advance(3000);
  for (let depth = 0; depth < 3; depth++) {
    for (const v of controls.slice(depth + 1)) v.down();
    active.down();
    advance(25);
    const parent = active.motion.parent;
    assert.equal(parent?.view.id, controls[depth].nav.target.id);
    compare(parent, controls[depth].motion, siblings[depth]);
    assert.equal(flights(parent, 80).length, 0);
    advance(3000);
    assert.equal(active.motion.parent, undefined);
  }
  assert.equal(active.nav.target.start, 80);
  assert.equal(active.nav.target.end, 80);

  for (let depth = 2; depth >= 0; depth--) {
    const child = flights(active.motion, 80).find(p => p.x > 340 && p.x < 660);
    assert.ok(child);
    active.back();
    for (const ms of [25, 250, 250]) {
      advance(ms);
      const layer = active.motion.parent ?? active.motion;
      compare(layer, controls[depth].motion, siblings[depth]);
      if (active.motion.parent) assert.equal(flights(layer, 80).length, 0);
      assert.ok(flights(active.motion, 80).includes(child));
    }
    assert.equal(active.nav.target.depth, depth);
    assert.equal(active.motion.parent, undefined);
  }
});

test('a hidden lane keeps an isolated ETW pulse in transit and a new download near its edge', () => {
  const { control, active, advance } = pair();
  advance(3000, sample([80, 50000]));
  active.down();
  advance(3000, sample([80]));
  advance(25, sample([80, 40000]));
  advance(875, sample([80]));
  advance(75, sample([80, 60000]));
  active.back();
  advance(25, sample([80, 60000]));
  const m = active.motion;
  assert.equal(flights(m, 50000).length, 0);
  compare(m, control.motion, 40000);
  compare(m, control.motion, 60000);
  assert.ok(flights(m, 40000).every(p => p.x > 340 && p.x < 660));
  assert.ok(flights(m, 60000).every(p => p.x < 100 || p.x > 900));
});

test('source changes and disconnects drain hidden traffic without replaying it on return', () => {
  const { control, active, advance } = pair();
  advance(3000, sample([80, 50000], 'standard'));
  active.down();
  advance(1000, sample([80, 50000], 'standard'));
  advance(525, sample([80, 40000]));
  active.back();
  advance(25, sample([80, 40000]));
  assert.equal(flights(active.motion, 50000).length, 0);
  compare(active.motion, control.motion, 40000);
  advance(500, sample([80, 40000]));
  active.down();
  advance(3000, { ...sample(), connected: false });
  active.back();
  advance(25, sample([80, 60000]));
  assert.equal(flights(active.motion, 40000).length, 0);
  compare(active.motion, control.motion, 60000);
});
