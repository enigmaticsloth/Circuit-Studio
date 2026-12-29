'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');

const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const { window } = new JSDOM(read('index.html'), { runScripts: 'outside-only' });
after(() => window.close());
for (const script of window.document.querySelectorAll('script[src]')) {
  const path = script.getAttribute('src');
  if (/^js\/(util|registry|ui|simulator|components\/.+)\.js$/.test(path)) window.eval(read(path));
}
const { CS } = window;
const editor = window.document.getElementById('codeEditor');

test('Component labels, pin descriptions and built-in sketches use English', () => {
  const check = value => assert.doesNotMatch(value, /\p{Script=Han}|[，。：「」（）]/u);
  for (const cat of CS.categories) check(cat.name);
  for (const def of Object.values(CS.Components)) {
    const props = def.defaultProps;
    check(def.name);
    check(def.sub);
    for (const pin of def.pins(props)) check(pin.name);
    for (const field of def.propSchema({ props })) {
      check(field.label);
      for (const [, label] of field.options || []) check(label);
    }
    const g = CS.G(null);
    def.draw(g, props, null);
    check(g.textContent);
  }
  for (const sketch of Object.values(CS.sim.EXAMPLES)) {
    check(sketch);
    assert.match(CS.sim._transpile(sketch), /function setup/);
  }
  assert.throws(() => CS.parseProject('{'), /invalid JSON/);
  assert.throws(() => CS.parseProject({ comps: [], version: 3 }), /Unsupported project version/);
  assert.throws(() => CS.parseProject(project(CS.Components.resistor, { value: -1 })), /Resistance/);
});

test('工程記號須完整吻合輸入與欄位單位', () => {
  const valid = [
    ['4k7', 'Ω', 4700], ['2M2', 'Ω', 2.2e6], ['2m2', 'Ω', .0022], ['4k7Ω', 'Ω', 4700],
    ['4R7', 'Ω', 4.7], ['1.5 kΩ', 'Ω', 1500], ['.1uF', 'F', 1e-7], ['1,2 μF', 'F', 1.2e-6],
    ['100 µF', 'F', 1e-4], ['0.01µ', 'F', 1e-8], ['2e-3 F', 'F', .002], ['1e+2', 'Ω', 100],
    ['4k', 'Ω', 4000], [' 220 Ω ', 'Ω', 220], ['220', 'Ω', 220], ['2k7 Ohm', 'Ω', 2700],
    ['220 ohms', 'Ω', 220], ['R47', 'Ω', .47], ['4n7F', 'F', 4.7e-9], ['4K7', null, 4700],
    ['0', 'F', 0], ['0.0', 'Ω', 0], [22, 'Ω', 22], ['1p', 'F', 1e-12], ['4n7', 'F', 4.7e-9],
    ['0R', 'Ω', 0], ['2.2m', 'F', .0022]
  ];
  for (const [text, unit, expected] of valid) assert.equal(CS.parseEng(text, unit), expected, String(text));
  const invalid = [
    ['4k7n', 'Ω'], ['2k7m', 'Ω'], ['abc', 'Ω'], ['1.2.4', 'Ω'], ['1k2 kΩ', 'Ω'], ['4uF', 'Ω'],
    ['4k7Ω', 'F'], ['4R7', 'F'], ['4R7F'], ['.'], ['1f', 'Ω'], ['1e-Buffer'], ['1e999'], ['1e-999'],
    ['-3'], ['1k 1'], ['2,,,'], ['Infinity'], ['4 xyz'], [NaN], [-2], [Infinity], [null], [{}],
    ['1.23.'], ['1.2,4'], ['1.5mA'], ['2e3k'], ['4.7 Ω F'], [''], ['Ω']
  ];
  for (const [text, unit] of invalid) assert.ok(Number.isNaN(CS.parseEng(text, unit)), String(text));
});

function* variants(def) {
  yield def.defaultProps;
  for (const f of def.propSchema({ props: def.defaultProps })) {
    let values;
    switch (f.type) {
      case 'select': values = f.options.map(([v]) => v); break;
      case 'int': case 'range': values = [f.min, f.max]; break;
      case 'check': values = [!def.defaultProps[f.key]]; break;
      case 'text': values = ['測試']; break;
      case 'eng': values = [1e-8, 4.7e6]; break;
      default: assert.fail('請補上欄位測試 ' + f.type);
    }
    for (const value of values) {
      const props = { ...def.defaultProps, [f.key]: value };
      def.normalizeProps?.(props);
      yield props;
    }
  }
}

function project(def, props = def.defaultProps) {
  const comp = { id: 'c1', type: def.type, x: 100, y: 100, rot: 90, props };
  const pins = def.pins(props);
  const wire = {
    id: 'w2', a: { c: comp.id, p: pins[0].id }, b: { c: comp.id, p: pins.at(-1).id },
    color: '#ff0000', bend: 2, route: [[1, 2], [2, 4]], solder: false
  };
  return { app: 'circuit-studio', version: 1, seq: 3, code: '// 中文程式', comps: [comp], wires: pins.length > 1 ? [wire] : [] };
}

