'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { existsSync, readFileSync, writeFileSync, mkdtempSync, rmSync } = require('node:fs');
const { resolve, join } = require('node:path');
const { tmpdir } = require('node:os');
const { JSDOM } = require('jsdom');

const app = '/Applications/KiCad/KiCad.app/Contents';
const cli = process.env.KICAD_CLI || join(app, 'MacOS/kicad-cli');
const footprints = process.env.KICAD9_FOOTPRINT_DIR || join(app, 'SharedSupport/footprints');
const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const { window } = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
for (const file of ['util', 'registry', 'components/boards', 'components/basic', 'components/modules',
  'components/actuators', 'simulator', 'schematic', 'kicad']) window.eval(read('js/' + file + '.js'));
const { CS } = window;
const sch = CS.schematic;
before(async () => {
  // Register the demo without booting the entire editor or writing a draft.
  if (window.document.readyState === 'loading')
    await new Promise(done => window.addEventListener('DOMContentLoaded', done, { once: true }));
  window.eval(read('js/app.js'));
});
after(() => window.close());

const comp = (type, index, props = {}) => ({ id: 'c' + index, type, x: index * 1000, y: 100, props });
const wire = (index, a, pa, b, pb) => ({
  id: 'w' + index, a: { c: 'c' + a, p: pa }, b: { c: 'c' + b, p: pb }
});

function catalog() {
  const comps = Object.keys(CS.Components).map((type, i) =>
    comp(type, i, type === 'header' ? { n: 40, rows: 2 } : {}));
  comps.push(comp('transistor', 100, {
    preset: 'custom', pkg: 'TO-126', model: '客製 "Q" \\11', pinout: 'ECB', kind: 'PNP'
  }), comp('header', 101, { gender: 'female', n: 2, rows: 2 }),
  comp('capacitor', 102, { kind: 'cer' }), comp('resistor', 103, { span: 4, value: 1123.45 }));
  CS.deserialize({ comps });
  const parts = CS.state.comps.filter(c => CS.defOf(c).category !== 'proto');
  const pins = c => CS.pinsOf(c).filter(p => c.type !== 'abp' || ['2', '3', '4'].includes(p.id));
  const wires = parts.map((a, i) => {
    const b = parts[(i + 1) % parts.length];
    return { id: 'w' + i, a: { c: a.id, p: pins(a)[0].id }, b: { c: b.id, p: pins(b)[1].id } };
  });
  return { comps, wires };
}

