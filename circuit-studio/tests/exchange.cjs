'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const { window } = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
Object.assign(window, { TextEncoder, TextDecoder });
for (const file of ['util', 'registry', 'components/boards', 'components/basic', 'components/modules',
  'components/actuators', 'simulator', 'schematic', 'kicad', 'vendor/pako.min', 'zip', 'wokwi', 'easyeda', 'exchange'])
  window.eval(read('js/' + file + '.js'));
const { CS } = window;
before(async () => {
  if (window.document.readyState === 'loading')
    await new Promise(done => window.addEventListener('DOMContentLoaded', done, { once: true }));
  window.eval(read('js/app.js'));
});
after(() => window.close());

function nets() {
  return Array.from(CS.schematic.kicadModel().nets,
    net => Array.from(net.nodes, pin => pin.ref + '.' + pin.pad).sort().join(' ')).sort();
}
const wk = (parts, connections) => JSON.stringify({ version: 1, editor: 'wokwi', parts, connections });
test('Wokwi ZIP and separate diagram and sketch files preserve Blink breadboard contacts', async () => {
  CS.deserialize(CS.demoProject());
  const before = CS.serialize(), expected = nets(), result = await CS.exchange.generate('Wokwi');
  const files = await CS.zip.read(result.data);
  const diagram = new TextDecoder().decode(files.get('diagram.json'));
  const sketch = new TextDecoder().decode(files.get('sketch.ino'));
  const obj = JSON.parse(diagram);
  assert.equal(obj.connections.filter(w => w[3][0] === '$bb').length, 4);
  assert.ok(obj.connections.some(([a, b]) => a === 'u1:13' && b === 'bb1:10b.h'));
  assert.ok(obj.connections.some(([a, b]) => a === 'led1:C' && b === 'bb1:11b.f'));
  const zip = await CS.exchange.convert([{ name: '專案.zip', arrayBuffer: async () => result.data }]);
  files.set('another.ino', sketch);
  await assert.rejects(CS.exchange.convert([{ name: '專案.zip', arrayBuffer: () => CS.zip.write(files) }]),
    /multiple \.ino files/);
  const pair = await CS.exchange.convert([{ name: 'diagram.json', text: async () => diagram },
    { name: 'sketch.ino', text: async () => sketch }]);
  assert.equal(CS.serialize(), before);
  for (const { project, warnings } of [zip, pair]) {
    assert.equal(warnings.length, 0);
    assert.equal(project.code, CS.demoProject().code);
    assert.equal(project.wires.length, 2);
    CS.deserialize(project);
    assert.deepEqual(nets(), expected);
  }
});

test('Wokwi supports native pin names, rotation, routed wires and hidden contacts, and flags unknown parts', () => {
  const diagram = wk([
    { type: 'wokwi-breadboard-half', id: 'bb', left: 0, top: 0 },
    { type: 'wokwi-arduino-mega', id: 'm', left: 100, top: -300 },
    { type: 'wokwi-arduino-nano', id: 'n', left: -250, top: -200 },
    { type: 'wokwi-lcd2004', id: 'lcd', attrs: { pins: 'i2c', i2cAddress: '0x3f' } },
    { type: 'wokwi-membrane-keypad', id: 'k', rotate: 90 },
    { type: 'wokwi-resistor', id: 'r', attrs: { value: '4k7' } },
    { type: 'wokwi-led', id: 'l', attrs: { color: '#0000ff' } },
    { type: 'wokwi-servo', id: 's' }
  ], [
    ['m:5V.2', 'bb:tp.2', 'red', ['v20', 'h5', '*', 'h-30']],
    ['m:GND.4', 'bb:bn.1', 'black'], ['m:20', 'lcd:SDA', 'blue'], ['n:12', 'k:R1', 'yellow'],
    ['r:1', 'bb:12t.e', '', ['$bb']], ['r:2', 'bb:18t.e', '', ['$bb']],
    ['l:C', 'bb:18t.a', '', ['$bb']], ['l:A', 'bb:19t.a', '', ['$bb']],
    ['m:21', 's:PWM', 'green'], ['n:999', 'k:C1', 'gold']
  ]);
  const { project, warnings } = CS.wokwi.import(diagram, 'void loop(){}');
  assert.match(warnings.join(' '), /wokwi-servo/);
  assert.match(warnings.join(' '), /n:999/);
  CS.deserialize(project);
  assert.equal(CS.getComp('r').props.value, 4700);
  assert.equal(CS.getComp('l').props.color, 'blue');
  assert.equal(CS.getComp('lcd').props.addr, '0x3F');
  assert.equal(CS.getComp('k').rot, 90);
  assert.equal(CS.state.wires[0].a.p, '5V_B');
  assert.equal(CS.state.wires[0].b.p, 'TP2');
  assert.ok(CS.state.wires[0].route.length >= 4);
  assert.equal(CS.state.wires[1].a.p, 'GND_A');
  assert.equal(CS.state.wires[2].a.p, 'D20');
  assert.equal(CS.state.wires[3].a.p, 'D12');
  assert.equal(CS.netOf('r', '2'), CS.netOf('l', 'K'));
  assert.notEqual(CS.netOf('r', '2'), CS.netOf('l', 'A'));
  const before = nets();
  CS.deserialize(CS.wokwi.import(CS.wokwi.export().data).project);
  assert.deepEqual(nets(), before);
});

