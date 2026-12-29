'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { readFileSync, existsSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

function setup(t) {
  const { window: w } = new JSDOM('<textarea id="codeEditor"></textarea>', { runScripts: 'outside-only' });
  t.after(() => w.close());
  Object.assign(w, { TextEncoder, TextDecoder });
  for (const js of ['util', 'registry', 'components/basic', 'components/boards', 'components/modules',
    'components/actuators', 'vendor/pako.min', 'zip', 'fritzing']) {
    w.eval(readFileSync(resolve(__dirname, '../js', js + '.js'), 'utf8'));
  }
  return w.CS;
}
const decode = bytes => new TextDecoder().decode(bytes);
const plain = obj => JSON.parse(JSON.stringify(obj));

test('Fritzing round-trips breadboard contacts, mirrored LEDs, lead spacing, and Arduino code', async t => {
  const CS = setup(t);
  for (const railSplit of [false, true]) {
    const sample = {
      comps: [
        { id: 'c1', type: 'uno', x: 60, y: 120 },
        { id: 'c2', type: 'breadboard', x: 60, y: 400, props: { railSplit } },
        { id: 'c3', type: 'led', x: 170, y: 500, props: { color: 'green' } },
        { id: 'c4', type: 'resistor', x: 180, y: 540, props: { value: 4700, span: 6 } }
      ],
      wires: [
        { id: 'w1', a: { c: 'c1', p: 'D13' }, b: { c: 'c2', p: 'h10' }, bend: 18 },
        { id: 'w2', a: { c: 'c1', p: 'GND1' }, b: { c: 'c2', p: 'h17' },
          route: [[190, 320], [190, 400], [250, 400], [250, 560]], color: '#1d1f24' },
        { id: 'w3', a: { c: 'c2', p: 'TP1' }, b: { c: 'c2', p: 'TP50' } }
      ],
      code: '// 測試電路\nvoid setup() {}\nvoid loop() {}\n'
    };
    CS.deserialize(sample);
    const { data } = await CS.fritzing.export();
    const files = await CS.zip.read(data);
    assert.equal(files.size, 2);
    assert.equal(decode(files.get('Circuit.ino')), sample.code);
    const xml = decode(files.get('Circuit.fz'));
    assert.match(xml, /moduleIdRef="arduino_Uno_Rev3\(fix\)"/);
    assert.match(xml, /connectorId="connector56"/);
    assert.match(xml, /connectorId="connector88"/);
    assert.match(xml, /value="4700"/);
    assert.ok(xml.includes(railSplit ? 'connectorId="W60"' : 'connectorId="pin61Y"'));
    assert.ok(xml.includes(railSplit ? 'connectorId="H8"' : 'connectorId="pin10C"'));
    assert.equal((xml.match(/moduleIdRef="WireModuleID"/g) || []).length, 5);
    const { project, warnings } = await CS.fritzing.import(data);
    assert.equal(warnings.length, 0);
    assert.deepEqual(plain(CS.parseProject(project)), plain(CS.parseProject(sample)));
    CS.deserialize(project);
    CS.rebuildNets({ noConduct: true });
    assert.equal(CS.netOf('c1', 'D13'), CS.netOf('c3', 'A'));
    assert.equal(CS.netOf('c1', 'GND1'), CS.netOf('c4', '2'));
    assert.equal(CS.netOf('c3', 'K'), CS.netOf('c4', '1'));
    assert.notEqual(CS.netOf('c3', 'A'), CS.netOf('c3', 'K'));
  }
});

test('Fritzing preserves pins for all 18 component types in four orientations', async t => {
  const CS = setup(t);
  const comps = Object.keys(CS.Components).map((type, i) =>
    ({ id: 'c' + (i + 1), type, x: i * 900, y: 20, rot: i % 4 * 90 }));
  CS.deserialize({ comps });
  const hub = CS.state.comps.find(c => c.type === 'uno');
  for (const c of CS.state.comps) {
    if (c === hub) continue;
    const last = CS.pinsOf(c).at(-1);
    CS.state.wires.push({ id: 'w' + (CS.state.wires.length + 1), color: '#282828',
      a: { c: hub.id, p: 'D7' }, b: { c: c.id, p: last.id } });
  }
  const snapshot = CS.serialize();
  const { data, warnings } = await CS.fritzing.export();
  assert.ok(warnings.some(s => s.includes('PCB footprints')));
  const files = await CS.zip.read(data);
  assert.ok([...files.keys()].some(name => name.startsWith('part.CSv1_abp_')));
  assert.ok([...files.keys()].some(name => name.startsWith('svg.breadboard.CSv1_l298n_')));
  const imported = await CS.fritzing.import(data);
  assert.equal(imported.project.comps.length, comps.length);
  assert.deepEqual(plain(imported.project.wires), plain(CS.parseProject(snapshot).wires));
  assert.equal(CS.serialize(), snapshot);
  assert.deepEqual(plain(imported.project.comps.map(({ type, x, y, rot }) => [type, x, y, rot])),
    comps.map(({ type, x, y, rot }) => [type, x, y, rot]));
});

