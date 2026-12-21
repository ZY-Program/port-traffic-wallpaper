import assert from 'node:assert/strict';
import test from 'node:test';
import { drawFrame } from '../src/renderer.ts';
import { createTopView, createPortView } from '../src/ports.ts';
import { recordingCanvas, initialState } from './canvas-fixture.mjs';

test('one cached pair per active direction, tails point back, expired and stale points skipped', () => {
  const ctx = recordingCanvas();
  const state = initialState(createTopView());
  drawFrame(ctx, state);
  assert.equal(ctx.canvas.ownerDocument.created, 0);
  const point = {
    viewId: state.currentView.id, direction: 'rx', x: 420, age: 1, life: 2, radius: 1,
    intensity: 0.9, portT: 0.5, lane: 0, trail: 100, transitionFromY: null,
  };
  state.particles = [
    point, { ...point, direction: 'tx' }, { ...point, age: 3 },
    { ...point, viewId: 'stale' }, { ...point, lane: 32 },
  ];
  drawFrame(ctx, state);
  drawFrame(ctx, state);
  assert.equal(ctx.canvas.ownerDocument.created, 4);
  assert.equal(ctx.images.length, 8);
  const [rx, , tx] = ctx.images;
  assert.deepEqual(rx.slice(1), [320, 48.2, 100, 3.6]);
  assert.deepEqual(tx.slice(1), [420, 48.2, 100, 3.6]);
  assert.equal(ctx.images[4][0], rx[0]);
  assert.equal(ctx.stack.length, 0);
});

test('single-port waves share the row until hovered, then split RX above TX', () => {
  const state = initialState(createPortView(0, 63, 64, 1, 2));
  const wave = {
    viewId: state.currentView.id, direction: 'rx', port: 2, lane: 2,
    x: 500, length: 80, intensity: 0.7,
  };
  state.portWaves = [wave, { ...wave, direction: 'tx' }, { ...wave, viewId: 'previous' }];
  for (const hovered of [false, true]) {
    const ctx = recordingCanvas();
    state.hoverLane = hovered ? 2 : null;
    drawFrame(ctx, state);
    const bodies = ctx.fills.filter(([, , width]) => width === 80);
    assert.deepEqual(bodies, hovered
      ? [[420, 60.6, 80, 3.8], [500, 65.6, 80, 3.8]]
      : [[420, 61, 80, 8], [500, 61, 80, 8]]);
    assert.equal(ctx.canvas.ownerDocument.created, 0);
    assert.equal(ctx.stack.length, 0);
  }
});
