import type { RgbColor } from './types.ts';

export const PORT_MIN = 0;
export const PORT_MAX = 65535;
export const TOP_LANE_COUNT = 32;
export const DRILL_LANE_COUNT = 32;
export const FINAL_LANE_COUNT = 64;
export const TOP_PORTS_PER_LANE = 2048;
export const ACTIVITY_THRESHOLD_BPS = 512;
export const MAX_PARTICLES = 1800;
export const MAX_PORT_WAVES = 512;
export const HOVER_SHARE = 0.225;
export const FINAL_HOVER_SHARE = 0.125;
export const VIEW_TRANSITION_MS = 520;
export const PARTICLE_SPEED_SCALE = 0.6;
export const MAX_SPAWNS_PER_DIRECTION_FRAME = 90;
export const MAX_SPAWNS_PER_PORT_FRAME = 5;

export const RX_COLOR: RgbColor = { r: 0, g: 205, b: 255 };
export const TX_COLOR: RgbColor = { r: 184, g: 58, b: 255 };
export const RX_CORE_COLOR: RgbColor = { r: 12, g: 238, b: 255 };
export const TX_CORE_COLOR: RgbColor = { r: 226, g: 72, b: 255 };
export const RX_CORE_STYLE = `rgb(${RX_CORE_COLOR.r}, ${RX_CORE_COLOR.g}, ${RX_CORE_COLOR.b})`;
export const TX_CORE_STYLE = `rgb(${TX_CORE_COLOR.r}, ${TX_CORE_COLOR.g}, ${TX_CORE_COLOR.b})`;
