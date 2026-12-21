import { aggregate, displayRates } from './aggregate.ts';
import { formatRange, rangeForLane } from './ports.ts';
import type { MetricsState } from './metrics.ts';
import type { ActivePort, PortView } from './types.ts';

function format(value: number, hover: boolean) {
  let amount = hover ? value : value / 1024;
  const units = hover ? ['B/s', 'KB/s', 'MB/s', 'GB/s'] : ['KB/s', 'MB/s'];
  let unit = 0;
  while (unit < units.length - 1 && amount >= 1024) {
    amount /= 1024;
    unit++;
  }
  const digits = !amount || amount >= 100 || (hover && !unit) ? 0 : amount >= 10 ? 1 : 2;
  return amount.toFixed(digits) + ' ' + units[unit];
}

export function createHud() {
  const labels = new Map<string, HTMLElement>();
  function set(id: string, text: string) {
    const el = labels.get(id) ?? document.getElementById(id)!;
    labels.set(id, el);
    if (el.textContent !== text) el.textContent = text;
  }
  const dot = document.getElementById('status-dot')!;
  let cachedView: PortView;
  let cachedRows: ActivePort[];
  let totals: ReturnType<typeof aggregate>;
  return (state: MetricsState, view: PortView, lane: number | null) => {
    if (cachedView !== view || cachedRows !== state.activePorts) {
      cachedRows = state.activePorts;
      cachedView = view;
      totals = aggregate(view, cachedRows);
    }
    const rates = displayRates(state, totals, lane);
    dot.classList.toggle('online', state.connected);
    set('status-label', state.connected ? 'LIVE' : 'OFFLINE');
    set('adapter', state.adapterName);
    set('rx-rate', 'RX ' + format(rates.rxBps, lane !== null));
    set('tx-rate', 'TX ' + format(rates.txBps, lane !== null));
    set('view-range', 'RANGE ' + formatRange(view));
    set('hover-range', lane === null ? (view.depth ? 'ESC BACK' : 'HOVER --')
      : 'HOVER ' + formatRange(rangeForLane(view, lane)));
    return totals;
  };
}
