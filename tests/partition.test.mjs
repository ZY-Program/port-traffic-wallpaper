import assert from 'node:assert/strict';
import test from 'node:test';
import { createTopView, createChildView, portToLaneInView, rangeForLane } from '../src/ports.ts';

test('every 16-bit port maps to its high 5, middle 5, low 6 bits', () => {
  const root = createTopView();
  for (let high = 0; high < 32; high++) {
    const group = createChildView(rangeForLane(root, high), 1);
    for (let mid = 0; mid < 32; mid++) {
      const leaf = createChildView(rangeForLane(group, mid), 2);
      for (let low = 0; low < 64; low++) {
        const n = high << 11 | mid << 6 | low;
        assert.equal(portToLaneInView(n, root), high);
        assert.equal(portToLaneInView(n, group), mid);
        assert.equal(portToLaneInView(n, leaf), low);
        assert.deepEqual(rangeForLane(leaf, low), {start:n, end:n});
      }
    }
  }
  assert.throws(() => rangeForLane(root, 32), RangeError);
});
