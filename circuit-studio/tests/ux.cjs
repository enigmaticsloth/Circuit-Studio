'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const { setTimeout: wait } = require('node:timers/promises');
const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');
const draft = 'cs-autosave';

function sample(id, code, type = 'resistor') {
  const comps = id ? [{ id, type, x: 10, y: 10, props: {} }] : [];
  return JSON.stringify({ app: 'circuit-studio', version: 1, seq: 10, comps, wires: [], code });
}

// 每次測試啟動真實應用程式腳本，使用獨立文件、儲存區和測試資料。
async function boot(t, { recovery, bridge, theme } = {}) {
  const { window: w } = new JSDOM(read('index.html'), {
    url: 'https://circuit.test/', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const d = w.document, $ = id => d.getElementById(id), q = selector => d.querySelector(selector);
  const errors = [];
  w.addEventListener('error', e => errors.push(e.message));
  t.after(async () => {
    await w.CS.sim.stopAndWait();
    w.close();
    assert.deepEqual(errors, []);
  });
  if (theme) w.localStorage.setItem('cs-theme', theme);
  if (recovery) w.localStorage.setItem(draft, recovery);
  if (bridge) w.webkit = { messageHandlers: { csProject: { postMessage: bridge } } };
  $('canvas').getBoundingClientRect = () => ({ width: 922, height: 800, left: 218, top: 60 });
  for (const link of d.querySelectorAll('link[rel="stylesheet"]')) {
    const css = d.createElement('style');
    css.textContent = read(link.getAttribute('href'));
    d.head.appendChild(css);
  }
  for (const src of d.querySelectorAll('script[src]')) w.eval(read(src.getAttribute('src')));
  await new Promise(done => w.addEventListener('load', done, { once: true }));
  function key(key, metaKey = false) {
    d.activeElement.dispatchEvent(new w.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, metaKey }));
  }
  function point(el, kind, x = 430, shiftKey = false) {
    el.dispatchEvent(new w.MouseEvent('pointer' + kind, { bubbles: true, clientX: x, clientY: 300, shiftKey }));
  }
  const code = value => {
    $('codeEditor').value = value;
    $('codeEditor').dispatchEvent(new w.Event('input', { bubbles: true }));
  };
  async function answer(action, button) {
    // FileReader 需要跨多個事件迴圈，等到對話框確實開啟。
    for (let i = 0; i < 100 && !$('projectDialog').open; i++) await wait(5);
    assert.equal($('projectDialog').open, true);
    $('dialog' + button).click();
    return action;
  }
  function open(text, name = '測試.json') {
    const file = { name, text: async () => text };
    w.showOpenFilePicker = async () => [{ name, getFile: async () => file }];
    return w.CS.ui.openProject();
  }
  return { w, $, q, CS: w.CS, key, point, code, answer, open, saved: () => w.localStorage.getItem(draft) };
}

test('01 / 06 啟動空白且保留只有程式的草稿，復原後可取消、捨棄', async t => {
  const recovery = sample(null, '// previous');
  const { $, CS, saved, answer, code } = await boot(t, { recovery });
  assert.equal(CS.state.comps.length, 0);
  assert.equal($('codeEditor').value, '');
  assert.equal($('zoomLabel').textContent, '100%');
  assert.equal(saved(), recovery);
  assert.equal($('btnRecover').hidden, false);
  code('// current');
  await wait(300);
  assert.equal(JSON.parse(saved()).code, '// current');
  assert.equal(await answer(CS.ui.newProject(), 'Discard'), true);
  assert.equal(saved(), recovery);
  await $('btnRecover').onclick();
  assert.equal($('codeEditor').value, '// previous');
  assert.equal(await answer(CS.project.requestClose(), 'Cancel'), false);
  assert.equal($('codeEditor').value, '// previous');
  assert.equal(await answer(CS.ui.newProject(), 'Discard'), true);
  assert.equal(saved(), null);
});

test('02 / 11 / 12 停止模擬後切換，序列埠與視窗狀態不跨專案', async t => {
  const { $, q, CS, w, code, answer } = await boot(t);
  await CS.sim.run();
  assert.equal($('simFeedback').hidden, false);
  $('simAction').click();
  assert.equal(w.document.activeElement, $('codeEditor'));
  code('void setup() {}\nvoid loop() { Serial.println("A"); delay(20); }');
  await CS.sim.run();
  assert.match($('simStatus').textContent, /Arduino/);
  CS.editor.addComp('uno', 0, 0);
  assert.equal($('simFeedback').hidden, true);
  $('btnZoomIn').click();
  $('btnSimRun').click();
  await wait(50);
  assert.match($('serialMon').textContent, /A/);
  assert.equal(w.getComputedStyle($('serialPanel')).display, 'block');
  assert.ok($('simSpeed').disabled && $('simBoard').disabled && $('codeEditor').readOnly);
  $('serialInput').value = 'pending';
  assert.equal(await answer(CS.ui.newProject(), 'Cancel'), false);
  assert.ok(CS.sim.isRunning());
  assert.equal(await answer(CS.ui.newProject(), 'Discard'), true);
  await wait(60);
  assert.ok(!CS.sim.isRunning() && !$('codeEditor').readOnly && !$('simBoard').disabled);
  for (const id of ['codeEditor', 'serialInput']) assert.equal($(id).value, '');
  for (const id of ['serialMon', 'simStatus']) assert.equal($(id).textContent, '');
  assert.equal(CS.state.comps.length, 0);
  assert.equal(q('.tab.active').dataset.tab, 'props');
  assert.equal($('zoomLabel').textContent, '100%');
});