test('所有元件的預設值、選項及邊界值皆可往返存檔及繪製', t => {
  let count = 0;
  for (const def of Object.values(CS.Components)) {
    for (const props of variants(def)) {
      const data = project(def, props);
      const old = CS.state, oldCode = editor.value;
      const json = JSON.stringify(data);
      CS.parseProject(data);
      assert.equal(CS.state, old);
      assert.equal(editor.value, oldCode);
      assert.equal(JSON.stringify(data), json);
      CS.deserialize(json);
      assert.deepEqual(JSON.parse(CS.serialize()), JSON.parse(json), def.type);
      const comp = CS.state.comps[0];
      def.draw(CS.G(null), comp.props, comp);
      count++;
    }
  }
  assert.ok(count > 0);
  t.diagnostic(`${Object.keys(CS.Components).length} 種元件，共 ${count} 組`);
});

test('開舊檔補齊型號與空白程式，復原畫布則保留目前程式', () => {
  const data = { comps: [
    { id: 'c3', type: 'perfboard', x: 10, y: 20, props: { model: 'KT-8' } },
    { id: 'c4', type: 'transistor', x: 30, y: 40, props: { preset: '2SC1846', model: 'CUSTOM' } }
  ] };
  const parsed = CS.parseProject(data);
  assert.equal(parsed.code, '');
  assert.equal(parsed.seq, 5);
  const [board, transistor] = parsed.comps;
  assert.deepEqual([board.props.cols, board.props.rows], [15, 25]);
  assert.deepEqual([transistor.props.pkg, transistor.props.pinout, transistor.props.model], ['TO-126', 'ECB', 'CUSTOM']);
  editor.value = '未存的程式';
  CS.deserialize(JSON.stringify(data));
  assert.equal(editor.value, '未存的程式');
});

test('開檔驗證失敗時，元件、網路及程式保持原狀', () => {
  const data = project(CS.Components.resistor);
  const [comp] = data.comps, [wire] = data.wires;
  const invalid = [
    null, {}, false, '', '[', '{bad JSON}', { comps: null }, { ...data, version: 5 }, { ...data, app: 'other' },
    { ...data, code: 1 }, { ...data, wires: null }, { ...data, seq: -1 }, { ...data, seq: Infinity },
    { ...data, comps: [comp, comp] }, { ...data, wires: [wire, wire] }
  ];
  for (const patch of [
    { id: ' ' }, { id: 'a:b' }, { type: 'missing' }, { type: 'toString' }, { type: '__proto__' },
    { x: undefined }, { x: '0' }, { y: Infinity }, { rot: 30 }, { props: [] }, { props: null },
    { props: { value: '4k7' } }, { props: { span: 2 } }, { props: { value: -1 } }, { props: { showLabel: 1 } },
    { props: { value: Infinity } }, { type: 'transistor', props: { pinout: 5 } }
  ]) invalid.push({ ...data, comps: [{ ...comp, ...patch }] });
  for (const patch of [
    { id: '' }, { a: null }, { b: {} }, { b: wire.a }, { route: [[]] }, { route: [[0, 2], null] },
    { route: [[1, 2], [2, Infinity]] }, { solder: 1 }, { color: [] }, { bend: null }, { b: { c: comp.id, p: 'X' } }
  ]) invalid.push({ ...data, wires: [{ ...wire, ...patch }] });

  CS.deserialize(project(CS.Components.led));
  const old = CS.state, snapshot = CS.serialize(), net = CS.rebuildNets();
  for (const bad of invalid) {
    for (const read of [CS.parseProject, CS.deserialize]) {
      assert.throws(() => read(bad), JSON.stringify(bad));
      assert.equal(CS.state, old);
      assert.equal(CS.netIndex, net);
      assert.equal(CS.serialize(), snapshot);
    }
  }
});

test('阻值與容值輸入單位錯誤時，欄位回到上次有效值', () => {
  let commits = 0;
  CS.sim = { isRunning: () => false };
  CS.editor = { onPropsChanged: () => commits++ };
  for (const [type, good, value, bad] of [['resistor', '4k7', 4700, '4k7F'], ['capacitor', '4u7', 4.7e-6, '1 µΩ']]) {
    const [target] = CS.parseProject(project(CS.Components[type])).comps;
    CS.ui.showProps(target);
    const input = window.document.querySelector('#propPanel input[type="text"]');
    input.value = good;
    input.dispatchEvent(new window.Event('change'));
    assert.equal(target.props.value, value);
    const formatted = input.value;
    input.value = bad;
    input.dispatchEvent(new window.Event('change'));
    assert.equal(target.props.value, value);
    assert.equal(input.value, formatted);
  }
  assert.equal(commits, 2);
});
