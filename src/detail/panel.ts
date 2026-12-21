import './detail.css';
import type { ActivePort } from '../types.ts';
import type { MetricsState } from '../metrics.ts';
import { describePort, endpoint, formatBytes, formatRate, type DetailSource } from './model.ts';

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', value = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value) node.textContent = value;
  return node;
}

function metric(label: string, value: string | number) {
  const item = element('span', 'detail-metric');
  item.append(element('span', '', label), element('strong', '', String(value)));
  return item;
}

function row(cells: string[], heading = false) {
  const line = element('tr', heading ? 'connection-row heading' : 'connection-row');
  for (const value of cells) {
    const cell = element(heading ? 'th' : 'td', '', value);
    if (heading) cell.scope = 'col';
    else cell.title = value;
    line.append(cell);
  }
  return line;
}

function processPanel(group: ReturnType<typeof describePort>['groups'][number]) {
  const section = element('section', 'process-group');
  const header = element('header', 'process-header');
  const title = element('div', 'process-title');
  const owner = `PID ${group.pid || 'unknown'} · ${[...group.protocols].join('/')}`;
  title.append(element('strong', '', group.processName), element('span', '', owner));
  header.append(title,
    metric('RX', formatBytes(group.rxBps)),
    metric('TX', formatBytes(group.txBps)),
    metric('PPS', formatRate(group.pps)),
    metric('CONN', group.connections.length));
  const table = element('table', 'connection-table');
  table.setAttribute('aria-label', `${group.processName} · ${owner}`);
  table.createTHead().append(row(['PROTO', 'LOCAL', 'REMOTE', 'STATE', 'RX', 'TX', 'PPS'], true));
  const body = table.createTBody();
  for (const connection of group.connections) {
    body.append(row([
      connection.protocol.toUpperCase(),
      endpoint(connection.localAddress, connection.localPort),
      endpoint(connection.remoteAddress, connection.remotePort),
      connection.state.toUpperCase(),
      formatBytes(connection.rxBps),
      formatBytes(connection.txBps),
      formatRate(connection.rxPps + connection.txPps),
    ]));
  }
  section.append(header, table);
  return section;
}

export function attachDetails(root: HTMLElement) {
  const panel = element('section');
  panel.id = 'port-detail';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Local port details');
  const header = element('header', 'detail-header');
  const title = element('div');
  const selected = element('strong');
  selected.id = 'detail-port';
  const kicker = element('span', 'detail-kicker');
  title.append(kicker, selected);
  const summary = element('div', 'detail-summary');
  summary.id = 'detail-summary';
  const processes = element('div', 'detail-processes');
  processes.id = 'detail-processes';
  header.append(title, summary);
  panel.append(header, processes);
  root.append(panel);

  let previousPorts: readonly ActivePort[] | undefined;
  let previousSelection: number | null = null;
  let previousSource: DetailSource | undefined;

  function render(portNumber: number, source: DetailSource, port?: ActivePort) {
    const { label, metrics, groups, empty } = describePort(source, port);
    if (kicker.textContent !== label) kicker.textContent = label;
    if (portNumber !== previousSelection) selected.textContent = String(portNumber);
    summary.replaceChildren(...metrics.map(([name, value]) => metric(name, value)));
    if (groups.length) {
      const rows = document.createDocumentFragment();
      for (const group of groups) rows.append(processPanel(group));
      processes.replaceChildren(rows);
    } else if (processes.textContent !== empty) {
      processes.replaceChildren(element('p', 'detail-empty', empty));
    }
  }

  function update(state: Pick<MetricsState, 'activePorts' | 'connected' | 'dataSource'>,
    port: number | null, visibility = 1) {
    if (port === null || visibility <= 0.001) {
      if (!panel.hidden) {
        panel.hidden = true;
        previousPorts = undefined;
        previousSelection = null;
        summary.replaceChildren();
        processes.replaceChildren();
      }
      return;
    }
    const alpha = Math.min(1, visibility);
    if (panel.hidden || panel.style.opacity !== String(alpha)) {
      panel.hidden = false;
      panel.style.opacity = String(alpha);
      panel.style.pointerEvents = alpha >= 0.98 ? 'auto' : 'none';
    }
    const { activePorts: ports, connected, dataSource } = state;
    const source = connected ? dataSource : 'offline';
    if (ports === previousPorts && port === previousSelection && source === previousSource) return;
    if (port !== previousSelection) panel.scrollTo(0, 0);
    render(port, source, ports.find(entry => entry.port === port));
    previousSource = source;
    previousPorts = ports;
    previousSelection = port;
  }

  return { update, dispose: () => panel.remove() };
}
