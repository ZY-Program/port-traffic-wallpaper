import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

async function executable() {
  if (process.env.NETSTAT_BROWSER) return process.env.NETSTAT_BROWSER;
  const cache = join(process.env.LOCALAPPDATA ?? tmpdir(), 'ms-playwright');
  const cached = await readdir(cache).catch(() => []);
  const locations = [
    ...cached.filter(name => /^chromium-\d+$/.test(name)).sort().reverse()
      .map(name => join(cache, name, 'chrome-win64', 'chrome.exe')),
    ...[process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]
      .filter(Boolean).flatMap(root => [
        join(root, 'Google/Chrome/Application/chrome.exe'),
        join(root, 'Microsoft/Edge/Application/msedge.exe'),
      ]),
  ];
  const found = locations.find(existsSync);
  if (!found) throw new Error('Set NETSTAT_BROWSER to a Chromium executable');
  return found;
}

// Read the ephemeral port only from the private directory created for this run.
async function openPage(child, profile) {
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error('Browser stopped during startup');
    const file = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    const port = parseInt(file, 10);
    if (port) {
      const url = 'http://127.0.0.1:' + port + '/json/list';
      const pages = await fetch(url, {signal: AbortSignal.timeout(2000)}).then(r => r.json());
      const blank = pages.find(target => target.type === 'page' && target.url === 'about:blank');
      if (blank) {
        const socket = new WebSocket(blank.webSocketDebuggerUrl);
        await new Promise((resolve, reject) => {
          const timeout = setTimeout(() => {
            socket.close();
            reject(new Error('Browser connection timeout'));
          }, 5000);
          socket.onopen = () => { clearTimeout(timeout); resolve(); };
          socket.onerror = () => {
            clearTimeout(timeout);
            reject(new Error('Browser control connection failed'));
          };
        });
        return socket;
      }
    }
    await wait(100);
  }
  throw new Error('Timed out waiting for a new headless browser');
}

function commands(socket, errors) {
  let serial = 0;
  const pending = new Map();
  socket.onmessage = ({data}) => {
    const {id, result, error, method, params} = JSON.parse(data);
    if (method === 'Runtime.exceptionThrown') {
      const detail = params.exceptionDetails;
      errors.push(detail.exception?.description ?? detail.text);
    }
    if (method === 'Log.entryAdded' && params.entry.level === 'error') {
      errors.push(params.entry.text);
    }
    pending.get(id)?.(error, result);
  };
  socket.onclose = () => {
    for (const finish of pending.values()) finish({message:'Browser connection closed'});
  };

  return (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++serial;
    const timer = setTimeout(() => finish({message:'Timed out'}), 12000);
    function finish(error, result) {
      clearTimeout(timer);
      pending.delete(id);
      if (error) reject(new Error(method + ' ' + error.message));
      else resolve(result);
    }
    pending.set(id, finish);
    socket.send(JSON.stringify({id, method, params}));
  });
}

export async function inBrowser(check) {
  const path = await executable();
  const profile = await mkdtemp(join(tmpdir(), 'netstat-accept-'));
  const child = spawn(path, [
    '--headless=new', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
    '--disable-sync', '--disable-background-networking', '--disable-component-update',
    '--remote-debugging-port=0', '--user-data-dir=' + profile, 'about:blank',
  ], {stdio:'ignore', windowsHide:true});
  let socket, send;
  const stopped = new Promise(resolve => child.once('close', resolve));
  const failed = new Promise((_, reject) => child.once('error', reject));
  try {
    socket = await Promise.race([openPage(child, profile), failed]);
    const errors = [];
    send = commands(socket, errors);
    await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Log.enable')]);
    await send('Emulation.setDeviceMetricsOverride', {width:1440,height:900,deviceScaleFactor:1,mobile:false});
    await check(send, errors);
  } finally {
    if (send && socket.readyState === WebSocket.OPEN) await send('Browser.close').catch(() => {});
    socket?.close();
    const fallback = setTimeout(() => child.kill(), 2500);
    await stopped;
    clearTimeout(fallback);
    await rm(profile, {recursive:true, force:true, maxRetries:6, retryDelay:200});
  }
}
