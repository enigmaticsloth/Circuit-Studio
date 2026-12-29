'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, mkdirSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { resolve, dirname, join } = require('node:path');
const { tmpdir } = require('node:os');
const { JSDOM } = require('jsdom');
const cli = process.env.KICAD_CLI || '/Applications/KiCad/KiCad.app/Contents/MacOS/kicad-cli';
const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const { window } = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
for (const file of ['util', 'registry', 'components/boards', 'components/basic', 'components/modules',
  'components/actuators', 'simulator', 'schematic', 'kicad', 'pcb', 'pcb-router', 'pcb-kicad', 'fabrication'])
  window.eval(read('js/' + file + '.js'));
const { CS } = window, { pcb } = CS;
before(async () => {
  if (window.document.readyState === 'loading')
    await new Promise(done => window.addEventListener('DOMContentLoaded', done, { once: true }));
  window.eval(read('js/app.js'));
});
after(() => window.close());

test('KiCad PCB exports retain unrouted nets and block unconfirmed headers and disconnected traces', () => {
  CS.deserialize(CS.demoProject());
  const board = pcb.layout(pcb.parts());
  const standAlone = pcb.kicad(board);
  assert.match(standAlone, /\(net \d+ "D13"\)/);
  assert.doesNotMatch(standAlone, /\(segment /);
  assert.match(standAlone, /Module:Arduino_UNO_R3/);
  assert.ok(standAlone.includes('(path "/' + CS.schematic.kicadPartId('u1') + '")'));
  assert.equal(new Set(standAlone.match(/\(uuid "[^"]+"\)/g)).size, (standAlone.match(/\(uuid /g) || []).length);
  board.tracks.push({ a: 'u1:D13', b: 'led1:K', width: .4, via: [] });
  assert.throws(() => pcb.kicad(board), /original pads/);
  assert.throws(() => pcb.kicadProject(board), /original pads/);
  CS.deserialize({ comps: [{ id: 'motor', type: 'l298n', x: 0, y: 0 }] });
  const motor = pcb.layout(pcb.parts());
  assert.throws(() => pcb.kicad(motor), /external headers/);
  motor.placements[0].header = true;
  const files = pcb.kicadProject(motor);
  assert.match(files['circuit.kicad_pcb'], /CircuitStudio:External_l298n_U1/);
  assert.match(files['circuit.kicad_sch'], /CircuitStudio:External_l298n_U1/);
  assert.ok(files['CircuitStudio.pretty/External_l298n_U1.kicad_mod']);
});

function verify(t, board) {
  const dir = mkdtempSync(join(tmpdir(), 'cstudio-pcb-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync(cli, ['pcb', ...args, 'circuit.kicad_pcb'], {
    cwd: dir, env: { ...process.env, XDG_CACHE_HOME: dir }, stdio: 'pipe'
  });
  const get = path => readFileSync(join(dir, path), 'utf8');
  const before = CS.serialize(), original = JSON.stringify(board);
  const files = pcb.kicadProject(board);
  assert.equal(CS.serialize(), before);
  assert.equal(JSON.stringify(board), original);
  for (const [name, content] of Object.entries(files)) {
    const file = join(dir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
  }
  run('drc', '--schematic-parity', '--format', 'json', '-o', 'drc.json');
  const drc = JSON.parse(get('drc.json'));
  assert.deepEqual(drc.violations, []);
  assert.deepEqual(drc.schematic_parity, []);
  assert.deepEqual(drc.unconnected_items, []);
  run('export', 'gerbers', '--use-drill-file-origin', '--precision', '6',
    '-l', 'F.Cu,B.Cu,Edge.Cuts,F.Mask,B.Mask', '-o', 'gerber');
  run('export', 'drill', '--drill-origin', 'plot', '-o', 'drill');
  const native = pcb.fabrication(board);
  for (const [layer, ext] of Object.entries({ F_Cu: 'gtl', B_Cu: 'gbl', F_Mask: 'gts', B_Mask: 'gbs', Edge_Cuts: 'gm1' })) {
    const file = 'circuit-' + layer;
    const expected = artwork(native.get(file + '.gbr'));
    assert.ok(expected.length > 0);
    assert.deepEqual(artwork(get('gerber/' + file + '.' + ext)), expected, layer);
  }
  assert.deepEqual(holes(get('drill/circuit.drl')), holes(native.get('circuit-PTH.drl')));
}

// Compare physical geometry with KiCad's independently generated plots, ignoring
// differences in aperture numbers, drawing order and whether a segment is reversed.
function artwork(text) {
  const diameters = new Map(), items = [];
  let diameter, from;
  for (const line of text.split(/\r?\n/)) {
    const aperture = line.match(/^%ADD(\d+)C,([\d.]+)/);
    if (aperture) diameters.set(aperture[1], Number(aperture[2]));
    const tool = line.match(/^D(\d+)\*/);
    if (tool) diameter = diameters.get(tool[1]);
    const plot = line.match(/^X(-?\d+)Y(-?\d+)D0([123])\*/);
    if (!plot) continue;
    const point = plot[1] + ',' + plot[2];
    if (plot[3] === '3') items.push(diameter + ' ' + point);
    if (plot[3] === '1') items.push(diameter + ' ' + [from, point].sort().join(' '));
    from = point;
  }
  return items.sort();
}
function holes(text) {
  const diameters = new Map(), items = [];
  let diameter;
  for (const line of text.split(/\r?\n/)) {
    const tool = line.match(/^T(\d+)(?:C([\d.]+))?/);
    if (tool && tool[2]) diameters.set(tool[1], Number(tool[2]));
    else if (tool) diameter = diameters.get(tool[1]);
    const pos = line.match(/^X([\d.-]+)Y([\d.-]+)/);
    if (pos) items.push(diameter + ' ' + Number(pos[1]).toFixed(3) + ',' + Number(pos[2]).toFixed(3));
  }
  return items.sort();
}

test('KiCad CLI validates Blink routing, schematic parity, five Gerber layers, and drills', { skip: !existsSync(cli) }, t => {
  CS.deserialize(CS.demoProject());
  const board = pcb.layout(pcb.parts());
  board.tracks = pcb.autoRoute(board, pcb.inspect(board));
  assert.equal(board.tracks.length, 3);
  CS.state.pcb = board;
  verify(t, board);
});

test('KiCad CLI verifies drill locations for 16 types, external headers, and double-row sockets in four orientations', { skip: !existsSync(cli) }, t => {
  const comps = Object.keys(CS.Components).filter(type => CS.Components[type].category !== 'proto')
    .map((type, i) => ({ id: type, type, x: i * 500, y: 0, props: type === 'header' ? { gender: 'female', rows: 2 } : {} }));
  CS.deserialize({ comps });
  const parts = pcb.parts(), board = pcb.layout(parts);
  assert.equal(board.placements.length, 16);
  board.width = 400; board.height = 440;
  board.placements.forEach((p, i) => {
    p.x = (i % 4) * 90 + 45;
    p.y = Math.floor(i / 4) * 90 + 45;
    p.angle = i % 4 * 90;
    if (parts[i].header) p.header = true;
    if (p.id === 'mega') Object.assign(p, { x: 170, y: 390, angle: 0 });
  });
  verify(t, board);
});
