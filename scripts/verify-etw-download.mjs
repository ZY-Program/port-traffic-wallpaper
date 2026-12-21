import { spawn, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { get } from 'node:https';
import { createServer } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const defaultUrls = ['https://speed.cloudflare.com/__down?bytes=104857600', 'https://proof.ovh.net/files/100Mb.dat'];
const limit = 100 * 1024 * 1024;

export function options(args) {
  const parsed = new Map();
  for (let i = 0; i < args.length; i++) {
    const match = /^--(exe|wallpaper|url|output|duration-ms|helper-port|enhanced-port|edge)(?:=(.*))?$/.exec(args[i]);
    if (!match) throw new Error('Unsupported argument ' + args[i]);
    const value = match[2] ?? args[++i];
    if (!value || value.startsWith('--')) throw new Error('Expected a value for --' + match[1]);
    parsed.set(match[1], value);
  }
  const number = (name, min, max, fallback) => {
    if (!parsed.has(name)) return fallback;
    const value = Number(parsed.get(name));
    if (!Number.isInteger(value) || value < min || value > max) throw new Error('Invalid --' + name);
    return value;
  };
  const urls = parsed.has('url') ? [parsed.get('url')] : defaultUrls;
  for (const value of urls) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Expected an HTTPS download URL');
  }
  return {
    urls, duration: number('duration-ms', 100, 120000, 12000),
    helper: number('helper-port', 1024, 65535, 0), enhanced: number('enhanced-port', 1024, 65535, 0),
    edge: parsed.get('edge'),
    exe: resolve(parsed.get('exe') ?? join(root, 'helper/bin/Release/net8.0/Netstat.Helper.exe')),
    page: resolve(parsed.get('wallpaper') ?? join(root, 'dist/wallpaper'), 'index.html'),
    output: resolve(parsed.get('output') ?? join(root, 'artifacts/etw', Date.now() + '.json')),
  };
}

// The actual HTTPS socket gives an independent port oracle. Never record other
// processes, IPs, request query strings or full metric payloads in the report.
export function summarize(transfer, samples, baseline) {
  const { localPort, remotePort, bytes } = transfer;
  const expectedLane = localPort >>> 11;
  const lowServiceLane = remotePort >>> 11;
  const match = port => port.port === localPort && port.rxBps > 0 &&
    port.connections?.some(c => c.localPort === localPort && c.remotePort === remotePort && c.rxBps > 0);
  const maxima = (rows, lane) => Math.max(0, ...rows.map(row => row.canvasLanes?.[lane]?.rxPixels ?? 0));
  const helper = samples.some(({ latest }) => latest?.dataSource === 'etw' && latest.activePorts.some(match));
  const frames = samples.map(s => s.frame).filter(f => f?.metrics.dataSource === 'etw' && f.view.depth === 0);
  const mapped = frames.some(f => f.activePorts.some(p => match(p) && p.lane === expectedLane));
  const rendered = frames.some(f => f.particlesByLane[expectedLane]?.rx > 0 && f.canvasLanes[expectedLane]?.rxPixels > 0);
  const target = maxima(frames, expectedLane);
  const service = maxima(frames, lowServiceLane);
  const targetDelta = target - maxima(baseline, expectedLane);
  const serviceDelta = service - maxima(baseline, lowServiceLane);
  const errors = [];
  if (!(bytes > 0)) errors.push('No downloaded bytes.');
  if (!helper) errors.push('Helper did not attribute RX to the download socket.');
  if (!mapped) errors.push('Wallpaper did not map the download socket to its expected lane.');
  if (!rendered) errors.push('No matching particles and RX pixels in one frame.');
  if (lowServiceLane !== expectedLane && target <= service * 1.2 && targetDelta <= Math.max(8, serviceDelta * 1.5)) {
    errors.push('Download lane did not stand out against the remote service lane.');
  }
  return {
    ok: !errors.length, errors, bytes, localPort, remotePort, expectedLane, lowServiceLane,
    helper, mapped, rendered, canvas: { target, service, targetDelta, serviceDelta },
    sampleCount: samples.length, baselineCount: baseline.length,
  };
}

