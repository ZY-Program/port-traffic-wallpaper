import { decodeMetrics } from './metrics/protocol.ts';
import { acceptSnapshot, freshnessMs, invalidate, type MetricsState } from './metrics/state.ts';

export { createMetricsState, updateMetrics, type MetricsState } from './metrics/state.ts';

type Runtime = {
  open: (url: string) => WebSocket;
  now: () => number;
  later: (callback: () => void, ms: number) => number;
  cancel: (id: number) => void;
};

const browser: Runtime = {
  open: url => new WebSocket(url),
  now: () => performance.now(),
  later: (fn, ms) => window.setTimeout(fn, ms),
  cancel: id => window.clearTimeout(id),
};

const retryMs = 1300;
// A legacy helper may sample every 5 s without announcing its interval.
const firstFrameMs = 6000;

export function connectMetrics(
  state: MetricsState, changed: () => void, url: string, runtime: Runtime = browser,
): () => void {
  let disposed = false;
  let active: WebSocket | undefined;
  let timer: number | undefined;

  // Exactly one timer is armed, either a watchdog or a retry.
  function schedule(fn: () => void, ms: number) {
    if (timer !== undefined) runtime.cancel(timer);
    timer = runtime.later(fn, ms);
  }

  function release() {
    if (timer !== undefined) runtime.cancel(timer);
    timer = undefined;
    const socket = active;
    active = undefined;
    if (socket) {
      socket.onclose = socket.onerror = socket.onmessage = null;
      socket.close();
    }
  }

  function retry() {
    release();
    if (disposed) return;
    schedule(start, retryMs);
    invalidate(state, 'Helper metrics connection interrupted.', changed);
  }

  function start() {
    if (disposed) return;
    let socket: WebSocket;
    try {
      socket = runtime.open(url);
    } catch {
      retry();
      return;
    }
    active = socket;
    const interrupted = () => {
      if (socket === active) retry();
    };
    schedule(interrupted, firstFrameMs);
    socket.onerror = socket.onclose = interrupted;
    socket.onmessage = event => {
      if (socket !== active) return;
      let frame = null;
      try {
        if (typeof event.data === 'string') frame = decodeMetrics(JSON.parse(event.data));
      } catch {
        // Bad JSON must not renew the watchdog.
      }
      if (!frame) {
        invalidate(state, 'Invalid helper metrics payload.', changed);
        return;
      }
      schedule(interrupted, Math.max(firstFrameMs, freshnessMs(frame.sampleIntervalMs)));
      acceptSnapshot(state, frame, runtime.now());
      changed();
    };
  }

  start();
  return () => {
    if (disposed) return;
    disposed = true;
    release();
    invalidate(state, 'Helper metrics connection disposed.', changed);
  };
}
