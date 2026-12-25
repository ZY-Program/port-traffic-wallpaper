import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import test from 'node:test';
import { MAX_PARTICLES, MAX_PORT_WAVES } from '../src/constants.ts';
import { Motion } from '../src/motion.ts';
import { createPortView, createTopView } from '../src/ports.ts';

const layout = {
  width: 3840, height: 2160, dpr: 1,
  left: 120, right: 3720, top: 120, bottom: 2040,
  pipeWidth: 3600, pipeHeight: 1920,
};
const frameDelta = 1 / 144;
const framesPerSecond = 144;
const measuredFrames = 60 * framesPerSecond;
const warmupRounds = 3;
const warmupFramesPerRound = 2 * framesPerSecond;
const measuredRounds = 3;
const motionStepBudgetMs = 5;
const topView = createTopView();
const activePorts = Array.from({ length: 1000 }, (_, index) => ({
  port: Math.floor(index * 65536 / 1000),
  tcpConnections: 1, udpEndpoints: 0, connectionCount: 1,
  rxBps: 64 * 1024, txBps: 64 * 1024,
  rxPps: 1024, txPps: 1024,
  rxAvgPacketBytes: 64, txAvgPacketBytes: 1500,
  connections: [],
}));
const stateFor = ports => ({
  connected: true, activePorts: ports, dataSource: 'etw',
  rxBps: 64 * 1024 * 1024, txBps: 64 * 1024 * 1024,
  rxLevel: 1, txLevel: 1,
  adaptivePortBps: 64 * 1024, adaptivePortPps: 1024,
});
const highLoadState = stateFor(activePorts);
const waveView = createPortView(0, 63, 64, 1, 3);
const waveState = stateFor(activePorts.slice(0, 64));
const numericFlightFields = [
  'port', 'lane', 'portT', 'x', 'speed', 'trail', 'length', 'radius',
  'age', 'life', 'intensity', 'transitionSourceHoverAmount',
];

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function assertFiniteNumericProperties(value, label) {
  for (const [field, number] of Object.entries(value)) {
    if (typeof number === 'number') {
      assert.ok(Number.isFinite(number), `${label}.${field} must be finite, got ${number}`);
    }
  }
}

function assertFiniteFlights(flights, label) {
  for (let index = 0; index < flights.length; index++) {
    const flight = flights[index];
    for (const field of numericFlightFields) {
      if (typeof flight[field] === 'number') {
        assert.ok(Number.isFinite(flight[field]), `${label}[${index}].${field} must be finite`);
      }
    }
    if (flight.transitionFromY !== null && flight.transitionFromY !== undefined) {
      assert.ok(Number.isFinite(flight.transitionFromY), `${label}[${index}].transitionFromY must be finite`);
    }
  }
}

function observeResources(motion, maxima, label, scanNumbers = false) {
  const particles = motion.particles;
  const waves = motion.portWaves;
  maxima.particles = Math.max(maxima.particles, particles.length);
  maxima.waves = Math.max(maxima.waves, waves.length);
  assert.ok(particles.length <= MAX_PARTICLES, `${label}: ${particles.length} particles exceeds ${MAX_PARTICLES}`);
  assert.ok(waves.length <= MAX_PORT_WAVES, `${label}: ${waves.length} waves exceeds ${MAX_PORT_WAVES}`);
  if (scanNumbers) {
    assertFiniteFlights(particles, `${label}.particles`);
    assertFiniteFlights(waves, `${label}.waves`);
  }
}

function warmUp(motion, view, state, maxima, label) {
  for (let round = 0; round < warmupRounds; round++) {
    for (let frame = 0; frame < warmupFramesPerRound; frame++) {
      motion.step(frameDelta, layout, view, state, false);
      observeResources(motion, maxima, `${label} warm-up ${round + 1}`, (frame + 1) % framesPerSecond === 0);
    }
  }
}

test('1000 ETW ports stay within the particle budget at 4K/144Hz for 60 seconds', t => {
  for (const [index, port] of activePorts.entries()) {
    assertFiniteNumericProperties(port, `activePorts[${index}]`);
  }
  assert.equal(new Set(activePorts.map(port => port.port)).size, 1000, 'the ETW workload must contain 1000 distinct ports');

  const roundMediansMs = [];
  const maxima = { particles: 0, waves: 0 };
  for (let round = 0; round < measuredRounds; round++) {
    const motion = new Motion(() => 0.5);
    warmUp(motion, topView, highLoadState, maxima, `particle round ${round + 1}`);
    const samplesMs = new Array(measuredFrames);
    for (let frame = 0; frame < measuredFrames; frame++) {
      const startedAt = performance.now();
      motion.step(frameDelta, layout, topView, highLoadState, false);
      samplesMs[frame] = performance.now() - startedAt;
      observeResources(motion, maxima, `particle round ${round + 1}`, (frame + 1) % framesPerSecond === 0);
    }
    assert.ok(motion.particles.length > 0, 'the ETW workload should emit visible particles');
    assertFiniteFlights(motion.particles, `particle round ${round + 1} final particles`);
    roundMediansMs.push(median(samplesMs));
  }

  const stepMedianMs = median(roundMediansMs);
  t.diagnostic(`3840x2160 @ 144Hz, 1000 ETW ports, 3 x 60s measured after 3 x 2s warm-up per round: round medians ${roundMediansMs.map(value => value.toFixed(3)).join(', ')} ms, robust median ${stepMedianMs.toFixed(3)} ms, peak ${maxima.particles}/${MAX_PARTICLES} particles`);
  assert.ok(maxima.particles > 0, 'the ETW workload should allocate particles');
  assert.ok(stepMedianMs < motionStepBudgetMs, `median Motion.step ${stepMedianMs.toFixed(3)}ms exceeded ${motionStepBudgetMs}ms`);
});

test('ETW port waves stay within their resource budget and keep finite numeric fields', t => {
  const motion = new Motion(() => 0.5);
  const maxima = { particles: 0, waves: 0 };
  warmUp(motion, waveView, waveState, maxima, 'wave stress');
  for (let frame = 0; frame < measuredFrames; frame++) {
    motion.step(frameDelta, layout, waveView, waveState, false);
    observeResources(motion, maxima, 'wave stress', (frame + 1) % framesPerSecond === 0);
  }
  assert.ok(motion.portWaves.length > 0, 'the wave view workload should emit waves');
  assertFiniteFlights(motion.portWaves, 'final port waves');
  assert.ok(maxima.waves <= MAX_PORT_WAVES, `peak ${maxima.waves} waves exceeds ${MAX_PORT_WAVES}`);
  t.diagnostic(`leaf ETW wave stress at 4K/144Hz for 60s: peak ${maxima.waves}/${MAX_PORT_WAVES} waves`);
});
