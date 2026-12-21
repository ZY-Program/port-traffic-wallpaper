import { clamp, lerp } from '../math.ts';
import { unavailable, type Snapshot } from './protocol.ts';

export type MetricsState = Snapshot & {
  connected: boolean;
  lastMessageAt: number;
  rxBps: number;
  txBps: number;
  rxLevel: number;
  txLevel: number;
  adaptiveBps: number;
  adaptivePortBps: number;
  adaptivePortPps: number;
  portPeakBps: number;
  portPeakPps: number;
};

const noSample = -Infinity;

export function createMetricsState(): MetricsState {
  return {
    connected: false,
    lastMessageAt: noSample,
    status: 'offline',
    adapterName: 'NO LINK',
    sampleIntervalMs: 100,
    targetRxBps: 0,
    targetTxBps: 0,
    dataSource: 'standard',
    enhanced: unavailable('Waiting for helper metrics.'),
    activePorts: [],
    rxBps: 0,
    txBps: 0,
    rxLevel: 0,
    txLevel: 0,
    adaptiveBps: 256 * 1024,
    adaptivePortBps: 64 * 1024,
    adaptivePortPps: 16,
    portPeakBps: 4096,
    portPeakPps: 2,
  };
}

export function acceptSnapshot(state: MetricsState, frame: Snapshot, now: number) {
  const connected = frame.status === 'online';
  if (!connected || frame.adapterName !== state.adapterName) Object.assign(state, createMetricsState());
  // Scan ports once per snapshot, never once per animation frame.
  let portPeakBps = 4096;
  let portPeakPps = 2;
  for (const p of frame.activePorts) {
    portPeakBps = Math.max(portPeakBps, p.rxBps, p.txBps);
    portPeakPps = Math.max(portPeakPps, p.rxPps, p.txPps);
  }
  Object.assign(state, frame, { connected, lastMessageAt: now, portPeakBps, portPeakPps });
}

export function invalidate(state: MetricsState, reason: string, changed: () => void) {
  const hadSample = state.lastMessageAt !== noSample;
  Object.assign(state, createMetricsState(), { enhanced: unavailable(reason) });
  if (hadSample) changed();
}

export function freshnessMs(interval: number) {
  return Math.max(1800, 2 * interval + 500);
}

function level(bps: number, denominator: number) {
  return clamp(Math.log1p(bps) / Math.log1p(denominator), 0, 1);
}

export function updateMetrics(
  state: MetricsState, delta: number, changed: () => void, now = performance.now(),
) {
  if (state.lastMessageAt === noSample) return;
  if (now - state.lastMessageAt > freshnessMs(state.sampleIntervalMs)) {
    invalidate(state, 'Helper metrics are stale.', changed);
    return;
  }
  if (!state.connected || !Number.isFinite(delta) || delta <= 0) return;

  const alpha = 1 - Math.exp(-delta * 7);
  state.rxBps = lerp(state.rxBps, state.targetRxBps, alpha);
  state.txBps = lerp(state.txBps, state.targetTxBps, alpha);

  const peak = Math.max(state.rxBps, state.txBps, 64 * 1024);
  state.adaptiveBps = lerp(state.adaptiveBps, peak * 1.5, peak > state.adaptiveBps ? 0.16 : 0.02);
  const denominator = Math.max(state.adaptiveBps, 96 * 1024);
  state.rxLevel = lerp(state.rxLevel, level(state.rxBps, denominator), alpha);
  state.txLevel = lerp(state.txLevel, level(state.txBps, denominator), alpha);

  const { portPeakBps, portPeakPps } = state;
  state.adaptivePortBps = lerp(state.adaptivePortBps, portPeakBps * 1.45,
    portPeakBps > state.adaptivePortBps ? 0.18 : 0.035);
  state.adaptivePortPps = lerp(state.adaptivePortPps, portPeakPps * 1.55,
    portPeakPps > state.adaptivePortPps ? 0.18 : 0.035);
}
