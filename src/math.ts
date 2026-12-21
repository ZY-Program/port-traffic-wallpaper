import type { Direction, Rect } from './types.ts';

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

export function lerp(from: number, to: number, amount: number) {
  return from + (to - from) * amount;
}

export function lerpRect(from: Rect, to: Rect, amount: number): Rect {
  return {
    x: lerp(from.x, to.x, amount),
    y: lerp(from.y, to.y, amount),
    width: lerp(from.width, to.width, amount),
    height: lerp(from.height, to.height, amount),
  };
}

export function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

export function seededFraction(port: number, direction: Direction) {
  const seed = direction === 'rx' ? (port + 1) * 12.9898 : (port + 1) * 78.233;
  return Math.abs(Math.sin(seed) * 43758.5453) % 1;
}
