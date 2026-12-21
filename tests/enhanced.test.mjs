import test from 'node:test';
import assert from 'node:assert/strict';
import { controlAddress, createToggle } from '../src/enhanced/command.ts';

const url = 'ws://127.0.0.1:17000/metrics?debug=1#unused';

test('control addresses keep only the helper origin and upgrade TLS', () => {
  assert.equal(controlAddress(url, 'start'), 'http://127.0.0.1:17000/enhanced/start');
  assert.equal(controlAddress('wss://localhost/metrics', 'stop'), 'https://localhost/enhanced/stop');
  assert.throws(() => controlAddress('file:///index.html', 'stop'));
  assert.throws(() => controlAddress('ws://example.org/metrics', 'start'));
  assert.throws(() => controlAddress('ws://name@localhost/metrics', 'start'));
});

test('a request requires one click and a helper transition to confirm', async t => {
  const paints = [];
  const sent = [];
  const controller = createToggle(url, state => paints.push(state), async (href, init) => {
    sent.push({href, init});
    return { ok: true };
  });
  t.after(controller.dispose);
  await controller.toggle();
  assert.equal(sent.length, 0);
  controller.update({status: 'off'});
  await controller.toggle();
  controller.update({status: 'off'});
  await controller.toggle();
  assert.equal(sent.length, 1);
  assert.equal(sent[0].init.method, 'POST');
  assert.equal(sent[0].href, 'http://127.0.0.1:17000/enhanced/start');
  assert.equal(paints.at(-1).checked, false);
  assert.equal(paints.at(-1).busy, true);
  controller.update({status: 'starting'});
  assert.equal(paints.at(-1).checked, true);
  assert.equal(paints.at(-1).label, 'STARTING');
  await controller.toggle();
  assert.equal(sent[1].href, 'http://127.0.0.1:17000/enhanced/stop');
  controller.update({status: 'live'});
  await controller.toggle();
  assert.equal(sent.length, 2);
  assert.equal(paints.at(-1).busy, true);
  controller.update({status: 'off'});
  assert.equal(paints.at(-1).busy, false);
});

test('late request failure after disconnect cannot overwrite a resumed stream', async t => {
  const paints = [];
  let signal;
  let reject;
  const controller = createToggle(url, state => paints.push(state), (_, init) => {
    signal = init.signal;
    return new Promise((_, fail) => { reject = fail; });
  });
  t.after(controller.dispose);
  controller.update({status: 'off'});
  const pending = controller.toggle();
  controller.update({status: 'unavailable'});
  assert.equal(signal.aborted, true);
  controller.update({status: 'live'});
  reject(new Error('old link'));
  await pending;
  assert.equal(paints.at(-1).label, 'ETW LIVE');
});

test('errors and unconfirmed requests never repeat a side effect', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  let count = 0;
  let latest;
  const controller = createToggle(url, state => { latest = state; },
    async () => ({ok: ++count > 1, status: 503}), 100);
  t.after(controller.dispose);
  controller.update({status:'off'});
  await controller.toggle();
  assert.equal(latest.label, 'RETRY');
  assert.match(latest.title, /503/);
  await controller.toggle();
  t.mock.timers.tick(101);
  assert.equal(latest.busy, false);
  assert.equal(latest.checked, false);
  assert.equal(latest.label, 'RETRY');
  controller.dispose();
  await controller.toggle();
  assert.equal(count, 2);
});