async function unusedPorts(config) {
  const reservations = [];
  try {
    for (const port of [config.helper, config.enhanced]) {
      const server = createServer(socket => socket.destroy());
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '127.0.0.1', resolve);
      });
      reservations.push(server);
    }
    return reservations.map(server => server.address().port);
  } finally {
    await Promise.all(reservations.map(server => new Promise(resolve => server.close(resolve))));
  }
}

function download(url, duration, signal) {
  return new Promise((resolve, reject) => {
    const cutoff = AbortSignal.timeout(duration);
    const cancel = AbortSignal.any([signal, cutoff]);
    let bytes = 0, localPort, remotePort;
    const result = () => ({ bytes, localPort, remotePort });
    const request = get(url, { agent: false, signal: cancel }, response => {
      if (response.statusCode !== 200) {
        request.destroy(new Error('Download returned HTTP ' + response.statusCode));
        return;
      }
      ({localPort, remotePort} = response.socket);
      response.on('data', chunk => {
        bytes += chunk.length;
        if (bytes >= limit) {
          resolve(result());
          request.destroy();
        }
      });
      response.on('end', () => bytes ? resolve(result()) : reject(new Error('Empty response')));
      response.on('error', reject);
    });
    request.on('error', error => {
      if (!signal.aborted && cutoff.aborted && bytes > 0) resolve(result());
      else reject(error);
    });
  });
}

async function collect(config, signal, send, read) {
  const interval = (await read('/')).latest?.sampleIntervalMs ?? 100;
  let connection;
  let failure;
  const frame = async () => {
    const reply = await send('Runtime.evaluate', {
      expression: 'window.__firewallWallpaperDebug?.snapshot?.()', returnByValue: true,
    });
    if (reply.exceptionDetails) throw new Error('Probe evaluation failed');
    return reply.result.value;
  };
  const baseline = [];
  for (let i = 0; i < 6; ++i) {
    signal.throwIfAborted();
    const shot = await frame();
    if (shot?.metrics.dataSource === 'etw') baseline.push(shot);
    await wait(Math.max(250, interval / 4));
  }
  if (!baseline.length) throw new Error('Packaged wallpaper did not receive ETW frames.');
  const samples = [];
  const done = new AbortController();
  try {
    const request = (async () => {
      for (const url of config.urls) {
        try {
          connection = await download(url, config.duration, AbortSignal.any([signal, done.signal]));
          return;
        } catch (error) {
          signal.throwIfAborted();
          done.signal.throwIfAborted();
          failure = error;
        }
      }
      throw failure;
    })();
    let finishedAt;
    const markDone = () => { finishedAt = Date.now(); };
    request.then(markDone, markDone);
    do {
      signal.throwIfAborted();
      const [payload, shot] = await Promise.all([read('/'), frame()]);
      samples.push({ latest: payload.latest, frame: shot });
      await wait(125);
    } while (!finishedAt || Date.now() - finishedAt < Math.max(1500, 2 * interval + 500));
    await request;
    return summarize(connection, samples, baseline);
  } finally {
    done.abort();
  }
}

async function until(signal, label, ready, timeout = 15000) {
  const deadline = Date.now() + timeout;
  do {
    signal.throwIfAborted();
    if (await ready()) return;
    await wait(200);
  } while (Date.now() < deadline);
  throw new Error('Timed out waiting for ' + label);
}

function confirmOwner(port, child) {
  // A process might bind the port after unusedPorts released it. In that case
  // never attempt a POST to it, even when the endpoint looks like our helper.
  const listing = execFileSync(join(process.env.SystemRoot, 'System32', 'netstat.exe'), ['-ano', '-p', 'TCP'], {
    windowsHide: true, encoding: 'utf8', timeout: 5000,
  });
  const owned = listing.split(/\r?\n/).some(line => {
    const [proto, address, peer,, pid] = line.trim().split(/\s+/);
    return proto === 'TCP' && address === '127.0.0.1:' + port &&
      peer === '0.0.0.0:0' && Number(pid) === child.pid;
  });
  if (!owned || child.exitCode !== null || child.signalCode !== null) {
    throw new Error('Refusing to control an unowned helper.');
  }
}

