import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate, displayRates } from '../src/aggregate.ts';
import { createChildView } from '../src/ports.ts';

test('standard hover divides by adapter activity, ETW sums the actual lane', () => {
  const totals = aggregate(createChildView({start:0, end:2047}, 1), [
    {port:1, connectionCount:2, rxBps:10, txBps:1},
    {port:63, connectionCount:1, rxBps:20, txBps:8},
    {port:2048, connectionCount:7, rxBps:100, txBps:5},
  ]);
  const data = {rxBps:1000, txBps:100, dataSource:'standard'};
  assert.deepEqual(displayRates(data, totals, 0), {rxBps:300,txBps:30});
  assert.equal(displayRates({...data, dataSource:'etw'}, totals, 0).rxBps, 30);
  assert.equal(displayRates(data, totals, 1).txBps, 0);
});
