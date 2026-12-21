import test from 'node:test';
import assert from 'node:assert/strict';
import { createTopView, portToLaneInView } from '../src/ports.ts';

test('the two boundaries belong to separate lanes', () => {
  const top = createTopView();
  assert.deepEqual([0, 2047, 2048, 65535, -1, 65536, NaN, 0.1]
    .map(n => portToLaneInView(n, top)), [0, 0, 1, 31, null, null, null, null]);
});
