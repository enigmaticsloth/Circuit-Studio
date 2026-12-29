'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { JSDOM } = require('jsdom');
const read = file => readFileSync(resolve(__dirname, '..', file), 'utf8');

async function boot(t) {
  const { window: w } = new JSDOM(read('index.html'), {
    url: 'https://circuit.test', runScripts: 'outside-only', pretendToBeVisual: true
  });
  const $ = id => w.document.getElementById(id);
  const errors = [];
  w.addEventListener('error', e => errors.push(e.message));
  Object.assign(w, { TextEncoder, TextDecoder });
  for (const el of w.document.querySelectorAll('script[src]')) w.eval(read(el.getAttribute('src')));
  await new Promise(done => w.addEventListener('load', done, { once: true }));
  t.after(() => { w.close(); assert.deepEqual(errors, []); });
  async function answer(promise, action) {
    for (let n = 0; n < 60 && !$('projectDialog').open; n++) await new Promise(done => setTimeout(done, 5));
    assert.ok($('projectDialog').open);
    $('dialog' + action).click();
    return promise;
  }
  return { w, $, CS: w.CS, answer };
}
test('開啟舊檔並另存 .cstudio，取消或成功都不覆寫舊檔', async t => {
  const { CS, w, $ } = await boot(t);
  let proposed, saved, writes = 0;
  const old = { name: '試作.json', text: async () => JSON.stringify(CS.demoProject()) };
  w.showOpenFilePicker = async opts => {
    assert.match(JSON.stringify(opts), /cstudio/);
    return [{ getFile: async () => old, createWritable: () => { throw Error('禁止覆寫舊檔'); } }];
  };
  assert.ok(await CS.ui.openProject());
  w.showSaveFilePicker = async opts => { proposed = opts; throw new w.DOMException('取消', 'AbortError'); };
  assert.equal(await CS.ui.saveProject(), false);
  assert.equal(proposed.suggestedName, '試作.cstudio');
  assert.equal($('projectName').textContent, old.name);
  w.showSaveFilePicker = async opts => ({
    name: opts.suggestedName,
    createWritable: async () => ({ write: async s => { writes++; saved = s; }, close: async () => {} })
  });
  assert.ok(await CS.ui.saveProject());
  assert.equal($('projectName').textContent, '試作.cstudio');
  assert.equal(JSON.parse(saved).version, 1);
  w.showSaveFilePicker = () => assert.fail('重複詢問目的地');
  await CS.ui.saveProject();
  assert.equal(writes, 2);
});

test('匯入前可取消，匯入後建立未儲存專案，保留外部檔案', async t => {
  const { CS, $, w, answer } = await boot(t);
  await CS.project.demo();
  const wk = await CS.exchange.generate('Diagram');
  const file = { name: wk.name, text: async () => wk.data };
  const saved = CS.serialize();
  assert.equal(await answer(CS.project.importDesign([file]), 'Cancel'), false);
  assert.equal(CS.serialize(), saved);
  assert.ok(await answer(CS.project.importDesign([file]), 'Accept'));
  assert.match($('projectName').textContent, /● Untitled/);
  assert.equal(JSON.parse(w.localStorage.getItem('cs-autosave')).comps.length, 4);
  const before = CS.serialize();
  assert.equal(await CS.project.importDesign([{ name: 'broken.fzz', arrayBuffer: async () => new ArrayBuffer(4) }]), false);
  assert.equal(CS.serialize(), before);
  assert.equal($('projectDialog').open, false);
});

test('PCB 編輯、復原與重新開檔，未完成時阻擋 Gerber，走線不跨專案', async t => {
  const { CS, $, answer } = await boot(t);
  await CS.project.demo();
  $('btnSchematic').click();
  $('btnSchPCB').click();
  assert.ok(CS.pcb.isOpen());
  assert.ok($('pcbFab').disabled);
  assert.equal($('pcbView').querySelectorAll('[data-pin]').length, 36);
  $('pcbAuto').click();
  assert.equal(CS.state.pcb.tracks.length, 3);
  assert.equal($('pcbFab').disabled, false);
  const routed = CS.serialize();
  assert.equal(JSON.parse(routed).version, 2);
  $('pcbClear').click();
  assert.ok($('pcbFab').disabled);
  $('pcbUndo').click();
  assert.equal(CS.serialize(), routed);
  $('pcbRedo').click();
  assert.equal(CS.state.pcb.tracks.length, 0);
  $('pcbUndo').click();
  $('pcbDone').click();
  assert.equal(CS.pcb.isOpen(), false);
  assert.ok(await answer(CS.ui.newProject(), 'Discard'));
  assert.equal(CS.state.pcb, undefined);
  CS.deserialize(routed);
  assert.equal(CS.serialize(), routed);
  const bad = JSON.parse(routed);
  bad.pcb.tracks[0].width = -1;
  assert.throws(() => CS.deserialize(bad), /PCB/);
  assert.equal(CS.serialize(), routed);
});

