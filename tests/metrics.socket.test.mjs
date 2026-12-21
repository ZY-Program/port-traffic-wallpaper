import test from 'node:test';
import assert from 'node:assert/strict';
import { connectMetrics, createMetricsState, updateMetrics } from '../src/metrics.ts';
import standard from './fixtures/metrics/standard.json' with { type: 'json' };
import enhanced from './fixtures/metrics/enhanced.json' with { type: 'json' };

function setup(throws = false) {
  let now = 0;
  let seq = 0;
  const pending = new Map();
  const sockets = [];
  const states = [];
  const state = createMetricsState();
  const stop = connectMetrics(state, () => states.push(state.status), 'ws://fixture/metrics', {
    open(url) {
      assert.equal(url, 'ws://fixture/metrics');
      if (throws) {
        throws = false;
        throw new Error('constructor failed');
      }
      const socket = {
        closeCount: 0,
        close() { this.closeCount++; this.onclose?.(); },
        send(frame) { this.onmessage?.({ data: JSON.stringify(frame) }); },
      };
      sockets.push(socket);
      return socket;
    },
    now: () => now,
    later(fn, ms) {
      pending.set(++seq, {fn, ms});
      return seq;
    },
    cancel(id) { pending.delete(id); },
  });
  function fire(ms) {
    assert.equal(pending.size, 1);
    const [[id, timer]] = pending;
    assert.equal(timer.ms, ms);
    pending.delete(id);
    now += ms;
    timer.fn();
  }
  return { stop, state, pending, sockets, states, fire };
}

test('constructor failure, error plus close, and queued stale events cannot fork the stream', () => {
  const {state, states, sockets, fire, stop, pending} = setup(true);
  assert.equal(sockets.length, 0);
  fire(1300);
  const [a] = sockets;
  a.send(enhanced);
  const oldClose = a.onclose;
  const oldMessage = a.onmessage;
  a.onerror();
  oldClose();
  assert.equal(a.closeCount, 1);
  assert.equal(state.enhanced.status, 'unavailable');
  fire(1300);
  const b = sockets[1];
  b.send(standard);
  oldMessage({ data: JSON.stringify(enhanced) });
  oldClose();
  assert.equal(state.targetRxBps, 128000);
  assert.deepEqual(states, ['online', 'offline', 'online']);
  stop();
  stop();
  assert.equal(pending.size, 0);
  assert.equal(b.closeCount, 1);
  assert.equal(state.connected, false);
  assert.equal(state.activePorts.length, 0);
});

test('silent handshake and silent live stream both reconnect, even when animation is paused', () => {
  const {sockets, state, fire, pending, stop} = setup();
  fire(6000);
  fire(1300);
  sockets[1].send(enhanced);
  assert.equal(state.connected, true);
  fire(10500);
  assert.equal(state.connected, false);
  assert.equal(sockets[1].closeCount, 1);
  stop();
  assert.equal(pending.size, 0);
});

test('malformed frames clear stale traffic without renewing a watchdog or poisoning the next frame', () => {
  const {sockets, state, states, pending, stop} = setup();
  const [a] = sockets;
  a.send(standard);
  updateMetrics(state, 0.05, assert.fail, 10);
  const [deadline] = pending.keys();
  a.onmessage({ data: '{' });
  a.send({ ...standard, activePorts: 'bad' });
  assert.deepEqual([...pending.keys()], [deadline]);
  assert.equal(state.rxBps, 0);
  assert.equal(state.targetRxBps, 0);
  a.send(enhanced);
  assert.equal(state.dataSource, 'etw');
  assert.deepEqual(states, ['online', 'offline', 'online']);
  stop();
});

test('disposal during handshake and during retry cancels timers and ignores late calls', () => {
  for (const failed of [true, false]) {
    const {stop, pending, sockets} = setup(failed);
    const [timer] = pending.values();
    stop();
    timer.fn();
    assert.equal(pending.size, 0);
    assert.equal(sockets.length, failed ? 0 : 1);
    if (!failed) assert.equal(sockets[0].closeCount, 1);
  }
});
