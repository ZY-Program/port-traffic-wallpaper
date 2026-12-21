import './style.css';
import { connectMetrics, createMetricsState, updateMetrics } from './metrics.ts';
import { createHud } from './hud.ts';
import { createTopView, portToLaneInView } from './ports.ts';

const url = new URLSearchParams(location.search).get('ws') ?? 'ws://127.0.0.1:17391/metrics';
const canvas = document.querySelector('canvas')!;
const ctx = canvas.getContext('2d')!;
const view = createTopView();
const hud = createHud();
const state = createMetricsState();
const changed = () => {
  ctx.clearRect(0, 0, 1280, 640);
  ctx.fillStyle = '#425068';
  for (let lane = 0; lane < view.laneCount; lane++) ctx.fillRect(0, 20 * lane, 1280, 1);
  ctx.fillStyle = '#00cdff';
  for (const {port} of state.activePorts) {
    const lane = portToLaneInView(port, view);
    if (lane !== null) ctx.fillRect((port % 2048) / 2048 * 1276, 20 * lane + 3, 4, 14);
  }
};
changed();
const dispose = connectMetrics(state, changed, url);
let last = performance.now();
function frame(now: number) {
  updateMetrics(state, Math.min(0.05, (now - last) / 1000), changed, now);
  last = now;
  hud(state, view, null);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
window.addEventListener('pagehide', dispose, {once:true});