test('Fritzing imports one-sided XML connections and skips PCB traces and missing parts', async t => {
  const CS = setup(t);
  const instance = (index, id, body, flags = '') =>
    `<instance modelIndex="${index}" moduleIdRef="${id}"><views><breadboardView>` +
    `<geometry x="${index * 80}" y="12" ${flags}/><connectors>${body}</connectors></breadboardView></views></instance>`;
  const connectors = [1, 2].map((n, i) => `<connector connectorId="connector${i}"><connects>` +
    `<connect connectorId="connector${i}" modelIndex="${n}"/></connects></connector>`).join('');
  const source = '<module><instances>' + instance(1, 'ResistorModuleID', '') + instance(2, '5mmColorLEDModuleID', '') +
    instance(3, 'WireModuleID', connectors, 'wireFlags="96"') +
    instance(4, 'WireModuleID', connectors, 'wireFlags="4"') + instance(5, 'mystery', '') + '</instances></module>';
  const { project, warnings } = await CS.fritzing.import(await CS.zip.write(new Map([['original.fz', source]])));
  assert.equal(project.comps.length, 2);
  assert.equal(project.wires.length, 1);
  assert.equal(project.wires[0].a.p, '1');
  assert.equal(project.wires[0].b.p, 'A');
  assert.ok(warnings.some(s => s.includes('mystery')));
  assert.ok(warnings.some(s => s.includes('PCB')));
});

test('Missing files, invalid XML, and unsupported Fritzing projects leave the canvas intact', async t => {
  const CS = setup(t);
  CS.deserialize({ comps: [{ id: 'c1', type: 'led', x: 70, y: 50 }], code: '原程式' });
  const before = CS.serialize();
  for (const source of ['<module>', '<module><instances/></module>', '<!DOCTYPE module><module/>']) {
    const bytes = await CS.zip.write(new Map([['bad.fz', source]]));
    await assert.rejects(CS.fritzing.import(bytes), /Fritzing/);
    assert.equal(CS.serialize(), before);
  }
  await assert.rejects(CS.fritzing.import(await CS.zip.write(new Map([['text.txt', 'hi']]))), /\.fz/);
});

const examples = '/Applications/Fritzing.app/Contents/Resources/sketches/core';
test('Fritzing 1.0.3 bundled Blink and Loop examples retain contacts and jumpers', {
  skip: !existsSync(resolve(examples, 'obsolete/Blink.fzz')) || !existsSync(resolve(examples, 'Loop.fzz'))
}, async t => {
  const CS = setup(t);
  const { project } = await CS.fritzing.import(readFileSync(resolve(examples, 'obsolete/Blink.fzz')));
  assert.match(project.code, /void setup/);
  CS.deserialize(project);
  CS.rebuildNets({ noConduct: true });
  const uno = CS.state.comps.find(c => c.type === 'uno'), led = CS.state.comps.find(c => c.type === 'led');
  assert.equal(CS.netOf(uno.id, 'D13'), CS.netOf(led.id, 'A'));
  assert.equal(CS.netOf(uno.id, 'GND3'), CS.netOf(led.id, 'K'));
  assert.notEqual(CS.netOf(led.id, 'A'), CS.netOf(led.id, 'K'));
  const loop = await CS.fritzing.import(readFileSync(resolve(examples, 'Loop.fzz')));
  assert.equal(loop.project.comps.filter(c => c.type === 'led').length, 6);
  assert.equal(loop.project.wires.length, 14);
  assert.ok(loop.project.wires.some(w => w.a.p === 'D3' || w.b.p === 'D3'));
});