test('03 / 05 開檔原子性、預覽關閉、無程式資料、跨專案復原', async t => {
  const { $, CS, open, key, saved, answer } = await boot(t);
  await open(sample('a', '// A'));
  CS.editor.addComp('led', 20, 20);
  const before = CS.serialize();
  const invalid = JSON.parse(sample('b', '// B'));
  invalid.wires = [{}];
  assert.equal(await open(JSON.stringify(invalid)), false);
  assert.equal(CS.serialize(), before);
  assert.equal(saved(), before);
  assert.equal($('btnUndo').disabled, false);
  $('btnSchematic').click();
  assert.equal(await answer(open(sample('b', '// B')), 'Cancel'), false);
  assert.ok(CS.schematic.isOpen());
  assert.equal(await answer(open(sample('b', '// B')), 'Discard'), true);
  assert.ok(!CS.schematic.isOpen());
  assert.equal($('schBody').childElementCount, 0);
  assert.ok($('btnUndo').disabled && $('btnRedo').disabled);
  key('z', true);
  assert.equal(CS.state.comps[0].id, 'b');
  assert.equal($('codeEditor').value, '// B');
  await open(sample('c', undefined));
  assert.equal($('codeEditor').value, '');
  assert.ok(await CS.project.demo());
  assert.equal(CS.state.comps.length, 4);
  assert.equal(CS.state.wires.length, 2);
});

test('06 匯入與範例確認取代，取消時保護原始程式，草稿失敗有警示', async t => {
  const { w, $, CS, saved, code, answer } = await boot(t);
  code('// my sketch');
  const file = new w.File(['// imported'], 'test.ino');
  assert.equal(await answer(CS.project.importCode(file), 'Cancel'), false);
  assert.equal($('codeEditor').value, '// my sketch');
  assert.equal(await answer(CS.project.importCode(file), 'Accept'), true);
  assert.equal(JSON.parse(saved()).code, '// imported');
  w.Storage.prototype.setItem = () => { throw new Error('quota'); };
  assert.equal(await answer(CS.project.replaceCode('// example', '範例'), 'Accept'), true);
  assert.match($('saveState').textContent, /failed/);
  assert.equal(JSON.parse(saved()).code, '// imported');
});

test('07 Mac 橋接回報取消、失敗、完成與另存新檔，重開同一檔不載回舊版', async t => {
  let mode = 'cancel', disk = sample('r', '// old'), draftText, current = '', asNew;
  const bridge = async msg => {
    switch (msg.action) {
      case 'open': return { name: 'A.cstudio', text: disk };
      case 'activate': {
        const sameFile = current === 'A.cstudio';
        current = msg.opened ? 'A.cstudio' : '';
        return { sameFile };
      }
      case 'draft': draftText = msg.value; break;
      case 'save':
        if (mode === 'cancel') return null;
        if (mode === 'error') throw new Error('no space');
        asNew = msg.asNew;
        current = asNew ? '副本.cstudio' : 'A.cstudio';
        disk = msg.text;
        return { name: current };
    }
  };
  const { $, CS, code, answer } = await boot(t, { bridge });
  await CS.ui.openProject();
  code('// new');
  assert.equal(await answer(CS.ui.newProject(), 'Accept'), false);
  assert.equal(JSON.parse(draftText).code, '// new');
  mode = 'error';
  assert.equal(await CS.ui.saveProject(), false);
  assert.match($('toast').textContent, /Save failed/);
  assert.match($('projectName').textContent, /● A.cstudio/);
  mode = 'ok';
  assert.ok(await answer(CS.ui.openProject(), 'Accept'));
  assert.equal($('codeEditor').value, '// new');
  assert.equal(JSON.parse(disk).code, '// new');
  assert.equal(draftText, null);
  assert.equal(asNew, false);
  assert.ok(await CS.ui.saveProject(true));
  assert.equal(asNew, true);
  assert.equal($('projectName').textContent, '副本.cstudio');
});

