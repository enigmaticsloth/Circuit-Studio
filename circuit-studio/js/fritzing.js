'use strict';
// Fritzing 1.0.3 內建零件及 sketch XML，座標單位為每英吋 90 點。
// https://github.com/fritzing/fritzing-app/wiki/2.2-Sketch-file-format
(function (CS) {
  const scale = 0.9;
  const xml = str => String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const num = n => +n.toFixed(4);
  const point = (x, y) => `x="${num(x)}" y="${num(y)}"`;
  const connector = id => 'connector' + id;
  const node = (index, pin) => index + ':' + pin;
  const plus = ([a, b], [x, y]) => [a + x, b + y];
  const minus = ([a, b], [x, y]) => [a - x, b - y];
  const turn = (pt, rot) => CS.rotP(...pt, rot);
  const read = (el, a) => el?.getAttribute(a) || '';
  const children = (el, name) => el ? Array.from(el.children).filter(v => v.localName === name) : [];
  const child = (el, name) => children(el, name)[0];
  const fileName = path => path.split(/[\\/]/).pop();
  const colours = { red: 'Red (633nm)', blue: 'Blue (470nm)', yellow: 'Yellow (592nm)', green: 'Green (555nm)', white: 'White (4500K)' };
  const transistors = {
    NPN_EBC: 'NPN-to92-ebc', NPN_CBE: '2244EBEC10e', NPN_ECB: 'NPN_92_ECB',
    PNP_EBC: '2244EBEC21e', PNP_CBE: 'PNP-CBE', PNP_ECB: 'PNP_92_ECB'
  };
  const modernBB = 'Breadboard-RSR03MB102-ModuleID';
  const modernHalf = '0152b316-ca6e-11ee-a6fa-8be78db221f8BreadboardModuleID';
  const oldHalf = '13f88e58b86d08d73d112f0fb05e6968';
  // 只匯入電氣特性；這些表面黏著零件在畫布中須改以有腳元件表示。
  const smdAliases = new Map([
    ['805ColorLEDModuleID', '5mmColorLEDModuleID'],
    ['lijae56546nar346gnn-ResistorModuleID', 'ResistorModuleID'],
    ['75f728f5-a5d6-435d-8790-d57fd4f5cafeCapacitorModuleID', '100milCeramicCapacitorModuleID'],
    ['e593865a-8a0f-4519-9b63-41a9c67e3b51CapacitorModuleID', 'MediumElectrolyticCapacitorModuleID'],
    ['fb258071-7a2a-49cf-ba81-3dd52526a3aaCapacitorModuleID', 'LargeElectrolyticCapacitorModuleID']
  ]);
  const modules = {
    uno: ['arduino_Uno_Rev3(fix)', 'arduino_uno(rev3)-icsp', 'arduino_uno(rev3)-icsp_only', 'arduino_Uno_Rev3', 'ArduinoUnoR3'],
    nano: ['Arduino Nano3(fix)', 'Arduino Nano3(icsp)', 'Arduino Nano3'],
    mega: ['Arduino_MEGA_2560-Rev3(fix)', 'Arduino_MEGA_2560-Rev3'],
    led: ['5mmColorLEDModuleID', '3mmColorLEDModuleID'],
    resistor: ['ResistorModuleID', '5BandResistorModuleID'],
    capacitor: ['SmallElectrolyticCapacitorModuleID', 'MediumElectrolyticCapacitorModuleID',
      'LargeElectrolyticCapacitorModuleID','100milCeramicCapacitorModuleID', '200milCeramicCapacitorModuleID'],
    transistor: Object.values(transistors),
    breadboard: [modernBB, 'BreadboardModuleID', modernHalf, oldHalf, 'HalfBreadboardModuleID',
      'HalfMinusBreadboardModuleID', 'MiniBreadboardModuleID', 'TinyBreadboardModuleID']
  };
  const types = new Map(Object.entries(modules).flatMap(([type, ids]) => ids.map(id => [id, type])));
  const customTypes = ['perfboard', 'lcd1602', 'lcd2004', 'keypad', 'psu', 'vcm', 'airpump', 'l298n', 'abp', 'header', 'transistor', 'mega'];

  // Fritzing 編號為零件庫的 connector id，與電路板上的絲印或腳位序號不同。
  function boardPins(type, id) {
    const pins = new Map();
    const add = (start, names) => names.forEach((name, i) => pins.set(name, connector(start + i)));
    const range = (start, prefix, a, b) => add(start, Array.from({ length: Math.abs(a - b) + 1 },
      (_, i) => prefix + (a + Math.sign(b - a) * i)));
    if (id === 'ArduinoUnoR3') {
      add(0, ['AREF', 'GND3']);
      range(2, 'D', 13, 0);
      add(16, ['RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN']);
      range(22, 'A', 0, 5);
      add(28, ['NC', 'IOREF', 'SCL', 'SDA']);
    } else if (type === 'nano') {
      add(16, ['D1', 'D0', 'RST2', 'GND2']);
      range(20, 'D', 2, 12);
      add(31, ['VIN', 'GND1', 'RST', '5V']);
      range(35, 'A', 7, 0);
      add(43, ['AREF', '3V3', 'D13']);
    } else {
      const mega = type === 'mega';
      add(mega ? 255 : 84, ['IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN']);
      add(mega ? 254 : 91, ['NC']);
      range(mega ? 262 : 61, 'D', 0, 7);
      if (mega) {
        range(0, 'A', 8, 15);
        range(8, 'A', 0, 7);
        range(46, 'D', 21, 14);
        add(234, ['SCL', 'SDA', 'AREF', 'GND3']);
        range(238, 'D', 13, 8);
        add(343, ['5V_A', '5V_B']);
        range(345, 'D', 22, 53);
        add(377, ['GND_A', 'GND_B']);
      } else {
        range(0, 'A', 0, 5);
        add(39, ['ICSP_MISO', 'ICSP_VCC', 'ICSP_SCK', 'ICSP_MOSI', 'ICSP_RST', 'ICSP_GND']);
        range(51, 'D', 8, 13);
        add(57, ['GND3', 'AREF', 'SDA', 'SCL']);
      }
    }
    return pins;
  }

  function breadboardId(pin, board) {
    // 新版 A 排在下、舊版在上。舊版的前兩列編作 98/99，電源軌從中截斷。
    const modern = board === modernBB || board === modernHalf || board === oldHalf;
    const legacy = board === 'BreadboardModuleID' || board === 'HalfBreadboardModuleID';
    const [, row, digits] = pin.match(/^([a-j]|[TB][PN])(\d+)$/);
    const n = Number(digits);
    if (row.length === 1) {
      if (modern) return 'pin' + n + 'JIHGFEDCBA'[row.charCodeAt(0) - 97];
      return row.toUpperCase() + (legacy ? (n < 3 ? n + 97 : n - 2) : n);
    }
    const i = ['TP', 'TN', 'BP', 'BN'].indexOf(row);
    const col = n + Math.floor((n - 1) / 5);
    return modern ? 'pin' + (col + 2) + 'YZWX'[i] : 'WXYZ'[i] + (col + (n > 25 ? 1 : 0));
  }

  function pinMap(c, id) {
    const map = new Map(), list = CS.pinsOf(c);
    if (id.startsWith('CSv1_')) list.forEach((p, i) => map.set(p.id, connector(i)));
    else if (c.type === 'breadboard') list.forEach(p => map.set(p.id, breadboardId(p.id, id)));
    else if (['uno', 'nano', 'mega'].includes(c.type)) return boardPins(c.type, id);
    else if (c.type === 'transistor') list.forEach((p, i) => map.set(p.id, connector('EBC'.indexOf(c.props.pinout[i]))));
    else {
      const flip = c.type === 'led' || (c.type === 'capacitor' && c.props.kind === 'elec');
      list.forEach((p, i) => map.set(p.id, connector(flip ? 1 - i : i)));
    }
    return map;
  }

  // 以第一個接腳對齊兩套座標；Nano 的零件庫圖為直向，LED 和電解電容的正負腳左右相反。
  function alignment(c, id) {
    const own = id.startsWith('CSv1_');
    let angle = 0, flip = 1, anchor = [0, 0], local = [0, 0];
    if (!own) {
      angle = c.type === 'nano' ? 90 : 0;
      if (c.type === 'nano' || c.type === 'led' || (c.type === 'capacitor' && c.props.kind === 'elec')) flip = -1;
      const first = CS.pinsOf(c)[0];
      local = [first.x * scale, first.y * scale];
      anchor = ({
        uno: [89.064, 9], mega: [89.064, 9], nano: [58.5, 139.5],
        breadboard: [13.65, 45], led: [14.661, 67.2786], resistor: [19.31265 - c.props.span * 4.5, 4.5405],
        transistor: [1.35, 39.074], capacitor: flip < 0 ? [13.401, 56.0394] : [3.969, 40.3443]
      })[c.type] || local;
    }
    return { angle, flip, offset: minus(local, turn([anchor[0] * flip, anchor[1]], angle)) };
  }

  // 內建 Arduino 的實體排針間距與畫布略有差異。由 .fzp 的 connector 編號找
  // Fritzing SVG 的圓心（72 dpi 換算到 90 dpi），再套用零件本身的鏡射及旋轉。
  function boardCenter(type, n) {
    if (type === 'nano') return [n < 31 ? 4.5 : 58.5, 13.5 + (n - 16) % 15 * 9];
    if (type === 'uno') {
      if (n <= 5) return [202.465 + n * 9, 180];
      if (n <= 44) return [247.916 + ((n - 39) % 2) * 9, 81 + Math.floor((n - 39) / 2) * 9];
      if (n <= 60) return [89.065 + (60 - n) * 9, 9];
      if (n <= 68) return [247.465 - (n - 61) * 9, 9];
      return [n === 91 ? 121.465 : 130.465 + (n - 84) * 9, 180];
    }
    if (n <= 15) return [(n < 8 ? 283.465 : 202.465) + n % 8 * 9, 180];
    if (n <= 53) return [328.465 - (n - 46) * 9, 9];
    if (n <= 243) return [89.065 + (n - 234) * 9, 9];
    if (n <= 261) return [121.465 + (n - 254) * 9, 180];
    if (n <= 269) return [247.465 - (n - 262) * 9, 9];
    return [355.46625 + (n - 343) % 2 * 9, 9 + Math.floor((n - 343) / 2) * 9];
  }

  function pinPoint({ c, id, pins }, pin) {
    if (id.startsWith('CSv1_') || !['uno', 'mega', 'nano'].includes(c.type))
      return CS.pinWorldPos(c, pin).map(v => v * scale);
    const [x, y] = boardCenter(c.type, Number(pins.get(pin).slice('connector'.length)));
    const { angle, flip, offset } = alignment(c, id);
    const origin = plus([c.x * scale, c.y * scale], turn(offset, c.rot));
    return plus(origin, turn([flip * x, y], c.rot + angle));
  }

  const moduleFor = (c, customMega) => {
    if (c.type === 'breadboard' && c.props.railSplit) return 'BreadboardModuleID';
    if (c.type === 'capacitor' && c.props.kind === 'cer') return '100milCeramicCapacitorModuleID';
    if (c.type === 'transistor') return c.props.pkg === 'TO-92' && transistors[c.props.kind + '_' + c.props.pinout];
    if (c.type === 'mega' && customMega) return null;
    return modules[c.type]?.[0];
  };
  const uniqueProps = (c, id) => {
    const p = c.props;
    if (id.startsWith('CSv1_')) return { 'cstudio-props': JSON.stringify(p) };
    if (c.type === 'resistor') return { resistance: p.value, 'pin spacing': p.span * 100 + ' mil', 'cstudio-label': +p.showLabel };
    if (c.type === 'led') return { color: colours[p.color] };
    if (c.type === 'capacitor') return { capacitance: p.value + 'F', voltage: p.volt + 'V', 'cstudio-label': +p.showLabel };
    if (c.type === 'transistor') return { 'part number': p.model };
    return {};
  };

  // 離線產生自訂零件，只附實體圖和符號；沒有實測焊盤尺寸的模組不產生 PCB 封裝。
  function customPart(c, files) {
    let hash = 0;
    for (const ch of JSON.stringify(c.props)) hash = (Math.imul(hash, 31) + ch.codePointAt(0)) >>> 0;
    const id = `CSv1_${c.type}_${hash.toString(16)}`;
    if (files.has(`part.${id}.fzp`)) return id;
    const def = CS.defOf(c), pins = CS.pinsOf(c);
    const { w, h } = def.dynSize ? def.dynSize(c.props) : def;
    const svg = (width, height) => CS.E(null, 'svg', {
      width: width / 100 + 'in', height: height / 100 + 'in', viewBox: `0 0 ${width} ${height}`
    });
    const actual = svg(w, h);
    CS.installDefs(actual);
    const bb = CS.G(actual, { id: 'breadboard' });
    def.draw(bb, c.props, c);
    for (const el of actual.querySelectorAll('[filter]')) el.removeAttribute('filter');
    for (const el of actual.querySelectorAll('filter')) el.remove();
    const symbol = svg(150, pins.length * 10 + 24), sch = CS.G(symbol, { id: 'schematic' });
    CS.RR(sch, 10, 1, 139, 22 + pins.length * 10, 1, { fill: '#fff', stroke: '#111' });
    CS.T(sch, 80, 10, c.type.toUpperCase(), { size: 7, fill: '#111' });
    const entries = pins.map((p, i) => {
      const name = xml(p.name || p.id), pin = connector(i), y = 20 + 10 * i;
      CS.C(bb, p.x, p.y, 2.5, { id: pin + 'pin', fill: '#e2b457', stroke: '#493014', 'stroke-width': 0.5 });
      CS.L(sch, 0, y, 10, y, { id: pin + 'pin', stroke: '#111', 'stroke-width': 1 });
      CS.RR(sch, 0, y - 0.5, 1, 1, 0, { id: pin + 'terminal', fill: 'none' });
      CS.T(sch, 14, y + 2, p.id, { size: 6, anchor: 'start', fill: '#111' });
      return `<connector id="${pin}" name="${name}" type="${c.type === 'perfboard' ? 'female' : 'male'}">` +
        `<description>${name}</description><views><breadboardView><p layer="breadboard" svgId="${pin}pin"/></breadboardView>` +
        `<schematicView><p layer="schematic" svgId="${pin}pin" terminalId="${pin}terminal"/></schematicView></views></connector>`;
    });
    const ids = pinMap(c, id);
    const buses = (CS.netsOfComp(c) || []).map((group, i) =>
      `<bus id="bus${i}">` + group.map(p => `<nodeMember connectorId="${ids.get(p)}"/>`).join('') + '</bus>').join('');
    const layer = (view, name) => `<${view}View><layers image="${name}/${id}_${name}.svg">` +
      `<layer layerId="${name}"/></layers></${view}View>`;
    files.set(`part.${id}.fzp`, `<module moduleId="${id}" fritzingVersion="1.0.3">` +
      `<version>1</version><author>Circuit Studio</author><title>${xml(def.name)}</title><label>U</label>` +
      `<properties><property name="family">Circuit Studio ${c.type}</property></properties>` +
      `<views>${layer('icon', 'icon')}${layer('breadboard', 'breadboard')}${layer('schematic', 'schematic')}</views>` +
      `<connectors>${entries.join('')}</connectors><buses>${buses}</buses></module>`);
    const serializer = new XMLSerializer();
    files.set(`svg.breadboard.${id}_breadboard.svg`, serializer.serializeToString(actual));
    bb.setAttribute('id', 'icon');
    files.set(`svg.icon.${id}_icon.svg`, serializer.serializeToString(actual));
    files.set(`svg.schematic.${id}_schematic.svg`, serializer.serializeToString(symbol));
    return id;
  }

  function geometry(c, id, z) {
    const { angle, flip, offset } = alignment(c, id);
    const [a, b] = turn([flip, 0], c.rot + angle);
    const [d, e] = turn([0, 1], c.rot + angle);
    const at = plus([c.x * scale, c.y * scale], turn(offset, c.rot));
    return `<geometry z="${z}" ${point(...at)}><transform m11="${a}" m12="${b}" m13="0" ` +
      `m21="${d}" m22="${e}" m23="0" m31="0" m32="0" m33="1"/></geometry>`;
  }

  function wireExtras(w, dx, dy) {
    const len = Math.hypot(dx, dy) || 1, k = w.bend * scale / len;
    const cp = t => point(t * dx - dy * k, t * dy + dx * k);
    return `<wireExtras mils="22.2222" color="${xml(w.color)}" opacity="1" banded="0">` +
      (k ? `<bezier><cp0 ${cp(0.3)}/><cp1 ${cp(0.7)}/></bezier>` : '') + '</wireExtras>';
  }

  // 可撓式腳位的終點相對於腳根。延長電阻兩端，避免不同腳距的元件插錯孔。
  function legGeometry(c, pin, view) {
    const right = pin === 'connector1';
    if (!view && c?.type === 'resistor') {
      const x = right ? 36.0063 : 2.619;
      const dx = (right ? 1 : -1) * (c.props.span * 4.5 - 16.69365);
      return `<geometry ${point(x, 4.5405)}/><leg><point x="0" y="0"/><bezier/><point ${point(dx, 0)}/><bezier/></leg>`;
    }
    return '<geometry x="0" y="0"/>';
  }

  function renderInstance(item) {
    const { id, index, title, layers, props, links, geom, wire } = item;
    const path = id.startsWith('CSv1_') ? ` path="${id}.fzp"` : '';
    let out = `<instance moduleIdRef="${id}" modelIndex="${index}"${path}><title>${title}</title>`;
    for (const [key, val] of Object.entries(props)) out += `<property name="${key}" value="${xml(val)}"/>`;
    out += '<views>';
    ['breadboardView', 'schematicView', 'pcbView'].forEach((view, i) => {
      const layer = layers[i];
      if (!layer) return;
      const placement = i === 0 || wire ? geom :
        `<geometry ${point((index % 5) * 450, Math.floor((index - 1) / 5) * 450)} z="${i === 1 ? 2.5 : 5.5}"/>`;
      out += `<${view} layer="${layer}">${placement}<connectors>`;
      for (const [pin, targets] of links) {
        out += `<connector connectorId="${pin}" layer="${layer}">${legGeometry(item.c, pin, i)}<connects>`;
        for (const [part, pinId] of targets) {
          if (part.layers[i]) out += `<connect connectorId="${pinId}" modelIndex="${part.index}" layer="${part.layers[i]}"/>`;
        }
        out += '</connects></connector>';
      }
      out += `</connectors></${view}>`;
    });
    return out + '</views></instance>';
  }

  function link([a, ap], [b, bp]) {
    if (!ap || !bp) throw new Error('A pin could not be mapped to a Fritzing connector.');
    if (!a.links.has(ap)) a.links.set(ap, []);
    if (!b.links.has(bp)) b.links.set(bp, []);
    a.links.get(ap).push([b, bp]);
    b.links.get(bp).push([a, ap]);
  }

  async function exportSketch() {
    const { comps, wires, code } = CS.parseProject(CS.serialize());
    if (!comps.length) throw new Error('Add a component before exporting to Fritzing.');
    const items = [], parts = new Map(), occupied = new Map(), files = new Map(), custom = new Set();
    for (const c of comps) {
      const index = items.length + 1;
      const megaICSP = c.type === 'mega' && wires.some(w => [w.a, w.b].some(p => p.c === c.id && p.p.startsWith('ICSP')));
      let id = moduleFor(c, megaICSP);
      if (!id) {
        id = customPart(c, files);
        custom.add(CS.defOf(c).name);
      }
      const board = ['uno', 'mega', 'breadboard'].includes(c.type);
      const ground = 'breadboardbreadboard';
      const item = { c, id, index, title: ({ resistor: 'R', led: 'LED', capacitor: 'C', transistor: 'Q' }[c.type] || 'U') + index,
        geom: geometry(c, id, (board ? 1.5 : 2.5) + index * 1e-5),
        layers: [board ? ground : 'breadboard', c.type === 'breadboard' ? ground : 'schematic',
          id.startsWith('CSv1_') ? '' : c.type === 'breadboard' ? ground : 'copper0'],
        pins: pinMap(c, id), links: new Map(), props: uniqueProps(c, id) };
      parts.set(c.id, item);
      items.push(item);
      if (c.type === 'resistor') for (const pin of item.pins.values()) item.links.set(pin, []);
      // Circuit Studio 由座標判斷插接。Fritzing 必須明列每對接觸點，包括沒有跳線的接腳。
      for (const pin of CS.pinsOf(c)) {
        const pos = CS.pinWorldPos(c, pin.id).map(Math.round).join(',');
        const here = [item, item.pins.get(pin.id)];
        if (occupied.has(pos)) link(occupied.get(pos), here);
        else occupied.set(pos, here);
      }
    }
    for (const w of wires) {
      const a = parts.get(w.a.c), b = parts.get(w.b.c);
      let prev = [a, a.pins.get(w.a.p)];
      const path = [pinPoint(a, w.a.p), ...(w.route || []).slice(1, -1).map(p => p.map(n => scale * n)), pinPoint(b, w.b.p)];
      for (let i = 1; i < path.length; i++) {
        const [dx, dy] = minus(path[i], path[i - 1]), index = items.length + 1;
        const geom = `<geometry ${point(...path[i - 1])} z="${3.5 + index * 1e-5}" x1="0" y1="0" ` +
          `x2="${num(dx)}" y2="${num(dy)}" wireFlags="64"/>${wireExtras(w, dx, dy)}`;
        const item = { id: 'WireModuleID', index, title: 'Wire' + index, geom, wire: true,
          props: w.solder ? { 'cstudio-solder': 1 } : {}, layers: ['breadboardWire', 'schematicTrace', 'copper1trace'], links: new Map() };
        items.push(item);
        link(prev, [item, connector(0)]);
        prev = [item, connector(1)];
      }
      link(prev, [b, b.pins.get(w.b.p)]);
    }
    const program = code ? '<programs><program language="Arduino">Circuit.ino</program></programs>' : '';
    const views = ['breadboard', 'schematic', 'pcb'].map(v =>
      `<view name="${v}View" gridSize="0.1in" showGrid="0" alignToGrid="1" backgroundColor="#eff3f5"/>`).join('');
    files.set('Circuit.fz', `<?xml version="1.0" encoding="UTF-8"?><module fritzingVersion="1.0.3">${program}` +
      `<views>${views}</views><instances>${items.map(renderInstance).join('\n')}</instances></module>`);
    if (code) files.set('Circuit.ino', code);
    const warnings = ['Fritzing exports preserve breadboard connections. Part sizes and wire paths may differ. PCB layouts and simulation models are excluded.'];
    if (custom.size) warnings.push('Custom artwork is included without PCB footprints for ' + [...custom].join(', ') + '.');
    return { data: await CS.zip.write(files), warnings };
  }

  function attributes(el) {
    const props = Object.create(null);
    for (const prop of children(el, 'property')) props[read(prop, 'name').toLowerCase()] = read(prop, 'value');
    return props;
  }

  function decodePart(id, p, warnings) {
    const own = /^CSv1_([a-z0-9]+)_[a-f0-9]+$/.exec(id);
    const header = /^generic_(female|male)_pin_header_(\d+)_100mil$/.exec(id);
    if (own && customTypes.includes(own[1])) {
      const settings = JSON.parse(p['cstudio-props'] || '{}');
      const allowed = CS.Components[own[1]].defaultProps;
      const props = Object.fromEntries(Object.keys(allowed).filter(k => Object.hasOwn(settings, k)).map(k => [k, settings[k]]));
      return { type: own[1], props };
    }
    if (header && +header[2] >= 1 && +header[2] <= 40)
      return { type: 'header', props: { n: +header[2], gender: header[1], rows: 1 } };
    const type = types.get(id);
    if (!type) return null;
    const props = { ...CS.Components[type].defaultProps };
    if (type === 'breadboard') {
      props.railSplit = id === 'BreadboardModuleID';
      if (![modernBB, 'BreadboardModuleID'].includes(id)) warnings.add('Smaller breadboards were replaced with 830-point boards. Check component placement.');
    } else if (type === 'led') {
      const key = (p.color || 'red').toLowerCase().split(/\s|\(/)[0];
      if (Object.hasOwn(colours, key)) props.color = key;
      else warnings.add('Unsupported LED colors are shown in red.');
    } else if (type === 'resistor' || type === 'capacitor') {
      const isR = type === 'resistor';
      props.showLabel = p['cstudio-label'] !== '0';
      if (isR) {
        const span = parseFloat(p['pin spacing']) / 100;
        props.span = [4, 6, 8, 10].includes(span) ? span : 4;
      } else {
        props.kind = id.includes('Ceramic') ? 'cer' : 'elec';
        props.value = props.kind === 'cer' ? 1e-7 : id.startsWith('Large') ? 1e-3 : id.startsWith('Medium') ? 1e-4 : 1e-6;
        const voltage = parseFloat(p.voltage);
        if ([10, 16, 25, 50, 100].includes(voltage)) props.volt = voltage;
        else if (p.voltage) warnings.add('Some capacitor voltage ratings could not be matched. Check the ratings before use.');
      }
      const value = isR ? p.resistance : p.capacitance;
      if (value) {
        const v = CS.parseEng(value, isR ? 'Ω' : 'F');
        if (!Number.isFinite(v)) throw new Error(`Unrecognized component value “${value.slice(0, 80)}”.`);
        props.value = v;
      }
    } else if (type === 'transistor') {
      const [kind, pinout] = Object.keys(transistors).find(k => transistors[k] === id).split('_');
      Object.assign(props, { preset: 'custom', model: p['part number'] || kind, kind, pinout });
    }
    return { type, props };
  }

  function position(c, id, geom) {
    const t = child(geom, 'transform');
    const { flip, angle, offset } = alignment(c, id);
    const x = Number(read(geom, 'x')) + Number(read(t, 'm31'));
    const y = Number(read(geom, 'y')) + Number(read(t, 'm32'));
    if (!Number.isFinite(x) || !Number.isFinite(y) || Math.max(Math.abs(x), Math.abs(y)) > 1e6)
      throw new Error('A Fritzing component is outside the supported coordinate range.');
    const a = t ? +read(t, 'm11') : 1, b = +read(t, 'm12');
    const orientation = Math.atan2(b * flip, a * flip);
    c.rot = ((Math.round(orientation * 2 / Math.PI) * 90 - angle) % 360 + 360) % 360;
    [c.x, c.y] = minus([x, y], turn(offset, c.rot)).map(n => CS.snap(n / scale) || 0);
  }

  function collect(doc, warnings) {
    const seen = new Set(), parts = new Map(), wires = new Map(), pending = [], skipped = new Set();
    let count = 0;
    const instances = children(child(doc, 'instances'), 'instance');
    if (instances.length > 15000) throw new Error('This Fritzing project is too large. Split the circuit into smaller sketches before importing.');
    for (const item of instances) {
      const index = read(item, 'modelIndex'), module = read(item, 'moduleIdRef');
      const view = child(child(item, 'views'), 'breadboardView');
      // 少數舊檔有重複的空白實例，只有實際存在的麵包板視圖參與接線。
      if (!view || module === 'NoteModuleID') continue;
      const id = smdAliases.get(module) || module;
      if (module !== id) warnings.add('Through-hole parts replaced some surface-mount components. Check their footprints.');
      if (!/^\d+$/.test(index) || seen.has(index)) throw new Error('Fritzing component IDs must be valid and unique.');
      seen.add(index);
      const geom = child(view, 'geometry'), p = attributes(item);
      if (id === 'WireModuleID') {
        // 新版會複製每條線到三種視圖，只有 64 / 96 是麵包板跳線。
        const flags = +read(geom, 'wireFlags');
        if (flags && !(flags & 64)) {
          warnings.add('Only breadboard connections were imported. Schematic wires and PCB traces were skipped.');
          continue;
        }
        const extra = child(view, 'wireExtras'), colour = read(extra, 'color');
        const [dx, dy, x, y] = ['x2', 'y2', 'x', 'y'].map(k => +read(geom, k));
        if (![dx, dy, x, y].every(n => Number.isFinite(n) && Math.abs(n) < 1e6))
          throw new Error('A Fritzing wire is outside the supported coordinate range.');
        const cp = child(child(extra, 'bezier'), 'cp0');
        const bend = cp ? Math.round((+read(cp, 'y') * dx - +read(cp, 'x') * dy) / ((Math.hypot(dx, dy) || 1) * scale)) : 0;
        wires.set(index, {
          ends: [[], []], coords: [[x, y], [x + dx, y + dy]].map(pt => pt.map(v => Math.round(v / scale))),
          color: /^(#[0-9a-f]{3,8}|[a-z]{3,18})$/i.test(colour) ? colour : '#334e6b',
          bend, solder: p['cstudio-solder'] === '1'
        });
      } else {
        const part = decodePart(id, p, warnings);
        if (!part) { skipped.add(id.slice(0, 60)); continue; }
        const c = CS.parseProject({ comps: [{ ...part, id: 'c' + (parts.size + 1), x: 0, y: 0 }] }).comps[0];
        position(c, id, geom);
        const pins = pinMap(c, id);
        count += pins.size;
        if (count > 100000 || parts.size > 2000) throw new Error('This circuit has too many components or pins. Split it into smaller sketches before importing.');
        parts.set(index, { c, pins: new Map([...pins].map(([k, v]) => [v, k])) });
      }
      for (const conn of children(child(view, 'connectors'), 'connector')) {
        const here = [index, read(conn, 'connectorId')];
        for (const other of children(child(conn, 'connects'), 'connect'))
          pending.push([here, [read(other, 'modelIndex'), read(other, 'connectorId')]]);
      }
    }
    if (skipped.size) {
      const labels = [...skipped].slice(0, 8).join(', ');
      const more = skipped.size > 8 ? ` and ${skipped.size - 8} more` : '';
      warnings.add(`Skipped unsupported Fritzing parts (${labels}${more}) and their connections.`);
    }
    if (!parts.size) throw new Error('This Fritzing sketch has no supported breadboard components.');
    const direct = [], pairs = new Set();
    function endpoint([index, pin]) {
      if (!seen.has(index)) warnings.add('Connections to missing parts were skipped.');
      if (wires.has(index) && /^connector[01]$/.test(pin)) return { wire: index, side: +pin.slice(-1) };
      if (parts.has(index)) {
        const { c, pins } = parts.get(index);
        if (pins.has(pin)) return { c: c.id, p: pins.get(pin) };
        if (c.type === 'uno' && (pin === 'connector46' || pin === 'connector50')) {
          warnings.add('Power pins on the second Uno ICSP header were mapped to the same supply nets on the first header.');
          return { c: c.id, p: pin === 'connector46' ? 'ICSP_VCC' : 'ICSP_GND' };
        }
        warnings.add('Some pins were missing from the component library. Their connections were skipped.');
      }
      return null;
    }
    for (const [h, t] of pending) {
      const key = [node(...h), node(...t)].sort().join('|');
      if (pairs.has(key)) continue;
      pairs.add(key);
      const a = endpoint(h), b = endpoint(t);
      if (!a || !b) continue;
      if (a.wire) wires.get(a.wire).ends[a.side].push(b);
      if (b.wire) wires.get(b.wire).ends[b.side].push(a);
      if (!a.wire && !b.wire) direct.push([a, b]);
    }
    return { comps: [...parts.values()].map(v => v.c), direct, wires };
  }

  // 只有原檔明確插接的接腳才能在新畫布重疊。不同零件庫的腳距不符時補上實體跳線。
  function place(comps, direct, warnings) {
    const placed = new Map(), occupied = new Map(), touching = new Set(), byPart = new Map();
    const key = (a, b) => [node(a.c, a.p), node(b.c, b.p)].sort().join('|');
    for (const [a, b] of direct) {
      touching.add(key(a, b));
      for (const [from, to] of [[a, b], [b, a]]) {
        if (!byPart.has(from.c)) byPart.set(from.c, []);
        byPart.get(from.c).push([from.p, to]);
      }
    }
    const priority = c => ['breadboard', 'perfboard'].includes(c.type) ? 0 : ['uno', 'mega'].includes(c.type) ? 1 : 2;
    for (const c of [...comps].sort((a, b) => priority(a) - priority(b))) {
      const candidates = [];
      const origin = [c.x, c.y];
      for (const [pin, end] of byPart.get(c.id) || []) {
        if (!placed.has(end.c)) continue;
        const target = CS.pinWorldPos(placed.get(end.c), end.p);
        const source = CS.pinWorldPos(c, pin);
        candidates.push(plus(origin, minus(target, source)));
      }
      candidates.push(origin);
      const clear = ([x, y]) => {
        c.x = x; c.y = y;
        return CS.pinsOf(c).every(p => {
          const other = occupied.get(CS.pinWorldPos(c, p.id).join(','));
          return !other || touching.has(key(other, { c: c.id, p: p.id }));
        });
      };
      if (!candidates.some(clear)) {
        warnings.add('Some components were moved slightly to prevent unintended connections.');
        let i = 0;
        while (!clear(plus(origin, [3 + i++ * 10, 3]))) {
          if (i > 512) throw new Error('Overlapping pins could not be separated. Simplify the original sketch and try again.');
        }
      }
      for (const p of CS.pinsOf(c)) occupied.set(CS.pinWorldPos(c, p.id).join(','), { c: c.id, p: p.id });
      placed.set(c.id, c);
    }
    return end => CS.pinWorldPos(placed.get(end.c), end.p);
  }

  function connect(graph, warnings) {
    const { comps, wires, direct } = graph;
    const at = place(comps, direct, warnings), out = [], visited = new Set();
    const add = (a, b, w, bend, points) => {
      if (a.c === b.c && a.p === b.p) return;
      out.push({ id: 'w' + (out.length + 1), a, b, bend, solder: w.solder, color: w.color,
        route: points.length ? [at(a), ...points, at(b)] : null });
    };
    for (const [a, b] of direct) {
      if (at(a).join() === at(b).join()) continue;
      warnings.add('Jumper wires preserve connections where pin spacing differs.');
      add(a, b, { color: '#587d75', solder: false }, 0, []);
    }
    // Fritzing 的折線由多個 WireModuleID 串成，分岔則整組展開為相同網路的多條跳線。
    for (const [start, w] of wires) {
      if (visited.has(start)) continue;
      const group = [start], endpoints = new Map();
      visited.add(start);
      for (const index of group) {
        const segment = wires.get(index);
        segment.ends.forEach((targets, side) => {
          for (const pin of targets) {
            if (!pin.wire) endpoints.set(node(pin.c, pin.p), { pin, index, side });
            else if (!visited.has(pin.wire)) { group.push(pin.wire); visited.add(pin.wire); }
          }
        });
      }
      if (endpoints.size < 2) { warnings.add('Wire segments with unconnected ends were skipped.'); continue; }
      const [first, ...rest] = endpoints.values();
      const bends = [];
      if (rest.length === 1 && group.length > 1) {
        let step = { wire: first.index, side: first.side };
        for (let i = 1; i < group.length; i++) {
          const current = wires.get(step.wire);
          const next = current.ends[1 - step.side];
          if (next.length !== 1 || !next[0].wire) break;
          bends.push(current.coords[1 - step.side]);
          step = next[0];
        }
        if (bends.length !== group.length - 1 || step.wire !== rest[0].index) bends.length = 0;
      }
      for (const to of rest) add(first.pin, to.pin, w,
        group.length === 1 ? (first.side ? -w.bend : w.bend) : 0, bends);
    }
    return out;
  }

  async function importSketch(bytes) {
    const files = await CS.zip.read(bytes);
    const findFiles = suffix => [...files.keys()].filter(n => !n.startsWith('__MACOSX/') && suffix.test(n));
    const sketches = findFiles(/\.fz$/i);
    if (sketches.length !== 1) throw new Error('A Fritzing archive must contain exactly one .fz sketch.');
    const decode = name => new TextDecoder('utf-8', { fatal: true }).decode(files.get(name));
    const source = decode(sketches[0]);
    if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error('This Fritzing file contains an unsupported XML declaration.');
    const doc = new DOMParser().parseFromString(source, 'application/xml');
    if (doc.documentElement.localName !== 'module' || doc.getElementsByTagName('parsererror').length)
      throw new Error('Could not read the Fritzing sketch XML.');
    const warnings = new Set();
    const graph = collect(doc.documentElement, warnings);
    const wires = connect(graph, warnings);
    const programs = findFiles(/\.ino$/i);
    const ref = fileName(child(child(doc.documentElement, 'programs'), 'program')?.textContent.trim() || '');
    const main = programs.find(n => fileName(n) === ref) || programs[0];
    if (programs.length > 1) warnings.add(`The sketch contains multiple .ino files. Only ${fileName(main)} was imported.`);
    if (ref && !main) warnings.add('The archive does not include the Arduino sketch referenced by the circuit.');
    let code = '';
    if (main) {
      try { code = decode(main); }
      catch {
        code = new TextDecoder('windows-1252').decode(files.get(main));
        warnings.add('The Arduino sketch could not be read as UTF-8. Check the text after conversion from Windows-1252.');
      }
    }
    const parsed = CS.parseProject({ comps: graph.comps, wires, code });
    return { project: { app: 'circuit-studio', version: 1, ...parsed }, warnings: [...warnings] };
  }

  CS.fritzing = { import: importSketch, export: exportSketch };
})(window.CS);
