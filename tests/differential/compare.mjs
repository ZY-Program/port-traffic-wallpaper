import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import ts from 'typescript';

import * as ports from '../../src/ports.ts';
import * as layout from '../../src/layout.ts';
import { decodeMetrics } from '../../src/metrics/protocol.ts';
import { createMetricsState, acceptSnapshot, updateMetrics } from '../../src/metrics/state.ts';
import { createHud } from '../../src/hud.ts';
import standard from '../fixtures/metrics/standard.json' with { type: 'json' };
import enhanced from '../fixtures/metrics/enhanced.json' with { type: 'json' };

if (process.argv.length !== 3) {
  throw new Error('Usage: node tests/differential/compare.mjs <trusted legacy project>');
}

// Load only the reference TypeScript modules, never its startup code, config or logs.
// This runs trusted source in memory. There is no reference build or server.
const source = resolve(process.argv[2], 'src');
const modules = new Map();
const viewport = { location: { search: '' }, clearTimeout() {} };
function labels() {
  const nodes = new Map();
  function getElementById(id) {
    if (!nodes.has(id)) nodes.set(id, { classList: { toggle() {} } });
    return nodes.get(id);
  }
  return {
    getElementById, querySelector: selector => getElementById(selector.slice(1)),
    text: () => Object.fromEntries([...nodes].map(([id, element]) => [id, element.textContent])),
  };
}
const originalLabels = labels();
let receive;
class LocalSocket {
  addEventListener(event, listener) {
    if (event === 'message') receive = listener;
  }
}
function legacy(name) {
  if (modules.has(name)) return modules.get(name);
  assert.ok(['./ports', './math', './layout', './constants', './metrics', './hud', './dom'].includes(name), name);
  const file = join(source, name + '.ts');
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
    fileName: file,
  }).outputText;
  const api = {};
  const load = new Function('exports', 'require', 'window', 'document', 'WebSocket', 'performance', code);
  load(api, legacy, viewport, originalLabels, LocalSocket, { now: () => 1000 });
  modules.set(name, api);
  return api;
}
const reference = legacy('./ports');
const geometry = legacy('./layout');
const metrics = legacy('./metrics');
const hud = legacy('./hud');

let mappings = 0;
let views = 0;
function walk(oldView, view) {
  assert.deepEqual(view, oldView);
  views++;
  for (let n = oldView.start; n <= oldView.end; n++) {
    assert.equal(ports.portToLaneInView(n, view), reference.portToLaneInView(n, oldView), 'port ' + n);
    mappings++;
  }
  for (let i = 0; i < oldView.laneCount; i++) {
    const before = reference.rangeForLane(oldView, i);
    const after = ports.rangeForLane(view, i);
    assert.deepEqual(after, before);
    if (before.start !== before.end) {
      walk(reference.createChildView(before, oldView.depth + 1), ports.createChildView(after, view.depth + 1));
    }
  }
}
walk(reference.createTopView(), ports.createTopView());
assert.equal(mappings, 3 * 65536);
assert.equal(views, 1 + 32 + 1024);
console.log('Port mappings:', mappings, 'views:', views);

// Each selected view already matched its reference during the exhaustive traversal.
const samples = [ports.createTopView()];
for (const index of [0, 17, 31]) {
  const sub = ports.createChildView(ports.rangeForLane(samples[0], index), 1);
  samples.push(sub, ports.createChildView(ports.rangeForLane(sub, index), 2));
}
let scenes = 0;
globalThis.window = viewport;
for (const [innerWidth, innerHeight, devicePixelRatio] of [[360, 640, 3], [1366, 768, 1.25], [3840, 2160, 1]]) {
  Object.assign(viewport, { innerWidth, innerHeight, devicePixelRatio });
  const panel = layout.computeLayout();
  assert.deepEqual(panel, geometry.computeLayout());
  for (const view of samples) {
    for (const lane of [null, 0, 19, view.laneCount - 1]) {
      for (const transitioning of [true, false]) {
        const before = geometry.targetLaneWeights(view, lane, transitioning);
        const after = layout.targetLaneWeights(view, lane, transitioning);
        assert.deepEqual(after, before);
        assert.deepEqual(layout.computeLaneRects(panel, view, after), geometry.computeLaneRects(panel, view, before));
        scenes++;
      }
    }
  }
}
console.log('Layout scenarios:', scenes);

