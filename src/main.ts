import { createTopView, portToLaneInView } from './ports.ts';

const view = createTopView();
const ctx = document.querySelector('canvas')!.getContext('2d')!;
const label = document.querySelector('output')!;

function paint(ports: number[]) {
  ctx.clearRect(0, 0, 1280, 640);
  ctx.fillStyle = '#425068';
  for (let lane = 0; lane < view.laneCount; lane++) ctx.fillRect(0, 20 * lane, 1280, 1);
  ctx.fillStyle = '#00cdff';
  for (const port of ports) {
    const lane = portToLaneInView(port, view);
    if (lane !== null) ctx.fillRect((port % 2048) / 2048 * 1276, 20 * lane + 3, 4, 14);
  }
}

paint([]);
const socket = new WebSocket(new URLSearchParams(location.search).get('ws') ?? 'ws://127.0.0.1:17391/metrics');
function offline() {
  label.value = 'OFFLINE';
  paint([]);
}
socket.onclose = offline;
socket.onmessage = event => {
  try {
    const frame = JSON.parse(event.data);
    if (frame.status !== 'online') return offline();
    label.value = 'LIVE   RX ' + frame.rxBps + ' B/s   TX ' + frame.txBps + ' B/s';
    paint((frame.activePorts ?? []).map((row: { port: number }) => row.port));
  } catch {
    offline();
  }
};