async function run(config, cancel) {
  if (process.platform !== 'win32') throw new Error('Requires Windows.');
  if (!existsSync(config.exe) || !existsSync(config.page)) {
    throw new Error('Build the wallpaper and Release helper first, or supply --exe and --wallpaper.');
  }
  const { inBrowser } = await import('../tests/browser/chromium.mjs');
  if (config.edge) process.env.NETSTAT_BROWSER = config.edge;
  const { signal } = cancel;
  const [port, enhanced] = await unusedPorts(config);
  const base = 'http://127.0.0.1:' + port;
  const url = pathToFileURL(config.page);
  url.searchParams.set('debug', '1');
  url.searchParams.set('ws', 'ws://127.0.0.1:' + port + '/metrics');
  const child = spawn(config.exe, ['--port', String(port), '--enhanced-port', String(enhanced)], {
    cwd: root, stdio: ['ignore', 'inherit', 'inherit'], windowsHide: true,
    env: { ...process.env, DOTNET_ROOT: existsSync(join(root, '.tools/dotnet/dotnet.exe'))
      ? join(root, '.tools/dotnet') : process.env.DOTNET_ROOT },
  });
  child.on('error', error => cancel.abort(error));
  const closed = new Promise(resolve => child.once('close', code => {
    cancel.abort(new Error('Diagnostic helper exited with code ' + code));
    resolve();
  }));
  async function read(path, method = 'GET') {
    if (method === 'POST') confirmOwner(port, child);
    const response = await fetch(base + path, {
      method, redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(path === '/enhanced/start' ? 45000 : 5000),
    });
    if (!response.ok) throw new Error(path + ' returned HTTP ' + response.status);
    return response.json();
  }
  let started = false;
  try {
    await until(signal, 'the diagnostic helper', () => read('/').catch(() => null));
    confirmOwner(port, child);
    await inBrowser(async send => {
      await send('Page.navigate', {url: url.href});
      await until(signal, 'the wallpaper probe', async () => {
        const result = await send('Runtime.evaluate', {expression: 'Boolean(window.__firewallWallpaperDebug?.snapshot)'});
        return result.result.value;
      });
      signal.throwIfAborted();
      started = true;
      console.log('Starting ETW on the isolated helper. Approve the Windows UAC prompt to continue.');
      const requested = await read('/enhanced/start', 'POST');
      if (requested.status === 'unavailable') throw new Error(requested.error ?? requested.status);
      await until(signal, 'ETW LIVE', async () => {
        const status = await read('/enhanced/status');
        if (['failed', 'unavailable'].includes(status.status)) throw new Error(status.error ?? status.status);
        return status.status === 'live';
      }, 30000);
      const result = await collect(config, signal, send, read);
      await mkdir(dirname(config.output), {recursive: true});
      await writeFile(config.output, JSON.stringify(result, null, 2) + '\n', {flag: 'wx'});
      console.log('Diagnostic summary saved to ' + config.output);
      if (!result.ok) throw new Error(result.errors.join('\n'));
    });
  } finally {
    try {
      if (started && child.exitCode === null) {
        await read('/enhanced/stop', 'POST');
        await until(new AbortController().signal, 'ETW OFF',
          async () => (await read('/enhanced/status')).status === 'off', 5000);
      }
    } finally {
      if (child.pid && child.exitCode === null) child.kill();
      await closed;
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--help')) {
    console.log('Windows opt-in ETW validation. Requires UAC approval. Downloads up to 100 MiB per attempt over HTTPS.');
    console.log('Build dist/wallpaper and the Release helper before running. A disposable browser and private helper are used.');
    console.log('Options: --exe PATH --wallpaper DIR --edge PATH --duration-ms N --url HTTPS_URL --output NEW_FILE');
    console.log('--helper-port N and --enhanced-port N must be unused. Both are allocated automatically by default.');
  } else {
    const cancel = new AbortController();
    const stop = () => cancel.abort(new Error('Validation interrupted.'));
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);
    try {
      console.log('Opt-in ETW test. Requires UAC approval and up to 100 MiB of HTTPS traffic per attempt.');
      await run(options(process.argv.slice(2)), cancel);
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
    }
  }
}
