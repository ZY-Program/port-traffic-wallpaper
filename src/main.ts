import './style.css';
import { installDebugProbe } from './debug.ts';
import { computeLayout } from './layout.ts';
import { connectMetrics, createMetricsState, updateMetrics } from './metrics.ts';
import { createHud } from './hud.ts';
import { Navigation } from './navigation.ts';
import { Motion } from './motion.ts';
import { needsParentTraffic } from './canvas/scene.ts';
import { drawFrame } from './renderer.ts';

import { attachEnhanced } from './enhanced/switch.ts';
import { attachDetails } from './detail/panel.ts';

function mount() {
  const query = new URLSearchParams(location.search);
  const url = query.get('ws') ?? 'ws://127.0.0.1:17391/metrics';
  const canvas = document.querySelector('canvas')!;
  const ctx = canvas.getContext('2d', {alpha:false})!;
  const root = document.getElementById('app')!;
  const bottomRight = document.createElement('div');
  bottomRight.id = 'bottom-right-controls';
  root.append(bottomRight);
  const enhanced = attachEnhanced(root, url, bottomRight);
  const details = attachDetails(root);
  const hud = createHud();
  const motion = new Motion();
  const nav = new Navigation(computeLayout(), motion);
  const state = createMetricsState();
  // Both HUD and emission cache by snapshot identity.
  const changed = () => {};
  const removeProbe = query.get('debug') === '1' ? installDebugProbe(() => ({
    state, ctx, layout: nav.layout, currentView: nav.currentView, hoverLane: nav.hoverLane,
    detailPort: nav.detailView?.port ?? null, laneWeights: nav.laneWeights,
    particles: motion.particles, portWaves: motion.portWaves,
  })) : undefined;
  const disconnect = connectMetrics(state, changed, url);
  const events = new AbortController();
  const options = {signal: events.signal};
  function resize() {
    nav.resize(computeLayout());
    const {width, height, dpr} = nav.layout;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
  }
  resize();
  window.addEventListener('resize', resize, options);
  canvas.addEventListener('pointermove', e => nav.move(e.clientX, e.clientY), options);
  canvas.addEventListener('pointerleave', () => nav.leave(), options);
  canvas.addEventListener('click', e => {
    nav.move(e.clientX, e.clientY);
    nav.select(performance.now());
  }, options);
  window.addEventListener('contextmenu', e => {
    e.preventDefault();
    nav.back(performance.now());
  }, options);
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !e.repeat) nav.back(performance.now());
  }, options);

  let last = performance.now();
  let request = requestAnimationFrame(frame);
  function frame(now: number) {
    const delta = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    updateMetrics(state, delta, changed, now);
    nav.tick(now, delta);
    const { layout, currentView, laneWeights, hoverLane, transition, detailView } = nav;
    motion.step(delta, layout, nav.target, state, !!transition?.deferFlowMigration,
      needsParentTraffic(transition, detailView));
    drawFrame(ctx, {
      layout, currentView, laneWeights, hoverLane, transition, detailView,
      particles: motion.particles, portWaves: motion.portWaves, parent: motion.parent,
    }, now);
    canvas.style.cursor = hoverLane === null ? 'default' : 'pointer';
    hud(state, currentView, hoverLane);
    details.update(state, detailView?.port ?? null, nav.visibility(now));
    enhanced.update(state.enhanced);
    request = requestAnimationFrame(frame);
  }
  return () => {
    events.abort();
    cancelAnimationFrame(request);
    removeProbe?.();
    disconnect();
    details.dispose();
    enhanced.dispose();
    bottomRight.remove();
  };
}

let mounted: (() => void) | undefined;
function resume() { mounted ??= mount(); }
function suspend() {
  mounted?.();
  mounted = undefined;
}

resume();
window.addEventListener('pagehide', suspend);
window.addEventListener('pageshow', resume);
if (import.meta.hot) import.meta.hot.dispose(() => {
  window.removeEventListener('pagehide', suspend);
  window.removeEventListener('pageshow', resume);
  suspend();
});
