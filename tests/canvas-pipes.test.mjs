import assert from 'node:assert/strict';
import test from 'node:test';
import { drawFrame } from '../src/renderer.ts';
import { createTopView } from '../src/ports.ts';
import { uniformWeights } from '../src/layout.ts';
import { recordingCanvas, initialState } from './canvas-fixture.mjs';

test('paint exactly 32 pipes, with both edges of the last hovered pipe highlighted', () => {
  const ctx = recordingCanvas();
  const state = initialState(createTopView());
  state.hoverLane = 31;
  state.laneWeights = uniformWeights(32);
  const rows = drawFrame(ctx, state);
  assert.deepEqual(ctx.matrix, [2, 0, 0, 2, 0, 0]);
  assert.equal(ctx.fills.length, 34); // base, vignette and 32 pipes
  assert.deepEqual(ctx.fills.at(-1), [50, 660, 1000, 20]);
  assert.deepEqual(rows[31], { lane: 31, start: 63488, end: 65535, y: 660, height: 20 });
  assert.deepEqual(ctx.boldLines, [[50, 660.5], [50, 680.5]]);
  assert.equal(ctx.stack.length, 0);
});