test('07 瀏覽器有檔案控制代碼時寫回原檔，下載模式須確認', async t => {
  const { w, $, CS, code, answer } = await boot(t);
  let text, destination;
  w.showSaveFilePicker = async () => ({
    name: 'Circuit.cstudio',
    createWritable: async () => ({ write: async s => { text = s; }, close: async () => {} })
  });
  code('one');
  assert.ok(await CS.ui.saveProject());
  w.showSaveFilePicker = async () => { throw new w.DOMException('', 'AbortError'); };
  code('two');
  assert.ok(await CS.ui.saveProject());
  assert.equal(JSON.parse(text).code, 'two');
  code('three');
  assert.equal(await CS.ui.saveProject(true), false);
  delete w.showSaveFilePicker;
  CS.dl = name => { destination = name; };
  assert.equal(await answer(CS.ui.saveProject(), 'Cancel'), false);
  assert.equal(destination, 'Circuit.cstudio');
  assert.match($('projectName').textContent, /●/);
  assert.ok(await answer(CS.ui.saveProject(), 'Accept'));
  assert.equal($('projectName').textContent, 'Circuit.cstudio');
});

test('08 / 09 屬性跟著副本、旋轉、預覽攔截鍵盤', async t => {
  const { $, q, CS, w, key, saved } = await boot(t);
  const original = CS.editor.addComp('resistor', 50, 50);
  key('d', true);
  const input = q('#propPanel input[type=text]');
  input.value = '1k';
  input.dispatchEvent(new w.Event('change'));
  assert.equal(original.props.value, 220);
  assert.equal(CS.state.comps[1].props.value, 1000);
  key('r');
  assert.match(q('.prop-sub').textContent, /90°/);
  const before = saved();
  $('btnSchematic').click();
  for (const k of ['Backspace', 'Delete', 'r', 'ArrowLeft']) key(k);
  key('z', true);
  assert.equal(CS.serialize(), before);
  assert.equal(saved(), before);
  key('Escape');
  assert.equal($('schModal').hidden, true);
});

test('13 / 14 微拖未移位不清空重做，多選貼上保留相對位置', async t => {
  const { $, q, CS, point, key } = await boot(t);
  CS.editor.addComp('resistor', 10, 10);
  CS.editor.addComp('resistor', 210, 10);
  $('btnUndo').click();
  const item = q('.comp');
  point(item, 'down'); point(item, 'move', 432); point(item, 'up', 432);
  assert.equal($('btnRedo').disabled, false);
  $('btnRedo').click();
  for (const c of CS.state.comps) point(CS.editor.compEl(c.id), 'down', 430, true);
  key('c', true); key('v', true);
  assert.equal(CS.state.comps.length, 4);
  const [a, b] = CS.state.comps.slice(-2);
  assert.deepEqual([b.x - a.x, b.y - a.y], [200, 0]);
});

test('外觀切換保留正在執行的模擬、畫布、草稿與復原紀錄，重新啟動保留外觀', async t => {
  const { w, $, CS, saved } = await boot(t);
  await CS.project.demo();
  CS.editor.addComp('led', 60, 10);
  $('btnZoomIn').click();
  CS.sim.run();
  const snapshot = CS.serialize(), stored = saved(), transform = $('viewport').getAttribute('transform');
  $('btnTheme').click();
  assert.equal($('btnTheme').getAttribute('aria-pressed'), 'true');
  assert.equal(w.document.documentElement.dataset.theme, 'dark');
  assert.ok(CS.sim.isRunning());
  assert.equal(CS.serialize(), snapshot);
  assert.equal(saved(), stored);
  assert.equal($('viewport').getAttribute('transform'), transform);
  await CS.sim.stopAndWait();
  $('btnUndo').click();
  assert.equal(CS.state.comps.length, 4);
  const next = await boot(t, { theme: w.localStorage.getItem('cs-theme') });
  assert.equal(next.w.document.documentElement.dataset.theme, 'dark');
  assert.equal(next.CS.state.comps.length, 0);
  next.$('btnTheme').click();
  assert.equal(next.w.localStorage.getItem('cs-theme'), 'light');
  assert.equal(next.saved(), null);
});

test('搜尋元件支援規格與無結果提示，切換專案重置篩選', async t => {
  const { w, $, CS } = await boot(t);
  const search = $('componentSearch');
  search.value = 'ATmega328P';
  search.dispatchEvent(new w.Event('input'));
  const shown = () => $('paletteBody').querySelectorAll('.pal-item:not([hidden])').length;
  assert.equal(shown(), 1);
  search.value = 'missing component';
  search.dispatchEvent(new w.Event('input'));
  assert.equal(shown(), 0);
  assert.equal($('noResults').hidden, false);
  await CS.ui.newProject();
  assert.equal(shown(), Object.keys(CS.Components).length);
  assert.equal($('noResults').hidden, true);
  assert.equal($('canvasHint').hidden, false);
  CS.editor.addComp('uno', 10, 10);
  assert.equal($('canvasHint').hidden, true);
});
