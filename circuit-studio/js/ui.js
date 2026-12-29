'use strict';
/* ============ Circuit Studio — ui.js: 元件庫、屬性面板、工具列 ============ */
(function (CS) {
  const ui = CS.ui = {};
  const $ = id => document.getElementById(id);

  /* ---------- 元件庫 ---------- */
  function buildPalette() {
    const body = $('paletteBody');
    // 卡片使用短標示，完整規格仍保留在搜尋、提示與屬性面板。
    const summary = {
      uno: 'ATmega328P', nano: 'V3', mega: '2560 R3', breadboard: '830 points', perfboard: 'KT series',
      transistor: 'TO-92 / TO-126', l298n: 'L298N', abp: 'SSC 060MDAA5', led: '5 mm',
      vcm: 'VCM', airpump: '370 series', capacitor: 'Polar / ceramic', resistor: 'Axial', header: '2.54 mm',
      lcd1602: 'I²C · 16 × 2', lcd2004: 'I²C · 20 × 4', keypad: 'Membrane', psu: '0–24 V DC'
    };
    body.innerHTML = '';
    for (const cat of CS.categories) {
      const defs = Object.values(CS.Components).filter(d => d.category === cat.id);
      if (!defs.length) continue;
      const catEl = document.createElement('div');
      catEl.className = 'pal-cat';
      catEl.innerHTML = `<h3>${cat.name}</h3>`;
      const grid = document.createElement('div');
      grid.className = 'pal-items';
      catEl.appendChild(grid);
      for (const def of defs) {
        const item = document.createElement('div');
        item.className = 'pal-item';
        item.title = `${def.name} — Drag onto the canvas`;
        item.dataset.search = [def.name, def.type, def.sub, cat.name, summary[def.type]].join(' ').toLowerCase();
        if (def.sub) item.title += ' · ' + def.sub;
        const sz = def.dynSize ? def.dynSize(def.defaultProps) : def;
        const pad = Math.max(sz.w, sz.h) * .06 + 4;
        const svg = document.createElementNS(CS.SVGNS, 'svg');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('viewBox', `${-pad} ${-pad} ${sz.w + pad * 2} ${sz.h + pad * 2}`);
        const g = CS.G(svg);
        def.draw(g, JSON.parse(JSON.stringify(def.defaultProps || {})), null);
        item.appendChild(svg);
        const nm = document.createElement('div');
        nm.className = 'nm'; nm.textContent = def.name;
        item.appendChild(nm);
        if (def.sub) {
          const sub = document.createElement('div');
          sub.className = 'sub'; sub.textContent = summary[def.type] || def.sub;
          item.appendChild(sub);
        }
        item.addEventListener('pointerdown', ev => {
          if (ev.button !== 0) return;
          ev.preventDefault();
          $('canvas').focus({ preventScroll: true });
          CS.editor.beginPlace(def.type, ev);
        });
        grid.appendChild(item);
      }
      body.appendChild(catEl);
    }
  }

  function filterPalette() {
    const text = $('componentSearch').value.trim().toLowerCase();
    let found = false;
    for (const group of $('paletteBody').children) {
      let any = false;
      for (const card of group.querySelectorAll('.pal-item')) {
        card.hidden = !card.dataset.search.includes(text);
        if (!card.hidden) any = true;
      }
      group.hidden = !any;
      if (any) found = true;
    }
    $('paletteBody').scrollTop = 0;
    $('noResults').hidden = found;
  }
  ui.resetSearch = () => { $('componentSearch').value = ''; filterPalette(); };

  /* ---------- 屬性面板 ---------- */
  ui.setSimControls = function (running) {
    // 模擬時只允許調整不影響接腳、拓撲的即時參數。
    $('propPanel').querySelectorAll('select, input:not([type="range"]), button')
      .forEach(control => { control.disabled = running; });
  };

  ui.showProps = function (target, isWire) {
    buildProps(target, isWire);
    ui.setSimControls(CS.sim.isRunning());
  };

  function buildProps(target, isWire) {
    const panel = $('propPanel');
    // 點選元件／跳線時自動切到「屬性」分頁（滑桿等控制都在這裡）
    if (target) {
      document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === 'props'));
      document.querySelectorAll('.tab-page').forEach(p => p.classList.toggle('active', p.id === 'tab-props'));
    }
    if (!target) {
      const count = $('compLayer').querySelectorAll('.selected').length +
        $('wireLayer').querySelectorAll('.selected').length;
      const title = count > 1 ? count + ' items selected' : 'Nothing selected';
      panel.innerHTML = '<div class="empty-hint"><svg class="icon" viewBox="0 0 28 28" aria-hidden="true">' +
        '<path d="M10 22H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3h13a3 3 0 0 1 3 3v4" stroke-dasharray="3 3"/>' +
        '<path d="M12 12l13 5-5.3 2.7L17 25z" fill="#e2eee6"/></svg><strong>' + title +
        '</strong>Select a part or wire<br>to edit its properties.</div>';
      return;
    }
    panel.innerHTML = '';

    if (isWire) {
      const w = target;
      panel.appendChild(el('div', 'prop-title', 'Jumper wire'));
      panel.appendChild(el('div', 'prop-sub', wireDesc(w)));
      const row = el('div', 'prop-row');
      row.appendChild(el('label', null, 'Color'));
      const sw = document.createElement('div');
      sw.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap';
      for (const c of CS.editor.WIRE_COLORS) {
        const b = document.createElement('button');
        b.className = 'swatch' + (w.color === c ? ' active' : '');
        b.style.background = c;
        describeColor(b, c, w.color === c);
        b.onclick = () => { w.color = c; CS.editor.refreshWire(w); ui.showProps(w, true); };
        sw.appendChild(b);
      }
      row.appendChild(sw);
      panel.appendChild(row);
      const solderRow = el('div', 'prop-row chk');
      const scb = document.createElement('input');
      scb.type = 'checkbox';
      scb.checked = !!w.solder;
      scb.onchange = () => {
        w.solder = scb.checked;
        if (w.solder) { w.route = null; w.bend = 0; }
        CS.editor.refreshWire(w);
        ui.showProps(w, true);
      };
      solderRow.appendChild(scb);
      solderRow.appendChild(el('label', null, 'Show as a straight solder bridge'));
      panel.appendChild(solderRow);

      const acts = el('div', 'prop-actions');
      if (w.route)
        acts.appendChild(btn('Use curved wire', () => { CS.editor.clearWireRoute(w); ui.showProps(w, true); }));
      else
        acts.appendChild(btn('Route around parts', () => { CS.editor.routeWire(w); ui.showProps(w, true); }));
      acts.appendChild(btn('Straighten', () => { w.bend = 0; w.route = null; CS.editor.refreshWire(w); ui.showProps(w, true); }));
      acts.appendChild(btn('Delete wire', () => CS.editor.deleteSelection(), 'danger'));
      panel.appendChild(acts);
      return;
    }

    const inst = target, def = CS.defOf(inst);
    panel.appendChild(el('div', 'prop-title', def.name));
    panel.appendChild(el('div', 'prop-sub', (def.sub || '') + ` · Rotation ${inst.rot || 0}°`));

    const schema = def.propSchema ? def.propSchema(inst) : [];
    for (const f of schema) panel.appendChild(fieldRow(inst, f));

    const acts = el('div', 'prop-actions');
    acts.appendChild(btn('Rotate 90° (R)', () => CS.editor.rotateSelection()));
    acts.appendChild(btn('Duplicate (⌘D)', () => CS.editor.duplicateSelection()));
    acts.appendChild(btn('Delete (Del)', () => CS.editor.deleteSelection(), 'danger'));
    panel.appendChild(acts);

    // Pinout（腳位多的元件僅顯示提示）
    const pins = CS.pinsOf(inst);
    if (pins.length <= 24) {
      const tbl = document.createElement('table');
      tbl.className = 'pin-table';
      tbl.innerHTML = '<caption>Pinout</caption>';
      for (const p of pins) {
        const tr = document.createElement('tr');
        tr.innerHTML = `<td>${p.id}</td><td>${p.name || ''}</td>`;
        tbl.appendChild(tr);
      }
      panel.appendChild(tbl);
    } else {
      panel.appendChild(el('div', 'prop-sub', `${pins.length} pins. Hover over a pin to see its name and connections.`));
    }
  }

  function wireDesc(w) {
    const nm = ref => {
      const c = CS.getComp(ref.c);
      return c ? `${CS.defOf(c).name}·${ref.p}` : '?';
    };
    return `${nm(w.a)} ⟷ ${nm(w.b)}`;
  }

  function fieldRow(inst, f) {
    const row = el('div', 'prop-row' + (f.type === 'check' ? ' chk' : ''));
    const apply = () => {
      // 模擬中僅就地重繪（不重建元素、不寫入歷史），避免破壞 LCD 等模擬綁定
      if (document.body.classList.contains('simulating')) {
        CS.invalidatePins(inst);
        liveRedraw(inst);
        CS.project.changed();
        return;
      }
      CS.editor.onPropsChanged(inst);
    };

    if (f.type === 'check') {
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.checked = !!inst.props[f.key];
      cb.onchange = () => { inst.props[f.key] = cb.checked; apply(); };
      row.appendChild(cb);
      row.appendChild(el('label', null, f.label));
      return row;
    }

    row.appendChild(el('label', null, f.label));

    if (f.type === 'select') {
      const sel = document.createElement('select');
      for (const [v, lb] of f.options) {
        const o = document.createElement('option');
        o.value = v; o.textContent = lb;
        if (String(inst.props[f.key]) === String(v)) o.selected = true;
        sel.appendChild(o);
      }
      sel.onchange = () => {
        const raw = sel.value;
        // 數字型選項存為數字，其餘（如 0x27、male、EBC）維持字串
        inst.props[f.key] = String(Number(raw)) === raw ? Number(raw) : raw;
        apply();
        ui.showProps(inst);   // 型號預設可能連動其他欄位（如洞洞板孔數），重新整理面板
      };
      row.appendChild(sel);
    } else if (f.type === 'eng') {
      const inp = document.createElement('input');
      inp.type = 'text';
      const unit = f.unit || '';
      function displayValue() {
        const v = inst.props[f.key], formatted = CS.engFmt(v, unit);
        return CS.parseEng(formatted, unit) === v ? formatted : String(v) + ' ' + unit;
      }
      inp.value = displayValue();
      inp.onchange = () => {
        const v = CS.parseEng(inp.value, unit);
        if (Number.isFinite(v) && v >= 0) {
          if (inst.props[f.key] !== v) { inst.props[f.key] = v; apply(); }
        } else {
          ui.toast('Invalid value. Restored ' + displayValue());
        }
        inp.value = displayValue();
      };
      inp.onkeydown = e => {
        if (e.isComposing) return;
        if (e.key === 'Escape') inp.value = displayValue();
        if (e.key === 'Enter' || e.key === 'Escape') inp.blur();
      };
      row.appendChild(inp);
    } else if (f.type === 'int') {
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = f.min; inp.max = f.max; inp.step = 1;
      inp.value = inst.props[f.key];
      inp.onchange = () => {
        inst.props[f.key] = CS.clamp(parseInt(inp.value, 10) || f.min, f.min, f.max);
        apply();
      };
      row.appendChild(inp);
    } else if (f.type === 'range') {
      const wrap = document.createElement('div');
      const inp = document.createElement('input');
      inp.type = 'range'; inp.min = f.min; inp.max = f.max; inp.step = f.step || 1;
      inp.value = inst.props[f.key];
      const val = el('span', 'range-val', String(inst.props[f.key]));
      inp.oninput = () => {
        inst.props[f.key] = parseFloat(inp.value);
        val.textContent = inp.value;
        // 滑桿即時更新畫面但不寫入歷史（放開才 commit）
        CS.invalidatePins(inst);
        liveRedraw(inst);
      };
      inp.onchange = () => apply();
      wrap.appendChild(inp); wrap.appendChild(val);
      row.appendChild(wrap);
    } else {  // text
      const inp = document.createElement('input');
      inp.type = 'text';
      inp.value = inst.props[f.key] || '';
      inp.onchange = () => { inst.props[f.key] = inp.value; apply(); };
      row.appendChild(inp);
    }
    return row;
  }

  function liveRedraw(inst) {
    const g = CS.editor.compEl(inst.id);
    if (!g) return;
    // 就地重畫（不進歷史）：清空後重繪
    const cls = g.getAttribute('class');
    g.innerHTML = '';
    CS.defOf(inst).draw(g, inst.props, inst);
    const def = CS.defOf(inst);
    const sz = def.dynSize ? def.dynSize(inst.props) : def;
    CS.RR(g, -3, -3, sz.w + 6, sz.h + 6, 5, { class: 'sel-box' });
    for (const p of CS.pinsOf(inst)) CS.C(g, p.x, p.y, 4.3, { class: 'pin', 'data-pin': p.id });
    g.setAttribute('class', cls);
  }

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function btn(label, fn, extraCls) {
    const b = document.createElement('button');
    b.textContent = label;
    if (extraCls) b.className = extraCls;
    b.onclick = fn;
    return b;
  }

  function describeColor(button, color, active) {
    const labels = ['Red', 'Black', 'Yellow', 'Green', 'Blue', 'Orange', 'White', 'Purple', 'Brown', 'Gray'];
    button.title = labels[CS.editor.WIRE_COLORS.indexOf(color)] || color;
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-pressed', String(active));
  }

  /* ---------- 跳線顏色列 ---------- */
  function buildWireColors() {
    const box = $('wireColors');
    for (const c of CS.editor.WIRE_COLORS) {
      const b = document.createElement('button');
      b.className = 'swatch' + (c === CS.editor.wireColor ? ' active' : '');
      b.style.background = c;
      describeColor(b, c, CS.editor.wireColor === c);
      b.onclick = () => {
        CS.editor.wireColor = c;
        box.querySelectorAll('.swatch').forEach(s => {
          s.classList.toggle('active', s === b);
          s.setAttribute('aria-pressed', String(s === b));
        });
      };
      box.appendChild(b);
    }
  }

  /* ---------- 場景異動（供編輯器回呼）---------- */
  ui.onSceneChanged = function () {
    $('canvasHint').hidden = CS.state.comps.length > 0 || !!$('codeEditor').value;
    const sel = $('simBoard');
    const cur = sel.value;
    sel.innerHTML = '';
    const boards = CS.state.comps.filter(c => ['uno', 'mega', 'nano'].includes(c.type));
    if (!boards.length) {
      const o = document.createElement('option');
      o.value = ''; o.textContent = 'No board';
      sel.appendChild(o);
      return;
    }
    boards.forEach((b, i) => {
      const o = document.createElement('option');
      o.value = b.id;
      o.textContent = `${CS.defOf(b).name} #${i + 1}`;
      sel.appendChild(o);
    });
    if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
    CS.sim.clearResolvedError();
  };

  /* ---------- 提示 ---------- */
  let toastTimer = null;
  ui.toast = function (msg) {
    const t = $('toast');
    const host = CS.pcb?.isOpen() ? $('pcbDialog') : $('schModal').hidden ? $('canvasWrap') : $('schModal');
    if (t.parentElement !== host) host.appendChild(t);
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.hidden = true, 2400);
  };

  /* ---------- 綁定 ---------- */
  ui.init = function () {
    buildPalette();
    buildWireColors();
    $('componentSearch').oninput = filterPalette;
    $('btnDemo').onclick = () => CS.project.demo();
    const exports = $('exportMenu');
    document.addEventListener('click', e => {
      if (!exports.contains(e.target) || e.target.closest('button')) exports.open = false;
    });
    document.addEventListener('focusin', e => {
      if (!exports.contains(e.target)) exports.open = false;
    });
    exports.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      exports.open = false;
      exports.querySelector('summary').focus();
    });

    // 分頁
    document.querySelectorAll('.tab').forEach(tab => {
      tab.onclick = () => {
        document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t === tab));
        document.querySelectorAll('.tab-page').forEach(p =>
          p.classList.toggle('active', p.id === 'tab-' + tab.dataset.tab));
      };
    });

    $('btnExportSVG').onclick = () => { CS.dl('circuit.svg', CS.editor.exportSVG(), 'image/svg+xml'); ui.toast('SVG ready'); };
    $('btnExportPNG').onclick = () => CS.editor.exportPNG(b => { CS.dl('circuit.png', b); ui.toast('PNG ready'); });
    $('btnShot').onclick = () => {
      const d = new Date(), pad = n => String(n).padStart(2, '0');
      CS.editor.screenshot(b => {
        CS.dl(`screenshot-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`, b);
        ui.toast('Image captured');
      });
    };

    $('btnUndo').onclick = () => CS.editor.undo();
    $('btnRedo').onclick = () => CS.editor.redo();
    $('btnRotate').onclick = () => CS.editor.rotateSelection();
    $('btnDelete').onclick = () => CS.editor.deleteSelection();
    $('btnTidy').onclick = () => {
      const n = CS.editor.tidyWires();
      ui.toast(n ? `Routed ${n} ${n === 1 ? 'wire' : 'wires'}. Drag a wire to reshape it.` : 'No wires to tidy');
    };

    $('btnSchematic').onclick = () => {
      if (!CS.state.comps.filter(c => c.type !== 'breadboard' && c.type !== 'perfboard').length)
        return ui.toast('Add a part to the canvas first.');
      CS.schematic.open();
    };
    $('btnSchClose').onclick = () => CS.schematic.close();
    $('btnSchMode').onclick = () => CS.schematic.toggleMode();
    $('chkSchNames').onchange = e => { CS.schematic.showNames = e.target.checked; CS.schematic.open(); };
    $('btnSchSVG').onclick = () => { CS.schematic.exportSVG(); ui.toast('Schematic SVG ready'); };
    $('btnSchPNG').onclick = () => { CS.schematic.exportPNG(); ui.toast('Schematic PNG ready'); };
    $('schModal').addEventListener('pointerdown', e => { if (e.target.id === 'schModal') CS.schematic.close(); });

    $('btnZoomIn').onclick = () => CS.editor.zoomAt(1.25);
    $('btnZoomOut').onclick = () => CS.editor.zoomAt(0.8);
    $('btnZoomFit').onclick = () => CS.editor.fit();

    $('btnSimRun').onclick = () => CS.sim.run();
    $('btnSimStop').onclick = () => CS.sim.stop();
    $('btnSimRun2').onclick = () => CS.sim.run();
    $('btnSimStop2').onclick = () => CS.sim.stop();
    $('btnSerialClear').onclick = () => $('serialMon').textContent = '';
    const sendSerial = () => {
      const inp = $('serialInput');
      if (!inp.value) return;
      if (CS.sim.serialSend(inp.value)) inp.value = '';
    };
    $('btnSerialSend').onclick = sendSerial;
    $('serialInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendSerial(); });
    CS.sim.autoPower = $('chkAutoPower').checked;
    $('chkAutoPower').onchange = e => {
      CS.sim.autoPower = e.target.checked;
      ui.toast(e.target.checked ? 'Auto power on. Unconnected modules receive simulated power.' : 'Auto power off. Modules now use the wired supply.');
    };

    $('simExample').onchange = e => {
      const key = e.target.value;
      e.target.value = '';
      if (key === 'demo') CS.project.demo();
      else if (key) CS.project.replaceCode(CS.sim.EXAMPLES[key], 'Example sketch');
    };
    $('btnLoadIno').onclick = () => $('fileIno').click();
    $('fileIno').onchange = e => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) CS.project.importCode(f);
    };
  };

})(window.CS);
