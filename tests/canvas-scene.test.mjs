import assert from 'node:assert/strict';
import test from 'node:test';
import { needsParentTraffic, planScene } from '../src/canvas/scene.ts';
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
  assert.equal(midpoint.layers[0].flow, 'parent');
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

test('sibling dots are already lit when zoom begins, including the first frame of a wave return', () => {
  const top = createTopView();
  const state = initialState(middle);
  const dot = {
    viewId: top.id, port: 2048, direction: 'rx', lane: 1, portT: 0,
    x: 425, age: 1, life: 2, trail: 90, intensity: 1, radius: 1,
    transitionFromY: null, transitionSourceHoverAmount: 0,
  };
  state.transition = {
    kind: 'drill', startedAt: 100, durationMs: 500, fromView: top, toView: middle,
    fromWeights: uniformWeights(32), startRect: lane, endRect: full, sourceHoverLane: 2,
  };
  state.particles = [{ ...dot, viewId: middle.id, port: 4224, lane: 2, x: 300 }];
  state.parent = { view: top, particles: [dot], portWaves: [] };
  function heads(now) {
    const ctx = recordingCanvas();
    const lit = [];
    ctx.arc = x => { if (ctx.globalAlpha > 0) lit.push(x); };
    drawFrame(ctx, state, now);
    return lit;
  }
  assert.ok(needsParentTraffic(state.transition, null));
  assert.deepEqual(heads(100), [425, 300]);
  assert.deepEqual(heads(600), [300]);

  state.transition = {
    kind: 'return', startedAt: 700, durationMs: 500, fromView: leaves, toView: middle,
    fromWeights: uniformWeights(64), startRect: full, endRect: lane, sourceHoverLane: null,
    deferFlowMigration: true,
  };
  state.particles = [];
  state.portWaves = [{ viewId: leaves.id, direction: 'tx', port: 4224, lane: 0,
    x: 500, length: 80, intensity: 0.7 }];
  assert.ok(needsParentTraffic(state.transition, null));
  assert.deepEqual(heads(700), [], 'a stale parent is ignored');
  state.parent = { view: middle, particles: [{ ...dot, viewId: middle.id, port: 4160 }], portWaves: [] };
  assert.deepEqual(heads(700), [425]);
  assert.deepEqual(heads(950), [425]);
  const ctx = recordingCanvas();
  drawFrame(ctx, state, 700);
  assert.equal(ctx.fills.filter(([, , width]) => width === 80).length, 1);

  state.currentView = top;
  state.particles = [dot, { ...dot, port: 4096, lane: 2, x: 300 }];
  state.portWaves = [];
  state.transition = {
    ...state.transition, fromView: middle, fromWeights: uniformWeights(32), toView: top,
    deferFlowMigration: false,
  };
  assert.equal(needsParentTraffic(state.transition, null), false);
  assert.deepEqual(heads(700), [425, 300], 'ordinary returns already include the siblings');
  state.transition = null;
  assert.equal(needsParentTraffic(null, null), false);
  assert.deepEqual(heads(1300), [425, 300]);
});

test('a particle migrating back to its parent keeps its pre-return brightness', () => {
  const top = createTopView();
  const state = initialState(top);
  const particle = {
    viewId: top.id, port: 2048, direction: 'rx', lane: 1, portT: 0,
    x: 425, age: 1, life: 2, trail: 90, intensity: 1, radius: 1,
    transitionFromY: 90, transitionSourceHoverAmount: 0,
  };
  state.particles = [particle];
  state.transition = {
    kind: 'return', startedAt: 0, durationMs: 500, sourceHoverLane: null,
    fromView: middle, toView: top, fromWeights: uniformWeights(32),
    startRect: full, endRect: lane, deferFlowMigration: false,
  };

  function sample(current) {
    const ctx = recordingCanvas();
    let alpha;
    ctx.arc = (_, __, radius) => {
      if (radius < 1) alpha = ctx.globalAlpha;
    };
    drawFrame(ctx, current, 0);
    return alpha;
  }

  const migrating = sample(state);
  state.transition = null;
  particle.transitionFromY = null;
  const stable = sample(state);
  assert.ok(migrating > 0 && stable > 0);
  assert.ok(Math.abs(migrating - stable) < 1e-9,
    `migrating alpha ${migrating} differed from stable alpha ${stable}`);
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
  state.portWaves = [wave];
  state.parent = { view: leaves, particles: [], portWaves: [
    { ...wave, viewId: leaves.id },
    { ...wave, viewId: leaves.id, port: 4225, lane: 1, length: 90 },
  ] };
  for (const mode of ['entering', 'open', 'exiting']) {
    state.detailView.mode = mode;
    assert.equal(needsParentTraffic(null, state.detailView), mode !== 'open');
    const ctx = recordingCanvas();
    const rows = drawFrame(ctx, state, mode === 'exiting' ? 0 : 200);
    assert.equal(rows.length, 64, 'hit testing still belongs to the source view');
    assert.equal(ctx.boldLines.length, 2, mode);
    assert.equal(ctx.fills.filter(([, , width]) => width === 80).length, 1, mode);
    assert.equal(ctx.fills.filter(([, , width]) => width === 90).length, mode === 'open' ? 0 : 1, mode);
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
