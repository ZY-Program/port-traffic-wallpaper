import { MAX_PARTICLES, MAX_PORT_WAVES } from './constants.ts';
import { clamp } from './math.ts';
import { Emissions, logLevel, travelSpeed, type MotionInput } from './motion/emissions.ts';
import { portToLaneInView, usesPortWaves } from './ports.ts';
import type { ActivePort, Direction, LaneRect, Layout, Particle, PortView, PortWave } from './types.ts';

export type { MotionInput } from './motion/emissions.ts';

// A single flight holds both shapes. Reuse its motion and trail when switching views.
type Flight = Particle & PortWave & { fadeLeft: number };
const sourceFadeSeconds = 0.42;

function newFlight(): Flight {
  return {
    fadeLeft: 0, direction: 'rx', port: 0, viewId: '', lane: 0, portT: 0,
    x: 0, speed: 0, trail: 0, length: 0, radius: 0,
    age: 0, life: 0, intensity: 0, transitionFromY: null, transitionSourceHoverAmount: 0,
  };
}

function position(flight: Flight, view: PortView, lane: number) {
  flight.viewId = view.id;
  flight.lane = lane;
  const offset = flight.port - view.start - lane * view.portsPerLane;
  flight.portT = usesPortWaves(view) ? 0.5 : offset / (view.portsPerLane - 1);
}

function sourceY(flight: Flight, rect: LaneRect | undefined, wave: boolean) {
  if (!rect) return null;
  if (wave) return rect.y + rect.height / 2;
  // Match the inset used to draw the source lane before zooming.
  const inset = clamp(rect.height * 0.08, 0.35, 2);
  return rect.y + inset + flight.portT * Math.max(1, rect.height - 2 * inset);
}

export class Motion {
  private source?: MotionInput['dataSource'];
  private readonly scheduler = new Emissions();
  private readonly pool: Flight[] = [];
  private readonly dots: Flight[] = [];
  private readonly waves: Flight[] = [];
  private readonly random: () => number;

  constructor(random = Math.random) {
    this.random = random;
  }

  // The renderer borrows these arrays for one frame. Only Motion mutates them.
  get particles(): Particle[] { return this.dots; }
  get portWaves(): PortWave[] { return this.waves; }

  step(delta: number, layout: Layout, view: PortView, state: MotionInput, paused: boolean) {
    if (!(delta > 0 && Number.isFinite(delta))) return;
    if (state.connected && this.source !== state.dataSource) {
      // Never let estimates cross the full screen under a measured label.
      for (const flight of this.dots) flight.fadeLeft ||= sourceFadeSeconds;
      for (const flight of this.waves) flight.fadeLeft ||= sourceFadeSeconds;
      this.source = state.dataSource;
    }
    if (paused) {
      this.scheduler.reset();
    } else {
      this.scheduler.step(delta, view, state, (port, direction, level, count) => {
        this.emit(layout, view, state, port, direction, level, count);
      }, layout.pipeWidth);
    }
    this.advance(this.dots, MAX_PARTICLES, delta, layout);
    this.advance(this.waves, MAX_PORT_WAVES, delta, layout);
  }

  migrate(to: PortView, sourceRects: LaneRect[], preserveY: boolean, sourceHoverLane: number | null) {
    const asWaves = usesPortWaves(to);
    const destination = asWaves ? this.waves : this.dots;
    const limit = asWaves ? MAX_PORT_WAVES : MAX_PARTICLES;
    // Visit the destination first to avoid visiting converted flights twice.
    for (const source of [destination, asWaves ? this.dots : this.waves]) {
      let write = source === destination ? 0 : destination.length;
      for (const flight of source) {
        const lane = portToLaneInView(flight.port, to);
        if (lane === null) {
          this.recycle(flight);
          continue;
        }
        flight.transitionFromY = preserveY && !asWaves
          ? sourceY(flight, sourceRects[flight.lane], source === this.waves) : null;
        flight.transitionSourceHoverAmount = flight.lane === sourceHoverLane ? 1 : 0;
        position(flight, to, lane);
        destination[write++] = flight;
      }
      destination.length = write;
      if (source !== destination) source.length = 0;
    }
    if (destination.length > limit) {
      for (const flight of destination.splice(0, destination.length - limit)) this.recycle(flight);
    }
  }

  clearHints() {
    for (const flight of this.dots) {
      flight.transitionFromY = null;
      flight.transitionSourceHoverAmount = 0;
    }
    for (const flight of this.waves) flight.transitionSourceHoverAmount = 0;
  }

  private emit(
    layout: Layout, view: PortView, state: MotionInput, port: ActivePort,
    direction: Direction, level: number, count: number,
  ) {
    const lane = portToLaneInView(port.port, view);
    if (lane === null) return;
    const active = usesPortWaves(view) ? this.waves : this.dots;
    const etw = state.dataSource === 'etw';
    const packets = etw ? logLevel(direction === 'rx' ? port.rxPps : port.txPps, state.adaptivePortPps) : 0;
    const bytes = direction === 'rx' ? port.rxAvgPacketBytes : port.txAvgPacketBytes;
    const trail = etw ? 42 + 62 * clamp((bytes - 64) / (1500 - 64), 0, 1) : 18 + 74 * level;
    const radius = etw ? 1.16 + level * 0.52 + packets * 0.2 : 0.75 + level * 0.62;
    const intensity = etw ? 0.58 + level * 0.14 + packets * 0.06 : 0.32 + level * 0.18;

    for (let i = 0; i < count; i++) {
      const flight = this.pool.pop() ?? newFlight();
      flight.direction = direction;
      flight.port = port.port;
      position(flight, view, lane);
      flight.x = direction === 'rx' ? layout.left : layout.right;
      flight.speed = travelSpeed(level) * (0.88 + this.random() * 0.24);
      flight.trail = flight.length = trail + this.random() * (etw ? 10 : 12);
      flight.radius = radius;
      flight.age = 0;
      flight.fadeLeft = 0;
      flight.life = (layout.pipeWidth + 120) / flight.speed + 0.8;
      flight.intensity = intensity;
      flight.transitionFromY = null;
      flight.transitionSourceHoverAmount = 0;
      active.push(flight);
    }
  }

  private recycle(flight: Flight) {
    if (this.pool.length < MAX_PARTICLES) this.pool.push(flight);
  }

  private advance(active: Flight[], limit: number, delta: number, layout: Layout) {
    const overflow = active.length - limit;
    let write = 0;
    for (let i = 0; i < active.length; i++) {
      const flight = active[i];
      if (flight.fadeLeft > 0) {
        if (delta >= flight.fadeLeft) {
          this.recycle(flight);
          continue;
        }
        flight.intensity *= 1 - delta / flight.fadeLeft;
        flight.fadeLeft -= delta;
      }
      flight.age += delta;
      flight.x += (flight.direction === 'rx' ? 1 : -1) * flight.speed * delta;
      if (i < overflow || flight.age >= flight.life ||
          flight.x <= layout.left - 80 || flight.x >= layout.right + 80) {
        this.recycle(flight);
      } else {
        active[write++] = flight;
      }
    }
    active.length = write;
  }
}