function replay(frame) {
  const state = metrics.createMetricsState();
  metrics.connectMetrics(state, () => {});
  receive({ data: JSON.stringify(frame) });
  return state;
}

const currentLabels = labels();
globalThis.document = currentLabels;
const render = createHud();
const elements = hud.getHudElements();
const dense = [0, 1, 63, 64, 443, 2047, 2048, 34816, 35904, 35905, 63488, 65472, 65535];
const frames = [
  { ...standard, status: 'online' },
  enhanced,
  ...['standard', 'etw'].map(dataSource => ({
    displayName: 'Synthetic', status: 'online', dataSource, rxBps: 10_000_000, txBps: 120_000,
    enhanced: { status: dataSource === 'etw' ? 'live' : 'off', dataSource, requested: dataSource === 'etw' },
    activePorts: dense.map((port, i) => ({
      port, connectionCount: i + 1, tcpConnections: i, udpEndpoints: 1,
      ...(dataSource === 'etw' && { rxBps: 4500 * i, txBps: 150 * i, rxPps: 20, txPps: 2 }),
    })),
  })),
  { status: 'offline', rxBps: 0, txBps: 0, activePorts: [] },
  { status: 'offline:NetworkInformationException', rxBps: 0, txBps: 0, activePorts: [],
    displayName: 'Test adapter', enhanced: { requested: false, status: 'off', dataSource: 'standard' } },
];

let hudChecks = 0;
for (const frame of frames) {
  const old = replay(frame);
  const state = createMetricsState();
  acceptSnapshot(state, decodeMetrics(frame), 1000);
  for (const key of ['status', 'connected', 'adapterName', 'targetRxBps', 'targetTxBps', 'dataSource', 'activePorts']) {
    assert.deepEqual(state[key], old[key], key);
  }
  if (frame.enhanced) assert.deepEqual(state.enhanced, old.enhanced);
  for (const dt of [1 / 144, 1 / 60, 1 / 20]) {
    metrics.updateMetrics(old, dt, () => {});
    updateMetrics(state, dt, () => {}, 1000);
    for (const key of ['rxBps', 'txBps', 'rxLevel', 'txLevel']) assert.equal(state[key], old[key], key);
    for (const view of samples) {
      // The reference HUD expects three arrays. Form them by inclusive range filtering,
      // independently of the new aggregate() and portToLaneInView() implementations.
      const columns = ['connectionCount', 'rxBps', 'txBps'].map(field =>
        Array.from({ length: view.laneCount }, (_, i) => {
          const { start, end } = reference.rangeForLane(view, i);
          return old.activePorts.filter(p => p.port >= start && p.port <= end).reduce((s, p) => s + p[field], 0);
        }));
      for (let i = -1; i < view.laneCount; i++) {
        const lane = i < 0 ? null : i;
        hud.updateHud(elements, old, view, view.depth + 1, lane, false, ...columns);
        render(state, view, lane);
        assert.deepEqual(currentLabels.text(), originalLabels.text());
        hudChecks++;
      }
    }
  }
}
console.log('Synthetic frames:', frames.length, 'HUD comparisons:', hudChecks);

// Explicit differences are narrow assertions, never a blanket parity exception.
assert.equal(replay(standard).connected, false);
assert.equal(decodeMetrics(standard).status, 'online');
const fractional = { ...standard, status: 'online', activePorts: [{port: 0.9, connectionCount: 1}] };
assert.equal(replay(fractional).activePorts[0].port, 0);
assert.deepEqual(decodeMetrics(fractional).activePorts, []);
const stale = { ...enhanced, status: 'offline' };
assert.equal(replay(stale).activePorts.length, 2);
assert.deepEqual(decodeMetrics(stale).activePorts, []);
console.log('Intentional differences: missing status, fractional port, stale offline rows');
