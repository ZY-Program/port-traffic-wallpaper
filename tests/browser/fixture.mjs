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
  const link = window.testLink = {count:0};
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
          const data = JSON.stringify({...payload, timestampMs:Date.now()});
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
