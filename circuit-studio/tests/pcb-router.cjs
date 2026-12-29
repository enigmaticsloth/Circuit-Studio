'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const { window } = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
for (const file of ['util', 'registry', 'components/boards', 'components/basic', 'components/modules',
  'components/actuators', 'simulator', 'schematic', 'kicad', 'pcb', 'pcb-router'])
  window.eval(read('js/' + file + '.js'));
const { CS } = window;
const { pcb } = CS;
before(async () => {
  if (window.document.readyState === 'loading')
    await new Promise(done => window.addEventListener('DOMContentLoaded', done, { once: true }));
  window.eval(read('js/app.js'));
});
after(() => window.close());

function scene(points, tracks = []) {
  const parts = points.map(([, , net, diameter = 1.2], i) => ({
    c: { id: 'p' + i }, ref: 'J' + i, w: diameter, h: diameter,
    pads: [{ key: 'p' + i + ':1', ref: 'J' + i, name: 'pin', pad: '1', x: 0, y: 0, net, diameter }]
  }));
  const placements = points.map(([x, y], i) => ({ id: 'p' + i, x, y, angle: 0 }));
  const board = { width: 20, height: 20, placements, tracks };
  return { board, parts };
}

function route({ board, parts }, width) {
  const model = pcb.inspect(board, parts);
  assert.equal(model.errors.length, 0, model.errors.join('\n'));
  const original = JSON.stringify([board, model]);
  const tracks = pcb.autoRoute(board, model, width);
  assert.equal(JSON.stringify([board, model]), original, 'Auto-route must leave the input board and unrouted connections unchanged');
  for (const t of tracks) {
    assert.equal(t.width, width);
    const endpoints = key => model.pads.find(p => p.key === key);
    const points = [endpoints(t.a), ...t.via.map(([x, y]) => ({ x, y })), endpoints(t.b)];
    for (let i = 1; i < points.length; i++) {
      const dx = Math.abs(points[i].x - points[i - 1].x), dy = Math.abs(points[i].y - points[i - 1].y);
      assert.ok(dx + dy > 0);
      assert.ok(dx < 1e-6 || dy < 1e-6 || Math.abs(dx - dy) < 1e-6);
    }
  }
  const updated = pcb.validate({ ...board, tracks: [...board.tracks, ...tracks] });
  const checked = pcb.inspect(updated, parts);
  assert.equal(checked.errors.length, 0, checked.errors.join('\n'));
  assert.equal(checked.missing.length, model.missing.length - tracks.length);
  return { tracks, missing: checked.missing.length, board: updated, parts };
}

test('Blink routes all three bottom tracks, passes clearance checks and avoids duplicates', () => {
  CS.deserialize(CS.demoProject());
  const parts = pcb.parts(), board = pcb.layout(parts);
  for (const width of [.2, .4, .6, 1]) {
    const result = route({ parts, board }, width);
    assert.equal(result.tracks.length, 3);
    assert.equal(result.missing, 0);
    assert.equal(route(result, width).tracks.length, 0);
  }
});

test('Auto-route avoids unused round pads while connecting all endpoints on a net', () => {
  const result = route(scene([[2, 7, 'S'], [17, 7, 'S'], [11, 14, 'S'], [8, 7, null, 2.4]]), .4);
  assert.equal(result.tracks.length, 2);
  assert.equal(result.missing, 0);
  const crossed = route(scene([[2, 7, 'S'], [17, 7, 'S'], [8, 7, null, 2.4]]), .4);
  assert.equal(crossed.missing, 0);
  assert.ok(crossed.tracks[0].via.length >= 2);
});

test('Crossing connections can route around the other track’s endpoint', () => {
  const result = route(scene([[2, 10, 'H'], [17, 10, 'H'], [10, 2, 'V'], [10, 17, 'V']]), .4);
  assert.equal(result.missing, 0);
  assert.ok(result.tracks.some(t => t.via.length > 0));
});

test('Existing tracks stay in place and blocked connections remain unrouted', () => {
  const fixed = [{ a: 'p2:1', b: 'p3:1', via: [], width: .6 }];
  const free = route(scene([[2, 9.73, 'H'], [17, 10.58, 'H'], [9, 2, 'V'], [11, 18, 'V']], fixed), .4);
  assert.equal(free.missing, 0);
  assert.equal(free.tracks.length, 1);
  const blocked = route(scene([[2, 10, 'H'], [17, 10, 'H'], [10, 1.1, 'V'], [10, 18.9, 'V']], fixed), .4);
  assert.equal(blocked.tracks.length, 0);
  assert.equal(blocked.missing, 1);
});
