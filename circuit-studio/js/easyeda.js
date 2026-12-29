'use strict';
// EasyEDA Standard schematic (docType 1), single sheet.
// https://docs.easyeda.com/en/DocumentFormat/2-EasyEDA-Schematic-File-Format/
// Parse the symbol primitives rather than rendering imported SVG, images or scripts.
(function (CS) {
  function sheet(text) {
    let d;
    const decode = raw => typeof raw === 'string' ? JSON.parse(raw.replace(/^\uFEFF/, '')) : raw;
    try {
      d = decode(text);
      if (Array.isArray(d?.schematics)) {
        if (d.schematics.length !== 1) throw new RangeError();
        d = d.schematics[0];
      }
      if (d?.dataStr) d = decode(d.dataStr);
    } catch (e) {
      if (e instanceof RangeError) throw new Error('Export each schematic as a single sheet in EasyEDA Standard.');
      throw new Error('Could not read the EasyEDA schematic JSON.');
    }
    const type = typeof d?.head === 'string' ? d.head.split('~')[0] : d?.head?.docType;
    if (String(type ?? d?.docType) !== '1' || !Array.isArray(d?.shape) || !d.shape.every(s => typeof s === 'string')) {
      throw new Error('Choose a single-sheet EasyEDA Standard schematic JSON file. PCB files and EasyEDA Pro projects are unsupported.');
    }
    return d.shape;
  }

  function coordinate(raw) {
    const n = Number(raw);
    if (!raw?.trim() || !Number.isFinite(n) || Math.abs(n) > 1e6) throw new Error('The schematic contains invalid coordinates.');
    return Math.round(n * 1000) / 1000;
  }
  const xy = (x, y) => [coordinate(x), coordinate(y)];
  function parseSymbol(raw) {
    const [body, ...items] = raw.split('#@$');
    const fields = body.split('~'), params = (fields[3] || '').split('`');
    const attrs = new Map(), pins = [];
    for (let i = 0; i + 1 < params.length; i += 2) attrs.set(params[i].toLowerCase(), params[i + 1]);
    let ref = '', value = '';
    for (const item of items) {
      if (item.startsWith('T~P~')) ref = item.split('~')[12]?.trim();
      if (item.startsWith('T~N~')) value = item.split('~')[12]?.trim();
      if (item.startsWith('P~')) {
        const [header, dot, , name, number] = item.split('^^'), pin = header.split('~');
        // Rotated symbols can have a different contact point than the pin text's origin.
        const pos = dot ? xy(...dot.split('~')) : xy(pin[4], pin[5]);
        pins.push({ pos, name: name?.split('~')[4]?.trim() || '', pad: number?.split('~')[4]?.trim() || pin[3] });
      }
    }
    ref = ref || attrs.get('pre') || attrs.get('prefix') || '';
    value = value || attrs.get('value') || attrs.get('value(ω)') || attrs.get('value(f)') ||
      attrs.get('model') || attrs.get('name') || '';
    return { attrs, ref, value, pins, x: coordinate(fields[1]), y: coordinate(fields[2]) };
  }

  const basic = ['resistor', 'capacitor', 'led'];
  const boards = ['uno', 'mega', 'nano'];
  function classify({ ref, attrs, value, pins }) {
    const kind = attrs.get('cs_type');
    if (kind && Object.prototype.hasOwnProperty.call(CS.Components, kind) &&
        kind !== 'breadboard' && kind !== 'perfboard') return kind;
    const desc = [value, attrs.get('spicesymbolname'), attrs.get('name'), attrs.get('model'),
      attrs.get('bom_manufacturer part')].join(' ');
    if (pins.length === 2) {
      if (/^R[?\d]/i.test(ref) || /^(R|resistor)$/i.test(attrs.get('spicepre'))) return 'resistor';
      if (/^C[?\d]/i.test(ref) || /^C$/i.test(attrs.get('spicepre'))) return 'capacitor';
      if (/^LED/i.test(ref) || /\bLED|_LED/i.test(desc)) return 'led';
    }
    if (pins.length === 3 && /2N2222|2N390[46]|BC547|2SC1815|2SC1846/i.test(desc)) return 'transistor';
    if (pins.length === 4 && /LCD[_ -]?(1602|2004)/i.test(desc)) return /2004/.test(desc) ? 'lcd2004' : 'lcd1602';
    if (pins.length === 8 && /SSC[_ -]?060MDAA5/i.test(desc)) return 'abp';
    if (pins.length === 13 && /L298N/i.test(desc)) return 'l298n';
    if (pins.length > 8 && /ARDUINO/i.test(desc)) {
      if (/UNO/i.test(desc)) return 'uno';
      if (/MEGA/i.test(desc)) return 'mega';
      if (/NANO/i.test(desc)) return 'nano';
    }
    if (pins.length && pins.length <= 40 && /header|pinhead|^HDR|pin[_ -]?socket/i.test(desc)) return 'header';
    return null;
  }
  function properties(symbol, type, warnings) {
    const { attrs, value, ref, pins } = symbol;
    const def = CS.Components[type], props = { ...def.defaultProps };
    if (type === 'resistor' || type === 'capacitor') {
      const unit = type === 'resistor' ? 'Ω' : 'F';
      const [raw, voltage] = value.split('/');
      props.value = CS.parseEng(raw.replace(/\s+[±+-]?\d+(\.\d+)?%.*$/, ''), unit);
      if (!Number.isFinite(props.value)) throw new Error(ref + ' has an unrecognized value “' + value + '”. Check the schematic.');
      if (type === 'capacitor') {
        props.kind = attrs.get('cs_kind') || (/polar|electrolytic|^cp\b|^c_polar/i.test(attrs.get('spicesymbolname') || '') ? 'elec' : 'cer');
        const volts = Number(voltage?.replace(/V$/i, ''));
        if ([10, 16, 25, 50, 100].includes(volts)) props.volt = volts;
        else warnings.add('Some capacitor voltage ratings could not be matched. Check the default 25 V rating against the actual parts.');
      }
    } else if (type === 'led') {
      const color = value.match(/red|green|yellow|blue|white/i)?.[0];
      if (color) props.color = color.toLowerCase();
    } else if (type === 'header') {
      props.rows = Number(attrs.get('cs_rows') || 1);
      props.n = pins.length / props.rows;
      props.gender = /socket/i.test(value) ? 'female' : 'male';
    } else if (type === 'transistor') {
      const preset = value.match(/2N2222|2N390[46]|BC547|2SC1815|2SC1846/i)?.[0];
      props.preset = preset ? preset.toUpperCase() : 'custom';
      def.normalizeProps(props);
      if (attrs.has('cs_pinout')) {
        props.preset = 'custom';
        props.pinout = attrs.get('cs_pinout');
        props.kind = attrs.get('cs_kind');
        props.pkg = attrs.get('cs_pkg');
        props.model = value.replace(/ \([EBC]{3}\)$/, '');
      } else if (!preset) throw new Error('Could not identify the transistor model for ' + ref + '.');
    } else if (type.startsWith('lcd')) {
      const addr = value.match(/0x[0-9a-f]+/i)?.[0];
      if (addr) props.addr = '0x' + addr.slice(2).toUpperCase();
    } else if (type === 'psu') props.voltage = Number(value.match(/([\d.]+)V$/i)?.[1]);
    else if (type === 'airpump') props.rated = Number(value.match(/([\d.]+)V$/i)?.[1]);
    return props;
  }

  function matchPin(c, pin, generated) {
    const { name, pad } = pin, upper = name.toUpperCase();
    const id = CS.pinById(c, name)?.id;
    if (id) return id;
    if (c.type === 'resistor' || c.type === 'abp') return pad;
    if (c.type === 'led' || c.type === 'capacitor') {
      const led = c.type === 'led';
      if (/^(A|ANODE|P|\+|POS)$/.test(upper)) return led ? 'A' : 'P';
      if (/^(K|C|CATHODE|N|-|NEG)$/.test(upper)) return led ? 'K' : 'N';
      if (pad === '1' || pad === '2') return led ? (pad === '1' ? 'K' : 'A') : (pad === '1' ? 'P' : 'N');
    }
    if (c.type === 'header' && /^\d+$/.test(pad)) {
      return 'r' + (1 + (pad - 1) % c.props.rows) + 'p' + (1 + Math.floor((pad - 1) / c.props.rows));
    }
    if (c.type === 'transistor') {
      const index = c.props.pinout.indexOf(upper);
      return upper && index >= 0 ? 'p' + (index + 1) : 'p' + pad;
    }
    if (boards.includes(c.type)) {
      const label = upper.replace(/[~ ]/g, '').split(/[/(]/)[0];
      if (/^\d+$/.test(label)) return 'D' + label;
      if (/^GND$/.test(label)) return 'GND1';
      if (label === '3.3V') return '3V3';
      return label;
    }
    if (generated && ['psu', 'vcm', 'airpump'].includes(c.type)) {
      return (c.type === 'psu' ? 'V' : '') + (pad === '1' ? 'P' : 'N');
    }
    return upper;
  }

  // The contact points of components, wire ends, net labels and explicit junctions
  // connect even in the middle of a segment. A bare wire crossing is not a junction.
  function network() {
    const parents = new Map(), points = new Map(), segments = [];
    function root(k) {
      let p = k;
      while (parents.has(p)) p = parents.get(p);
      if (p !== k) parents.set(k, p);
      return p;
    }
    function union(a, b) {
      const x = root(a), y = root(b);
      if (x !== y) parents.set(y, x);
    }
    function mark(pos) {
      const key = pos.join(',');
      points.set(key, pos);
      return key;
    }
    function label(pos, text) {
      if (text?.trim()) union(mark(pos), 'name:' + text.trim());
    }
    function wire(raw) {
      const path = (raw || '').trim().split(/[\s,]+/).map(coordinate);
      if (path.length < 4 || path.length % 2) throw new Error('A wire in the schematic has incomplete coordinates.');
      const start = mark(path.slice(0, 2));
      union(start, mark(path.slice(-2)));
      for (let i = 2; i < path.length; i += 2) {
        segments.push({ start, a: path.slice(i - 2, i), b: path.slice(i, i + 2) });
      }
    }
    function resolve() {
      const axes = [new Map(), new Map()];
      for (const p of points.values()) {
        for (const axis of [0, 1]) {
          const map = axes[axis];
          if (!map.has(p[axis])) map.set(p[axis], []);
          map.get(p[axis]).push(p);
        }
      }
      for (const { start, a, b } of segments) {
        const [x, y] = a, dx = b[0] - x, dy = b[1] - y;
        const candidates = !dx ? axes[0].get(x) : !dy ? axes[1].get(y) : points.values();
        for (const p of candidates || []) {
          if ((p[0] - x) * (p[0] - b[0]) > 0 || (p[1] - y) * (p[1] - b[1]) > 0) continue;
          if (Math.abs((p[0] - x) * dy - (p[1] - y) * dx) < 1e-6) union(start, p.join(','));
        }
      }
    }
    return { mark, root, wire, label, resolve };
  }

  function read(text) {
    const net = network(), warnings = new Set(), symbols = [];
    for (const raw of sheet(text)) {
      const f = raw.split('~', 6);
      switch (f[0]) {
        case 'LIB': {
          const s = parseSymbol(raw), type = classify(s);
          if (!type) {
            warnings.add('Skipped unsupported symbol ' + (s.ref || s.value || '(unknown)') + '.');
            break;
          }
          symbols.push({ ...s, type });
          break;
        }
        case 'W': net.wire(f[1]); break;
        case 'J': net.mark(xy(f[1], f[2])); break;
        case 'N': net.label(xy(f[1], f[2]), f[5]); break;
        case 'F': {
          const [, dot, name] = raw.split('^^');
          net.label(dot ? xy(...dot.split('~')) : xy(f[2], f[3]), name?.split('~')[0]);
          break;
        }
        case 'B': case 'BE': warnings.add('Buses were skipped. Check all affected connections.'); break;
        case 'O': break; // Explicitly unconnected.
        default: warnings.add('Non-electrical graphics and unsupported drawing elements were skipped.');
      }
    }
    if (!symbols.length) throw new Error('This schematic has no supported components. ' + [...warnings].slice(0, 3).join(' '));
    const comps = [], wires = [], pins = [];
    let x = 0, y = 0, height = 0;
    // Schematic coordinates do not denote physical insertions. Reflow to prevent shorts.
    for (const s of symbols.sort((a, b) => a.y - b.y || a.x - b.x)) {
      const props = properties(s, s.type, warnings);
      const id = 'c' + (comps.length + 1);
      const c = CS.parseProject({ comps: [{ type: s.type, props, id, x, y }] }).comps[0];
      const def = CS.defOf(c), size = def.dynSize ? def.dynSize(props) : def;
      if (x && x + size.w > 1050) {
        x = 0; y += height + 80; height = 0;
        c.x = x; c.y = y;
      }
      height = Math.max(height, CS.snap(size.h));
      x += CS.snap(size.w) + 80;
      comps.push(c);
      const used = new Set();
      for (const p of s.pins) {
        const mapped = matchPin(c, p, s.attrs.has('cs_type'));
        if (!CS.pinById(c, mapped) || used.has(mapped)) {
          warnings.add('Skipped unmatched pin ' + (p.name || p.pad) + ' on ' + (s.ref || id) + '.');
          continue;
        }
        used.add(mapped);
        pins.push({ key: net.mark(p.pos), end: { c: id, p: mapped } });
      }
    }
    net.resolve();
    const first = new Map();
    for (const { key, end } of pins) {
      const group = net.root(key);
      if (!first.has(group)) first.set(group, end);
      else wires.push({ id: 'w' + (wires.length + 1), a: first.get(group), b: end, color: '#327769' });
    }
    warnings.add('Components were arranged according to the schematic connections. Check polarity and pin assignments.');
    return { project: CS.parseProject({ comps, wires, code: '' }), warnings: [...warnings] };
  }

  const safe = value => String(value).replace(/[~`^\u0000-\u001f]|#@\$/g, ' ');
  function write() {
    // Reuse the pin numbering and unique net names from the PCB and KiCad exporters.
    const { parts } = CS.schematic.kicadModel();
    if (!parts.length) throw new Error('There are no schematic components to export.');
    const shape = [];
    let seq = 1, x = 130, y = 90, rowHeight = 0;
    const uid = () => 'gge' + seq++;
    const text = (kind, x, y, value) => ['T', kind, x, y, 0, '#000080', 'Arial', '8pt', '', '', '',
      'comment', safe(value), 1, 'middle', uid(), 0, ''].join('~');
    const line = pts => ['PL', pts.join(' '), '#8C3232', 1, 0, 'none', uid(), 0].join('~');
    const wire = pts => ['W', pts.join(' '), '#008800', 1, 0, 'none', uid(), 0].join('~');
    for (const { c, ref, value, pins } of parts) {
      const simple = basic.includes(c.type), rows = Math.ceil(pins.length / 2);
      const half = simple ? 20 : 90, h = simple ? 0 : (rows - 1) * 20;
      const cx = x + half;
      const attrs = ['nameAlias', 'Value', 'Value', value, 'spicePre', ref.replace(/\d+$/, ''),
        'spiceSymbolName', c.type, 'CS_Type', c.type];
      for (const k of ['rows', 'kind', 'pkg', 'pinout']) if (c.props[k] != null) attrs.push('CS_' + k, c.props[k]);
      // No EasyEDA package UUID is assigned. Do not forward these symbols directly to PCB.
      const lib = [['LIB', cx, y, attrs.map(safe).join('`') + '`', 0, 0, uid(), '', '', 0, '', 'no', 'yes'].join('~'),
        text('P', cx, y - 34, ref), text('N', cx, y - 20, value)];
      if (c.type === 'resistor') {
        lib.push(line([cx - 20, y, cx - 15, y - 6, cx - 5, y + 6, cx + 5, y - 6, cx + 15, y + 6, cx + 20, y]));
      } else if (c.type === 'capacitor') {
        for (const d of [-1, 1]) lib.push(line([cx + 20 * d, y, cx + 4 * d, y]), line([cx + 4 * d, y - 10, cx + 4 * d, y + 10]));
        if (c.props.kind === 'elec') lib.push(text('L', cx - 14, y - 5, '+'));
      } else if (c.type === 'led') {
        lib.push(line([cx - 20, y, cx - 8, y, cx - 8, y - 9, cx + 8, y, cx - 8, y + 9, cx - 8, y]),
          line([cx + 8, y - 9, cx + 8, y + 9]), line([cx + 8, y, cx + 20, y]));
        for (const d of [-5, 2]) lib.push(line([cx + d, y + 10, cx + d + 8, y + 17, cx + d + 7, y + 13]));
      } else {
        lib.push(['R', x, y - 10, '', '', half * 2, h + 20, '#8C3232', 1, 0, 'none', uid(), 0, ''].join('~'));
      }
      pins.forEach((pin, i) => {
        const side = i < rows ? -1 : 1;
        const px = cx + side * (half + 20), py = y + (i % rows) * 20;
        const name = c.type === 'abp' ? pin.id : pin.name;
        const label = [simple ? 0 : 1, px - side * 24, py + 3, 0, safe(name), side < 0 ? 'start' : 'end', '', '7pt', '#000080'];
        const number = [0, px - side * 7, py - 3, 0, safe(pin.pad), 'middle', '', '7pt', '#000080'];
        lib.push([['P', 'show', 0, i + 1, px, py, side < 0 ? 180 : 0, uid(), 0].join('~'), px + '~' + py,
          'M ' + px + ' ' + py + ' h ' + (-side * 20) + '~#880000', label.join('~'), number.join('~'),
          '0~' + px + '~' + py, '0~M ' + px + ' ' + py].join('^^'));
        if (pin.net) {
          const tx = px + side * 20;
          shape.push(wire([px, py, tx, py]), ['N', tx, py, 0, '#000080', safe(pin.net), uid(), side < 0 ? 'end' : 'start',
            tx + side * 2, py + 3, 'Arial', '7pt', 0].join('~'));
        }
      });
      shape.push(lib.join('#@$'));
      rowHeight = Math.max(rowHeight, h);
      x += half * 2 + 260;
      if (x > 1180) { x = 130; y += rowHeight + 110; rowHeight = 0; }
    }
    const height = Math.max(1000, y + rowHeight + 100);
    const data = { head: { docType: '1', editorVersion: '6.5.0', c_para: {}, x: 0, y: 0 },
      canvas: ['CA', 1600, height, '#FFFFFF', 'yes', '#CCCCCC', 10, 1600, height, 'line', 10, 'pixel', 5, 0, 0].join('~'),
      shape, BBox: { x: 0, y: 0, width: 1600, height }, colors: {} };
    return { data: JSON.stringify(data, null, 2),
      warnings: ['EasyEDA Standard exports contain a single schematic sheet with net labels. Breadboard placement, Arduino code, and PCB footprints are excluded.'] };
  }

  CS.easyeda = { import: read, export: write };
})(window.CS);