test('Wokwi keeps separate power rails isolated when skipping a split breadboard', () => {
  const comps = [{ id: 'bb', type: 'breadboard', props: { railSplit: true }, x: 0, y: 0 },
    ...[1, 2, 3, 4].map(i => ({ id: 'l' + i, type: 'led', x: i * 50, y: 350 }))];
  const wires = [1, 2, 26, 27].map((p, i) => ({ id: 'w' + i, a: { c: 'bb', p: 'TP' + p }, b: { c: 'l' + (i + 1), p: 'A' } }));
  CS.deserialize({ comps, wires });
  const result = CS.wokwi.export(), expected = nets();
  assert.match(result.warnings.join(' '), /split power rails/);
  CS.deserialize(CS.wokwi.import(result.data).project);
  assert.deepEqual(nets(), expected);
  assert.equal(expected.length, 2);
});

// Independent EasyEDA Std shape strings. Pin text coordinates differ from contact dots.
function resistor(x, y, ref) {
  const pin = (i, dx) => 'P~show~0~' + i + '~0~0~0~gge' + i + '^^' + (x + dx) + '~' + y +
    '^^M 0 0 h 10~#880000^^0~0~0~0~' + i + '^^0~0~0~0~' + i;
  return ['LIB~' + x + '~' + y + '~spicePre`R`~~0~gge' + ref, 'T~N~0~0~0~#000080~~7pt~~~~comment~1k~1',
    'T~P~0~0~0~#000080~~7pt~~~~comment~' + ref + '~1', pin(1, -20), pin(2, 20)].join('#@$');
}
const eda = shape => JSON.stringify({ schematics: [{ dataStr: JSON.stringify({ head: '1~1.7.5', shape }) }] });
test('EasyEDA Standard handles open crossings, junctions, T connections, and matching N/F net names', () => {
  const shape = [
    resistor(20, 40, 'R1'), resistor(140, 40, 'R2'), resistor(60, 0, 'R3'), resistor(60, 80, 'R4'),
    'W~40 40 120 40~#008800~1~0~none~gge1', 'W~80 0 80 80~#008800~1~0~none~gge2',
    'N~0~40~0~#000000~GND~gge3', 'F~part_netLabel_gnD~160~40~~gge4^^160~40^^GND~#000000',
    'W~40 80 60 80 60 40~#008800~1~0~none~gge5'
  ];
  const n = shapes => {
    CS.deserialize(CS.easyeda.import(eda(shapes)).project);
    CS.rebuildNets({ noConduct: true });
    return (i, p) => CS.netOf('c' + i, String(p));
  };
  const net = n(shape);  // ordered by y, then x: R3, R1, R2, R4
  assert.equal(net(2, 1), net(3, 2));
  assert.equal(net(2, 2), net(3, 1));
  assert.equal(net(4, 1), net(2, 2));
  assert.equal(net(1, 2), net(4, 2));
  assert.notEqual(net(2, 2), net(1, 2));
  const joined = n([...shape, 'J~80~40~2.5~#CC0000~gge99']);
  assert.equal(joined(2, 2), joined(1, 2));
});

test('EasyEDA Standard exports editable symbols, pins, and net labels while preserving Blink connectivity', () => {
  CS.deserialize(CS.demoProject());
  const expected = nets(), before = CS.serialize();
  const result = CS.easyeda.export(), doc = JSON.parse(result.data);
  assert.equal(doc.head.docType, '1');
  assert.equal(doc.shape.filter(s => s.startsWith('LIB~')).length, 3);
  assert.equal(doc.shape.filter(s => s.startsWith('W~')).length, 6);
  assert.equal(doc.shape.filter(s => s.startsWith('N~')).length, 6);
  const back = CS.easyeda.import(result.data);
  assert.equal(CS.serialize(), before);
  CS.deserialize(back.project);
  assert.equal(CS.state.comps.length, 3);
  assert.deepEqual(nets(), expected);
});

test('EasyEDA Standard round-trips all 16 component types, their pins, and double-row headers', () => {
  const comps = Object.keys(CS.Components).filter(id => CS.Components[id].category !== 'proto')
    .map((type, i) => ({ type, id: type, x: 1000 * i, y: 0, props: type === 'header' ? { n: 5, rows: 2 } : {} }));
  CS.deserialize({ comps });
  const wires = CS.state.comps.flatMap(c => CS.pinsOf(c).map(pin => ({ a: { c: c.id, p: pin.id }, b: { c: 'uno', p: 'D13' } })))
    .filter(w => w.a.c !== 'uno' || w.a.p !== 'D13').map((wire, i) => ({ ...wire, id: 'w' + i }));
  CS.deserialize({ comps, wires });
  const before = nets(), result = CS.easyeda.import(CS.easyeda.export().data);
  assert.equal(result.project.comps.length, 16);
  assert.equal(result.project.wires.length, wires.length);
  CS.deserialize(result.project);
  assert.deepEqual(nets(), before);
});

test('Invalid files preserve the open project and unsupported parts trigger warnings', () => {
  CS.deserialize(CS.demoProject());
  const before = CS.serialize(), led = { id: 'x', type: 'wokwi-led' };
  assert.throws(() => CS.wokwi.import(wk([led, led], [])), /duplicate/);
  assert.throws(() => CS.wokwi.import(wk([{ ...led, type: 'wokwi-servo' }], [])), /wokwi-servo/);
  assert.throws(() => CS.wokwi.import('{"version":2}'), /version 1/);
  assert.throws(() => CS.easyeda.import('{"head":{"docType":"3"},"shape":[]}'), /PCB/);
  assert.throws(() => CS.easyeda.import('{"schematics":[{},{}]}'), /single sheet/);
  assert.throws(() => CS.easyeda.import(eda(['W~10 20 30~#008800'])), /coordinates/);
  const mixed = CS.easyeda.import(eda([resistor(20, 40, 'R1'), 'LIB~0~0~pre`UNKNOWN`~~0~ggeU']));
  assert.match(mixed.warnings.join(' '), /UNKNOWN/);
  assert.equal(CS.serialize(), before);
});
