import assert from 'node:assert/strict';
import test from 'node:test';
import { paintParticle } from '../src/canvas/light.ts';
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

test('sparse points stay legible at entry, keep layer opacity and fade at expiry', () => {
  function capture(direction, age, hover = 0, opacity = 1) {
    const ctx = recordingCanvas();
    const draws = [];
    let core;
    ctx.globalAlpha = opacity;
    ctx.drawImage = (_, x, y, width, height) => draws.push({width, height, alpha: ctx.globalAlpha});
    ctx.arc = (x, y, radius) => { core = {radius, alpha: ctx.globalAlpha}; };
    paintParticle(ctx, {
      direction, age, life: 12, x: 52, radius: 0.8, trail: 42, intensity: 0.58,
    }, 50, hover);
    assert.equal(ctx.globalAlpha, opacity);
    return { draws, head: draws.at(-1), core };
  }

  for (const direction of ['rx', 'tx']) {
    const entry = capture(direction, 1 / 144);
    const middle = capture(direction, 6);
    assert.equal(entry.draws.length, 2);
    assert.ok(entry.head.width >= 9 && entry.head.height >= 4);
    assert.ok(entry.core.radius >= 1);
    assert.ok(entry.head.alpha >= middle.head.alpha * 0.65);
    assert.ok(entry.head.alpha < middle.head.alpha);
    assert.ok(middle.head.alpha <= 0.6);
    assert.ok(capture(direction, 6, 1).core.alpha > middle.core.alpha);
    assert.equal(capture(direction, 6, 0, 0.5).core.alpha, middle.core.alpha / 2);
    assert.ok(capture(direction, 11.95).head.alpha < entry.head.alpha / 2);
    assert.equal(capture(direction, 12).draws.length, 0);
  }
});