test('Gerber 與鑽孔檔逐點核對，銅線端點同座標，錯線、越界與未知封裝不能送出', async t => {
  const { CS } = await boot(t);
  await CS.project.demo();
  const pcb = CS.pcb, parts = pcb.parts(), b = pcb.layout(parts);
  assert.throws(() => pcb.fabrication(b));
  b.tracks = pcb.autoRoute(b, pcb.inspect(b, parts), 0.4);
  const model = pcb.inspect(b), files = pcb.fabrication(b);
  assert.equal(files.size, 6);
  const coords = p => 'X' + Math.round(p.x * 1e6) + 'Y' + Math.round((b.height - p.y) * 1e6);
  for (const [file, text] of files) {
    if (file.endsWith('.drl')) {
      assert.match(text, /^M48\n/);
      assert.match(text, /M30\n$/);
      for (const pin of model.pads)
        assert.ok(text.includes('X' + pin.x.toFixed(5) + 'Y' + (b.height - pin.y).toFixed(5)));
    } else {
      assert.match(text, /%FSLAX46Y46\*%/);
      assert.match(text, /M02\*\n$/);
      if (file.includes('Edge_Cuts')) assert.equal(text.split('D01*').length, 5);
      else for (const pin of model.pads) assert.ok(text.includes(coords(pin) + 'D03*'));
    }
  }
  for (const s of model.segments)
    assert.ok(files.get('circuit-B_Cu.gbr').includes(coords(s.a) + 'D02*\n' + coords(s.b) + 'D01*'));
  const archive = await CS.zip.write(files);
  const read = await CS.zip.read(archive);
  for (const [name, data] of files) assert.equal(new TextDecoder().decode(read.get(name)), data);
  b.tracks[0].via = [[1, 1000]];
  assert.throws(() => pcb.fabrication(b));
  b.tracks[0].a = 'deleted:1';
  assert.deepEqual(Array.from(pcb.inspect(b).invalidTracks), [0]);
  CS.deserialize({ comps: [{ type: 'l298n', id: 'u', x: 0, y: 0 }] });
  assert.throws(() => pcb.fabrication(pcb.layout(pcb.parts())), /external header/);
});

test('壓縮檔保留中文及二進位，拒絕損毀資料與相對路徑', async t => {
  const { CS } = await boot(t);
  const zip = await CS.zip.write(new Map([['測試/接線.json', '麵包板'], ['second', new Uint8Array([1, 2, 0, 255])]]));
  const files = await CS.zip.read(zip);
  assert.equal(new TextDecoder().decode(files.get('測試/接線.json')), '麵包板');
  assert.deepEqual(Array.from(files.get('second')), [1, 2, 0, 255]);
  await assert.rejects(CS.zip.write(new Map([['../out', 'x']])));
  zip[30 + new TextEncoder().encode('測試/接線.json').length + 1] ^= 1;
  await assert.rejects(CS.zip.read(zip));
  await assert.rejects(CS.zip.read(zip.subarray(0, zip.length - 30)));
});

test('English UI covers native menus, the simulator, and layout tools without rewriting user content', async t => {
  const { CS, $, w, answer } = await boot(t);
  const han = /\p{Script=Han}/u;
  const english = () => {
    assert.doesNotMatch(w.document.body.textContent, han);
    for (const el of w.document.querySelectorAll('[title], [aria-label], [placeholder], [label]'))
      for (const name of ['title', 'aria-label', 'placeholder', 'label'])
        assert.doesNotMatch(el.getAttribute(name) || '', han);
  };
  assert.equal(w.document.documentElement.lang, 'en');
  assert.equal($('projectName').textContent, 'Untitled');
  assert.doesNotMatch(read('app/Info.plist'), han);
  assert.doesNotMatch(read('app/main.swift').replace(/^\s*\/\/.*$/gm, ''), han);
  english();
  await CS.sim.run();
  english();
  await CS.project.demo();
  $('btnSchematic').click();
  english();
  $('btnSchPCB').click();
  $('pcbAuto').click();
  english();
  $('pcbDone').click();
  await answer(CS.ui.newProject(), 'Discard');
  const project = { comps: [], code: '// 自訂內容' };
  CS.deserialize(project);
  assert.equal(JSON.parse(CS.serialize()).code, project.code);
});
