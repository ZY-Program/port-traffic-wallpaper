import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installDebugProbe } from '../src/debug.ts';
import { createMetricsState } from '../src/metrics.ts';
import { createTopView } from '../src/ports.ts';

test('debug readback is lazy, independent from live state and releases only its own probe', t => {
  globalThis.window = {};
  t.after(() => { delete globalThis.window; });
  const state = createMetricsState();
  state.activePorts = [{
    port: 65535, rxBps: 500, txBps: 0, connectionCount: 2, connections: [{pid: 42}],
  }];
  const currentView = createTopView();
  const pixels = new Uint8ClampedArray(4 * 32);
  pixels.set([226, 72, 255, 255], 0);
  pixels.set([0, 205, 255, 255], 4 * 31);
  let reads = 0;
  const ctx = {
    canvas: {width: 1, height: 32},
    getImageData() { reads++; return {data: pixels}; },
  };
  const frame = {
    state, currentView, ctx, hoverLane: 31, detailPort: null, laneWeights: [],
    particles: [
      {lane: 31, direction: 'rx', viewId: currentView.id},
      {lane: 31, direction: 'rx', viewId: 'another'},
    ],
    portWaves: [],
    layout: {dpr: 1, left: 0, top: 0, pipeWidth: 1, pipeHeight: 32},
  };
  const old = installDebugProbe(() => frame);
  const release = installDebugProbe(() => frame);
  old();
  assert.equal(reads, 0);
  const snapshot = window.__firewallWallpaperDebug.snapshot();
  assert.equal(reads, 1);
  assert.equal(snapshot.view.stackDepth, 1);
  assert.equal(snapshot.particlesByLane[31].rx, 1);
  assert.equal(snapshot.canvasLanes[0].txPixels, 1);
  assert.equal(snapshot.canvasLanes[31].rxPixels, 1);
  assert.equal(snapshot.laneTotals[31].activityCount, 2);
  assert.deepEqual(snapshot.activePorts[0].laneRange, {start:63488, end:65535});
  snapshot.activePorts[0].connections[0].pid = 0;
  assert.equal(state.activePorts[0].connections[0].pid, 42);
  ctx.getImageData = () => { throw new Error('no canvas'); };
  assert.equal(window.__firewallWallpaperDebug.snapshot().canvasLanes[31].error, 'no canvas');
  release();
  assert.equal(window.__firewallWallpaperDebug, undefined);
});
