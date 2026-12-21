import './detail.css';
import type { ActivePort } from '../types.ts';
import { endpoint, formatBytes, formatRate, groupByProcess } from './model.ts';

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

function processPanel(group: ReturnType<typeof groupByProcess>[number]) {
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
  title.append(element('span', 'detail-kicker', 'PORT'), selected);
  const summary = element('div', 'detail-summary');
  summary.id = 'detail-summary';
  const processes = element('div', 'detail-processes');
  processes.id = 'detail-processes';
  header.append(title, summary);
  panel.append(header, processes);
  root.append(panel);

  let previousPorts: readonly ActivePort[] | undefined;
  let previousSelection: number | null = null;

  function render(portNumber: number, port?: ActivePort) {
    selected.textContent = String(portNumber);
    const groups = port ? groupByProcess(port) : [];
    summary.replaceChildren(
      metric('RX', formatBytes(port?.rxBps ?? 0)),
      metric('TX', formatBytes(port?.txBps ?? 0)),
      metric('RX PPS', formatRate(port?.rxPps ?? 0)),
      metric('TX PPS', formatRate(port?.txPps ?? 0)),
      metric('TCP', port?.tcpConnections ?? 0),
      metric('UDP', port?.udpEndpoints ?? 0),
      metric('PROC', groups.length),
    );
    if (groups.length) {
      const rows = document.createDocumentFragment();
      for (const group of groups) rows.append(processPanel(group));
      processes.replaceChildren(rows);
    } else processes.replaceChildren(element('p', 'detail-empty', port
      ? 'NO CONNECTION DETAILS' : 'NO CURRENT ACTIVITY'));
  }

  function update(ports: readonly ActivePort[], port: number | null, visibility = 1) {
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
    if (ports === previousPorts && port === previousSelection) return;
    if (port !== previousSelection) panel.scrollTo(0, 0);
    render(port, ports.find(entry => entry.port === port));
    previousPorts = ports;
    previousSelection = port;
  }

  return { update, dispose: () => panel.remove() };
}
