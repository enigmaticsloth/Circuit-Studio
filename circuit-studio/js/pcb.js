'use strict';
/* 俯視座標，單位 mm。兩面鍍通孔焊盤、底層走線。導線綁定元件與原始 pin ID，
   重新編號、搬移元件後仍可檢查連通性。折點不代表過孔。 */
(function (CS) {
  const pcb = CS.pcb = {};
  const clearance = 0.20, edge = 0.50;
  const dimension = n => Number.isFinite(n) && n >= 10 && n <= 500;
  const coordinate = n => Number.isFinite(n) && Math.abs(n) <= 2000;
  const name = s => typeof s === 'string' && s.length && s.length <= 1024;
  const invalid = () => { throw new Error('The PCB dimensions, pads, or tracks are invalid.'); };
  const copy = b => JSON.parse(JSON.stringify(b));
  pcb.validate = function (b) {
    if (!b || !dimension(b.width) || !dimension(b.height) ||
        !Array.isArray(b.placements) || !Array.isArray(b.tracks) ||
        b.placements.length > 500 || b.tracks.length > 3000) invalid();
    const ids = new Set();
    const placements = b.placements.map(p => {
      if (!p || !name(p.id) || ids.has(p.id) || !coordinate(p.x) || !coordinate(p.y) ||
          ![0, 90, 180, 270].includes(p.angle) || (p.header !== undefined && typeof p.header !== 'boolean')) invalid();
      ids.add(p.id);
      const { id, x, y, angle } = p;
      return { id, x, y, angle, ...(p.header ? { header: true } : {}) };
    });
    let segments = 0;
    const tracks = b.tracks.map(t => {
      if (!t || !name(t.a) || !name(t.b) || t.a === t.b || !Array.isArray(t.via) ||
          !Number.isFinite(t.width) || t.width < 0.2 || t.width > 3 ||
          t.via.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(coordinate))) invalid();
      segments += 1 + t.via.length;
      if (segments > 8000) invalid();
      return { a: t.a, b: t.b, via: copy(t.via), width: t.width };
    });
    return { width: b.width, height: b.height, placements, tracks };
  };

  // 依 KiCad 9 的標準直插腳距建立幾何。只在已知腳位上套用模組排列。
  function footprint(part) {
    const { c, pins } = part, props = c.props;
    let diameter = 1.6, drill = 0.8, pitch = 2.54, rows = 1, mirror = 1, header = false;
    let marginX = 1.6, marginY = 1.6;
    switch (c.type) {
      case 'led': diameter = 1.8; drill = 0.9; marginX = 1.8; marginY = 3; break;
      case 'resistor': pitch = props.span * 2.54; break;
      case 'capacitor':
        pitch = props.kind === 'cer' ? 5 : 2.5;
        marginY = props.kind === 'cer' ? 1.7 : 2.8;
        break;
      case 'transistor':
        if (props.pkg === 'TO-126') { pitch = 2.28; diameter = 1.7; drill = 1; marginX = 2.6; marginY = 2.6; }
        else { pitch = 1.27; diameter = 1.05; drill = 0.75; marginY = 2.8; }
        break;
      case 'header': rows = props.rows; mirror = props.gender === 'female' ? -1 : 1; diameter = 1.7; drill = 1; break;
      case 'psu': case 'vcm': case 'airpump': pitch = 5.08; diameter = 3; drill = 1.52; marginX = 3; marginY = 4.5; break;
      case 'lcd1602': case 'lcd2004': case 'keypad': diameter = 1.7; drill = 1; break;
      case 'nano': drill = 1; marginX = 2; marginY = 5; break;
      case 'uno':
        if (part.footprint) { drill = 1; marginX = 2; marginY = 2; break; }
        // 沒有直接封裝的元件，只能當成外接排針，由使用者確認。
      default: header = true; drill = 1; diameter = 1.7; break;
    }
    const pads = pins.slice().sort((a, b) => a.pad.localeCompare(b.pad, 'en', { numeric: true })).map((pin, i) => {
      const n = Number(pin.pad);
      let x = i * pitch, y = 0;
      if (c.type === 'uno' && !header) {
        x = n <= 8 ? (n - 1) * pitch : n <= 14 ? n * pitch :
          n <= 22 ? (29 - n) * pitch : 13.72 - (n - 23) * pitch;
        y = n <= 14 ? 0 : 48.26;
      } else if (c.type === 'nano') {
        x = n <= 15 ? 0 : 15.24;
        y = (n <= 15 ? n - 1 : 30 - n) * pitch;
      } else if (c.type === 'header') {
        x = (i % rows) * pitch * mirror;
        y = Math.floor(i / rows) * pitch;
      }
      return { ...pin, x, y, diameter, drill, key: c.id + ':' + pin.id, ref: part.ref, index: i + 1 };
    });
    const xs = pads.map(p => p.x), ys = pads.map(p => p.y);
    const left = Math.min(...xs) - marginX, top = Math.min(...ys) - marginY;
    const w = Math.max(...xs) + marginX - left, h = Math.max(...ys) + marginY - top;
    for (const pad of pads) { pad.x -= left + w / 2; pad.y -= top + h / 2; }
    return { ...part, pads, header, w, h };
  }

  pcb.parts = () => {
    const parts = CS.schematic.kicadModel().parts;
    if (!parts.length) throw new Error('Place a component on the canvas first.');
    if (parts.length > 500 || parts.reduce((n, p) => n + p.pins.length, 0) > 4000)
      throw new Error('PCB Layout supports up to 500 components and 4,000 pads.');
    return parts.map(footprint);
  };
  const round = value => Math.round(value * 10000) / 10000;
  pcb.layout = (parts, previous = null) => {
    const board = previous ? copy(previous) : { width: 100, height: 70, placements: [], tracks: [] };
    const old = new Map(board.placements.map(p => [p.id, p]));
    let x = 4, y = 4, row = 0;
    // 新增元件接續排在現有佈局下方，以免蓋住既有焊盤。
    for (const part of parts) {
      const p = old.get(part.c.id);
      if (p) y = Math.max(y, p.y + (p.angle % 180 ? part.w : part.h) / 2 + 4);
    }
    board.placements = parts.map(part => {
      if (old.has(part.c.id)) return old.get(part.c.id);
      if (x + part.w + 4 > board.width && row) { x = 4; y += row + 6; row = 0; }
      const p = { id: part.c.id, x: round(x + part.w / 2), y: round(y + part.h / 2), angle: 0 };
      x += part.w + 6;
      row = Math.max(row, part.h);
      board.width = Math.max(board.width, Math.min(500, Math.ceil(x)));
      board.height = Math.max(board.height, Math.min(500, Math.ceil(y + row + 4)));
      return p;
    });
    return board;
  };

  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  function toLine(p, a, b) {
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    if (!(t > 0)) return dist(p, a);
    if (t >= 1) return dist(p, b);
    return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
  }
  const cross = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  function gap(a, b, c, d) {
    if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return 0;
    return Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b));
  }
  pcb.rules = { gap, clearance, edge };
  pcb.inspect = (board, parts = pcb.parts()) => {
    const pads = [], segments = [], missing = [], pieces = [], errors = new Set(), invalidTracks = [];
    const netPads = new Map(), byKey = new Map(), parent = new Map();
    const find = key => {
      while (parent.get(key) !== key) {
        parent.set(key, parent.get(parent.get(key)));
        key = parent.get(key);
      }
      return key;
    };
    const inside = (p, radius) => Math.min(p.x, p.y, board.width - p.x, board.height - p.y) >= radius + edge - 1e-6;
    const loc = new Map(board.placements.map(p => [p.id, p]));
    for (const part of parts) {
      const p = loc.get(part.c.id);
      if (!p) throw new Error('The component list changed. Reopen PCB Layout.');
      const [w, h] = p.angle % 180 ? [part.h, part.w] : [part.w, part.h];
      if (part.header && !p.header) errors.add(part.ref + ' has no footprint. Confirm the external header.');
      if (p.x < w / 2 || p.y < h / 2 || p.x + w / 2 > board.width || p.y + h / 2 > board.height)
        errors.add(part.ref + ' extends beyond the board outline.');
      for (const prev of pieces)
        if (Math.abs(p.x - prev.x) < (w + prev.w) / 2 && Math.abs(p.y - prev.y) < (h + prev.h) / 2)
          errors.add(prev.ref + ' and ' + part.ref + ' footprints overlap.');
      const piece = { ...part, ...p, w, h, pads: [] };
      pieces.push(piece);
      for (const pin of part.pads) {
        const delta = CS.rotP(pin.x, pin.y, p.angle);
        const pad = { ...pin, x: round(p.x + delta[0]), y: round(p.y + delta[1]) };
        if (!inside(pad, pad.diameter / 2)) errors.add(pad.ref + ' has a pad too close to the board edge.');
        if (pad.net && pad.name === 'NC') errors.add('Disconnect the NC pin on ' + pad.ref + '.');
        if (pad.net) {
          if (!netPads.has(pad.net)) netPads.set(pad.net, []);
          netPads.get(pad.net).push(pad);
        }
        for (const other of pads)
          if (Math.abs(pad.x - other.x) < 4 && dist(pad, other) < (pad.diameter + other.diameter) / 2 + clearance - 1e-6)
            errors.add('Insufficient clearance between pads on ' + other.ref +
              (other.ref === pad.ref ? '' : ' and ' + pad.ref) + '.');
        pads.push(pad);
        piece.pads.push(pad);
        byKey.set(pad.key, pad);
        parent.set(pad.key, pad.key);
      }
    }
    board.tracks.forEach((t, i) => {
      const a = byKey.get(t.a), b = byKey.get(t.b);
      if (!a?.net || a.net !== b?.net) {
        invalidTracks.push(i);
        errors.add('Track ' + (i + 1) + ' has invalid endpoints. Remove it and reroute.');
        return;
      }
      parent.set(find(a.key), find(b.key));
      const points = [a, ...t.via.map(([x, y]) => ({ x, y })), b];
      for (let j = 1; j < points.length; j++) {
        const s = { a: points[j - 1], b: points[j], net: a.net, width: t.width, i };
        const r = s.width / 2;
        if (!inside(s.a, r) || !inside(s.b, r)) errors.add('The ' + s.net + ' track is too close to the board edge.');
        const x0 = Math.min(s.a.x, s.b.x) - r - clearance, x1 = Math.max(s.a.x, s.b.x) + r + clearance;
        const y0 = Math.min(s.a.y, s.b.y) - r - clearance, y1 = Math.max(s.a.y, s.b.y) + r + clearance;
        for (const pad of pads) {
          const radius = pad.diameter / 2;
          if (pad.x < x0 - radius || pad.x > x1 + radius || pad.y < y0 - radius || pad.y > y1 + radius) continue;
          if (pad.net !== s.net && toLine(pad, s.a, s.b) < pad.diameter / 2 + r + clearance - 1e-6)
            errors.add('Insufficient clearance between the ' + s.net + ' track and ' + pad.ref + ' pad ' + pad.pad + '.');
        }
        for (const prev of segments) {
          const half = prev.width / 2;
          if (Math.min(prev.a.x, prev.b.x) > x1 + half || Math.max(prev.a.x, prev.b.x) < x0 - half ||
              Math.min(prev.a.y, prev.b.y) > y1 + half || Math.max(prev.a.y, prev.b.y) < y0 - half) continue;
          if (s.net !== prev.net && gap(s.a, s.b, prev.a, prev.b) < r + prev.width / 2 + clearance - 1e-6)
            errors.add('Tracks on ' + s.net + ' and ' + prev.net + ' cross or run too close together.');
        }
        segments.push(s);
      }
    });
    // 只認明確接到焊盤的導線。未接飛線依群組最近距離逐一串接。
    for (const group of netPads.values()) {
      const root0 = find(group[0].key);
      const waiting = group.filter(p => find(p.key) !== root0);
      let points = group.filter(p => find(p.key) === root0);
      const choices = new Map();
      while (waiting.length) {
        let best;
        for (const b of waiting) {
          let nearest = choices.get(b);
          for (const a of points) {
            const d = dist(a, b);
            if (!nearest || d < nearest.d) nearest = { a, b, d };
          }
          choices.set(b, nearest);
          if (!best || nearest.d < best.d) best = nearest;
        }
        missing.push(best);
        const root = find(best.b.key);
        points = [];
        for (let i = waiting.length - 1; i >= 0; i--)
          if (find(waiting[i].key) === root) points.push(...waiting.splice(i, 1));
      }
    }
    return { pieces, pads, segments, missing, errors: [...errors], invalidTracks };
  };
})(window.CS);
