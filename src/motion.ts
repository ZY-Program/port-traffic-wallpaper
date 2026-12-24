import { MAX_PARTICLES, MAX_PORT_WAVES } from './constants.ts';
import { clamp } from './math.ts';
import { Emissions, logLevel, travelSpeed, type MotionInput } from './motion/emissions.ts';
import { createTopView, portToLaneInView, usesPortWaves } from './ports.ts';
import type { ActivePort, Direction, LaneRect, Layout, Particle, PortView, PortWave } from './types.ts';

export type { MotionInput } from './motion/emissions.ts';

// Both shapes follow the same path. Hidden flights keep their launch parameters
// and can skip any number of frames without integrating x or age.
type Flight = Particle & PortWave & {
  bornAt: number;
  origin: number;
  fadeAt: number;
  brightness: number;
};
const sourceFadeMs = 420;
const hiddenSweepMs = 1000;

function newFlight(): Flight {
  return {
    bornAt: 0, origin: 0, fadeAt: Infinity, brightness: 0,
    direction: 'rx', port: 0, viewId: '', lane: 0, portT: 0,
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
  const inset = clamp(rect.height * 0.08, 0.35, 2);
  return rect.y + inset + flight.portT * Math.max(1, rect.height - 2 * inset);
}

// Drilling must not consume random draws from the parent. A local stream also
// keeps successive sibling returns reproducible with a fixed animation clock.
function childRandom(view: PortView, timeMs: number) {
  let seed = Math.imul(view.start + 1, 2654435761) ^ view.depth ^ Math.round(timeMs);
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
}

class Field {
  view: PortView;
  readonly random: () => number;
  readonly scheduler: Emissions;
  readonly particles: Flight[] = [];
  readonly portWaves: Flight[] = [];
  sweepAt = 0;

  constructor(view: PortView, random: () => number, scheduler = new Emissions()) {
    this.view = view;
    this.random = random;
    this.scheduler = scheduler;
  }

  get active() { return usesPortWaves(this.view) ? this.portWaves : this.particles; }
  get limit() { return usesPortWaves(this.view) ? MAX_PORT_WAVES : MAX_PARTICLES; }
}

export class Motion {
  private source?: MotionInput['dataSource'];
  private readonly pool: Flight[] = [];
  private readonly ancestors: Field[] = [];
  private current: Field;
  private timeMs = 0;
  private layout?: Layout;
  private visibleParent?: Field;

  constructor(random = Math.random) {
    this.current = new Field(createTopView(), random);
  }

  // The renderer borrows these arrays for one frame. Only Motion mutates them.
  get particles(): Particle[] { return this.current.particles; }
  get portWaves(): PortWave[] { return this.current.portWaves; }
  get parent(): Pick<Field, 'view' | 'particles' | 'portWaves'> | undefined {
    return this.visibleParent;
  }

  step(delta: number, layout: Layout, view: PortView, state: MotionInput, paused: boolean, showParent = false) {
    const parent = this.ancestors[this.ancestors.length - 1];
    this.visibleParent = showParent ? parent : undefined;
    // On the deferred wave return, navigation already targets the parent.
    // The child's waves still occupy the shrinking viewport until migrate().
    if (!paused && this.current.view.id !== view.id) this.current.view = view;
    const resized = this.layout?.left !== layout.left || this.layout.right !== layout.right;
    // Discard old off-screen flights before a wider window could expose them again.
    if (resized && this.layout) {
      for (const field of this.ancestors) this.update(field, false);
    }
    this.layout = layout;
    if (!(delta > 0 && Number.isFinite(delta))) {
      if (this.visibleParent) this.update(this.visibleParent, true);
      return;
    }

    if (state.connected && this.source !== state.dataSource) {
      for (const field of [...this.ancestors, this.current]) {
        for (const flight of field.active) flight.fadeAt = Math.min(flight.fadeAt, this.timeMs);
      }
      this.source = state.dataSource;
    }

    this.timeMs += delta * 1000;
    // Schedule the whole parent so its density, clock phases and frame budget
    // match an uninterrupted run. Its selected range belongs to the child.
    for (let i = 0; i < this.ancestors.length; i++) {
      const field = this.ancestors[i];
      const child = this.ancestors[i + 1] ?? this.current;
      this.schedule(field, state, layout, delta, child.view);
      const visible = field === this.visibleParent;
      if (visible || resized || this.timeMs >= field.sweepAt || field.active.length > field.limit) {
        this.update(field, visible);
      }
    }
    if (paused && !showParent) this.current.scheduler.reset();
    else this.schedule(this.current, state, layout, delta);
    this.update(this.current, true);
  }

  migrate(to: PortView, sourceRects: LaneRect[], preserveY: boolean, sourceHoverLane: number | null) {
    const from = this.current;
    const parent = this.ancestors[this.ancestors.length - 1];
    this.visibleParent = undefined;
    const returning = parent?.view.id === to.id;
    if (returning) {
      this.ancestors.pop();
      this.current = parent;
      this.update(parent, true);
    } else {
      this.ancestors.push(from);
      this.current = new Field(to, childRandom(to, this.timeMs), from.scheduler.fork(to));
    }

    // Transfer ownership, never clone a flight. The restored siblings already
    // have their own row coordinates and must not interpolate from child rows.
    const target = this.current.active;
    const source = from.active;
    let write = 0;
    const migrated: Flight[] = [];
    for (const flight of source) {
      const lane = portToLaneInView(flight.port, to);
      if (lane === null) {
        flight.transitionFromY = null;
        flight.transitionSourceHoverAmount = 0;
        source[write++] = flight;
        continue;
      }
      flight.transitionFromY = preserveY && !usesPortWaves(to)
        ? sourceY(flight, sourceRects[flight.lane], usesPortWaves(from.view)) : null;
      flight.transitionSourceHoverAmount = flight.lane === sourceHoverLane ? 1 : 0;
      position(flight, to, lane);
      migrated.push(flight);
    }
    source.length = write;
    if (returning) {
      // The parent was kept alive while the child was visible. Its sibling
      // flights are the reference stream and must never be evicted by a busy
      // selected lane returning from the child. Only the migrated set may be
      // sampled when the two views together exceed the parent's budget.
      const available = Math.max(0, this.current.limit - target.length);
      this.thinMerged(migrated, available);
      target.push(...migrated);
      target.sort((a, b) => a.bornAt - b.bornAt);
    } else {
      target.push(...migrated);
      this.trim(this.current);
    }
  }

  clearHints() {
    for (const flight of this.current.active) {
      flight.transitionFromY = null;
      flight.transitionSourceHoverAmount = 0;
    }
  }

  private schedule(field: Field, state: MotionInput, layout: Layout, delta: number, child?: PortView) {
    field.scheduler.step(delta, field.view, state, (port, direction, level, count) => {
      if (child && port.port >= child.start && port.port <= child.end) {
        // Consume the sibling stream's two jitter draws per scheduled launch.
        for (let i = 0; i < count * 2; i++) field.random();
        return;
      }
      this.emit(field, layout, state, port, direction, level, count, this.timeMs - delta * 1000);
    }, layout.pipeWidth);
  }

  private emit(
    field: Field, layout: Layout, state: MotionInput, port: ActivePort,
    direction: Direction, level: number, count: number, bornAt: number,
  ) {
    const view = field.view;
    const lane = portToLaneInView(port.port, view);
    if (lane === null) return;
    const active = field.active;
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
      flight.bornAt = bornAt;
      flight.origin = direction === 'rx' ? layout.left : layout.right;
      flight.speed = travelSpeed(level) * (0.88 + field.random() * 0.24);
      flight.trail = flight.length = trail + field.random() * (etw ? 10 : 12);
      flight.radius = radius;
      flight.fadeAt = Infinity;
      flight.life = (layout.pipeWidth + 120) / flight.speed + 0.8;
      flight.brightness = intensity;
      flight.transitionFromY = null;
      flight.transitionSourceHoverAmount = 0;
      active.push(flight);
    }
  }

  private recycle(flight: Flight) {
    if (this.pool.length < MAX_PARTICLES) this.pool.push(flight);
  }

  private thinMerged(active: Flight[], limit: number) {
    const size = active.length;
    if (size <= limit) return;
    if (limit <= 0) {
      for (const flight of active) this.recycle(flight);
      active.length = 0;
      return;
    }
    let credit = Math.floor(size / 2);
    let kept = 0;
    for (const flight of active) {
      credit += limit;
      if (credit < size) {
        this.recycle(flight);
        continue;
      }
      credit -= size;
      active[kept++] = flight;
    }
    active.length = kept;
  }

  private trim(field: Field) {
    const active = field.active;
    const overflow = active.length - field.limit;
    if (overflow > 0) {
      for (const flight of active.splice(0, overflow)) this.recycle(flight);
    }
  }

  private update(field: Field, visible: boolean) {
    const layout = this.layout;
    if (!layout) return;
    const active = field.active;
    field.sweepAt = this.timeMs + hiddenSweepMs;
    let write = 0;
    for (const flight of active) {
      const age = (this.timeMs - flight.bornAt) / 1000;
      const x = flight.origin + (flight.direction === 'rx' ? 1 : -1) * flight.speed * age;
      const fade = Math.max(0, this.timeMs - flight.fadeAt);
      if (fade >= sourceFadeMs || age >= flight.life || x <= layout.left - 80 || x >= layout.right + 80) {
        this.recycle(flight);
        continue;
      }
      if (visible) {
        flight.x = x;
        flight.age = age;
        flight.intensity = flight.brightness * (1 - fade / sourceFadeMs);
      }
      active[write++] = flight;
    }
    active.length = write;
    this.trim(field);
  }
}