function connectedNets(text) {
  const nets = {};
  for (const chunk of text.split('(net (code ').slice(1)) {
    const name = chunk.match(/\(name "([^"]+)"\)/)[1];
    const pins = Array.from(chunk.matchAll(/\(node \(ref "([^"]+)"\) \(pin "([^"]+)"\)/g),
      ([, ref, pad]) => ref + '.' + pad);
    if (pins.length > 1) {
      assert.ok(!(name in nets), 'Duplicate net name ' + name);
      nets[name] = pins.sort();
    }
  }
  return nets;
}

test('Blink netlist follows breadboard connections, keeps resistor pins separate, and uses actual Uno and LED pads', () => {
  CS.deserialize(CS.demoProject());
  const before = CS.serialize();
  const netlist = sch.exportKicadNetlist();
  const nets = connectedNets(netlist);
  assert.deepEqual(nets.D13, ['A1.28', 'D1.2']);
  assert.deepEqual(nets.GND, ['A1.6', 'R1.2']);
  assert.deepEqual(Object.values(nets).find(pins => pins.includes('R1.1')), ['D1.1', 'R1.1']);
  assert.equal(sch.exportWarnings.length, 0);
  assert.match(netlist, /P15\.24mm_Horizontal/);
  const files = sch.exportKicadProject();
  const sheet = files['circuit.kicad_sch'];
  assert.equal(sch.exportKicadSchematic(), sheet);
  assert.equal((sheet.match(/\(lib_id /g) || []).length, 3);
  assert.equal((sheet.match(/\(global_label /g) || []).length, 6);
  const ids = Array.from(sheet.matchAll(/\(uuid "([^"]+)"\)/g), m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(JSON.parse(files['circuit.kicad_pro']).sheets[0][0], ids[0]);
  assert.match(files['sym-lib-table'], /\$\{KIPRJMOD\}\/CircuitStudio\.kicad_sym/);
  const custom = sch.exportKicadProject(new Map([['u1', 'CircuitStudio:UNO_R3']]))['circuit.kicad_sch'];
  assert.equal(custom, sheet.replace('Module:Arduino_UNO_R3', 'CircuitStudio:UNO_R3'));
  assert.ok(custom.includes(sch.kicadPartId('u1')));
  assert.equal(CS.serialize(), before);
});

test('Nano and Uno have distinct pin numbers and keep like-named signals and grounds separate', () => {
  CS.deserialize({ comps: [comp('uno', 0), comp('nano', 1), comp('led', 2), comp('led', 3)], wires: [
    wire(1, 0, 'D13', 2, 'A'), wire(2, 0, 'GND1', 2, 'K'),
    wire(3, 1, 'D13', 3, 'A'), wire(4, 1, 'GND1', 3, 'K')
  ] });
  assert.deepEqual(connectedNets(sch.exportKicadNetlist()), {
    D13: ['A1.28', 'D1.2'], GND: ['A1.6', 'D1.1'], D13_2: ['A2.16', 'D2.2'], GND_2: ['A2.29', 'D2.1']
  });
});

test('KiCad preserves ICSP, Mega, L298N, SSC, and wide-pitch connections without guessing footprints', () => {
  CS.deserialize({ comps: [comp('uno', 0), comp('mega', 1), comp('l298n', 2), comp('abp', 3),
    comp('resistor', 4, { span: 10 })], wires: [
    wire(1, 0, 'ICSP_MISO', 1, 'D51'), wire(2, 2, 'ENA', 3, '3'), wire(3, 4, '1', 2, 'GND')
  ] });
  const { parts, nets, warnings } = sch.kicadModel();
  assert.equal(warnings.length, 5);
  assert.ok(parts.every(p => !p.footprint));
  assert.equal(nets.length, 3);
  assert.match(sch.exportKicadSchematic(), /ICSP_MISO/);
  assert.doesNotMatch(sch.exportKicadNetlist(), /Module:Arduino_UNO_R3/);
  CS.deserialize({ comps: [comp('breadboard', 0)] });
  assert.throws(() => sch.exportKicadSchematic(), /electronic component/);
  assert.throws(() => sch.exportKicadNetlist(), /electronic component/);
});

test('KiCad preserves parts, pin order, female headers, decimal values, and escaped text', () => {
  CS.deserialize(catalog());
  const { parts, warnings } = sch.kicadModel();
  assert.equal(warnings.length, 3);
  const byId = id => parts.find(p => p.c.id === id);
  const q = byId('c100');
  assert.equal(q.pins.map(p => p.name).join(''), 'ECB');
  assert.match(q.footprint, /TO-126-3_Vertical/);
  assert.match(byId('c101').footprint, /PinSocket_2x02/);
  assert.equal(byId('c101').pins.map(p => p.pad).join(''), '1324');
  assert.equal(byId('c103').value, '1123.45Ω');
  assert.match(sch.exportKicadSchematic(), /客製 \\"Q\\" \\\\11/);
});

test('KiCad pad numbers match the installed KiCad 9 footprint library', { skip: !existsSync(footprints) }, () => {
  CS.deserialize(catalog());
  for (const part of sch.kicadModel().parts) {
    if (!part.footprint) continue;
    const [lib, name] = part.footprint.split(':');
    const file = readFileSync(join(footprints, lib + '.pretty', name + '.kicad_mod'), 'utf8');
    const pads = Array.from(file.matchAll(/\(pad "([^"]+)"/g), m => m[1]);
    assert.deepEqual(pads.sort(), Array.from(part.pins, p => p.pad).sort(), part.footprint);
  }
});

test('KiCad CLI checks standalone schematics, project libraries, net connectivity, and ERC', { skip: !existsSync(cli) }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'cstudio-kicad-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync(cli, ['sch', ...args], {
    cwd: dir, env: { ...process.env, XDG_CACHE_HOME: dir }, stdio: 'pipe'
  });
  CS.deserialize(catalog());
  const expected = connectedNets(sch.exportKicadNetlist());
  const verify = () => {
    run('export', 'netlist', '-o', 'roundtrip.net', 'circuit.kicad_sch');
    const result = readFileSync(join(dir, 'roundtrip.net'), 'utf8');
    assert.deepEqual(connectedNets(result), expected);
  };
  writeFileSync(join(dir, 'circuit.kicad_sch'), sch.exportKicadSchematic());
  verify();
  for (const [name, content] of Object.entries(sch.exportKicadProject()))
    writeFileSync(join(dir, name), content);
  verify();
  run('erc', '--exit-code-violations', '-o', 'erc.rpt', 'circuit.kicad_sch');
});
