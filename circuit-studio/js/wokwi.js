'use strict';
// Wokwi diagram.json v1 — https://docs.wokwi.com/diagram-format
// The sketch is a separate file. Keep the imported text inert until the user runs it.
(function (CS) {
  const types = new Map(Object.entries({
    uno: 'wokwi-arduino-uno', nano: 'wokwi-arduino-nano', mega: 'wokwi-arduino-mega',
    resistor: 'wokwi-resistor', led: 'wokwi-led', breadboard: 'wokwi-breadboard',
    lcd1602: 'wokwi-lcd1602', lcd2004: 'wokwi-lcd2004', keypad: 'wokwi-membrane-keypad'
  }));
  const lookup = new Map([...types].map(([cs, wokwi]) => [wokwi, cs]));
  lookup.set('wokwi-breadboard-half', 'breadboard');
  lookup.set('wokwi-breadboard-mini', 'breadboard');
  const boardPins = {
    GND3: 'GND.1', GND1: 'GND.2', GND2: 'GND.3', '3V3': '3.3V',
    '5V': '5V', VIN: 'VIN', IOREF: 'IOREF', AREF: 'AREF', RESET: 'RESET'
  };
  const aliases = {
    uno: { ...boardPins, SCL: 'A5.2', SDA: 'A4.2' },
    mega: { ...boardPins, GND_A: 'GND.4', GND_B: 'GND.5', '5V_A': '5V.1', '5V_B': '5V.2',
      SCL: '21', SDA: '20' },
    nano: { GND1: 'GND.1', GND2: 'GND.2', RST: 'RESET', RST2: 'RESET.2',
      '3V3': '3.3V', AREF: 'AREF', '5V': '5V', VIN: 'VIN' }
  };
  function pinName(c, id) {
    if (c.type === 'breadboard') {
      const row = id[0];
      if (/^[a-j]$/.test(row)) return id.slice(1) + (row < 'f' ? 't.' : 'b.') + row;
      return id.slice(0, 2).toLowerCase() + '.' + id.slice(2);
    }
    if (c.type === 'led') return id === 'K' ? 'C' : 'A';
    if (aliases[c.type]) {
      if (/^D\d+$/.test(id)) return id.slice(1);
      if (/^A\d+$/.test(id)) return id;
      return aliases[c.type][id];
    }
    return id;
  }

  function inputPins(c) {
    const map = new Map();
    for (const { id } of CS.pinsOf(c)) {
      const label = pinName(c, id);
      if (label) map.set(label, id);
      map.set(id, id);
    }
    if (aliases[c.type]) {
      map.set('GND', 'GND1');
      if (c.type === 'mega') {
        map.set('21.2', 'SCL');
        map.set('20.2', 'SDA');
      }
      if (c.type === 'nano') {
        for (const [name, id] of Object.entries({ 'GND.3': 'GND1', 'RESET.3': 'RST', '5V.2': '5V',
          '11.2': 'D11', '12.2': 'D12', '13.2': 'D13' })) map.set(name, id);
      }
    }
    return map;
  }

  // Distances are in CSS pixels at 96 dpi. Wokwi rotates about the center, CS about its origin.
  const scale = 0.96;
  const round = n => Math.round(n * 100) / 100;
  function offset(c) {
    const def = CS.defOf(c), size = def.dynSize ? def.dynSize(c.props) : def;
    const [x, y] = CS.rotP(size.w / 2, size.h / 2, c.rot);
    const [dx, dy] = { led: [-5.4, -3.6], resistor: [9.6, 3.95], breadboard: [2.8, 16.2] }[c.type] || [0, 0];
    return [(x - size.w / 2) * scale - dx, (y - size.h / 2) * scale - dy];
  }
  function properties(type, attrs, id, warnings) {
    const props = { ...CS.Components[type].defaultProps };
    if (type === 'resistor') {
      props.value = CS.parseEng(attrs.value ?? '1000', 'Ω');
      if (!Number.isFinite(props.value)) throw new Error(id + ' has an invalid resistance value.');
    }
    if (type === 'led') {
      const raw = String(attrs.color || 'red').toLowerCase();
      const color = new Map([['#ff0000', 'red'], ['#0000ff', 'blue'], ['#ffffff', 'white'],
        ['#ffff00', 'yellow'], ['#00ff00', 'green'], ['#008000', 'green']]).get(raw) || raw;
      if (['red', 'green', 'blue', 'yellow', 'white'].includes(color)) props.color = color;
      else warnings.add(id + ' uses an unsupported color. It will appear in red.');
    }
    if (type.startsWith('lcd')) {
      if (String(attrs.pins).toLowerCase() !== 'i2c') {
        warnings.add(id + ' was skipped because it uses a parallel LCD interface. Only I²C displays are supported.');
        return null;
      }
      const addr = Number(attrs.i2cAddress ?? 0x27);
      if (addr !== 0x27 && addr !== 0x3f) {
        warnings.add(id + ' was skipped because its I²C address is unsupported.');
        return null;
      }
      props.addr = addr === 0x27 ? '0x27' : '0x3F';
    }
    if (type === 'keypad' && (attrs.keys || Number(attrs.columns ?? 4) !== 4)) {
      warnings.add(id + ' was imported as a standard 4×4 keypad.');
    }
    if (attrs.frequency && attrs.frequency !== '16m') warnings.add('The custom clock frequency for ' + id + ' was ignored.');
    return props;
  }

  // Snap $bb contact pairs to real holes. CS automatically joins *all* coincident pins.
  // Avoid creating extra connections when two libraries have different body or pin layouts.
  function place(comps, links, warnings) {
    const contacts = new Map(), filled = new Set();
    for (const link of links) {
      if (!link.steps.includes('$bb')) continue;
      let a = link.a, b = link.b;
      if (a.comp.type === 'breadboard') [a, b] = [b, a];
      if (b.comp.type !== 'breadboard' || a.comp.type === 'breadboard') continue;
      if (!contacts.has(a.comp)) contacts.set(a.comp, new Map());
      contacts.get(a.comp).set(a.p, b);
    }
    const order = c => c.type === 'breadboard' ? 0 : contacts.has(c) ? 1 : 2;
    for (const c of [...comps].sort((a, b) => order(a) - order(b))) {
      const targets = contacts.get(c);
      const pins = CS.pinsOf(c);
      const expected = new Map();
      if (targets) {
        for (const [id, b] of targets) expected.set(id, CS.pinWorldPos(b.comp, b.p).join(','));
        const [id, b] = targets.entries().next().value;
        const [tx, ty] = CS.pinWorldPos(b.comp, b.p);
        const ref = CS.pinById(c, id);
        const original = c.rot;
        for (const delta of [0, 180, 90, 270]) {
          c.rot = (original + delta) % 360;
          const [dx, dy] = CS.rotP(ref.x, ref.y, c.rot);
          c.x = tx - dx; c.y = ty - dy;
          if ([...expected].every(([p, pos]) => CS.pinWorldPos(c, p).join(',') === pos)) break;
          if (delta === 270) {
            c.rot = original;
            c.x = CS.compWorldBounds(b.comp).x1 + 30;
            c.y = ty;
            warnings.add(c.id + ' uses jumper wires because its pins do not align with the breadboard.');
          }
        }
      }
      let shifts = 0;
      while (pins.some(({ id }) => {
        const pos = CS.pinWorldPos(c, id).join(',');
        return filled.has(pos) && expected.get(id) !== pos;
      })) {
        if (++shifts > 512) throw new Error('Too many components overlap. Move them apart in Wokwi before importing.');
        c.x += c.type === 'breadboard' ? 710 : 30;
      }
      if (shifts) warnings.add('Some components were moved apart to prevent unintended connections between overlapping pins.');
      for (const { id } of pins) filled.add(CS.pinWorldPos(c, id).join(','));
    }
  }

  function route(start, end, steps, warnings) {
    if (!steps.length || steps.includes('$bb')) return null;
    if (steps.length > 512 || steps.filter(s => s === '*').length > 1 ||
        !steps.every(s => typeof s === 'string' && (s === '*' || /^[hv][+-]?(?:\d+\.?\d*|\.\d+)$/.test(s) &&
        Math.abs(Number(s.slice(1))) < 100000))) {
      warnings.add('Some wire paths could not be converted. Both endpoint connections were preserved.');
      return null;
    }
    function path(point, moves) {
      const points = [point];
      for (const move of moves) {
        const axis = move[0] === 'h' ? 0 : 1;
        point = [...point];
        point[axis] = round(point[axis] + Number(move.slice(1)) / scale);
        points.push(point);
      }
      return points;
    }
    const split = steps.indexOf('*');
    const from = path(start, split < 0 ? steps : steps.slice(0, split));
    const to = path(end, split < 0 ? [] : steps.slice(split + 1).reverse()).reverse();
    const corner = [to[0][0], from[from.length - 1][1]];
    const points = [...from, corner, ...to].filter((p, i, all) => !i || p.join(',') !== all[i - 1].join(','));
    return points.length >= 2 ? points : null;
  }

  function read(text, code = '') {
    let doc;
    try { doc = JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch { throw new Error('Could not read the Wokwi diagram.json file.'); }
    if (doc?.version !== 1 || !Array.isArray(doc.parts) || !Array.isArray(doc.connections)) {
      throw new Error('Choose a Wokwi diagram.json file in version 1 format.');
    }
    const warnings = new Set(), comps = [], wires = [], index = new Map(), ids = new Set();
    if (doc.serialMonitor || Object.keys(doc.dependencies || {}).length) {
      warnings.add('Wokwi serial monitor and custom chip settings were skipped.');
    }
    let cursor = 0, power;
    for (const part of doc.parts) {
      const { id, type: kind, left, top, attrs = {}, rotate = 0 } = part || {};
      if (typeof id !== 'string' || !id.trim() || id.includes(':') || typeof kind !== 'string' || ids.has(id)) {
        throw new Error('The Wokwi diagram contains duplicate or invalid part IDs.');
      }
      ids.add(id);
      if (!attrs || typeof attrs !== 'object' || Array.isArray(attrs) || !Number.isFinite(rotate) ||
          ![left, top].every(n => n === undefined || Number.isFinite(n) && Math.abs(n) < 1e6)) {
        throw new Error(id + ' has invalid properties or coordinates.');
      }
      const symbol = kind === 'wokwi-vcc' || kind === 'wokwi-gnd';
      const type = symbol ? 'psu' : lookup.get(kind);
      if (!type) { warnings.add('Skipped unsupported part ' + kind + ' and its connections.'); continue; }
      const props = properties(type, attrs, id, warnings);
      if (!props) continue;
      if (type === 'breadboard' && kind !== types.get(type)) warnings.add('Smaller breadboards were replaced with 830-point boards using the original hole numbers.');
      if (rotate % 90) warnings.add('The rotation of ' + id + ' was rounded to the nearest 90°.');
      const c = { id, type, props, rot: ((Math.round(rotate / 90) * 90) % 360 + 360) % 360 };
      const [dx, dy] = offset(c);
      c.x = left === undefined ? cursor : CS.snap((left + dx) / scale);
      c.y = top === undefined ? 0 : CS.snap((top + dy) / scale);
      if (symbol) {
        warnings.add('Wokwi VCC and GND symbols were combined into a single 5 V supply. Verify the voltage.');
        index.set(id, { comp: power || c, pins: new Map([kind === 'wokwi-vcc' ? ['VCC', 'VP'] : ['GND', 'VN']]) });
        if (power) continue;
        power = c;
      } else index.set(id, { comp: c, pins: inputPins(c) });
      comps.push(c);
      cursor = Math.max(cursor, CS.snap(CS.compWorldBounds(c).x1 + 60));
    }
    if (!comps.length) throw new Error('This Wokwi project has no supported parts. ' + [...warnings].slice(0, 3).join(' '));
    function endpoint(raw) {
      if (typeof raw !== 'string' || !/^[^:]+:[^:]+$/.test(raw)) throw new Error('The Wokwi diagram contains an invalid wire endpoint.');
      const [id, pin] = raw.split(':');
      const item = index.get(id);
      if (!item && ids.has(id)) return null;
      if (!item?.pins.has(pin)) { warnings.add('Pin ' + raw + ' was not found. Its connections were skipped.'); return null; }
      return { comp: item.comp, p: item.pins.get(pin) };
    }
    const links = [];
    for (const row of doc.connections) {
      if (!Array.isArray(row) || row.length < 2 || (row[3] != null && !Array.isArray(row[3]))) {
        throw new Error('The Wokwi diagram contains an invalid connection.');
      }
      const a = endpoint(row[0]), b = endpoint(row[1]);
      if (!a || !b || (a.comp === b.comp && a.p === b.p)) continue;
      const color = typeof row[2] === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+)$/i.test(row[2]) ? row[2] : '#488379';
      links.push({ a, b, color, steps: row[3] || [] });
    }
    place(comps, links, warnings);
    const ref = end => ({ c: end.comp.id, p: end.p });
    let seq = 1;
    for (const { a, b, color, steps } of links) {
      const start = CS.pinWorldPos(a.comp, a.p), end = CS.pinWorldPos(b.comp, b.p);
      if (steps.includes('$bb') && start.join(',') === end.join(',')) continue;
      while (ids.has('w' + seq)) seq++;
      wires.push({ id: 'w' + seq++, a: ref(a), b: ref(b), color, route: route(start, end, steps, warnings) });
    }
    const project = CS.parseProject({ comps, wires, code, seq });
    return { project, warnings: [...warnings] };
  }

  function write() {
    const warnings = new Set(), parts = [], connections = [], endpoints = new Map();
    const used = new Set(CS.state.comps.map(c => c.id));
    const idFor = base => {
      let id = base;
      while (used.has(id)) id += '_';
      used.add(id);
      return id;
    };
    const key = (c, p) => c + ':' + p;
    const positions = new Map(), mega = new Set();
    for (const c of CS.state.comps) {
      const id = c.id, pr = c.props;
      if (c.type === 'psu' && pr.voltage === 5) {
        for (const [pin, name] of [['VP', 'VCC'], ['VN', 'GND']]) {
          const [x, y] = CS.pinWorldPos(c, pin), partId = idFor(id + '_' + name);
          parts.push({ type: 'wokwi-' + name.toLowerCase(), id: partId, left: round(x * scale), top: round(y * scale), attrs: {} });
          endpoints.set(key(id, pin), key(partId, name));
        }
        warnings.add('The 5 V supply uses shared VCC and GND symbols in Wokwi. Current limits are omitted.');
      } else {
        if (!types.has(c.type) || (c.type === 'breadboard' && pr.railSplit)) {
          warnings.add('Skipped ' + CS.defOf(c).name + (pr.railSplit ? ' (split power rails)' : '') + '. Connections between supported pins are preserved.');
          continue;
        }
        const [dx, dy] = offset(c), attrs = {};
        if (c.type === 'mega') mega.add(id);
        if (c.type === 'led') Object.assign(attrs, { color: pr.color, flip: '1' });
        if (c.type === 'resistor') {
          attrs.value = String(pr.value);
          if (pr.span !== 6) warnings.add('Wokwi resistors have fixed lead spacing. Check their placement.');
        }
        if (c.type.startsWith('lcd')) Object.assign(attrs, { pins: 'i2c', i2cAddress: pr.addr.toLowerCase() });
        parts.push({ type: types.get(c.type), id, left: round(c.x * scale - dx),
          top: round(c.y * scale - dy), rotate: c.rot || 0, attrs });
        for (const { id: pin } of CS.pinsOf(c)) {
          const name = pinName(c, pin);
          if (name) endpoints.set(key(id, pin), key(id, name));
        }
      }
      for (const { id: pin } of CS.pinsOf(c)) {
        const pos = CS.pinWorldPos(c, pin).map(Math.round).join(',');
        if (!positions.has(pos)) positions.set(pos, []);
        positions.get(pos).push({ c, pin });
      }
    }
    if (!parts.length) throw new Error('There are no supported components to export to Wokwi.');
    if (parts.filter(part => part.type.startsWith('wokwi-arduino-')).length > 1) {
      warnings.add('Wokwi will run the sketch on the first Arduino only.');
    }
    // Track exported connectivity separately so omitted perfboards/split rails become explicit wires.
    const parent = new Map();
    function find(id) {
      let root = id;
      while (parent.has(root)) root = parent.get(root);
      if (root !== id) parent.set(id, root);
      return root;
    }
    function join(a, b) {
      const x = find(a), y = find(b);
      if (x !== y) parent.set(y, x);
    }
    for (const c of CS.state.comps) {
      if (c.type !== 'breadboard' || c.props.railSplit) continue;
      for (const group of CS.netsOfComp(c)) {
        for (const pin of group.slice(1)) join(key(c.id, group[0]), key(c.id, pin));
      }
    }
    const connect = (a, b, color, steps) => {
      for (const from of [a, b]) {
        const [id, pin] = from.split(':');
        if (mega.has(id) && (pin === 'SDA' || pin === 'SCL')) {
          warnings.add('Mega SDA and SCL were mapped to digital pins 20 and 21, respectively.');
        }
      }
      if (endpoints.get(a) !== endpoints.get(b)) connections.push([endpoints.get(a), endpoints.get(b), color, steps]);
      join(a, b);
    };
    for (const wire of CS.state.wires) {
      const a = key(wire.a.c, wire.a.p), b = key(wire.b.c, wire.b.p);
      if (!endpoints.has(a) || !endpoints.has(b)) {
        for (const pin of [a, b]) {
          if (!endpoints.has(pin) && parts.some(p => p.id === pin.split(':')[0])) warnings.add('Skipped the unsupported pin ' + pin + '.');
        }
        continue;
      }
      const steps = [];
      if (wire.bend) warnings.add('Curved wires were converted to right-angle paths for Wokwi.');
      if (wire.route) {
        for (let i = 1; i < wire.route.length - 1; i++) {
          const [x, y] = wire.route[i], [px, py] = wire.route[i - 1];
          if (x !== px) steps.push('h' + round((x - px) * scale));
          if (y !== py) steps.push('v' + round((y - py) * scale));
        }
      }
      connect(a, b, wire.color, steps);
    }
    for (const group of positions.values()) {
      if (group.length < 2) continue;
      group.sort((a, b) => Number(a.c.type === 'breadboard') - Number(b.c.type === 'breadboard'));
      const base = group.pop(), b = key(base.c.id, base.pin);
      if (!endpoints.has(b)) continue;
      for (const { c, pin } of group) {
        const a = key(c.id, pin);
        if (!endpoints.has(a)) { warnings.add('Skipped the unsupported pin ' + a + '.'); continue; }
        const insert = base.c.type === 'breadboard' && (c.type === 'led' || c.type === 'resistor' && c.props.span === 6);
        connect(a, b, insert ? '' : '#488379', insert ? ['$bb'] : []);
      }
    }
    for (const { nodes } of CS.schematic.buildNetlist().nets.values()) {
      const pins = nodes.map(n => key(n.c.id, n.pinId)).filter(pin => endpoints.has(pin));
      for (const pin of pins.slice(1)) if (find(pins[0]) !== find(pin)) connect(pins[0], pin, '#488379', []);
    }
    const doc = { version: 1, author: 'Circuit Studio', editor: 'wokwi', parts, connections, dependencies: {} };
    return { data: JSON.stringify(doc, null, 2), warnings: [...warnings] };
  }

  CS.wokwi = { import: read, export: write };
})(window.CS);
