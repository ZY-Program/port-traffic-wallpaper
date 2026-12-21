import assert from 'node:assert/strict';
import test from 'node:test';
import { planScene } from '../src/canvas/scene.ts';
import { drawFrame } from '../src/renderer.ts';
import { createTopView, createPortView } from '../src/ports.ts';
import { uniformWeights } from '../src/layout.ts';
import { recordingCanvas, initialState } from './canvas-fixture.mjs';

const full = { x: 50, y: 40, width: 1000, height: 640 };
const lane = { ...full, y: 80, height: 20 };
const middle = createPortView(4096, 6143, 32, 64, 1);
const leaves = createPortView(4224, 4287, 64, 1, 2);

test('zoom maps a migrating particle in screen space and fades the two old rules', () => {
  const state = initialState(middle);
  state.transition = {
    kind: 'drill', startedAt: 100, durationMs: 500, sourceHoverLane: 2,
    fromView: createTopView(), fromWeights: uniformWeights(32), toView: middle,
    startRect: lane, endRect: full,
  };
  const midpoint = planScene(state, 350);
  assert.deepEqual(midpoint.outline, { area: { ...full, y: 60, height: 330 }, strength: 0.5 });
  assert.equal(midpoint.layers[0].flow, 'hidden');
  assert.equal(midpoint.layers[1].flow, 'migrating');
  assert.deepEqual(planScene(state, 0).layers[1].viewport, lane);
  assert.deepEqual(planScene(state, 700).layers[1].viewport, full);
  assert.equal(planScene(state, 700).outline, undefined);
  const ctx = recordingCanvas();
  let screen;
  ctx.transform = (...matrix) => { screen = matrix; };
  let center;
  ctx.arc = (_, y) => { center = y * screen[3] + screen[5]; };
  state.particles = [{
    viewId: middle.id, direction: 'rx', x: 500, age: 1, life: 2, radius: 1, trail: 80,
    intensity: 0.75, lane: 14, portT: 0.5, transitionFromY: 90, transitionSourceHoverAmount: 1,
  }];
  drawFrame(ctx, state, 350);
  assert.equal(center, 210); // half-way from 90 to row 14 center 330
  assert.equal(ctx.stack.length, 0);
});

test('return from leaves keeps waves in the shrinking source, with its own hover outline', () => {
  const state = initialState(middle);
  state.transition = {
    kind: 'return', startedAt: 100, durationMs: 500, sourceHoverLane: 32,
    fromView: leaves, fromWeights: uniformWeights(64), toView: middle,
    startRect: full, endRect: lane, deferFlowMigration: true,
  };
  const plan = planScene(state, 350);
  assert.equal(plan.layers[1].flow, 'deferred');
  assert.equal(plan.layers[1].alpha, 1);
  assert.equal(plan.layers[1].focus, 32);
  assert.deepEqual(plan.outline.area, { ...full, y: 225, height: 330 / 64 });
});

test('detail transitions never double-stroke the focus or double paint its traffic', () => {
  const state = initialState(leaves);
  const view = createPortView(4224, 4224, 1, 1, 3);
  const focusRect = { ...full, y: 100, height: 100 };
  const sourceRect = { ...full, height: 10 };
  state.detailView = {
    view, sourceView: leaves, sourceWeights: uniformWeights(64), port: 4224,
    sourceRect, returnRect: sourceRect, focusRect,
    mode: 'entering', startedAt: 0, durationMs: 400, sourceHoverLane: 0,
  };
  const wave = {
    viewId: view.id, direction: 'tx', port: 4224, lane: 0,
    x: 500, length: 80, intensity: 0.7,
  };
  state.portWaves = [wave, { ...wave, viewId: leaves.id }];
  for (const mode of ['entering', 'open', 'exiting']) {
    state.detailView.mode = mode;
    const ctx = recordingCanvas();
    const rows = drawFrame(ctx, state, 200);
    assert.equal(rows.length, 64, 'hit testing still belongs to the source view');
    assert.equal(ctx.boldLines.length, 2, mode);
    assert.equal(ctx.fills.filter(([, , width]) => width === 80).length, 1, mode);
    assert.equal(ctx.stack.length, 0);
  }
});

test('canvas state unwinds even if the graphics device interrupts the paint', () => {
  const ctx = recordingCanvas();
  const state = initialState(leaves);
  state.portWaves = [{ viewId: leaves.id, direction: 'rx', lane: 1, port: 4225 }];
  ctx.clip = () => { throw new Error('device lost'); };
  assert.throws(() => drawFrame(ctx, state, 0), /device lost/);
  assert.equal(ctx.stack.length, 0);
});
