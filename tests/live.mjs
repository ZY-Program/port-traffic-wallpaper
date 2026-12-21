import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {resolve} from 'node:path';
import {mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {inBrowser} from './browser/chromium.mjs';

const directory = resolve(process.argv[2] ?? 'dist/helper');
const wallpaper = resolve(process.argv[3] ?? 'dist/wallpaper');
const reservation = createServer();
reservation.listen(0, '127.0.0.1');
await once(reservation, 'listening');
const {port} = reservation.address();
await new Promise(done => reservation.close(done));

const base = 'http://127.0.0.1:' + port;
const ws = 'ws://127.0.0.1:' + port + '/metrics';
function launch(cwd = directory, args = ['--port', String(port)]) {
  const child = spawn(resolve(directory,'Netstat.Helper.exe'),args,{
    cwd, windowsHide:true, stdio:['ignore','pipe','inherit'],
  });
  let text = '';
  child.stdout.on('data',chunk=>text+=chunk);
  return {child,ready:async()=>{
    for (let i=0;i<150;i++) {
      if (child.exitCode !== null) throw Error('Helper exited ' + child.exitCode);
      if (text.includes('Listening on ' + ws)) return;
      await wait(100);
    }
    throw Error('Helper startup timeout');
  }};
}
async function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  const closed = once(child,'close');
  child.kill();
  await closed;
}

// Bind only the disposable test port. The old config takes priority over the executable's defaults.
const legacy = await mkdtemp(resolve(tmpdir(), 'Netstat migration '));
try {
  const file = resolve(legacy, 'helper-config.json');
  const bytes = JSON.stringify({adapterId:null, sampleIntervalMs:250, port});
  await writeFile(file, bytes, {flag:'wx'});
  const previous = launch(legacy, []);
  try {
    await previous.ready();
    const info = await fetch(base, {signal:AbortSignal.timeout(4000)}).then(r => r.json());
    assert.equal(info.enhanced.port, port);
    const socket = new WebSocket(ws);
    try {
      const [message] = await once(socket, 'message', {signal:AbortSignal.timeout(10000)});
      assert.equal(JSON.parse(message.data).sampleIntervalMs,250);
    } finally {
      socket.close();
    }
  } finally {
    await stop(previous.child);
  }
  assert.equal(await readFile(file, 'utf8'),bytes);
  console.log('PASS | legacy working directory, unchanged config and custom sampling interval');
} finally {
  await rm(legacy,{recursive:true,force:true,maxRetries:5});
}

let helper = launch();
try {
  await helper.ready();
  const request = (path, options) => fetch(base + path,{signal:AbortSignal.timeout(4000),...options});
  const adapters = await (await request('/adapters')).json();
  assert.ok(Array.isArray(adapters));
  assert.ok(adapters.every(row=>typeof row.adapterId==='string' && typeof row.isPreferred==='boolean'));
  assert.equal((await request('/enhanced/start')).status,405);
  assert.equal((await request('/enhanced/stop',{method:'POST',headers:{origin:'https://unrelated.invalid'}})).status,403);
  assert.equal((await request('/shutdown',{method:'POST'})).status,404);
  for(let i=0;i<2;i++) assert.equal((await (await request('/enhanced/stop',{method:'POST'})).json()).status,'off');

  const readers = [new WebSocket(ws),new WebSocket(ws)];
  const read = socket=>new Promise((resolve,reject)=>{
    const timeout = setTimeout(()=>reject(new Error('No metrics received')),12000);
    socket.onmessage = e=>{clearTimeout(timeout);resolve(JSON.parse(e.data));};
    socket.onerror = ()=>{clearTimeout(timeout);reject(Error('Socket failed'));};
  });
  let status;
  try {
    const frames = await Promise.all(readers.map(read));
    for(const frame of frames) {
      assert.equal(frame.dataSource,'standard');
      assert.equal(frame.enhanced.status,'off');
      assert.ok(frame.rxBps>=0 && frame.txBps>=0 && Array.isArray(frame.activePorts));
      assert.ok(frame.activePorts.every(p=>p.port>=0 && p.port<=65535 &&
        p.tcpConnections+p.udpEndpoints===p.connectionCount));
    }
    status = frames[0].status;
    assert.match(status, /^(online|offline(:[A-Za-z][A-Za-z0-9_]*Exception)?)$/);
    const next = await read(readers[0]);
    assert.ok(next.timestampMs >= frames[0].timestampMs);
    assert.ok((await (await request('/')).json()).latest.timestampMs >= next.timestampMs);
  } finally {
    readers.forEach(s=>s.close());
  }
  console.log('PASS | published helper, adapters, two real sockets, local commands, status ' + status);
  await inBrowser(async send=>{
    const url = pathToFileURL(resolve(wallpaper,'index.html'));
    url.searchParams.set('ws', ws);
    await send('Page.navigate',{url:url.href});
    async function until(expression) {
      for(let i=0;i<120;i++) {
        const result = await send('Runtime.evaluate',{expression, returnByValue:true});
        if (result.result.value===true) return;
        await wait(100);
      }
      throw Error('Browser timeout ' + expression);
    }
    const connected = "document.querySelector('#enhanced-label')?.textContent==='OFF'";
    await until(connected);
    await until("document.querySelector('#status-label')?.textContent==='" +
      (status==='online'?'LIVE':'OFFLINE')+"'");
    await until("typeof window.__firewallWallpaperDebug==='undefined'");
    url.searchParams.set('debug','1');
    await send('Page.navigate',{url:url.href});
    await until('window.__firewallWallpaperDebug?.snapshot().canvasLanes.length===32');
    await until(connected);
    await stop(helper.child);
    await until("document.querySelector('#enhanced-label')?.textContent==='UNAVAILABLE'");
    helper = launch();
    await helper.ready();
    await until(connected);
  });
  console.log('PASS | local file + real helper, interrupt, restart and reconnect');
} finally {
  await stop(helper.child);
}
