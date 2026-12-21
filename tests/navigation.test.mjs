import test from 'node:test';
import assert from 'node:assert/strict';
import { Navigation } from '../src/navigation.ts';

const area = {width:1000, height:700, top:20, left:20, right:980, pipeHeight:640, pipeWidth:960, dpr:1};
function setup() {
  const events = [];
  const nav = new Navigation(area, {migrate: v => events.push(v.id), clearHints(){}});
  function click(now) {
    nav.move(900, 659);
    nav.select(now);
    nav.tick(now + 520, 0);
  }
  return {nav, events, click};
}
test('last port, guarded clicks, interrupted detail entry and deferred return', () => {
  const {nav, events, click} = setup();
  nav.back(0);
  click(0);
  click(600);
  assert.equal(nav.currentView.start, 65472);
  nav.move(900, 659);
  nav.select(1200);
  nav.select(1201);
  assert.equal(nav.target.start, 65535);
  nav.back(1380);
  nav.tick(1900, 0);
  assert.equal(nav.detailView, null);
  nav.back(2000);
  nav.back(2001);
  assert.equal(events.length, 4);
  nav.resize({...area, pipeHeight:400});
  assert.equal(events.at(-1), '1:63488-65535');
  nav.back(2600);
  nav.tick(3120, 0);
  assert.equal(nav.currentView.depth, 0);
  assert.equal(nav.transition, null);
});
test('outside clicks ignored and hover converges to the documented area', () => {
  const {nav} = setup();
  nav.move(0, 21);
  nav.select(10);
  assert.equal(nav.currentView.depth, 0);
  nav.move(30, 21);
  nav.tick(20, 2);
  assert.ok(Math.abs(nav.rows[0].height - 144) < 0.001);
  nav.leave();
  assert.equal(nav.hoverLane, null);
});
