import { uniformWeights } from '../src/layout.ts';

export function initialState(currentView) {
  return {
    currentView,
    layout: {
      width: 1100, height: 740, top: 40, bottom: 60, left: 50, right: 1050,
      dpr: 2, pipeWidth: 1000, pipeHeight: 640,
    },
    laneWeights: uniformWeights(currentView.laneCount), hoverLane: null,
    particles: [], portWaves: [], transition: null, detailView: null,
  };
}

export function recordingCanvas() {
  const doc = {
    created: 0,
    createElement() {
      this.created++;
      const ctx = recordingCanvas();
      return Object.assign(ctx.canvas, { getContext: () => ctx });
    },
  };
  return {
    canvas: { ownerDocument: doc },
    drawImage(...args) { this.images.push(args); },
    arc() {}, translate() {}, scale() {}, fill() {},
    fills: [], images: [], boldLines: [], stack: [], globalAlpha: 1,
    save() { this.stack.push(this.globalAlpha); },
    restore() { this.globalAlpha = this.stack.pop(); },
    setTransform(...args) { this.matrix = args; },
    createLinearGradient() { return { addColorStop() {} }; },
    createRadialGradient() { return { addColorStop() {} }; },
    moveTo(...args) { this.start = args; },
    stroke() { if (this.lineWidth === 3) this.boldLines.push(this.start); },
    fillRect(...args) { this.fills.push(args); },
    lineTo() {}, beginPath() {}, rect() {}, clip() {}, transform() {},
  };
}
