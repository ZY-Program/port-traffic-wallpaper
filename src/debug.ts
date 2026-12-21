import { aggregate } from './aggregate.ts';
import { computeLaneRects } from './layout.ts';
import { clamp } from './math.ts';
import { portToLaneInView, rangeForLane } from './ports.ts';
import type { MetricsState } from './metrics.ts';
import type { Layout, Particle, PortView, PortWave } from './types.ts';

type Frame = {
  state: MetricsState;
  currentView: PortView;
  hoverLane: number | null;
  detailPort: number | null;
  particles: readonly Particle[];
  portWaves: readonly PortWave[];
  layout: Layout;
  ctx: CanvasRenderingContext2D;
  laneWeights: number[];
};

declare global {
  interface Window {
    __firewallWallpaperDebug?: { snapshot: () => ReturnType<typeof snapshot> };
  }
}

// Called only by the ?debug=1 entry path. Never sample pixels in the frame loop.
export function installDebugProbe(read: () => Frame) {
  const probe = { snapshot: () => snapshot(read()) };
  window.__firewallWallpaperDebug = probe;
  return () => {
    if (window.__firewallWallpaperDebug === probe) delete window.__firewallWallpaperDebug;
  };
}

function counts(view: PortView, flows: readonly (Particle | PortWave)[]) {
  const rows = Array.from({length: view.laneCount}, (_, lane) => ({ lane, rx: 0, tx: 0 }));
  for (const flow of flows) {
    if (flow.viewId === view.id && rows[flow.lane]) rows[flow.lane][flow.direction]++;
  }
  return rows;
}

function snapshot(frame: Frame) {
  const { state, currentView: view, hoverLane, detailPort } = frame;
  const { connected, status, dataSource, adapterName, rxBps, txBps, targetRxBps, targetTxBps } = state;
  return {
    enabled: true,
    timestampMs: Date.now(),
    metrics: {
      connected, status, dataSource, adapterName, rxBps, txBps, targetRxBps, targetTxBps,
      enhanced: { ...state.enhanced },
    },
    view: { ...view, stackDepth: view.depth + 1, hoverLane, detailPort },
    activePorts: state.activePorts.map(port => {
      const lane = portToLaneInView(port.port, view);
      return {
        ...port, connections: port.connections.map(row => ({ ...row })), lane,
        laneRange: lane === null ? null : rangeForLane(view, lane),
      };
    }),
    laneTotals: aggregate(view, state.activePorts).rows.map(row => ({
      ...row, range: rangeForLane(view, row.lane),
    })),
    particlesByLane: counts(view, frame.particles),
    portWavesByLane: counts(view, frame.portWaves),
    canvasLanes: sample(frame),
  };
}

function sample({ ctx, layout, currentView, laneWeights }: Frame) {
  const { dpr, left, top, pipeWidth, pipeHeight } = layout;
  const x = Math.max(0, Math.floor(left * dpr));
  const y = Math.max(0, Math.floor(top * dpr));
  const width = Math.max(1, Math.min(ctx.canvas.width - x, Math.floor(pipeWidth * dpr)));
  const height = Math.max(1, Math.min(ctx.canvas.height - y, Math.floor(pipeHeight * dpr)));
  const rects = computeLaneRects(layout, currentView, laneWeights);
  let pixels: Uint8ClampedArray | undefined;
  let error: string | undefined;
  try {
    pixels = ctx.getImageData(x, y, width, height).data;
  } catch (cause) {
    error = cause instanceof Error ? cause.message : 'Canvas sampling failed.';
  }

  return rects.map(({ lane, start, end, y: rowY, height: rowHeight }) => {
    const row = {
      lane, range: { start, end }, sampledPixels: 0, brightPixels: 0,
      rxPixels: 0, txPixels: 0, rxEnergy: 0, txEnergy: 0,
    };
    if (!pixels) return { ...row, error };
    const first = clamp(Math.floor((rowY - top) * dpr), 0, height - 1);
    const last = clamp(Math.ceil((rowY + rowHeight - top) * dpr), first + 1, height);
    for (let i = first * width * 4; i < last * width * 4; i += 4) {
      const r = pixels[i], g = pixels[i + 1], b = pixels[i + 2];
      const rx = Math.max(0, Math.min(b, g) - r);
      const tx = Math.max(0, Math.min(b, r) - g);
      row.sampledPixels++;
      if (r + g + b > 160) row.brightPixels++;
      row.rxEnergy += rx;
      row.txEnergy += tx;
      if (rx >= 64 && b >= 108 && g >= 86 && r <= 112) row.rxPixels++;
      if (tx >= 64 && b >= 112 && r >= 92 && g <= 128) row.txPixels++;
    }
    return row;
  });
}