const core = '/Applications/Fritzing.app/Contents/Resources/fritzing-parts/core';
test('Fritzing exports 1,825 pin IDs matching 10 bundled .fzp parts', {
  skip: !existsSync(resolve(core, 'arduino_Uno_Rev3(fix).fzp'))
}, async t => {
  const CS = setup(t);
  const fixtures = [
    ['uno', 'arduino_Uno_Rev3(fix)'], ['mega', 'Arduino_MEGA_2560-Rev3(fix)'], ['nano', 'Arduino Nano3(fix)'],
    ['led', 'LED-generic-5mm'], ['resistor', 'resistor'], ['transistor', 'transistor_signal_NPN_TO92_EBC'],
    ['capacitor', 'capacitor_ceramic_100mil', { kind: 'cer' }], ['capacitor', 'capacitor_electrolytic_small'],
    ['breadboard', 'breadboard2'], ['breadboard', 'breadboard', { railSplit: true }]
  ];
  CS.deserialize({ comps: fixtures.map(([type, , props], i) => ({ type, props, id: 'c' + i, x: i * 800, y: 0 })) });
  const wires = CS.state.wires;
  for (const c of CS.state.comps) for (const pin of CS.pinsOf(c)) {
    // Mega 內建零件沒有 ICSP，有接 ICSP 的專案由匯出器改用自訂零件。
    if (c.type === 'mega' && pin.id.startsWith('ICSP')) continue;
    wires.push({ id: 'w' + (wires.length + 1), a: { c: c.id === 'c0' ? 'c1' : 'c0', p: 'D2' },
      b: { c: c.id, p: pin.id }, color: '#123456' });
  }
  assert.equal(wires.length, 1825);
  const result = await CS.fritzing.export();
  const source = decode((await CS.zip.read(result.data)).get('Circuit.fz'));
  const instances = source.split('<instance ').slice(1, 1 + fixtures.length);
  const { window } = new JSDOM('');
  t.after(() => window.close());
  const parser = new window.DOMParser();
  fixtures.forEach(([, file], i) => {
    const library = parser.parseFromString(readFileSync(resolve(core, file + '.fzp'), 'utf8'), 'application/xml');
    const id = library.documentElement.getAttribute('moduleId');
    assert.ok(instances[i].includes(`moduleIdRef="${id}"`));
    const ids = new Set([...library.getElementsByTagName('connector')].map(el => el.getAttribute('id')));
    const assigned = instances[i].split('</breadboardView>')[0].matchAll(/<connector connectorId="([^"]+)"/g);
    const pins = new Set([...assigned].map(m => m[1]));
    for (const pin of pins) assert.ok(ids.has(pin), file + ' ' + pin);
    const c = CS.state.comps[i];
    assert.equal(pins.size, CS.pinsOf(c).length - (c.type === 'mega' ? 6 : 0));
  });
});

test('Fritzing Uno, Mega, and Nano wire ends match pin centers in all four orientations', {
  skip: !existsSync(resolve(core, 'arduino_Uno_Rev3(fix).fzp'))
}, async t => {
  const CS = setup(t);
  const { window } = new JSDOM('');
  t.after(() => window.close());
  const parser = new window.DOMParser();
  const read = file => parser.parseFromString(readFileSync(file, 'utf8'), 'application/xml');
  const boards = [['uno', 'arduino_Uno_Rev3(fix)'], ['mega', 'Arduino_MEGA_2560-Rev3(fix)'], ['nano', 'Arduino Nano3(fix)']];
  const points = boards.map(([, file]) => {
    const part = read(resolve(core, file + '.fzp'));
    const svg = read(resolve(core, '../svg/core', part.querySelector('breadboardView layers').getAttribute('image')));
    const coords = new Map();
    for (const pin of part.getElementsByTagName('connector')) {
      const circle = svg.getElementById(pin.querySelector('breadboardView p').getAttribute('svgId'));
      coords.set(pin.id, ['cx', 'cy'].map(k => Number(circle.getAttribute(k)) * 90 / 72));
    }
    return coords;
  });
  for (const rot of [0, 90, 180, 270]) {
    CS.deserialize({ comps: [...boards.map(([type], i) => ({ id: type, type, x: i * 900, y: -50, rot })),
      { id: 'r', type: 'resistor', x: 2700, y: 0 }] });
    const wires = CS.state.wires;
    for (const c of CS.state.comps.slice(0, 3)) for (const pin of CS.pinsOf(c)) {
      if (c.type === 'mega' && pin.id.startsWith('ICSP')) continue;
      const target = { c: c.id, p: pin.id }, other = { c: 'r', p: '1' };
      const [a, b] = wires.length % 2 ? [other, target] : [target, other];
      wires.push({ id: 'w' + (wires.length + 1), a, b, color: '#202020' });
    }
    const bytes = (await CS.fritzing.export()).data;
    const doc = parser.parseFromString(decode((await CS.zip.read(bytes)).get('Circuit.fz')), 'application/xml');
    const views = [...doc.getElementsByTagName('instance')].map(el => el.querySelector('breadboardView'));
    assert.equal(views.length, 4 + 154);
    const n = (el, k) => Number(el.getAttribute(k));
    views.slice(4).forEach((view, i) => {
      const wire = view.querySelector('geometry');
      const ref = view.querySelectorAll('connect')[i % 2];
      const index = n(ref, 'modelIndex') - 1;
      const origin = views[index].querySelector('geometry'), matrix = origin.querySelector('transform');
      const [x, y] = points[index].get(ref.getAttribute('connectorId'));
      const dx = n(origin, 'x') + n(matrix, 'm11') * x + n(matrix, 'm21') * y;
      const dy = n(origin, 'y') + n(matrix, 'm12') * x + n(matrix, 'm22') * y;
      const actualX = n(wire, 'x') + n(wire, i % 2 ? 'x2' : 'x1');
      const actualY = n(wire, 'y') + n(wire, i % 2 ? 'y2' : 'y1');
      assert.ok(Math.hypot(dx - actualX, dy - actualY) < 0.005,
        `${boards[index][0]} ${rot}° ${ref.getAttribute('connectorId')}${actualX},${actualY} ≠ ${dx},${dy}`);
    });
  }
});
