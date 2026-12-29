'use strict';
/* Circuit Studio → KiCad 9.0
   Keep the schematic, S-expression netlist and PCB editor on the same pad map.
   Positions on the breadboard are not PCB land patterns. */
(function (CS) {
  const sch = CS.schematic;
  const q = value => JSON.stringify(String(value).replace(/[\x00-\x1f\x7f]/g, ' '));
  const seq = (prefix, n, start = 0) => Array.from({ length: n }, (_, i) => prefix + (i + start));

  // KiCad 9 MCU_Module:Arduino_UNO_R3 and Arduino_Nano_v3.x (extends v2.x).
  // These are footprint pad numbers, not the pin names used by Arduino sketches.
  const padOrder = {
    uno: ['NC', 'IOREF', 'RESET', '3V3', '5V', 'GND1', 'GND2', 'VIN',
      ...seq('A', 6), ...seq('D', 14), 'GND3', 'AREF', 'SDA', 'SCL'],
    nano: ['D1', 'D0', 'RST2', 'GND2', ...seq('D', 12, 2), '3V3', 'AREF',
      ...seq('A', 8), '5V', 'RST', 'GND1', 'VIN'],
    led: ['K', 'A'], capacitor: ['P', 'N'], psu: ['VP', 'VN'], airpump: ['P', 'N'], vcm: ['P', 'N'],
    lcd1602: ['GND', 'VCC', 'SDA', 'SCL'], keypad: [...seq('R', 4, 1), ...seq('C', 4, 1)],
    transistor: ['p1', 'p2', 'p3'],
  };
  padOrder.lcd2004 = padOrder.lcd1602;

  function padOf(c, id) {
    if (c.type === 'header') {
      const [, row, col] = /^r(\d+)p(\d+)$/.exec(id);
      return String((Number(col) - 1) * c.props.rows + Number(row));
    }
    const index = padOrder[c.type]?.indexOf(id) ?? -1;
    return index >= 0 ? String(index + 1) : id;
  }

  function pinName(c, id, pad) {
    switch (c.type) {
      case 'transistor': return c.props.pinout[Number(pad) - 1];
      case 'header': return 'Pin_' + pad;
      case 'abp': return ({ 2: 'Vsupply', 3: 'Vout', 4: 'GND' })[id] || 'NC';
      case 'vcm': case 'psu': case 'airpump': return pad === '1' ? '+' : '-';
      default: return id;
    }
  }

  function footprintOf(c, pins, warn) {
    const p = c.props;
    switch (c.type) {
      case 'uno':
        if (!pins.some(pin => pin.id.startsWith('ICSP_') && pin.net)) return 'Module:Arduino_UNO_R3';
        warn('The standard Uno footprint omits ICSP. Choose a footprint with an ICSP header and check its pinout.');
        break;
      case 'nano': return 'Module:Arduino_Nano';
      case 'resistor':
        if (p.span === 4 || p.span === 6)
          return `Resistor_THT:R_Axial_DIN0207_L6.3mm_D2.5mm_P${(p.span * 2.54).toFixed(2)}mm_Horizontal`;
        warn(`Choose a resistor footprint with ${(p.span * 2.54).toFixed(2)} mm lead spacing.`);
        break;
      case 'capacitor': return p.kind === 'cer'
        ? 'Capacitor_THT:C_Disc_D5.0mm_W2.5mm_P5.00mm' : 'Capacitor_THT:CP_Radial_D5.0mm_P2.50mm';
      case 'led': return 'LED_THT:LED_D5.0mm';
      case 'transistor': return p.pkg === 'TO-126'
        ? 'Package_TO_SOT_THT:TO-126-3_Vertical' : 'Package_TO_SOT_THT:TO-92_Inline';
      case 'header': {
        const kind = p.gender === 'female' ? 'PinSocket' : 'PinHeader';
        return `Connector_${kind}_2.54mm:${kind}_${p.rows}x${String(p.n).padStart(2, '0')}_P2.54mm_Vertical`;
      }
      case 'keypad': return 'Connector_PinHeader_2.54mm:PinHeader_1x08_P2.54mm_Vertical';
      case 'lcd1602': case 'lcd2004': return 'Connector_PinHeader_2.54mm:PinHeader_1x04_P2.54mm_Vertical';
      case 'psu': case 'airpump': case 'vcm': return 'TerminalBlock:TerminalBlock_bornier-2_P5.08mm';
      case 'abp': warn('Check the row spacing for your Honeywell SSC model and assign a matching footprint.'); break;
      default: warn(`Assign a footprint to ${CS.defOf(c).name} and check its pinout against the actual module.`);
    }
    return '';
  }

  // The on-canvas value labels round to 3 significant digits. Keep the precise
  // value instead when that rounding would change the exported component.
  function quantity(value, unit) {
    const s = CS.engFmt(value, unit).replace(' ', '');
    return CS.parseEng(s, unit) === value ? s : String(value) + unit;
  }

  function valueOf(c) {
    const p = c.props;
    switch (c.type) {
      case 'resistor': return quantity(p.value, 'Ω');
      case 'capacitor': return quantity(p.value, 'F') + '/' + p.volt + 'V';
      case 'transistor': return (p.model || p.kind) + ' (' + p.pinout + ')';
      case 'led': return 'LED_' + p.color;
      case 'abp': return 'SSC060MDAA5';
      case 'lcd1602': case 'lcd2004': return c.type.toUpperCase() + '_I2C_' + p.addr;
      case 'keypad': return 'Keypad_4x4';
      case 'psu': return 'DC_' + p.voltage + 'V';
      case 'vcm': return 'VoiceCoilMotor';
      case 'airpump': return 'AirPump_' + p.rated + 'V';
      case 'l298n': return 'L298N_Module';
      case 'header': return (p.gender === 'female' ? 'Socket_' : 'Header_') + p.rows + 'x' + p.n;
      case 'uno': return 'Arduino_UNO_R3';
      case 'mega': return 'Arduino_MEGA2560';
      case 'nano': return 'Arduino_Nano';
      default: return c.type;
    }
  }

  sch.exportWarnings = [];
  sch.kicadModel = function () {
    const nl = sch.buildNetlist();
    const warnings = [], nets = [], names = new Map(), used = new Set();
    sch.exportWarnings = warnings;
    // KiCad connects all labels of the same name. Separate rails on two
    // boards must not be shorted merely because both are labelled GND.
    for (const net of nl.nets.values()) {
      if (net.nodes.length < 2) continue;
      let name = net.name, i = 2;
      while (used.has(name)) name = net.name + '_' + i++;
      used.add(name);
      names.set(net, name);
      nets.push({ name, nodes: net.nodes.map(({ c, pinId }) => ({
        ref: nl.refOf.get(c.id), pad: padOf(c, pinId)
      })) });
    }
    const parts = nl.comps.map(c => {
      const ref = nl.refOf.get(c.id);
      const warn = msg => warnings.push(`${ref} · ${msg}`);
      let pins = CS.pinsOf(c).map(({ id }) => {
        const pad = padOf(c, id);
        const name = pinName(c, id, pad);
        const net = names.get(nl.pinNet.get(c.id + ':' + id)) || null;
        if (name === 'NC' && net) warn(`Reserved pin ${id} is connected. Check the component datasheet.`);
        return { id, name, pad, net };
      });
      const footprint = footprintOf(c, pins, warn);
      if (c.type === 'uno' && footprint) pins = pins.filter(p => !p.id.startsWith('ICSP_'));
      if (new Set(pins.map(p => p.pad)).size !== pins.length)
        throw new Error(`${ref} has duplicate pad numbers. Check its footprint.`);
      return { c, ref, value: valueOf(c), footprint, pins };
    });
    return { parts, nets, warnings };
  };

  // KiCad treats symbols as the same element during a board update only
  // when the instance UUID is preserved. Use a reproducible, namespaced
  // identifier for each canvas ID. This is not a random or secret value.
  function uuid(...keys) {
    const value = JSON.stringify(keys);
    let hex = '';
    for (let k = 0; k < 4; k++) {
      let hash = 0x811c9dc5 ^ (k * 0x9e3779b9);
      for (let i = 0; i < value.length; i++)
        hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
      hex += (hash >>> 0).toString(16).padStart(8, '0');
    }
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20)}`;
  }

  sch.kicadPartId = id => uuid('part', id);

  function symbolName({ c, footprint }) {
    if (c.type === 'transistor') return [c.props.kind, c.props.pinout].join('_');
    if (c.type === 'header') return 'Header_' + c.props.rows + 'x' + c.props.n;
    if (c.type === 'capacitor') return c.props.kind === 'cer' ? 'C' : 'CP';
    if (c.type === 'uno' && !footprint) return 'uno_with_ICSP';
    return c.type;
  }

  sch.exportKicadNetlist = function () {
    const { parts, nets } = sch.kicadModel();
    if (!parts.length) throw new Error('Add an electronic component to the canvas before exporting.');
    const lines = ['(export (version "E")',
      `  (design (source "circuit-studio") (date ${q(new Date().toISOString())}) (tool "Circuit Studio"))`,
      '  (components'];
    for (const part of parts) {
      const { c, ref, value, footprint } = part;
      lines.push(`    (comp (ref ${q(ref)}) (value ${q(value)}) (footprint ${q(footprint)})`,
        `      (libsource (lib "CircuitStudio") (part ${q(symbolName(part))}))`,
        `      (sheetpath (names "/") (tstamps "/")) (tstamps ${q(uuid('part', c.id))}))`);
    }
    lines.push('  )', '  (nets');
    nets.forEach(({ name, nodes }, i) => {
      const list = nodes.map(n => `(node (ref ${q(n.ref)}) (pin ${q(n.pad)}))`).join(' ');
      lines.push(`    (net (code "${i + 1}") (name ${q(name)}) ${list})`);
    });
    return lines.concat('  )', ')', '').join('\n');
  };

  // 50 mil grid. All calculations use integer grid steps until output.
  // Symbol coordinates point up. Sheet coordinates point down.
  const mm = n => Number((n * 1.27).toFixed(4));
  const xy = (x, y) => `${mm(x)} ${mm(y)}`;
  const stroke = '(stroke (width 0.254) (type default))';
  const box = (x, y) => `(rectangle (start ${xy(-x, y)}) (end ${xy(x, -y)}) ${stroke} (fill (type background)))`;
  const line = (...points) => `(polyline (pts ${points.map(p => `(xy ${xy(...p)})`).join(' ')}) ${stroke} (fill (type none)))`;
  const font = '(font (size 1.27 1.27))';
  const small = '(font (size 1 1))';
  const property = (key, value, x, y, hide = false) =>
    `(property ${q(key)} ${q(value)} (at ${xy(x, y)} 0) (effects ${font}${hide ? ' (hide yes)' : ''}))`;

  // Each pin position is kept with its pad. The same point is used for the
  // embedded library definition and for the sheet connection, including when
  // changing a transistor's pinout or the number of header rows.
  function drawSymbol(part) {
    const { c, pins } = part;
    const body = [];
    const graphics = (h, pos, hide = true) => ({
      h, body, hide, pins: pos.map(([p, x, y, length = 2]) => ({ ...p, x, y, length }))
    });
    switch (c.type) {
      case 'resistor':
        body.push(box(2, .8));
        return graphics(2, [[pins[0], -4, 0], [pins[1], 4, 0]]);
      case 'capacitor':
        body.push(line([-.5, 1.5], [-.5, -1.5]), line([.5, 1.5], [.5, -1.5]));
        if (c.props.kind === 'elec')
          body.push(line([-2.1, 1.2], [-1.3, 1.2]), line([-1.7, .8], [-1.7, 1.6]));
        return graphics(2, [[pins[0], -4, 0, 3.5], [pins[1], 4, 0, 3.5]]);
      case 'led':
        body.push(line([-1, 1], [-1, -1], [1, 0], [-1, 1]), line([1, 1], [1, -1]));
        for (const x of [-.6, .55]) {
          body.push(line([x, 1.4], [x + 1, 2.4], [x + .4, 2.4]),
            line([x + 1, 2.4], [x + 1, 1.8]));
        }
        return graphics(3, [[pins[0], -4, 0, 3], [pins[1], 4, 0, 3]]);
      case 'transistor': {
        const pin = role => pins.find(p => p.name === role);
        body.push(`(circle (center 0 0) (radius ${mm(2.8)}) ${stroke} (fill (type none)))`,
          line([-1, -1.5], [-1, 1.5]), line([-1, .6], [1.5, 2], [3, 2]),
          line([-1, -.6], [1.5, -2], [3, -2]), c.props.kind === 'PNP'
            ? line([.3, -.65], [-.55, -.85], [-.25, -1.65])
            : line([.4, -1], [1.18, -1.82], [.1, -1.94]));
        return graphics(3, [[pin('B'), -5, 0, 4], [pin('C'), 5, 2], [pin('E'), 5, -2]]);
      }
      default: {
        const hide = c.type === 'header';
        const width = hide ? 3 : pins.length > 16 ? 10 : 7;
        let split = Math.ceil(pins.length / 2);
        if (hide) split = c.props.n;
        if (c.type === 'l298n') split = 4;
        if (c.type === 'uno') split = 18;
        const n = Math.max(split, pins.length - split);
        const h = n + 1;
        body.push(box(width, h));
        const pos = pins.map((pin, i) => {
          const right = i >= split;
          const j = right ? i - split : i;
          return [pin, (right ? 1 : -1) * (width + 3), n - 1 - 2 * j, 3];
        });
        return graphics(h, pos, hide);
      }
    }
  }

  function librarySymbol(part, shape, embedded) {
    const name = symbolName(part), ref = part.ref.replace(/\d+$/, '');
    const pins = shape.pins.map(p => {
      const a = p.x < 0 ? 0 : 180;
      return `(pin passive line (at ${xy(p.x, p.y)} ${a}) (length ${mm(p.length)})` +
        ` (name ${q(p.name)} (effects ${small})) (number ${q(p.pad)} (effects ${small})))`;
    });
    const hideNumbers = (shape.hide && part.c.type !== 'header') || shape.pins.some(p => !/^\d+$/.test(p.pad));
    const numbers = hideNumbers ? '(pin_numbers (hide yes))' : '';
    return [
      `    (symbol ${q(embedded ? 'CircuitStudio:' + name : name)} ${numbers}`,
      `      (pin_names (offset 1.016)${shape.hide ? ' (hide yes)' : ''}) (in_bom yes) (on_board yes)`,
      '      ' + property('Reference', ref, 0, shape.h + 2),
      '      ' + property('Value', name, 0, -shape.h - 2),
      '      ' + property('Footprint', '', 0, 0, true),
      `      (symbol ${q(name + '_1_1')}`,
      ...shape.body.concat(pins).map(s => '        ' + s),
      '      )', '    )'
    ].join('\n');
  }

  // Keep routing readable using named wire stubs. Pack columns tallest-first,
  // leaving space for the title block and for labels on both sides of pins.
  function arrange(parts) {
    const items = parts.map(part => ({ part, shape: drawSymbol(part) }));
    items.sort((a, b) => b.shape.h - a.shape.h);
    const sizes = [['A4', 297, 210], ['A3', 420, 297], ['A2', 594, 420], ['A1', 841, 594], ['A0', 1189, 841]];
    for (const [paper, width, height] of sizes) {
      const cols = [], usable = Math.floor(height / 1.27) - 52;
      for (const item of items) {
        const h = item.shape.h * 2 + 12;
        const w = Math.max(...item.shape.pins.map(p => 2 * (Math.abs(p.x) + 18)), item.part.value.length + 6);
        const fit = cols.filter(col => col.h + h <= usable).sort((a, b) => a.h - b.h);
        let col = fit[0];
        // Prefer boards and peripherals side by side, including small designs.
        if (!col || cols.length < 2) {
          col = { w: 0, h: 0, items: [] };
          cols.push(col);
        }
        item.y = col.h + h / 2;
        col.items.push(item);
        col.h += h;
        col.w = Math.max(col.w, w);
      }
      const span = cols.reduce((sum, col) => sum + col.w, 0);
      if (span > width / 1.27 - 24) continue;
      let left = (width / 1.27 - span) / 2;
      for (const col of cols) {
        for (const item of col.items) {
          item.x = Math.round(left + col.w / 2);
          item.y = Math.round(item.y + (usable - col.h) / 2) + 12;
        }
        left += col.w;
      }
      return { paper, items };
    }
    throw new Error('The schematic exceeds A0 sheet size. Shorten component names or export the design in sections.');
  }

  function buildSchematic(footprintsById) {
    const { parts } = sch.kicadModel();
    if (!parts.length) throw new Error('Add an electronic component to the canvas before exporting.');
    const root = uuid('CircuitStudio', 'sheet');
    const { paper, items } = arrange(parts);
    const libs = new Map(), wires = [], symbols = [];
    for (const { part, shape, x, y } of items) {
      const { c, ref, value, footprint } = part;
      const name = symbolName(part);
      if (!libs.has(name)) libs.set(name, { part, shape });
      symbols.push(
        `  (symbol (lib_id ${q('CircuitStudio:' + name)}) (at ${xy(x, y)} 0) (unit 1)`,
        `    (in_bom yes) (on_board yes) (dnp no) (uuid ${q(uuid('part', c.id))})`,
        '    ' + property('Reference', ref, x, y - shape.h - 2),
        '    ' + property('Value', value, x, y + shape.h + 2),
        '    ' + property('Footprint', footprintsById?.get(c.id) ?? footprint, x, y, true));
      for (const p of shape.pins) {
        const id = type => `(uuid ${q(uuid(type, c.id, p.id))})`;
        const px = x + p.x, py = y - p.y;
        symbols.push(`    (pin ${q(p.pad)} ${id('pin')})`);
        if (p.net === null) {
          wires.push(`  (no_connect (at ${xy(px, py)}) ${id('nc')})`);
          continue;
        }
        const right = p.x > 0;
        const end = xy(px + (right ? 3 : -3), py);
        wires.push(`  (wire (pts (xy ${xy(px, py)}) (xy ${end})) (stroke (width 0) (type default)) ${id('wire')})`,
          `  (global_label ${q(p.net)} (shape bidirectional) (at ${end} ${right ? 0 : 180})` +
          ` (effects ${small} (justify ${right ? 'left' : 'right'})) ${id('label')})`);
      }
      symbols.push(`    (instances (project "circuit" (path "/${root}" (reference ${q(ref)}) (unit 1))))`, '  )');
    }
    const schematic = [
      '(kicad_sch (version 20250114) (generator "CircuitStudio")',
      `  (uuid ${q(root)}) (paper ${q(paper)})`,
      '  (title_block (title "Circuit Studio") (comment 1 "Review footprint assignments and pinouts before layout."))',
      '  (lib_symbols', ...Array.from(libs.values(), m => librarySymbol(m.part, m.shape, true)), '  )',
      ...wires, ...symbols,
      '  (sheet_instances (path "/" (page "1")))', ')', ''
    ].join('\n');
    return { root, schematic, libs };
  }

  sch.exportKicadSchematic = () => buildSchematic().schematic;

  // A PCB project may ship its own exact land patterns. Keep the symbol's
  // footprint field synchronized with that library for KiCad board updates.
  sch.exportKicadProject = function (footprintsById) {
    const { root, schematic, libs } = buildSchematic(footprintsById);
    return {
      'circuit.kicad_sch': schematic,
      'circuit.kicad_pro': JSON.stringify({
        meta: { filename: 'circuit.kicad_pro', version: 1 },
        sheets: [[root, 'Root']]
      }, null, 2) + '\n',
      'CircuitStudio.kicad_sym': [
        '(kicad_symbol_lib (version 20241209) (generator "CircuitStudio")',
        ...Array.from(libs.values(), m => librarySymbol(m.part, m.shape, false)),
        ')', ''
      ].join('\n'),
      'sym-lib-table': '(sym_lib_table\n  (lib (name "CircuitStudio") (type "KiCad") ' +
        '(uri "${KIPRJMOD}/CircuitStudio.kicad_sym") (options "") (descr "Circuit Studio"))\n)\n'
    };
  };
})(window.CS);
