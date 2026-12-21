// Sent only to a test page via Page.addScriptToEvaluateOnNewDocument.
export function fixture() {
  const rates = {
    rxBps:1048576, txBps:524288, rxPps:1024, txPps:512,
    rxAvgPacketBytes:1024, txAvgPacketBytes:1024,
  };
  const connection = {
    protocol:'tcp', pid:123, processName:'Demo Reader',
    localAddress:'192.0.2.1', localPort:65535, remoteAddress:'203.0.113.9',
    remotePort:443, state:'established', ...rates,
  };
  const row = {
    port:65535, tcpConnections:1, udpEndpoints:0, connectionCount:1,
    ...rates, connections:[connection],
  };
  const payload = {
    adapterId:'fixture', displayName:'Test Link', isPrimary:true, status:'online',
    dataSource:'etw', rxBps:2097152, txBps:1048576, rxTotalBytes:0, txTotalBytes:0,
    linkSpeedMbps:1000, activePorts:[row],
    enhanced:{requested:true, status:'live', dataSource:'etw'},
  };

  window.fetch = async () => { throw new Error('HTTP control is disabled during browser tests'); };
  // Keep the adapter busy while the selected port has only UDP bindings.
  // One 100 ms sample at 10 packets/s represents a single received packet.
  const bound = {port:65535, tcpConnections:0, udpEndpoints:32, connectionCount:32};
  const idle = {...payload, activePorts:[bound]};
  const scenes = {
    busy: payload,
    estimated: {...idle, dataSource:'standard',
      enhanced:{requested:false, status:'off', dataSource:'standard'}},
    idle,
    packet: {...idle, activePorts:[{...bound, rxBps:640, rxPps:10, rxAvgPacketBytes:64}]},
  };
  let scene = 'busy';
  const link = window.testLink = {
    count:0,
    samples:0,
    show(name) {
      if (!scenes[name]) throw new Error('Unknown traffic fixture ' + name);
      scene = name;
      link.samples = 0;
    },
  };
  window.WebSocket = class extends EventTarget {
    static CONNECTING = 0;
    static OPEN = 1;
    static CLOSING = 2;
    static CLOSED = 3;
    readyState = 0;
    constructor(url) {
      super();
      link.count++;
      link.url = String(url);
      link.disconnect = () => this.close();
      setTimeout(() => {
        if (this.readyState !== 0) return;
        this.readyState = 1;
        this.emit(new Event('open'));
        this.timer = setInterval(() => {
          if (this.awaitingPaint) return;
          const data = JSON.stringify({...scenes[scene], timestampMs:Date.now()});
          link.samples++;
          // Leave the one-shot frame in place until the page has had a
          // rendering opportunity, even if the CI browser is slow.
          if (scene === 'packet') {
            scene = 'idle';
            this.awaitingPaint = true;
            requestAnimationFrame(() => { this.awaitingPaint = false; });
          }
          this.emit(new MessageEvent('message', {data}));
        }, 100);
      }, 20);
    }
    emit(event) {
      this.dispatchEvent(event);
      this['on' + event.type]?.(event);
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      clearInterval(this.timer);
      this.emit(new CloseEvent('close'));
    }
  };
}

// At 1440x900 the expanded 64th lane occupies y=729.56..828.
// Sample two strips away from the outline and the center seam.
export function wavePixels() {
  const context = document.querySelector('canvas').getContext('2d');
  function strip(y) {
    const data = context.getImageData(80, y, 1280, 12).data;
    let cyan = 0, violet = 0, moment = 0;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i+1], b = data[i+2];
      if (Math.min(g,b) > r+50) cyan++;
      if (Math.min(r,b) > g+50) violet++;
      moment += (b + g) * ((i / 4) % 1280);
    }
    return {cyan, violet, moment};
  }
  return {upper:strip(745), lower:strip(795)};
}

// At 1440x900, the detail band is y=104..214. Count separated wave fronts
// on interior scan lines, independent of the simulator or its spawn counters.
export function detailWaves() {
  const context = document.querySelector('canvas').getContext('2d');
  function scan(y, rx) {
    const data = context.getImageData(51, y, 1338, 1).data;
    let fronts = 0, pixels = 0, lit = false;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i], g = data[i+1], b = data[i+2];
      const visible = rx ? Math.min(g,b) > r+35 : Math.min(r,b) > g+35;
      if (visible) pixels++;
      if (visible && !lit) fronts++;
      lit = visible;
    }
    return {fronts, coverage:pixels / (data.length / 4)};
  }
  return {rx:scan(131, true), tx:scan(186, false)};
}

// One 64-byte packet in each direction for 100 ms, followed by silence.
// Keep the clock and speed jitter local to this page.
export function sparkFixture() {
  let socket, now = 0;
  const frames = [];
  Math.random = () => 0.5;
  Object.defineProperty(performance, 'now', {value: () => now});
  window.requestAnimationFrame = fn => frames.push(fn);
  window.fetch = async () => { throw new Error('Unexpected HTTP request'); };
  window.WebSocket = class {
    constructor() { socket = this; }
    close() {}
  };

  window.sampleSparks = () => {
    const ctx = document.querySelector('canvas').getContext('2d');
    function advance(packet) {
      const bps = packet ? 640 : 0;
      socket.onmessage({data:JSON.stringify({
        dataSource:'etw', rxBps:bps, txBps:bps,
        activePorts:packet ? [{port:1024, rxBps:bps, txBps:bps, rxPps:10, txPps:10}] : [],
      })});
      for (let i=0; i<2; i++) {
        now += 50;
        frames.splice(0).forEach(fn => fn(now));
      }
    }

    // 2× backing pixels. Scan the first lane at opposite ends of the canvas.
    function profile(rx) {
      const width = 400, height = 50;
      const x = rx ? 0 : ctx.canvas.width - width;
      const pixels = ctx.getImageData(x, 80, width, height).data;
      const rows = Array(height).fill(0);
      let peak = 0, head = 0;
      for (let i=0; i<pixels.length; i+=4) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        const light = rx ? Math.min(g,b)-r : Math.min(r,b)-g;
        const y = Math.floor(i / 4 / width);
        rows[y] = Math.max(rows[y], light);
        if (light > peak) {
          peak = light;
          head = x + (i / 4) % width;
        }
      }
      return {peak, head, height:rows.filter(value => value >= peak / 2).length};
    }

    function sample() {
      advance(false);
      return {rx:profile(true), tx:profile(false)};
    }
    advance(true);
    return [sample(), sample()]; // 200 ms and 300 ms
  };
}
