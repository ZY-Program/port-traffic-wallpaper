import type { EnhancedModeState } from '../types.ts';

const labels = {
  unavailable: 'UNAVAILABLE',
  off: 'OFF',
  live: 'ETW LIVE',
  starting: 'STARTING',
  failed: 'FAILED',
};

type Action = 'start' | 'stop';
type Status = EnhancedModeState['status'];
type ToggleDisplay = {
  status: Status;
  checked: boolean;
  busy: boolean;
  label: string;
  title: string;
};

export function controlAddress(wsUrl: string, action: Action) {
  const address = new URL(wsUrl);
  if (address.protocol !== 'ws:' && address.protocol !== 'wss:') {
    throw new Error('Expected a metrics WebSocket address.');
  }
  if (!['localhost', '127.0.0.1', '[::1]'].includes(address.hostname) || address.username || address.password) {
    throw new Error('Only local helper controls are supported.');
  }
  address.protocol = address.protocol === 'wss:' ? 'https:' : 'http:';
  return new URL('/enhanced/' + action, address).href;
}

export function createToggle(
  wsUrl: string,
  render: (state: ToggleDisplay) => void,
  send = fetch,
  timeoutMs = 10000,
) {
  let status: Status = 'unavailable';
  let error = 'Waiting for helper metrics.';
  let issue = '';
  let pending: { action: Action; controller: AbortController } | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  function enabled() {
    return status === 'live' || status === 'starting';
  }

  function paint() {
    render({
      status,
      checked: enabled(),
      busy: pending !== null,
      label: issue ? 'RETRY' : pending ? 'WAITING' : labels[status],
      title: issue || error || labels[status],
    });
  }

  function release() {
    clearTimeout(timer);
    pending?.controller.abort();
    pending = null;
  }

  function update(snapshot: EnhancedModeState) {
    if (disposed) return;
    if (status === snapshot.status && error === (snapshot.error ?? '')) return;
    if (status !== snapshot.status) {
      // A previous start can finish while a stop request is in flight.
      const waitingForStop = pending?.action === 'stop'
        && (snapshot.status === 'starting' || snapshot.status === 'live');
      if (!waitingForStop) release();
      issue = '';
    }
    status = snapshot.status;
    error = snapshot.error ?? '';
    paint();
  }

  async function toggle() {
    if (disposed || pending || status === 'unavailable') return;
    const controller = new AbortController();
    const action = enabled() ? 'stop' : 'start';
    pending = { action, controller };
    issue = '';
    paint();
    timer = setTimeout(() => {
      release();
      issue = 'No confirmation from helper.';
      paint();
    }, timeoutMs);
    try {
      const response = await send(controlAddress(wsUrl, action), {
        method: 'POST', cache: 'no-store', redirect: 'error', signal: controller.signal,
      });
      if (!response.ok) throw new Error(`Helper responded HTTP ${response.status}.`);
      // Only a metrics update confirms a transition. Never repeat a POST automatically.
    } catch (cause) {
      if (pending?.controller !== controller) return;
      release();
      issue = cause instanceof Error ? cause.message : 'Could not contact helper.';
      paint();
    }
  }

  paint();
  return {
    update, toggle,
    dispose() {
      disposed = true;
      release();
    },
  };
}
