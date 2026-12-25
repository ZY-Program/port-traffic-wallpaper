import assert from 'node:assert/strict';
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {inBrowser} from './chromium.mjs';
import {fixture, wavePixels, detailWaves, sparkFixture, sampleReturns} from './fixture.mjs';

const output = resolve(process.argv[2] ?? 'dist/wallpaper');
const manifest = JSON.parse(await readFile(join(output,'project.json'), 'utf8'));
assert.equal(manifest.type, 'web');
assert.equal(manifest.file, 'index.html');
const url = pathToFileURL(join(output, manifest.file));
const metrics = 'ws://127.0.0.1:27777/metrics';
url.searchParams.set('ws', metrics);

await inBrowser(async (send, errors) => {
  const evaluate = async expression => {
    const response = await send('Runtime.evaluate', {expression, returnByValue:true});
    assert.equal(response.exceptionDetails, undefined, response.exceptionDetails?.exception?.description);
    return response.result.value;
  };
  const until = async (expression, label) => {
    const deadline = Date.now()+7000;
    do {
      assert.deepEqual(errors, []);
      if (await evaluate(expression)) return;
      await wait(65);
    } while (Date.now() < deadline);
    throw new Error('Missing ' + label + '\n' + await evaluate('document.body?.innerText'));
  };
  const expectText = (selector, expected) =>
    until('document.querySelector(' + JSON.stringify(selector) + ')?.textContent.trim() === '
      + JSON.stringify(expected), selector + ' ' + expected);

  const screenshot = async name => {
    const {data} = await send('Page.captureScreenshot', {format:'png'});
    await mkdir('artifacts/browser', {recursive:true});
    await writeFile('artifacts/browser/' + name + '.png', Buffer.from(data,'base64'));
  };

  // Keep the pointer within the last row even while the lanes are expanding.
  const point = {x:720, y:824};
  async function click(button = 'left') {
    for (const type of ['mousePressed', 'mouseReleased']) {
      await send('Input.dispatchMouseEvent', {type,button,...point,clickCount:1});
    }
  }
  async function back() {
    for (const type of ['keyDown','keyUp']) {
      await send('Input.dispatchKeyEvent', {type,key:'Escape',code:'Escape',windowsVirtualKeyCode:27});
    }
    await wait(650);
  }

  const viewport = {width:1440, height:900, mobile:false};
  await send('Emulation.setDeviceMetricsOverride', {...viewport, deviceScaleFactor:2});
  // Expose the read-only lane sampler for the deterministic return fixture.
  // The production page does not enable this probe unless the debug query is present.
  url.searchParams.set('debug', '1');
  const {identifier} = await send('Page.addScriptToEvaluateOnNewDocument', {source:'(' + sparkFixture + ')()'});
  await send('Page.navigate', {url:url.href});
  await until("document.readyState === 'complete' && typeof window.sampleSparks === 'function'", 'spark fixture');
  const sparks = await evaluate('sampleSparks()');
  for (const {rx, tx} of sparks) {
    for (const spot of [rx, tx]) {
      assert.ok(spot.peak >= 45 && spot.height <= 3, 'Expected a visible, thin spark ' + JSON.stringify(spot));
    }
  }
  assert.ok(sparks[1].rx.head > sparks[0].rx.head && sparks[1].tx.head < sparks[0].tx.head, 'Unexpected spark motion');
  await send('Emulation.setDeviceMetricsOverride', {...viewport, deviceScaleFactor:1});
  // Changing only the pixel ratio doesn't guarantee a window resize event.
  await evaluate("window.dispatchEvent(new Event('resize'))");
  assert.equal(await evaluate("document.querySelector('canvas').width"), 1440);
  assert.equal(await evaluate("document.querySelectorAll('#debug-menu-toggle').length"), 0, 'the ETW switch refresh must not add a debug menu button');
  assert.equal(await evaluate("document.querySelectorAll('#bottom-right-controls > *').length"), 1, 'the bottom-right group contains only the ETW control');
  assert.equal(await evaluate("Math.round(document.querySelector('#enhanced-toggle').getBoundingClientRect().height)"), 21);
  assert.equal(await evaluate("Math.round(document.querySelector('#enhanced-control').getBoundingClientRect().right)"), 1408);
  const {detail:port, returns} = await evaluate('(' + sampleReturns + ')()');
  assert.equal(port, '65535');
  assert.deepEqual(returns.map(frame => frame.range), ['RANGE 65472-65535', 'RANGE 63488-65535', 'RANGE 0-65535']);
  const [detailReturn, middleReturn, topReturn] = returns;
  assert.ok(detailReturn.phases.every(p => p.lit >= 5 && p.idle === 0),
    'Detail return should keep the leaf sibling visible: ' + JSON.stringify(detailReturn.phases));
  for (const result of [middleReturn, topReturn]) {
    for (const phase of result.phases.slice(0, 2)) {
      assert.equal(phase.expected.mode, 'zoom');
      assert.equal(phase.expected.insidePipeArea, false,
        'Expected the parent sibling to be camera-projected outside the pipe area: ' + JSON.stringify(phase));
      assert.equal(phase.lit, 0,
        'The sibling must not remain duplicated at its old screen row while zooming: ' + JSON.stringify(phase));
      assert.equal(phase.idle, 0);
    }
    const stable = result.phases[2];
    assert.equal(stable.expected.mode, 'stable');
    assert.equal(stable.expected.insidePipeArea, true,
      'The 550ms sample should use the visible stable parent row: ' + JSON.stringify(stable.expected));
    assert.ok(stable.lit >= 5 && stable.idle === 0,
      'The sibling should reappear once the parent camera settles: ' + JSON.stringify(stable));
  }

  // The selected lane is already populated before the final return. Its first
  // frame must retain most of the lane energy while the viewport expands.
  // A whole-layer alpha fade makes this ratio collapse to roughly 0.35.
  const finalReturn = returns[2];
  const beforeEnergy = finalReturn.before?.canvasLanes?.[31]?.rxEnergy ?? 0;
  const firstReturnEnergy = finalReturn.phases[0].snapshot?.canvasLanes?.[31]?.rxEnergy ?? 0;
  assert.ok(beforeEnergy > 0 && firstReturnEnergy / beforeEnergy > 0.6,
    'Selected traffic dimmed at return start: ' + JSON.stringify({beforeEnergy, firstReturnEnergy}));

  await send('Page.removeScriptToEvaluateOnNewDocument', {identifier});
  url.searchParams.delete('debug');
  await send('Page.addScriptToEvaluateOnNewDocument', {source:'(' + fixture + ')()'});
  await send('Page.navigate', {url:url.href});
  await expectText('#status-label','LIVE');
  await expectText('#adapter','Test Link');
  assert.equal(await evaluate('testLink.url'), metrics);
  await expectText('#view-range','RANGE 0-65535');
  await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...point});

  for (const expected of ['63488-65535','65472-65535']) {
    await expectText('#hover-range', 'HOVER ' + expected);
    await click();
    await expectText('#view-range', 'RANGE ' + expected);
    await wait(650);
    await send('Input.dispatchMouseEvent', {type:'mouseMoved', ...point});
  }
  await expectText('#hover-range','HOVER 65535');
  await expectText('#rx-rate','RX 1.00 MB/s');
  await expectText('#tx-rate','TX 512 KB/s');
  await wait(1000);
  const sample = () => evaluate('(' + wavePixels + ')()');
  const a = await sample();
  await wait(160);
  const b = await sample();
  for (const {upper, lower} of [a,b]) {
    assert.ok(upper.cyan > 40 && upper.cyan > upper.violet, JSON.stringify(upper));
    assert.ok(lower.violet > 40 && lower.violet > lower.cyan, JSON.stringify(lower));
  }
  assert.notEqual(a.upper.moment,b.upper.moment,'RX waves frozen');
  assert.notEqual(a.lower.moment,b.lower.moment,'TX waves frozen');
  await screenshot('waves');

  await click();
  await expectText('#detail-port','65535');
  await until("document.querySelector('#port-detail')?.innerText.includes('203.0.113.9:443')", 'remote endpoint');
  await until("document.querySelector('#port-detail')?.innerText.includes('Demo Reader')", 'owning process');
  await wait(650);
  await screenshot('detail');

  // Replay a heavily bound port, then a single measured packet on that port.
  const detail = '(' + detailWaves + ')()';
  const detailText = "document.querySelector('#port-detail')?.innerText";
  const summary = () => evaluate("Array.from(document.querySelectorAll('#detail-summary strong'), v => v.textContent)");
  await evaluate("testLink.show('estimated')");
  await expectText('#enhanced-label','OFF');
  await until('testLink.samples >= 20', 'sustained standard traffic');
  await until('Object.values(' + detail + ').every(w => w.fronts > 0)', 'estimated traffic in both directions');
  const estimate = await evaluate(detail);
  for (const {fronts, coverage} of [estimate.rx, estimate.tx]) {
    assert.ok(fronts > 0 && fronts <= 14 && coverage < 0.1, 'Expected sparse estimated waves, got ' + JSON.stringify(estimate));
  }
  await until(detailText + ".includes('ESTIMATED')", 'estimated source in detail');
  assert.deepEqual(await summary(), ['—', '—', '—', '—', '0', '32', '—']);
  await screenshot('estimated');

  await evaluate("testLink.show('idle')");
  await expectText('#enhanced-label','ETW LIVE');
  await until(detailText + ".includes('IDLE')", 'bound port without measured traffic');
  await until('testLink.samples >= 10 && Object.values(' + detail + ').every(w => w.fronts === 0)',
    'estimated waves to clear while the adapter remains busy');
  assert.deepEqual(await summary(), ['0 B/s', '0 B/s', '0', '0', '0', '32', '0']);
  await screenshot('idle');

  await evaluate("testLink.show('packet')");
  await until('testLink.samples >= 3 && ' + detail + '.rx.fronts > 0', 'visible trail from a single received packet');
  const pulse = await evaluate(detail);
  assert.ok(pulse.rx.fronts > 0 && pulse.tx.fronts === 0, 'Expected only a receive wave, got ' + JSON.stringify(pulse));
  await screenshot('single-rx');
  await evaluate("testLink.show('busy')");

  await back();
  await until("document.querySelector('#port-detail')?.hidden", 'closed detail');
  await expectText('#view-range','RANGE 65472-65535');
  await click('right');
  await expectText('#view-range','RANGE 63488-65535');
  await wait(650);
  await back();
  await expectText('#view-range','RANGE 0-65535');

  await evaluate('testLink.disconnect()');
  await expectText('#status-label','OFFLINE');
  await expectText('#status-label','LIVE');
  assert.equal(await evaluate('testLink.count'),2);

  for (const type of ['pagehide', 'pageshow']) {
    for (let i=0; i<2; i++) {
      await evaluate("window.dispatchEvent(new PageTransitionEvent('" + type + "',{persisted:true}))");
    }
    const expected = type === 'pagehide' ? 0 : 1;
    for (const id of ['enhanced-control','port-detail']) {
      assert.equal(await evaluate("document.querySelectorAll('#" + id + "').length"), expected);
    }
  }
  await expectText('#status-label','LIVE');
  await expectText('#enhanced-label','ETW LIVE');
  assert.equal(await evaluate('testLink.count'),3);
  assert.equal(await evaluate('typeof window.__firewallWallpaperDebug'), 'undefined');
  assert.deepEqual(errors, []);
});
console.log('PASS | file: wallpaper, thin duplex sparks, 65535 drill-down, sibling traffic on all returns, hover rates and waves, process detail, estimates, idle and one-packet RX, back, reconnect, resume');
