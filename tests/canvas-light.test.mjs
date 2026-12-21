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

test('bright traffic keeps the original tapered head at rest and on hover', () => {
  for (const direction of ['rx', 'tx']) {
    for (const [hover, width, height, glint] of [[0, 12, 4.984, 0.2848], [1, 18, 7.5, 0.52866]]) {
      const ctx = recordingCanvas();
      let coreRadius;
      ctx.arc = (x, y, r) => { coreRadius = r; };
      paintParticle(ctx, {
        direction, age: 3, life: 6, x: 420, radius: 1.78, trail: 100, intensity: 0.755,
      }, 50, hover);
      const [, x, y, w, h] = ctx.images.at(-1);
      assert.equal(w, width);
      assert.ok(Math.abs(h - height) < 1e-6);
      assert.equal(x + w / 2, 420);
      assert.equal(y + h / 2, 50);
      assert.ok(Math.abs(coreRadius - glint) < 1e-6);
    }
  }
});

test('entry alignment follows the screen scale and releases by mid-flight', () => {
  const ctx = recordingCanvas();
  const point = Object.freeze({
    direction: 'tx', age: 0, life: 12, x: 52.125, radius: 1.16, trail: 42, intensity: 0.58,
  });
  const centers = [];
  ctx.arc = (x, y) => centers.push([x, y]);
  for (const dpr of [1, 1.25, 2, 0]) paintParticle(ctx, point, 50, 0, dpr);
  paintParticle(ctx, { ...point, age: 2 }, 50, 0, 1);
  paintParticle(ctx, { ...point, age: 6 }, 50, 0, 1);
  paintParticle(ctx, { ...point, age: 9 }, 50, 0, 1);
  assert.deepEqual(centers, [50.5, 50, 50.25, 50, 50.25, 50, 50].map(y => [point.x, y]));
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
    // The 0.8 px reference particle has a wide, soft sprite and a tiny glint.
    assert.ok(Math.abs(entry.head.width - 5.76) < 1e-6);
    assert.equal(entry.head.height, 2.6);
    assert.equal(entry.core.radius, 0.28);
    assert.ok(entry.head.alpha >= middle.head.alpha * 0.65);
    assert.ok(entry.head.alpha < middle.head.alpha);
    assert.ok(middle.head.alpha <= 0.6);
    const highlighted = capture(direction, 6, 1);
    assert.ok(highlighted.core.alpha > middle.core.alpha);
    assert.equal(highlighted.core.radius, 0.28);
    assert.equal(capture(direction, 6, 0, 0.5).core.alpha, middle.core.alpha / 2);
    assert.ok(capture(direction, 11.95).head.alpha < entry.head.alpha / 2);
    assert.equal(capture(direction, 12).draws.length, 0);
  }
});
