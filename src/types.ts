export type ActivePort = {
  port: number;
  tcpConnections: number;
  udpEndpoints: number;
  connectionCount: number;
  rxBps: number;
  txBps: number;
  rxPps: number;
  txPps: number;
  rxAvgPacketBytes: number;
  txAvgPacketBytes: number;
  connections: PortConnection[];
};

export type PortConnection = {
  protocol: string;
  pid: number;
  processName: string;
  localAddress: string;
  localPort: number;
  remoteAddress: string;
  remotePort: number;
  state: string;
  rxBps: number;
  txBps: number;
  rxPps: number;
  txPps: number;
  rxAvgPacketBytes: number;
  txAvgPacketBytes: number;
};

export type MetricsMessage = {
  timestampMs: number;
  adapterId: string;
  displayName: string;
  isPrimary: boolean;
  rxBps: number;
  txBps: number;
  rxTotalBytes: number;
  txTotalBytes: number;
  linkSpeedMbps: number;
  status: string;
  dataSource?: MetricsDataSource;
  activePorts?: ActivePort[];
  enhanced?: EnhancedModeState;
};

export type MetricsDataSource = 'standard' | 'etw';

export type EnhancedModeStatus = 'off' | 'starting' | 'live' | 'failed' | 'unavailable';

export type EnhancedModeState = {
  requested: boolean;
  status: EnhancedModeStatus;
  dataSource: MetricsDataSource;
  error?: string;
};

export type Direction = 'rx' | 'tx';

export type Particle = {
  direction: Direction;
  port: number;
  viewId: string;
  lane: number;
  portT: number;
  x: number;
  speed: number;
  trail: number;
  radius: number;
  age: number;
  life: number;
  intensity: number;
  transitionFromY: number | null;
  transitionSourceHoverAmount: number;
};

export type PortWave = {
  direction: Direction;
  port: number;
  viewId: string;
  lane: number;
  x: number;
  speed: number;
  length: number;
  age: number;
  life: number;
  intensity: number;
  transitionSourceHoverAmount: number;
};

export type RgbColor = {
  r: number;
  g: number;
  b: number;
};

export type ParticleSpriteSet = {
  trail: HTMLCanvasElement;
  core: HTMLCanvasElement;
};

export type LaneRange = {
  start: number;
  end: number;
};

export type LaneRect = LaneRange & {
  lane: number;
  y: number;
  height: number;
};

export type PortView = LaneRange & {
  id: string;
  depth: number;
  laneCount: number;
  portsPerLane: number;
};

export type Layout = {
  width: number;
  height: number;
  dpr: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  pipeWidth: number;
  pipeHeight: number;
};

export type Rect = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export type PortDetailViewState = {
  port: number;
  view: PortView;
  sourceView: PortView;
  sourceWeights: number[];
  sourceLane: number;
  sourceRect: Rect;
  returnRect: Rect;
  focusRect: Rect;
  sourceHoverLane: number | null;
  mode: 'entering' | 'open' | 'exiting';
  startedAt: number;
  durationMs: number;
};

export type ViewTransition = {
  kind: 'drill' | 'return';
  fromView: PortView;
  toView: PortView;
  fromWeights: number[];
  startedAt: number;
  durationMs: number;
  startRect: Rect;
  endRect: Rect;
  deferFlowMigration?: boolean;
  sourceHoverLane: number | null;
};
