'use strict';
(function (CS) {
  const pcb = CS.pcb, $ = id => document.getElementById(id);
  const snap = v => Math.round(v * 4) / 4;
  let board, parts, model, selected, track, routing, start, via, drag, zoom, steps, redos;
  const dialog = $('pcbDialog'), svg = $('pcbView');
  const hint = message => { $('pcbHint').textContent = message; };
  const count = (n, noun) => n + ' ' + noun + (n === 1 ? '' : 's');
  const active = () => board.placements.find(p => p.id === selected);
  const gauge = () => Number($('pcbGauge').value);
  const position = e => {
    const point = svg.createSVGPoint();
    point.x = e.clientX; point.y = e.clientY;
    const { x, y } = point.matrixTransform(svg.getScreenCTM().inverse());
    return [snap(x), snap(y)];
  };
  const isInside = ([x, y]) => x > 0 && y > 0 && x < board.width && y < board.height;
  function node(parent, tag, attrs, text) {
    const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }
  const line = (a, b, attrs) => node(svg, 'line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, ...attrs });
  function setZoom(z) {
    zoom = Math.min(6, Math.max(1, z));
    svg.style.width = svg.style.height = Math.round(zoom * 100) + '%';
    $('pcbFit').textContent = Math.round(zoom * 100) + '%';
  }

  function render() {
    model = pcb.inspect(board, parts);
    const { width, height } = board;
    svg.setAttribute('viewBox', [-4, -4, width + 8, height + 8].join(' '));
    svg.classList.toggle('route', routing);
    svg.replaceChildren();
    const pattern = node(node(svg, 'defs', {}), 'pattern', { id: 'board-grid', width: 2.54, height: 2.54, patternUnits: 'userSpaceOnUse' });
    node(pattern, 'circle', { cx: 0.15, cy: 0.15, r: 0.11, fill: '#6d9384' });
    node(svg, 'rect', { width, height, fill: '#204b42', stroke: '#102f29', 'stroke-width': 0.16 });
    node(svg, 'rect', { width, height, fill: 'url(#board-grid)' });
    for (const piece of model.pieces) {
      const { x, y, w, h, id, ref } = piece, chosen = selected === id;
      const group = node(svg, 'g', { 'data-part': id });
      node(group, 'rect', { x: x - w / 2, y: y - h / 2, width: w, height: h, rx: 0.55,
        fill: chosen ? '#54796b' : '#193e38', 'fill-opacity': 0.6, stroke: chosen ? '#ffdf90' : '#94bca9', 'stroke-width': 0.17 });
      node(group, 'text', { x: x - w / 2, y: y - h / 2 - 0.55, fill: chosen ? '#ffdf90' : '#eff7ee',
        'font-weight': 600, 'font-size': 1.65 }, ref);
    }
    for (const { a, b } of model.missing)
      line(a, b, { stroke: '#9ad8e5', 'stroke-width': 0.16, 'stroke-dasharray': '.7 .5', 'pointer-events': 'none' });
    for (const { a, b, i, width: size } of model.segments) {
      const stroke = i === track ? '#ffdc9c' : '#ee9074';
      line(a, b, { stroke, 'stroke-width': size, 'stroke-linecap': 'round' });
      line(a, b, { stroke: 'transparent', 'stroke-width': Math.max(1.2, size), 'data-track': i });
    }
    for (const p of model.pads) {
      const group = node(svg, 'g', { 'data-pin': p.key, 'data-part': p.key.split(':')[0] });
      node(group, 'title', {}, p.ref + ' · ' + p.name + ' · ' + (p.net || 'No net'));
      node(group, 'circle', { cx: p.x, cy: p.y, r: p.diameter / 2,
        fill: start?.key === p.key ? '#fff' : start?.net === p.net ? '#8ee8cd' : '#f3c77e',
        stroke: p.index === 1 ? '#fff' : 'none', 'stroke-width': 0.13 });
      node(group, 'circle', { cx: p.x, cy: p.y, r: p.drill / 2, fill: '#102a25' });
    }
    if (start) node(svg, 'polyline', { id: 'pcbPreview', fill: 'none', stroke: '#ffbf85',
      'stroke-width': gauge(), 'pointer-events': 'none', points: [[start.x, start.y], ...via].join(' ') });
    updatePanel();
  }

  function updatePanel() {
    $('pcbMove').setAttribute('aria-pressed', String(!routing));
    $('pcbWire').setAttribute('aria-pressed', String(routing));
    $('pcbWidth').value = board.width;
    $('pcbHeight').value = board.height;
    $('pcbUndo').disabled = steps <= 0;
    $('pcbRedo').disabled = redos <= 0;
    $('pcbRotate').disabled = !active() || routing;
    $('pcbDelete').disabled = track === null;
    $('pcbClear').disabled = !board.tracks.length;
    const part = parts.find(p => p.c.id === selected);
    $('pcbHeader').hidden = !part?.header;
    $('pcbHeader').textContent = active()?.header ? 'Remove external header' : 'Use external header';
    $('pcbFocus').textContent = part ? part.ref + ' · ' + part.value : track !== null ? 'Track ' + (track + 1) : 'PCB Layout';
    const t = board.tracks[track];
    $('pcbDesc').textContent = part ? (part.header ? 'Check each pin on the 2.54 mm single-row external header' :
      part.footprint || 'Through-hole pads at the selected pitch') + ' · ' + active().angle + '°' :
      t ? t.a + ' → ' + t.b + ' · ' + t.width + ' mm' : count(parts.length, 'component') + ' · ' + count(model.pads.length, 'pad');
    $('pcbPinout').textContent = part ? part.pads.map(p => (part.header ? p.index : p.pad) + '  ' + p.name +
      (p.net ? ' → ' + p.net : '')).join('\n') : '';
    const { errors, missing, invalidTracks } = model;
    const ok = !errors.length && !missing.length;
    $('pcbChecks').classList.toggle('issues', !ok);
    $('pcbChecks').textContent = ok ? 'Basic connectivity and clearance checks passed.' :
      ['Unrouted ' + missing.length + ' · ' + count(errors.length, 'issue'), ...errors.slice(0, 15),
        ...missing.slice(0, 6).map(({ a, b }) => a.ref + '.' + a.name + ' → ' + b.ref + '.' + b.name)].join('\n');
    $('pcbFab').disabled = !ok;
    $('pcbPrune').hidden = !invalidTracks.length;
    $('pcbAuto').disabled = !missing.length;
    hint(routing ? (start ? 'Routing ' + start.net + '. Click to add a bend or select a pad on this net to finish. Esc cancels.' :
      'Select two pads on the same net. Dashed lines show unrouted connections.') :
      'Drag to move a component. Press R to rotate or Delete to remove a track. A white ring marks pin 1.');
  }

  function cancelDraw() {
    if (drag) Object.assign(active(), drag.before);
    start = null; via = []; drag = null;
  }
  function commit() {
    start = null; via = []; drag = null;
    try {
      const next = pcb.validate(board);
      if (JSON.stringify(next) !== JSON.stringify(CS.state.pcb)) {
        CS.state.pcb = next;
        CS.editor.commit();
        steps = Math.min(119, steps + 1);
        redos = 0;
      }
      render();
    } catch (error) {
      board = pcb.layout(parts, CS.state.pcb);
      render();
      hint(error.message);
    }
  }
  function history(redo) {
    if (redo ? !redos : !steps) return;
    cancelDraw();
    if (redo) { CS.editor.redo(); steps++; redos--; }
    else { CS.editor.undo(); steps--; redos++; }
    parts = pcb.parts();
    board = pcb.layout(parts, CS.state.pcb);
    selected = track = null;
    render();
  }
  function rotate() {
    if (!active() || routing || drag) return;
    active().angle = (active().angle + 90) % 360;
    commit();
  }
  function removeTrack() {
    if (track === null) return;
    board.tracks.splice(track, 1);
    track = null;
    commit();
  }
  function begin(e) {
    if (e.button !== 0 || drag) return;
    const key = e.target.closest('[data-pin]')?.dataset.pin;
    const point = position(e);
    if (routing) {
      if (!key) {
        if (start && isInside(point)) { via.push(point); render(); }
        return;
      }
      const end = model.pads.find(p => p.key === key);
      if (!end?.net) return hint('This pad has no net. Connect it on the circuit canvas first.');
      if (!start) { start = end; via = []; render(); return; }
      if (start.key === key) { cancelDraw(); render(); return; }
      if (end.net !== start.net) return hint('Choose a pad on the same net (' + start.net + ').');
      board.tracks.push({ a: start.key, b: key, width: gauge(), via });
      commit();
      return;
    }
    selected = e.target.closest('[data-part]')?.dataset.part || null;
    const wire = e.target.closest('[data-track]');
    track = wire ? Number(wire.dataset.track) : null;
    if (active()) {
      drag = { before: { ...active() }, point, id: e.pointerId };
      svg.setPointerCapture(e.pointerId);
    }
    render();
    if (drag) drag.elements = [...svg.querySelectorAll('[data-part]')].filter(n => n.dataset.part === selected);
  }
  function move(e) {
    if (!drag && !start) return;
    const [x, y] = position(e);
    if (drag?.id === e.pointerId) {
      active().x = snap(drag.before.x + x - drag.point[0]);
      active().y = snap(drag.before.y + y - drag.point[1]);
      // 拖曳期間只移動 SVG 元件，放手後重算飛線、間距與導通。
      const delta = [active().x - drag.before.x, active().y - drag.before.y];
      for (const el of drag.elements) el.setAttribute('transform', 'translate(' + delta.join(' ') + ')');
    } else if (start) {
      $('pcbPreview').setAttribute('points', [[start.x, start.y], ...via, [x, y]].join(' '));
    }
  }

  pcb.isOpen = () => !!dialog.open;
  pcb.open = function () {
    if (pcb.isOpen()) return;
    if (CS.sim.isRunning()) return CS.ui.toast('Stop the simulation before opening PCB Layout.');
    try {
      CS.editor.cancelInteraction();
      parts = pcb.parts();
      board = pcb.layout(parts, CS.state.pcb);
      CS.schematic.close();
      routing = false;
      start = drag = selected = track = null;
      steps = redos = 0;
      via = [];
      setZoom(1);
      if (dialog.showModal) dialog.showModal();
      else { dialog.open = true; dialog.setAttribute('open', ''); $('app').inert = true; }
      render();
      svg.focus();
    } catch (e) { pcb.close(); CS.ui.toast(e.message); }
  };
  pcb.close = function () {
    if (!pcb.isOpen()) return;
    cancelDraw();
    if (dialog.close) dialog.close();
    else { dialog.open = false; dialog.removeAttribute('open'); $('app').inert = false; }
    svg.replaceChildren();
    $('btnSchematic').focus();
  };
  pcb.handleKey = e => {
    if (e.key === 'Escape') {
      e.preventDefault();
      if (start || drag) { cancelDraw(); render(); } else pcb.close();
      return;
    }
    if (e.target?.matches?.('input,select')) return;
    const key = e.key.toLowerCase();
    if (key === 'z' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); history(e.shiftKey); }
    else if (key === 'r' && !e.metaKey && !e.ctrlKey) rotate();
    else if (key === 'delete' || key === 'backspace') {
      e.preventDefault();
      if (start) { via.pop(); render(); } else removeTrack();
    }
  };
  function mode(route) {
    cancelDraw();
    routing = route;
    selected = track = null;
    render();
  }
  pcb.init = () => {
    $('pcbMove').onclick = () => mode(false);
    $('pcbWire').onclick = () => mode(true);
    $('pcbRotate').onclick = rotate;
    $('pcbDelete').onclick = removeTrack;
    $('pcbUndo').onclick = () => history(false);
    $('pcbRedo').onclick = () => history(true);
    $('pcbDone').onclick = () => { cancelDraw(); commit(); pcb.close(); };
    $('pcbPlus').onclick = () => setZoom(zoom * 1.4);
    $('pcbMinus').onclick = () => setZoom(zoom / 1.4);
    $('pcbFit').onclick = () => setZoom(1);
    for (const key of ['Width', 'Height']) $('pcb' + key).onchange = e => {
      const n = e.target.valueAsNumber;
      if (Number.isFinite(n)) board[key.toLowerCase()] = Math.round(Math.min(500, Math.max(10, n)) * 10) / 10;
      commit();
    };
    $('pcbHeader').onclick = () => {
      if (!active()) return;
      if (active().header) delete active().header;
      else active().header = true;
      commit();
    };
    $('pcbPrune').onclick = () => {
      board.tracks = board.tracks.filter((_, i) => !model.invalidTracks.includes(i));
      track = null; commit();
    };
    $('pcbClear').onclick = () => { board.tracks = []; track = null; commit(); };
    $('pcbReset').onclick = () => { board = pcb.layout(parts); track = selected = null; commit(); };
    $('pcbAuto').onclick = () => {
      cancelDraw();
      try {
        const wires = pcb.autoRoute(board, model, gauge());
        board.tracks.push(...wires);
        commit();
        hint('Added ' + count(wires.length, 'track') + ' on the bottom layer. ' +
          (model.missing.length ? 'Move components or route the remaining connections manually.' : 'Review the pads and tracks.'));
      } catch (e) { hint(e.message); }
    };
    $('pcbKi').onclick = () => {
      cancelDraw(); commit();
      CS.project.exportDesign('KiProject');
    };
    $('pcbFab').onclick = async () => {
      cancelDraw(); commit();
      try {
        const files = pcb.fabrication(board);
        const ok = await CS.project.confirm('Export Gerbers and drill files?',
          board.width + ' × ' + board.height + ' mm · Copper and solder mask on both sides, board outline, and plated through holes. No silkscreen.\n\n' +
          'Basic connectivity and clearance checks passed. Before fabrication, check orientation and hole spacing in a Gerber viewer and verify the manufacturer’s requirements.', 'Export ZIP');
        if (ok) CS.dl('circuit-Gerber.zip', await CS.zip.write(files), 'application/zip');
      } catch (e) { hint(e.message); }
    };
    svg.addEventListener('pointerdown', begin);
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerup', e => {
      if (drag?.id !== e.pointerId) return;
      const changed = drag.before.x !== active().x || drag.before.y !== active().y;
      drag = null;
      if (changed) commit(); else render();
    });
    svg.addEventListener('pointercancel', () => { cancelDraw(); render(); });
  };
})(window.CS);
