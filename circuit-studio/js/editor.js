'use strict';
/* ============ Circuit Studio — editor.js: 畫布互動核心 ============ */
(function (CS) {
  const { E, G, T, RR, C, L, P } = CS;

  const ed = CS.editor = {};
  let svg, viewport, layGrid, layZ0, layZ1, layWire, layOver;
  let view = { tx: 80, ty: 60, s: 1 };
  let compEls = new Map(), wireEls = new Map();
  let selection = new Set();            // 'c|id' 或 'w|id'
  let clipboard = [];
  let history = [], hi = -1;
  let spaceDown = false, simOn = false;
  let hoverNetId = null;

  ed.wireColor = '#e03131';
  ed.WIRE_COLORS = ['#e03131', '#1d1f24', '#f2b13c', '#2f9e4f', '#2e6de6', '#f27f3c', '#f5f7fa', '#8f4fd1', '#7a4a2b', '#8a939e'];

  /* ---------- 座標與檢視 ---------- */
  const sizeOf = inst => {
    const def = CS.defOf(inst);
    return def.dynSize ? def.dynSize(inst.props) : { w: def.w, h: def.h };
  };

  function s2w(ev) {
    const r = svg.getBoundingClientRect();
    return [(ev.clientX - r.left - view.tx) / view.s, (ev.clientY - r.top - view.ty) / view.s];
  }

  function applyView() {
    viewport.setAttribute('transform', `translate(${view.tx} ${view.ty}) scale(${view.s})`);
    document.getElementById('zoomLabel').textContent = Math.round(view.s * 100) + '%';
  }

  ed.zoomAt = function (f, cx, cy) {
    const r = svg.getBoundingClientRect();
    cx = cx === undefined ? r.width / 2 : cx; cy = cy === undefined ? r.height / 2 : cy;
    const ns = CS.clamp(view.s * f, 0.15, 6);
    view.tx = cx - (cx - view.tx) * (ns / view.s);
    view.ty = cy - (cy - view.ty) * (ns / view.s);
    view.s = ns;
    applyView();
  };

  function componentBounds(components) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of components) {
      const b = CS.compWorldBounds(c);
      x0 = Math.min(x0, b.x0); y0 = Math.min(y0, b.y0);
      x1 = Math.max(x1, b.x1); y1 = Math.max(y1, b.y1);
    }
    return { x0, y0, x1, y1 };
  }

  ed.fit = function () {
    if (!CS.state.comps.length) { view = { tx: 80, ty: 60, s: 1 }; applyView(); return; }
    const { x0, y0, x1, y1 } = componentBounds(CS.state.comps);
    const r = svg.getBoundingClientRect(), pad = 74;
    const s = CS.clamp(Math.min((r.width - pad * 2) / (x1 - x0 + 1), (r.height - pad * 2) / (y1 - y0 + 1)), 0.15, 2.5);
    view.s = s;
    view.tx = (r.width - (x1 + x0) * s) / 2;
    view.ty = (r.height - (y1 + y0) * s) / 2;
    applyView();
  };

  /* ---------- 建構 ---------- */
  ed.init = function () {
    svg = document.getElementById('canvas');
    CS.installDefs(svg);
    // 網格 pattern
    const defs = svg.querySelector('defs');
    const pat = E(defs, 'pattern', {
      id: 'gridPat', width: 20, height: 20, x: -5, y: -5, patternUnits: 'userSpaceOnUse'
    });
    C(pat, 5, 5, .9, { class: 'major', fill: '#ccd4c9' });
    for (const [x, y] of [[15, 5], [5, 15], [15, 15]])
      C(pat, x, y, .55, { class: 'minor', fill: '#e0e4dc' });

    viewport = G(svg, { id: 'viewport' });
    layGrid = G(viewport);
    RR(layGrid, -20000, -20000, 40000, 40000, 0, { fill: 'url(#gridPat)' });
    const comps = G(viewport, { id: 'compLayer' });
    layZ0 = G(comps); layZ1 = G(comps);
    layWire = G(viewport, { id: 'wireLayer' });
    layOver = G(viewport, { id: 'overlayLayer' });
    applyView();
    bindEvents();
    commit(true);
  };

  function buildComp(inst) {
    const old = compEls.get(inst.id);
    if (old) old.remove();
    const g = G(null, { class: 'comp', 'data-id': inst.id });
    CS.defOf(inst).draw(g, inst.props, inst);
    const sz = sizeOf(inst);
    RR(g, -3, -3, sz.w + 6, sz.h + 6, 5, { class: 'sel-box' });
    // 接腳互動層
    for (const p of CS.pinsOf(inst))
      C(g, p.x, p.y, 4.3, { class: 'pin', 'data-pin': p.id });
    (CS.defOf(inst).zLayer === 0 ? layZ0 : layZ1).appendChild(g);
    compEls.set(inst.id, g);
    setTransform(inst);
    if (selection.has('c|' + inst.id)) g.classList.add('selected');
    return g;
  }

  function setTransform(inst) {
    const g = compEls.get(inst.id);
    if (g) g.setAttribute('transform', `translate(${inst.x} ${inst.y}) rotate(${inst.rot || 0})`);
  }

  function roundedOrtho(pts) {
    let d = `M ${pts[0][0]} ${pts[0][1]}`;
    for (let i = 1; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i - 1], [bx, by] = pts[i], [cx, cy] = pts[i + 1];
      const l1 = Math.hypot(bx - ax, by - ay) || 1, l2 = Math.hypot(cx - bx, cy - by) || 1;
      const r = Math.min(6, l1 / 2, l2 / 2);
      d += ` L ${bx - (bx - ax) / l1 * r} ${by - (by - ay) / l1 * r}`
         + ` Q ${bx} ${by} ${bx + (cx - bx) / l2 * r} ${by + (cy - by) / l2 * r}`;
    }
    return d + ` L ${pts[pts.length - 1][0]} ${pts[pts.length - 1][1]}`;
  }

  function wireD(w) {
    const A = CS.pinWorldPos(CS.getComp(w.a.c), w.a.p);
    const B = CS.pinWorldPos(CS.getComp(w.b.c), w.b.p);
    if (!A || !B) return null;
    if (isSolder(w)) return `M ${A[0]} ${A[1]} L ${B[0]} ${B[1]}`;
    // 自動佈線路徑（端點仍吻合腳位時才用；拖曳中先回退為曲線）
    if (w.route && w.route.length >= 2) {
      const r0 = w.route[0], rn = w.route[w.route.length - 1];
      if (Math.abs(r0[0] - A[0]) < .6 && Math.abs(r0[1] - A[1]) < .6 &&
          Math.abs(rn[0] - B[0]) < .6 && Math.abs(rn[1] - B[1]) < .6)
        return roundedOrtho(w.route);
    }
    const dx = B[0] - A[0], dy = B[1] - A[1];
    const dist = Math.hypot(dx, dy) || 1;
    const nx = -dy / dist, ny = dx / dist;
    let ox, oy;
    if (w.bend) { ox = nx * w.bend; oy = ny * w.bend; }
    else { ox = 0; oy = Math.min(26, 10 + dist * .1); }
    const c1 = [A[0] + dx * .3 + ox, A[1] + dy * .3 + oy];
    const c2 = [A[0] + dx * .7 + ox, A[1] + dy * .7 + oy];
    return `M ${A[0]} ${A[1]} C ${c1[0]} ${c1[1]} ${c2[0]} ${c2[1]} ${B[0]} ${B[1]}`;
  }

  // 焊接走線為使用者在跳線屬性中手動選擇（預設一律為彩色跳線）
  function isSolder(w) { return !!w.solder; }

  function buildWire(w) {
    const old = wireEls.get(w.id);
    if (old) old.remove();
    const g = G(layWire, { class: 'wire' + (isSolder(w) ? ' solder' : ''), 'data-id': w.id });
    const d = wireD(w);
    if (!d) return;
    if (isSolder(w)) {
      P(g, d, { class: 'casing', fill: 'none', stroke: '#5d5148', 'stroke-width': 7 });
      P(g, d, { class: 'core', fill: 'none', stroke: '#c8ced6', 'stroke-width': 4.6 });
      P(g, d, { class: 'gloss', fill: 'none', stroke: 'rgba(255,255,255,.4)', 'stroke-width': 1.4 });
    } else {
      P(g, d, { class: 'casing', fill: 'none', stroke: '#000', 'stroke-width': 5.4 });
      P(g, d, { class: 'core', fill: 'none', stroke: w.color, 'stroke-width': 3.4 });
      P(g, d, { class: 'gloss', fill: 'none', stroke: 'rgba(255,255,255,.4)', 'stroke-width': 1.2, transform: 'translate(0 -0.7)' });
    }
    P(g, d, { class: 'hit', stroke: 'rgba(0,0,0,0)', 'stroke-width': 11, fill: 'none' });
    const A = CS.pinWorldPos(CS.getComp(w.a.c), w.a.p);
    const B = CS.pinWorldPos(CS.getComp(w.b.c), w.b.p);
    [A, B].forEach(pt => C(g, pt[0], pt[1], 2.7, { fill: 'url(#gMetal)', stroke: '#5b636d', 'stroke-width': .7, 'pointer-events': 'none' }));
    wireEls.set(w.id, g);
    if (selection.has('w|' + w.id)) g.classList.add('selected');
  }

  function updateWiresFor(compId) {
    for (const w of CS.state.wires)
      if (w.a.c === compId || w.b.c === compId) buildWire(w);
  }

  ed.renderAll = function () {
    compEls.forEach(el => el.remove()); compEls.clear();
    wireEls.forEach(el => el.remove()); wireEls.clear();
    layOver.innerHTML = '';
    selection.clear();
    document.getElementById('stInfo').textContent = '';
    for (const c of CS.state.comps) buildComp(c);
    for (const w of CS.state.wires) buildWire(w);
    CS.rebuildNets();
    updateCommands();
    CS.ui && CS.ui.onSceneChanged();
    CS.ui && CS.ui.showProps(null);
  };

  /* ---------- 狀態異動 ---------- */
  function serializeNoCode() {
    const j = JSON.parse(CS.serialize()); delete j.code; return JSON.stringify(j);
  }

  function updateCommands() {
    document.getElementById('btnUndo').disabled = simOn || hi <= 0;
    document.getElementById('btnRedo').disabled = simOn || hi >= history.length - 1;
    document.getElementById('btnDelete').disabled = simOn || !selection.size;
    document.getElementById('btnRotate').disabled = simOn || ![...selection].some(s => s.startsWith('c|'));
    document.getElementById('btnTidy').disabled = simOn || !CS.state.wires.some(w => !isSolder(w));
  }

  // 此時呼叫端已換好 CS.state。新檔本身只建立歷史起點，不覆寫上次的草稿。
  ed.resetProject = function () {
    ed.cancelInteraction();
    clipboard = [];
    history = [serializeNoCode()];
    hi = 0;
    ed.renderAll();
    ed.fit();
  };

  function commit(init) {
    if (simOn) return;
    const snap = serializeNoCode();
    if (snap === history[hi]) return;
    CS.rebuildNets();
    history.splice(hi + 1);
    history.push(snap);
    if (history.length > 120) history.shift();
    hi = history.length - 1;
    updateCommands();
    if (!init) CS.project.changed();
    CS.ui && CS.ui.onSceneChanged();
  }
  ed.commit = commit;

  function canEdit() {
    return !simOn && !CS.schematic.isOpen() && !document.getElementById('projectDialog')?.open;
  }
  ed.undo = function () { if (canEdit() && hi > 0) restore(hi - 1); };
  ed.redo = function () { if (canEdit() && hi < history.length - 1) restore(hi + 1); };
  function restore(index) {
    ed.cancelInteraction();
    CS.deserialize(history[index]);
    hi = index;
    ed.renderAll();
    CS.project.changed();
  }

  ed.addComp = function (type, wx, wy, noCommit) {
    if (!canEdit()) return;
    const def = CS.Components[type];
    const inst = {
      id: CS.newId(), type,
      x: CS.snap(wx), y: CS.snap(wy), rot: 0,
      props: JSON.parse(JSON.stringify(def.defaultProps || {}))
    };
    CS.state.comps.push(inst);
    buildComp(inst);
    if (!noCommit) { commit(); selectOnly('c|' + inst.id); }
    return inst;
  };

  ed.deleteSelection = function () {
    if (!selection.size || !canEdit()) return;
    ed.cancelInteraction();
    const compIds = [...selection].filter(s => s.startsWith('c|')).map(s => s.slice(2));
    const wireIds = new Set([...selection].filter(s => s.startsWith('w|')).map(s => s.slice(2)));
    for (const w of CS.state.wires)
      if (compIds.includes(w.a.c) || compIds.includes(w.b.c)) wireIds.add(w.id);
    CS.state.wires = CS.state.wires.filter(w => !wireIds.has(w.id));
    CS.state.comps = CS.state.comps.filter(c => !compIds.includes(c.id));
    wireIds.forEach(id => { const el = wireEls.get(id); el && el.remove(); wireEls.delete(id); });
    compIds.forEach(id => { const el = compEls.get(id); el && el.remove(); compEls.delete(id); });
    selectOnly(null);
    ed.rerouteAll();
    commit();
  };

  ed.rotateSelection = function () {
    if (!canEdit()) return;
    const insts = selectedComponents();
    if (!insts.length) return;

    // 選取單一底板時：板上元件繞板中心一起公轉，保持插接關係
    let carried = [], bcx = 0, bcy = 0;
    if (insts.length === 1 && CS.defOf(insts[0]).zLayer === 0) {
      const bb = CS.compWorldBounds(insts[0]);
      bcx = (bb.x0 + bb.x1) / 2; bcy = (bb.y0 + bb.y1) / 2;
      carried = pluggedComps(insts[0]);
    }

    const spin = inst => {
      const sz = sizeOf(inst);
      const [ox, oy] = CS.rotP(sz.w / 2, sz.h / 2, inst.rot || 0);
      const cx = inst.x + ox, cy = inst.y + oy;
      inst.rot = ((inst.rot || 0) + 90) % 360;
      return [cx, cy, sz];
    };
    const placeAt = (inst, cx, cy, sz) => {
      const [nx, ny] = CS.rotP(sz.w / 2, sz.h / 2, inst.rot);
      inst.x = CS.snap(cx - nx); inst.y = CS.snap(cy - ny);
      setTransform(inst);
      updateWiresFor(inst.id);
    };

    for (const inst of insts) {
      const [cx, cy, sz] = spin(inst);
      placeAt(inst, cx, cy, sz);
    }
    for (const inst of carried) {
      const [cx, cy, sz] = spin(inst);
      // 中心繞板心順時針 90°
      placeAt(inst, bcx - (cy - bcy), bcy + (cx - bcx), sz);
    }
    ed.rerouteAll();
    commit();
    notifyProps();
  };

  function selectedComponents() {
    return [...selection].filter(s => s.startsWith('c|')).map(s => CS.getComp(s.slice(2))).filter(Boolean);
  }

  function copyComponent({ type, x, y, rot, props }) {
    return { type, x, y, rot, props: JSON.parse(JSON.stringify(props)) };
  }

  function insertCopies(sources, dx, dy) {
    if (!sources.length) return;
    selection.clear();
    for (const src of sources) {
      const inst = copyComponent(src);
      inst.id = CS.newId();
      inst.x += dx;
      inst.y += dy;
      CS.state.comps.push(inst);
      buildComp(inst);
      selection.add('c|' + inst.id);
    }
    updateSelVisuals();
    commit();
    notifyProps();
  }

  ed.duplicateSelection = function () {
    if (canEdit()) insertCopies(selectedComponents(), 20, 20);
  };

  ed.copySelection = function () {
    clipboard = selectedComponents().map(copyComponent);
  };
  ed.paste = function () {
    if (!clipboard.length || !canEdit()) return;
    // 只對整組平移量吸附一次，保留每對元件的相對位置與角度。
    const { x0, y0, x1, y1 } = componentBounds(clipboard);
    const r = svg.getBoundingClientRect();
    const dx = CS.snap((r.width / 2 - view.tx) / view.s - (x0 + x1) / 2);
    const dy = CS.snap((r.height / 2 - view.ty) / view.s - (y0 + y1) / 2);
    insertCopies(clipboard, dx, dy);
  };

  ed.onPropsChanged = function (inst) {
    if (!canEdit() || CS.getComp(inst.id) !== inst) return;
    const defN = CS.defOf(inst);
    defN.normalizeProps && defN.normalizeProps(inst.props);
    CS.invalidatePins(inst);
    // 移除已不存在接腳上的線
    CS.state.wires = CS.state.wires.filter(w => {
      const ok = ref => ref.c !== inst.id || CS.pinById(inst, ref.p);
      const keep = ok(w.a) && ok(w.b);
      if (!keep) { const el = wireEls.get(w.id); el && el.remove(); wireEls.delete(w.id); }
      return keep;
    });
    buildComp(inst);
    updateWiresFor(inst.id);
    ed.rerouteAll();
    commit();
  };

  /* ---------- 選取 ---------- */
  function selectOnly(key) { selection.clear(); if (key) selection.add(key); updateSelVisuals(); notifyProps(); }
  function toggleSel(key) { selection.has(key) ? selection.delete(key) : selection.add(key); updateSelVisuals(); notifyProps(); }
  function updateSelVisuals() {
    updateCommands();
    compEls.forEach((el, id) => el.classList.toggle('selected', selection.has('c|' + id)));
    wireEls.forEach((el, id) => el.classList.toggle('selected', selection.has('w|' + id)));
    const n = selection.size;
    document.getElementById('stInfo').textContent = n > 1 ? `${n} items selected` : '';
  }
  function notifyProps() {
    if (selection.size === 1) {
      const k = [...selection][0];
      if (k.startsWith('c|')) return CS.ui.showProps(CS.getComp(k.slice(2)));
      if (k.startsWith('w|')) return CS.ui.showProps(CS.getWire(k.slice(2)), true);
    }
    CS.ui.showProps(null);
  }
  ed.clearSelection = () => selectOnly(null);
  ed.selectComp = id => selectOnly('c|' + id);

  /* ---------- 網路高亮 ---------- */
  function showNet(compId, pinId) {
    clearNet();
    const netId = CS.netOf(compId, pinId);
    if (!netId) return;
    hoverNetId = netId;
    const members = new Set(CS.netMembers(netId));
    for (const w of CS.state.wires) {
      if (members.has(w.a.c + ':' + w.a.p) && members.has(w.b.c + ':' + w.b.p)) {
        const el = wireEls.get(w.id); el && el.classList.add('net-hl');
      }
    }
    const dots = G(layOver, { 'data-role': 'net-dots' });
    let count = 0;
    for (const m of members) {
      if (++count > 400) break;
      const [cid, pid] = m.split(':');
      const c = CS.getComp(cid);
      if (!c) continue;
      const pt = CS.pinWorldPos(c, pid);
      if (pt) C(dots, pt[0], pt[1], 3.1, { class: 'net-dot' });
    }
    return members.size;
  }
  function clearNet() {
    hoverNetId = null;
    wireEls.forEach(el => el.classList.remove('net-hl'));
    layOver.querySelectorAll('[data-role="net-dots"]').forEach(n => n.remove());
  }

  /* ---------- 模擬狀態切換 ---------- */
  ed.setSimMode = function (on) {
    if (on === simOn) return;
    simOn = on;
    document.body.classList.toggle('simulating', on);
    if (on) ed.cancelInteraction();
    else {
      // 清除模擬視覺
      wireEls.forEach(el => el.classList.remove('hot'));
      compEls.forEach(el => el.querySelectorAll('.sim-pump-on,.sim-vcm-on').forEach(n => n.classList.remove('sim-pump-on', 'sim-vcm-on')));
      commit(); // 模擬期間的參數調整合併成一筆，沒改動就不動歷史
    }
    updateCommands();
  };
  ed.compEl = id => compEls.get(id);
  ed.wireEl = id => wireEls.get(id);
  ed.eachWireEl = fn => wireEls.forEach(fn);
  ed.refreshWire = function (w) { if (canEdit()) { buildWire(w); commit(); } };

  /* ---------- 自動佈線 ---------- */
  // force=true：所有跳線；否則只重佈已有走線的（維持使用者選擇）
  ed.rerouteAll = function (force) {
    if (!CS.router || !canEdit()) return 0;
    const targets = CS.state.wires.filter(w => !isSolder(w) && (force || w.route));
    if (!targets.length) return 0;
    targets.forEach(w => { w.route = null; w.bend = 0; });
    const n = CS.router.routeWires(targets);
    targets.forEach(w => buildWire(w));
    return n;
  };
  ed.tidyWires = function () {
    if (!canEdit()) return 0;
    const n = ed.rerouteAll(true);
    commit();
    return n;
  };
  ed.routeWire = function (w) {           // 單條改為直角走線（與其他已佈線互相避讓）
    if (!canEdit()) return;
    w.route = [[0, 0], [0, 0]];
    ed.rerouteAll(false);
    commit();
  };
  ed.clearWireRoute = function (w) {
    if (!canEdit()) return;
    w.route = null; w.bend = 0;
    buildWire(w);
    commit();
  };

  /* ---------- 互動 ---------- */
  let drag = null;       // {kind:'pan'|'comp'|'marquee'|'bend'|'wiring'|'place', ...}
  let wiring = null;     // {from:{c,p}, sticky}
  const tip = () => document.getElementById('pinTip');

  function pinRefFromEvent(ev) {
    const pinEl = ev.target.closest && ev.target.closest('.pin');
    if (!pinEl) return null;
    const compEl = pinEl.closest('.comp');
    return { c: compEl.getAttribute('data-id'), p: pinEl.getAttribute('data-pin'), el: pinEl };
  }

  // 「在板上」的元件：任一腳與板孔同座標（插接），或元件中心落在板範圍內（視覺上放在板上）
  function pluggedComps(board) {
    const holes = new Set();
    for (const p of CS.pinsOf(board)) {
      const [x, y] = CS.pinWorldPos(board, p.id);
      holes.add(Math.round(x) + ',' + Math.round(y));
    }
    const bb = CS.compWorldBounds(board);
    return CS.state.comps.filter(c => {
      if (c.id === board.id || CS.defOf(c).zLayer === 0) return false;
      const cb = CS.compWorldBounds(c);
      const cx = (cb.x0 + cb.x1) / 2, cy = (cb.y0 + cb.y1) / 2;
      if (cx >= bb.x0 && cx <= bb.x1 && cy >= bb.y0 && cy <= bb.y1) return true;
      return CS.pinsOf(c).some(p => {
        const [x, y] = CS.pinWorldPos(c, p.id);
        return holes.has(Math.round(x) + ',' + Math.round(y));
      });
    });
  }

  // 搬移集合若含底板，將插在其上的元件一併帶走
  function expandWithPlugged(insts) {
    const out = [...insts];
    for (const t of insts) {
      if (CS.defOf(t).zLayer !== 0) continue;
      for (const pc of pluggedComps(t))
        if (!out.includes(pc)) out.push(pc);
    }
    return out;
  }
  ed._pluggedComps = pluggedComps;   // 供測試

  function nearestPin(wx, wy, maxDist) {
    let best = null, bd = maxDist * maxDist;
    for (const c of CS.state.comps) {
      const b = CS.compWorldBounds(c);
      if (wx < b.x0 - maxDist || wx > b.x1 + maxDist || wy < b.y0 - maxDist || wy > b.y1 + maxDist) continue;
      for (const p of CS.pinsOf(c)) {
        const [px, py] = CS.pinWorldPos(c, p.id);
        const d = (px - wx) ** 2 + (py - wy) ** 2;
        if (d < bd) { bd = d; best = { c: c.id, p: p.id, x: px, y: py }; }
      }
    }
    return best;
  }

  function tempWirePath(toX, toY) {
    layOver.querySelectorAll('[data-role="temp-wire"]').forEach(n => n.remove());
    if (!wiring) return;
    const A = CS.pinWorldPos(CS.getComp(wiring.from.c), wiring.from.p);
    const g = G(layOver, { 'data-role': 'temp-wire', 'pointer-events': 'none' });
    const dx = toX - A[0], dy = toY - A[1], dist = Math.hypot(dx, dy) || 1;
    const oy = Math.min(26, 10 + dist * .1);
    P(g, `M ${A[0]} ${A[1]} C ${A[0] + dx * .3} ${A[1] + dy * .3 + oy} ${A[0] + dx * .7} ${A[1] + dy * .7 + oy} ${toX} ${toY}`,
      { fill: 'none', stroke: ed.wireColor, 'stroke-width': 3.4, 'stroke-linecap': 'round', opacity: .85 });
    C(g, A[0], A[1], 3, { fill: '#fff' });
    C(g, toX, toY, 3, { fill: '#fff' });
  }

  function completeWire(ref) {
    if (!wiring) return;
    if (ref.c === wiring.from.c && ref.p === wiring.from.p) { cancelWiring(); return; }
    const w = {
      id: CS.newId('w'),
      a: { c: wiring.from.c, p: wiring.from.p },
      b: { c: ref.c, p: ref.p },
      color: ed.wireColor, bend: 0
    };
    CS.state.wires.push(w);
    buildWire(w);
    cancelWiring();
    commit();
    selectOnly('w|' + w.id);
  }

  function cancelWiring() {
    wiring = null;
    svg.classList.remove('wiring');
    layOver.querySelectorAll('[data-role="temp-wire"]').forEach(n => n.remove());
  }
  ed.cancelWiring = cancelWiring;

  ed.cancelInteraction = function () {
    const d = drag;
    drag = null;
    svg.parentElement.classList.remove('placing');
    spaceDown = false;
    svg.classList.remove('panning');
    cancelWiring();
    clearNet();
    tip().hidden = true;
    // 拖曳預覽會暫時改動座標或線形。僅在同一份專案內還原，避免污染剛載入的新檔。
    if (d?.kind === 'comp') {
      for (const { inst, x0, y0 } of d.targets) {
        if (CS.getComp(inst.id) !== inst || (inst.x === x0 && inst.y === y0)) continue;
        inst.x = x0; inst.y = y0;
        setTransform(inst);
        updateWiresFor(inst.id);
      }
    } else if (d?.kind === 'bend' && d.moved && CS.getWire(d.w.id) === d.w) {
      d.w.bend = d.bend;
      d.w.route = d.route;
      buildWire(d.w);
    } else if (d?.kind === 'place') d.ghost.remove();
    else if (d?.kind === 'marquee') d.rect.remove();
  };

  function bindEvents() {
    svg.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', ed.cancelInteraction);
    window.addEventListener('blur', ed.cancelInteraction);
    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('contextmenu', e => e.preventDefault());
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', e => { if (e.code === 'Space') { spaceDown = false; svg.classList.remove('panning'); } });
  }

  function onDown(ev) {
    if (CS.schematic.isOpen()) return;
    svg.focus({ preventScroll: true });
    const [wx, wy] = s2w(ev);

    if (simOn) {
      const key = ev.target.closest && ev.target.closest('[data-key]');
      if (key) {
        const compEl = key.closest('.comp');
        CS.sim && CS.sim.pressKey(key.getAttribute('data-key'), compEl && compEl.getAttribute('data-id'));
        return;
      }
      // 模擬中可點選元件檢視／調整屬性（如 ABP 模擬壓力、電源供應器電壓），但不可拖曳
      const simComp = ev.target.closest && ev.target.closest('.comp');
      if (simComp && ev.button === 0) selectOnly('c|' + simComp.getAttribute('data-id'));
      return;
    }

    // 進行中的黏性拉線：第二次點擊
    if (wiring && wiring.sticky) {
      const near = nearestPin(wx, wy, 14 / view.s);
      if (near) completeWire(near); else cancelWiring();
      return;
    }

    if (spaceDown || ev.button === 1) {
      drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, tx: view.tx, ty: view.ty };
      svg.classList.add('panning');
      return;
    }

    const pinRef = pinRefFromEvent(ev);
    if (pinRef && ev.button === 0) {
      wiring = { from: { c: pinRef.c, p: pinRef.p }, sticky: false, sx: ev.clientX, sy: ev.clientY };
      svg.classList.add('wiring');
      tempWirePath(wx, wy);
      drag = { kind: 'wiring' };
      return;
    }

    const wireEl = ev.target.closest && ev.target.closest('.wire');
    if (wireEl && ev.button === 0) {
      const id = wireEl.getAttribute('data-id');
      if (ev.shiftKey) toggleSel('w|' + id); else selectOnly('w|' + id);
      const w = CS.getWire(id);
      drag = { kind: 'bend', w, bend: w.bend, route: w.route, moved: false, sx: ev.clientX, sy: ev.clientY };
      return;
    }

    const compEl = ev.target.closest && ev.target.closest('.comp');
    if (compEl && ev.button === 0) {
      const id = compEl.getAttribute('data-id');
      if (ev.shiftKey) { toggleSel('c|' + id); return; }
      if (!selection.has('c|' + id)) selectOnly('c|' + id);
      const targets = expandWithPlugged(selectedComponents());
      drag = {
        kind: 'comp', sx: ev.clientX, sy: ev.clientY,
        targets: targets.map(t => ({ inst: t, x0: t.x, y0: t.y }))
      };
      return;
    }

    // 空白處
    if (ev.shiftKey && ev.button === 0) {
      drag = { kind: 'marquee', x0: wx, y0: wy };
      drag.rect = RR(layOver, wx, wy, 0, 0, 2, { fill: 'rgba(52,108,93,.10)', stroke: '#346c5d', 'stroke-width': 1, 'stroke-dasharray': '4 3' });
    } else if (ev.button === 0 || ev.button === 2) {
      selectOnly(null);
      drag = { kind: 'pan', sx: ev.clientX, sy: ev.clientY, tx: view.tx, ty: view.ty };
      svg.classList.add('panning');
    }
  }

  function onMove(ev) {
    if (CS.schematic.isOpen()) return;
    const [wx, wy] = s2w(ev);
    document.getElementById('stInfo').textContent =
      selection.size > 1 ? `${selection.size} items selected` : `x ${Math.round(wx)}, y ${Math.round(wy)}`;

    if (!drag) {
      // hover：接腳提示與網路高亮
      if (!simOn) {
        const pinRef = pinRefFromEvent(ev);
        if (pinRef) {
          const c = CS.getComp(pinRef.c);
          const p = CS.pinById(c, pinRef.p);
          const n = showNet(pinRef.c, pinRef.p);
          const t = tip();
          t.hidden = false;
          t.innerHTML = `<b>${CS.defOf(c).name}</b> · ${p.name || p.id}` +
            (n > 1 ? ` <span class="net">· ${n} pins on this net</span>` : '');
          const wrap = document.getElementById('canvasWrap').getBoundingClientRect();
          t.style.left = (ev.clientX - wrap.left) + 'px';
          t.style.top = (ev.clientY - wrap.top) + 'px';
        } else { tip().hidden = true; clearNet(); }
      }
      if (wiring && wiring.sticky) {
        const near = nearestPin(wx, wy, 14 / view.s);
        tempWirePath(near ? near.x : wx, near ? near.y : wy);
      }
      return;
    }

    switch (drag.kind) {
      case 'pan':
        view.tx = drag.tx + (ev.clientX - drag.sx);
        view.ty = drag.ty + (ev.clientY - drag.sy);
        applyView();
        break;
      case 'wiring': {
        const near = nearestPin(wx, wy, 14 / view.s);
        tempWirePath(near ? near.x : wx, near ? near.y : wy);
        break;
      }
      case 'comp': {
        const dx = CS.snap((ev.clientX - drag.sx) / view.s), dy = CS.snap((ev.clientY - drag.sy) / view.s);
        for (const t of drag.targets) {
          if (t.inst.x === t.x0 + dx && t.inst.y === t.y0 + dy) continue;
          t.inst.x = t.x0 + dx; t.inst.y = t.y0 + dy;
          setTransform(t.inst);
          updateWiresFor(t.inst.id);
        }
        break;
      }
      case 'bend': {
        if (isSolder(drag.w)) break;
        const dpx = Math.abs(ev.clientX - drag.sx) + Math.abs(ev.clientY - drag.sy);
        if (dpx > 3) drag.moved = true;
        if (!drag.moved) break;
        if (drag.w.route) drag.w.route = null;   // 手動拖線 → 轉回自然曲線
        const A = CS.pinWorldPos(CS.getComp(drag.w.a.c), drag.w.a.p);
        const B = CS.pinWorldPos(CS.getComp(drag.w.b.c), drag.w.b.p);
        const mx = (A[0] + B[0]) / 2, my = (A[1] + B[1]) / 2;
        const dx = B[0] - A[0], dy = B[1] - A[1], dist = Math.hypot(dx, dy) || 1;
        const nx = -dy / dist, ny = dx / dist;
        drag.w.bend = Math.round(((wx - mx) * nx + (wy - my) * ny) * 1.35);
        buildWire(drag.w);
        break;
      }
      case 'marquee': {
        const x = Math.min(drag.x0, wx), y = Math.min(drag.y0, wy);
        drag.rect.setAttribute('x', x); drag.rect.setAttribute('y', y);
        drag.rect.setAttribute('width', Math.abs(wx - drag.x0));
        drag.rect.setAttribute('height', Math.abs(wy - drag.y0));
        break;
      }
      case 'place': {
        drag.gx = CS.snap(wx - drag.offX); drag.gy = CS.snap(wy - drag.offY);
        drag.ghost.setAttribute('transform', `translate(${drag.gx} ${drag.gy})`);
        break;
      }
    }
  }

  function onUp(ev) {
    if (!drag) return;
    const [wx, wy] = s2w(ev);
    const d = drag; drag = null;
    svg.parentElement.classList.remove('placing');
    svg.classList.remove('panning');

    switch (d.kind) {
      case 'wiring': {
        if (!wiring) break;
        const movedPx = Math.abs(ev.clientX - wiring.sx) + Math.abs(ev.clientY - wiring.sy);
        const near = nearestPin(wx, wy, 14 / view.s);
        if (movedPx < 5) { wiring.sticky = true; }        // 點一下 → 黏性模式，第二點結束
        else if (near) completeWire(near);
        else cancelWiring();
        break;
      }
      case 'comp':
        if (d.targets.some(t => t.inst.x !== t.x0 || t.inst.y !== t.y0)) {
          ed.rerouteAll();
          commit();
        } else notifyProps();
        break;
      case 'bend':
        if (d.moved) commit();
        break;
      case 'marquee': {
        d.rect.remove();
        const x0 = Math.min(d.x0, wx), y0 = Math.min(d.y0, wy);
        const x1 = Math.max(d.x0, wx), y1 = Math.max(d.y0, wy);
        selection.clear();
        for (const c of CS.state.comps) {
          const b = CS.compWorldBounds(c);
          if (b.x0 >= x0 && b.x1 <= x1 && b.y0 >= y0 && b.y1 <= y1) selection.add('c|' + c.id);
        }
        updateSelVisuals(); notifyProps();
        break;
      }
      case 'place': {
        d.ghost.remove();
        const overCanvas = ev.target.closest && (ev.target.closest('#canvas') || ev.target.closest('#canvasWrap'));
        if (overCanvas && isFinite(d.gx)) {
          const inst = ed.addComp(d.type, d.gx, d.gy);
          CS.ui.toast(`Added ${CS.Components[d.type].name}`);
        }
        break;
      }
    }
  }

  function onWheel(ev) {
    ev.preventDefault();
    if (ev.ctrlKey || ev.metaKey) {
      const r = svg.getBoundingClientRect();
      ed.zoomAt(Math.pow(1.0035, -ev.deltaY), ev.clientX - r.left, ev.clientY - r.top);
    } else {
      view.tx -= ev.deltaX; view.ty -= ev.deltaY;
      applyView();
    }
  }

  function onKey(ev) {
    if (ev.defaultPrevented || ev.isComposing || document.getElementById('projectDialog')?.open) return;
    const cmd = ev.metaKey || ev.ctrlKey;
    const key = ev.key.toLowerCase();
    if (cmd && !ev.altKey && (key === 's' || (!ev.shiftKey && (key === 'n' || key === 'o')))) {
      ev.preventDefault();
      if (ev.repeat) return;
      if (drag) ed.cancelInteraction();
      if (key === 's') ev.shiftKey ? CS.ui.saveProject(true) : CS.ui.saveProject();
      else if (key === 'n') CS.ui.newProject();
      else CS.ui.openProject();
      return;
    }
    if (CS.pcb?.isOpen()) return CS.pcb.handleKey(ev);
    if (CS.schematic.isOpen()) return CS.schematic.handleKey(ev);
    const active = document.activeElement;
    if (/INPUT|TEXTAREA|SELECT/.test(ev.target?.tagName || active.tagName) || active.isContentEditable) return;
    if (ev.key === 'Escape') { ed.cancelInteraction(); selectOnly(null); return; }
    if (drag) return;
    if (cmd) {
      if (ev.altKey || !['z', 'y', 'c', 'v', 'd'].includes(key)) return;
      if (key === 'c' && window.getSelection?.()?.toString()) return;
      ev.preventDefault();
      if (key === 'z') ev.shiftKey ? ed.redo() : ed.undo();
      else if (key === 'y') ed.redo();
      else if (key === 'c') ed.copySelection();
      else if (key === 'v') ed.paste();
      else ed.duplicateSelection();
      return;
    }
    if (ev.code === 'Space' && active.tagName !== 'BUTTON') {
      spaceDown = true; ev.preventDefault(); return;
    }
    switch (ev.key) {
      case 'Delete': case 'Backspace': ev.preventDefault(); ed.deleteSelection(); break;
      case 'r': case 'R': ed.rotateSelection(); break;
      case 'ArrowLeft': nudge(-10, 0); break;
      case 'ArrowRight': nudge(10, 0); break;
      case 'ArrowUp': nudge(0, -10); break;
      case 'ArrowDown': nudge(0, 10); break;
    }
  }

  function nudge(dx, dy) {
    if (!canEdit()) return;
    const insts = expandWithPlugged(selectedComponents());
    if (!insts.length) return;
    for (const inst of insts) { inst.x += dx; inst.y += dy; setTransform(inst); updateWiresFor(inst.id); }
    ed.rerouteAll();
    commit();
  }

  /* ---------- 元件庫拖放 ---------- */
  ed.beginPlace = function (type, ev) {
    if (!canEdit()) return;
    cancelWiring();
    const def = CS.Components[type];
    svg.parentElement.classList.add('placing');
    const ghost = G(layOver, { class: 'ghost' });
    def.draw(ghost, JSON.parse(JSON.stringify(def.defaultProps || {})), null);
    const sz = def.dynSize ? def.dynSize(def.defaultProps) : def;
    const [wx, wy] = s2w(ev);
    drag = {
      kind: 'place', type, ghost,
      offX: sz.w / 2, offY: sz.h / 2,
      gx: CS.snap(wx - sz.w / 2), gy: CS.snap(wy - sz.h / 2)
    };
    ghost.setAttribute('transform', `translate(${drag.gx} ${drag.gy})`);
  };

  /* ---------- 匯出 ---------- */
  function sceneBBox(pad) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const c of CS.state.comps) {
      const b = CS.compWorldBounds(c);
      x0 = Math.min(x0, b.x0 - 20); y0 = Math.min(y0, b.y0 - 20);
      x1 = Math.max(x1, b.x1 + 20); y1 = Math.max(y1, b.y1 + 20);
    }
    if (x0 > x1) { x0 = 0; y0 = 0; x1 = 400; y1 = 300; }
    pad = pad || 0;
    return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
  }

  ed.exportSVG = function () {
    const bb = sceneBBox(40);
    const out = document.createElementNS(CS.SVGNS, 'svg');
    out.setAttribute('viewBox', `${bb.x} ${bb.y} ${bb.w} ${bb.h}`);
    out.setAttribute('width', bb.w); out.setAttribute('height', bb.h);
    out.appendChild(svg.querySelector('defs').cloneNode(true));
    const bg = document.createElementNS(CS.SVGNS, 'rect');
    bg.setAttribute('x', bb.x); bg.setAttribute('y', bb.y);
    bg.setAttribute('width', bb.w); bg.setAttribute('height', bb.h);
    bg.setAttribute('fill', getComputedStyle(svg.parentElement).backgroundColor);
    out.appendChild(bg);
    for (const sel of ['#compLayer', '#wireLayer']) {
      const node = svg.querySelector(sel).cloneNode(true);
      node.removeAttribute('transform');
      out.appendChild(node);
    }
    out.querySelectorAll('.pin, .sel-box, .hit').forEach(n => n.remove());
    return new XMLSerializer().serializeToString(out);
  };

  // 截圖：自動取景整個場景（含模擬中的 LCD 內容、LED 狀態），四周留寬裕邊距，2x 解析度
  ed.screenshot = function (cb) {
    const bb = sceneBBox(60);
    const out = document.createElementNS(CS.SVGNS, 'svg');
    out.setAttribute('viewBox', `${bb.x} ${bb.y} ${bb.w} ${bb.h}`);
    out.setAttribute('width', bb.w);
    out.setAttribute('height', bb.h);
    out.appendChild(svg.querySelector('defs').cloneNode(true));
    E(out, 'rect', { x: bb.x, y: bb.y, width: bb.w, height: bb.h, fill: getComputedStyle(svg.parentElement).backgroundColor });
    for (const sel of ['#compLayer', '#wireLayer'])
      out.appendChild(svg.querySelector(sel).cloneNode(true));
    out.querySelectorAll('.pin, .sel-box, .hit').forEach(n => n.remove());
    // 模擬發光在畫面上靠 CSS class，匯出時轉成內聯 filter
    out.querySelectorAll('.wire.hot .core').forEach(n => n.setAttribute('filter', 'url(#fGlowHot)'));
    const src = 'data:image/svg+xml;charset=utf-8,' +
      encodeURIComponent(new XMLSerializer().serializeToString(out));
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(2, 8000 / Math.max(bb.w, bb.h));
      const cv = document.createElement('canvas');
      cv.width = Math.round(bb.w * scale); cv.height = Math.round(bb.h * scale);
      cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob(b => cb(b), 'image/png');
    };
    img.src = src;
  };

  ed.exportPNG = function (cb) {
    const bb = sceneBBox(40);
    const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(ed.exportSVG());
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = bb.w * 2; cv.height = bb.h * 2;
      const ctx = cv.getContext('2d');
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob(b => cb(b), 'image/png');
    };
    img.src = src;
  };

})(window.CS);
