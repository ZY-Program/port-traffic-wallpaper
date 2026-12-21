import test from 'node:test';
import assert from 'node:assert/strict';
import { options, summarize } from '../scripts/verify-etw-download.mjs';

test('download diagnostics reject unsafe targets and preserve URL queries', () => {
  const url = 'https://example.invalid/?n=100&chunk=1';
  assert.deepEqual(options(['--url=' + url]).urls, [url]);
  assert.throws(() => options(['--helper-url', 'http://example.invalid']));
  assert.throws(() => options(['--url', 'http://example.invalid']));
  assert.throws(() => options(['--duration-ms', '0']));
  assert.throws(() => options(['--helper-port', '70000']));
});

test('the observed HTTPS socket, exact frontend lane and visible traffic must all agree', () => {
  const socket = { localPort: 63488, remotePort: 443, bytes: 10000 };
  const port = {port:63488, lane:31, rxBps:1000, connections:[{...socket, rxBps:1000, processName:'private'}]};
  const latest = {dataSource:'etw', activePorts:[port]};
  const frame = {
    metrics:{dataSource:'etw'}, view:{depth:0}, activePorts:[port],
    particlesByLane:{31:{rx:1}}, canvasLanes:{31:{rxPixels:18},0:{rxPixels:1}},
  };
  const sample = () => summarize(socket, [{latest, frame}], []);
  assert.equal(sample().ok, true);
  assert.equal(JSON.stringify(sample()).includes('private'), false);
  frame.activePorts = [{...port,lane:0}];
  assert.equal(sample().mapped, false);
  frame.activePorts = [port];
  frame.canvasLanes[31].rxPixels = 0;
  assert.equal(sample().rendered, false);
  frame.canvasLanes[31].rxPixels = 18;
  latest.activePorts = [{...port,port:443}];
  assert.equal(sample().helper, false);
  assert.equal(sample().ok, false);
});
