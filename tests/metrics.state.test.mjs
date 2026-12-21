import assert from 'node:assert/strict';
import test from 'node:test';
import { acceptSnapshot, createMetricsState, invalidate, updateMetrics } from '../src/metrics/state.ts';
import { decodeMetrics } from '../src/metrics/protocol.ts';
import standard from './fixtures/metrics/standard.json' with { type: 'json' };
import enhanced from './fixtures/metrics/enhanced.json' with { type: 'json' };

test('time smoothing matches the original at 60 frames per second', () => {
  const state = createMetricsState();
  acceptSnapshot(state, decodeMetrics(standard), 0);
  for (let n = 0; n < 60; n++) updateMetrics(state, 1/60, assert.fail, n * 1000/60);
  assert.ok(Math.abs(state.rxBps - 127883.27910840891) < 1e-6);
  assert.ok(Math.abs(state.txBps - 31970.81977710223) < 1e-6);
  assert.ok(state.rxLevel > state.txLevel && state.rxLevel <= 1);
});

test('stale rows invalidate render caches once, even if close and error follow', () => {
  const state = createMetricsState();
  let changes = 0;
  function changed() {
    changes++;
    assert.deepEqual(state.activePorts, []);
    assert.equal(state.rxBps, 0);
    assert.equal(state.targetRxBps, 0);
    assert.equal(state.connected, false);
  }
  acceptSnapshot(state, decodeMetrics(standard), 0);
  updateMetrics(state, 0.01, changed, 1800);
  assert.equal(state.connected, true);
  updateMetrics(state, 0.01, changed, 1801);
  updateMetrics(state, 0.01, changed, 1900);
  invalidate(state, 'close', changed);
  assert.equal(changes, 1);
});

test('sampling every five seconds survives a missed frame and eventually expires', () => {
  const state = createMetricsState();
  acceptSnapshot(state, decodeMetrics(enhanced), 100);
  updateMetrics(state, 0.05, assert.fail, 10200);
  assert.equal(state.connected, true);
  let expired = false;
  updateMetrics(state, 0.05, () => { expired = true; }, 10601);
  assert.equal(expired, true);
  assert.equal(state.enhanced.status, 'unavailable');
  assert.equal(state.dataSource, 'standard');
});

test('adapter changes, helper-reported offline and transport loss have distinct effects', () => {
  const state = createMetricsState();
  acceptSnapshot(state, decodeMetrics(standard), 0);
  updateMetrics(state, 0.1, assert.fail, 100);
  assert.ok(state.rxBps > 0);
  acceptSnapshot(state, decodeMetrics(enhanced), 200);
  assert.equal(state.rxBps, 0);
  acceptSnapshot(state, decodeMetrics({ ...enhanced, status: 'offline' }), 300);
  assert.equal(state.connected, false);
  assert.equal(state.enhanced.status, 'live');
  updateMetrics(state, 0.05, () => {}, 11000);
  assert.equal(state.enhanced.status, 'unavailable');
});
