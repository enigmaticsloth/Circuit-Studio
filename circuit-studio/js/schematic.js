'use strict';
/* ============ Circuit Studio — schematic.js: 標準電路圖產生、網路與元件參考編號 ============
   - 由畫布連線自動推導網表（麵包板/洞洞板只提供連通性，不入圖）
   - 訊號網路以「實線正交佈線」連接（多目標 Dijkstra：避開元件框、同向不重疊、
     交叉不相連、T 型接點畫接點圓點）；電源網路依 CAD 慣例用 GND / +5V 符號
   - 可切換為「網路標籤」模式
   - KiCad 匯出與 PCB 共用的接腳轉換見 kicad.js */
(function (CS) {

  const sch = CS.schematic = {};
  const NS = CS.SVGNS;
  const INK = '#1a1d23', DIM = '#5a626e', NETC = '#0b57a4', PWR = '#a11f1f';
  const GRID = 10;

  const E = (p, t, a) => { const el = document.createElementNS(NS, t); if (a) for (const k in a) el.setAttribute(k, a[k]); p && p.appendChild(el); return el; };
  const TXT = (p, x, y, s, o) => {
    o = o || {};
    const el = E(p, 'text', {
      x, y, 'font-size': o.size || 11, fill: o.fill || INK,
      'text-anchor': o.anchor || 'middle', 'dominant-baseline': o.baseline || 'middle',
      'font-family': "'Helvetica Neue', Arial, sans-serif", 'font-weight': o.weight || 400,
      'font-style': o.italic ? 'italic' : 'normal', 'letter-spacing': o.ls || 0
    });
    if (o.rotate) el.setAttribute('transform', `rotate(${o.rotate} ${x} ${y})`);
    el.textContent = s;
    return el;
  };
  const LN = (p, x1, y1, x2, y2, wdt) => E(p, 'line', { x1, y1, x2, y2, stroke: INK, 'stroke-width': wdt || 1.6, 'stroke-linecap': 'round' });
  const PH = (p, d, a) => E(p, 'path', Object.assign({ d, fill: 'none', stroke: INK, 'stroke-width': 1.6, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, a || {}));

  const REAL = c => c.type !== 'breadboard' && c.type !== 'perfboard';
  const IS_BOARD = c => ['uno', 'mega', 'nano'].includes(c.type);

  /* ================= 網表建立 ================= */
  const REF_PREFIX = {
    uno: 'A', mega: 'A', nano: 'A', resistor: 'R', capacitor: 'C', transistor: 'Q',
    led: 'D', header: 'J', keypad: 'SW', lcd1602: 'DS', lcd2004: 'DS', abp: 'U',
    psu: 'PS', vcm: 'M', airpump: 'M', l298n: 'U'
  };

  sch.buildNetlist = function () {
    // 電路圖模式：電阻等「導通元件」兩端須為獨立網路
    CS.rebuildNets({ noConduct: true });
    const comps = CS.state.comps.filter(REAL);
    const counters = {};
    const refOf = new Map();
    for (const c of comps) {
      const p = REF_PREFIX[c.type] || 'X';
      counters[p] = (counters[p] || 0) + 1;
      refOf.set(c.id, p + counters[p]);
    }
    // netId -> { nodes:[{c, pinId}], name }；pinNet: 'cid:pid' -> net 物件
    const nets = new Map(), pinNet = new Map();
    for (const c of comps) {
      for (const p of CS.pinsOf(c)) {
        const netId = CS.netOf(c.id, p.id);
        if (!netId) continue;
        if (!nets.has(netId)) nets.set(netId, { nodes: [], name: null });
        nets.get(netId).nodes.push({ c, pinId: p.id });
        pinNet.set(c.id + ':' + p.id, nets.get(netId));
      }
    }
    CS.rebuildNets();   // 還原一般（含導通）索引供編輯器使用

    // 命名：電源 > 板腳位 > 流水號
    let k = 0;
    for (const [, net] of nets) {
      let gnd = false, v5 = false, v33 = false, vplus = null, sig = null;
      for (const { c, pinId } of net.nodes) {
        if (IS_BOARD(c)) {
          if (/^GND/.test(pinId) || pinId === 'ICSP_GND') gnd = true;
          else if (/^5V/.test(pinId) || pinId === 'IOREF' || pinId === 'ICSP_VCC') v5 = true;
          else if (pinId === '3V3') v33 = true;
          else if (/^[DA]\d+$/.test(pinId) || ['SCL', 'SDA', 'AREF', 'RESET', 'VIN'].includes(pinId)) {
            if (!sig || pinId.length < sig.length) sig = pinId;
          }
        }
        if (c.type === 'psu') { if (pinId === 'VN') gnd = true; else vplus = 'V+'; }
      }
      net.name = gnd ? 'GND' : v5 ? '+5V' : v33 ? '+3V3' : (vplus || sig || ('N$' + (++k)));
      net.kind = gnd ? 'gnd' : (v5 || v33 || vplus) ? 'pwr' : 'sig';
    }
    return { comps, refOf, nets, pinNet };
  };

  const netInfoOf = (nl, c, pinId) => nl.pinNet.get(c.id + ':' + pinId) || null;

  /* ================= 符號庫（腳位皆落在 10px 網格）================= */
  // 符號：{w, h, pins:[{id, x, y, side, name?}], draw(g)}

  function symResistor(c) {
    return {
      w: 90, h: 40,
      pins: [{ id: '1', x: 0, y: 20, side: 'l' }, { id: '2', x: 90, y: 20, side: 'r' }],
      draw(g) {
        LN(g, 0, 20, 22, 20); LN(g, 68, 20, 90, 20);
        PH(g, 'M 22 20 L 27 11 L 35 29 L 43 11 L 51 29 L 59 11 L 65 26 L 68 20');
        TXT(g, 45, 2, CS.engFmt(c.props.value, 'Ω'), { size: 10.5, fill: DIM });
      }
    };
  }

  function symCapacitor(c) {
    const pol = c.props.kind !== 'cer';
    return {
      w: 70, h: 42,
      pins: [{ id: 'P', x: 0, y: 20, side: 'l' }, { id: 'N', x: 70, y: 20, side: 'r' }],
      draw(g) {
        LN(g, 0, 20, 31, 20); LN(g, 39, 20, 70, 20);
        LN(g, 31, 8, 31, 32, 2.2);
        if (pol) {
          PH(g, 'M 39 8 Q 46 20 39 32', { 'stroke-width': 2.2 });
          TXT(g, 24, 6, '+', { size: 12, weight: 700 });
        } else LN(g, 39, 8, 39, 32, 2.2);
        TXT(g, 35, 40, CS.engFmt(c.props.value, 'F'), { size: 10.5, fill: DIM });
      }
    };
  }

  function symLed(c) {
    return {
      w: 80, h: 46,
      pins: [{ id: 'A', x: 0, y: 30, side: 'l' }, { id: 'K', x: 80, y: 30, side: 'r' }],
      draw(g) {
        LN(g, 0, 30, 30, 30); LN(g, 50, 30, 80, 30);
        PH(g, 'M 30 19 L 30 41 L 50 30 Z', { fill: INK });
        LN(g, 50, 19, 50, 41, 2.2);
        PH(g, 'M 38 14 L 46 6 M 46 6 L 41 7 M 46 6 L 45 11', { 'stroke-width': 1.3 });
        PH(g, 'M 46 18 L 54 10 M 54 10 L 49 11 M 54 10 L 53 15', { 'stroke-width': 1.3 });
        TXT(g, 40, 45, 'LED·' + (c.props.color || ''), { size: 9.5, fill: DIM });
      }
    };
  }

  function symTransistor(c) {
    const order = (c.props.pinout || 'EBC').split('');
    const idOf = role => 'p' + (order.indexOf(role) + 1);
    const pnp = c.props.kind === 'PNP';
    return {
      w: 100, h: 80,
      pins: [
        { id: idOf('B'), x: 0, y: 40, side: 'l', name: 'B' },
        { id: idOf('C'), x: 70, y: 0, side: 't', name: 'C' },
        { id: idOf('E'), x: 70, y: 80, side: 'b', name: 'E' }
      ],
      draw(g) {
        E(g, 'circle', { cx: 56, cy: 40, r: 26, fill: 'none', stroke: INK, 'stroke-width': 1.6 });
        LN(g, 0, 40, 44, 40); LN(g, 44, 24, 44, 56, 2.6);
        LN(g, 44, 31, 70, 14); LN(g, 70, 14, 70, 0);
        LN(g, 44, 49, 70, 66); LN(g, 70, 66, 70, 80);
        if (pnp) PH(g, 'M 55 56.5 L 47 51 L 51.5 60 Z', { fill: INK });
        else PH(g, 'M 64 66 L 52.5 61.5 L 57.5 53 Z', { fill: INK });
        TXT(g, 24, 66, (c.props.model || '') , { size: 9.5, fill: DIM });
        TXT(g, 24, 77, c.props.kind, { size: 9, fill: DIM });
      }
    };
  }

  function symMotor(c) {
    const isPump = c.type === 'airpump';
    return {
      w: 100, h: 80,
      pins: [{ id: 'P', x: 0, y: 40, side: 'l', name: '+' }, { id: 'N', x: 100, y: 40, side: 'r', name: '−' }],
      draw(g) {
        LN(g, 0, 40, 26, 40); LN(g, 74, 40, 100, 40);
        E(g, 'circle', { cx: 50, cy: 40, r: 24, fill: 'none', stroke: INK, 'stroke-width': 1.8 });
        TXT(g, 50, 38, 'M', { size: 17, weight: 700 });
        TXT(g, 50, 51, isPump ? 'PUMP' : 'VCM', { size: 8, fill: DIM, ls: 1 });
      }
    };
  }

  function symPsu(c) {
    return {
      w: 110, h: 60,
      pins: [{ id: 'VP', x: 110, y: 20, side: 'r', name: '+' }, { id: 'VN', x: 110, y: 40, side: 'r', name: '−' }],
      draw(g) {
        E(g, 'rect', { x: 0, y: 0, width: 110, height: 60, rx: 4, fill: 'none', stroke: INK, 'stroke-width': 1.8 });
        TXT(g, 52, 16, 'DC SUPPLY', { size: 9.5, ls: .5 });
        TXT(g, 52, 38, Number(c.props.voltage).toFixed(1) + ' V', { size: 13, weight: 700 });
        LN(g, 96, 20, 110, 20); LN(g, 96, 40, 110, 40);
        TXT(g, 90, 20, '+', { size: 11, weight: 700 }); TXT(g, 90, 40, '−', { size: 12, weight: 700 });
      }
    };
  }

  /* 元件英文名稱（「標示英文名稱」選項用；開發板方框內已有名稱故略過） */
  const ENAME = {
    resistor: () => 'Resistor',
    capacitor: c => c.props.kind === 'cer' ? 'Ceramic Capacitor' : 'Electrolytic Capacitor',
    transistor: c => (c.props.kind || 'NPN') + ' Transistor',
    led: () => 'LED',
    header: c => 'Pin Header',
    psu: () => 'DC Power Supply',
    vcm: () => 'Voice Coil Motor',
    airpump: () => 'Air Pump',
    abp: () => 'Pressure Sensor',
    lcd1602: () => 'Character LCD 16×2',
    lcd2004: () => 'Character LCD 20×4',
    keypad: () => 'Matrix Keypad 4×4',
    l298n: () => 'Motor Driver'
  };

  // 通用 IC / 連接器方框（腳位間距 20，首腳 y=20）
  function symBox(title, sub, leftPins, rightPins, opt) {
    opt = opt || {};
    const rowH = 20, w = opt.w || 170;
    const n = Math.max(leftPins.length, rightPins.length, 1);
    const h = n * rowH + 24;
    const pins = [];
    leftPins.forEach((p, i) => pins.push({ id: p.id, x: 0, y: 20 + i * rowH, side: 'l', name: p.name }));
    rightPins.forEach((p, i) => pins.push({ id: p.id, x: w, y: 20 + i * rowH, side: 'r', name: p.name }));
    return {
      w, h, pins,
      draw(g) {
        E(g, 'rect', { x: 0, y: 0, width: w, height: h, rx: 3, fill: '#fbfcfe', stroke: INK, 'stroke-width': 1.8 });
        leftPins.forEach((p, i) => TXT(g, 7, 20 + i * rowH, p.name, { size: 9.5, anchor: 'start' }));
        rightPins.forEach((p, i) => TXT(g, w - 7, 20 + i * rowH, p.name, { size: 9.5, anchor: 'end' }));
        TXT(g, w / 2, h - 8, sub || '', { size: 9, fill: DIM, ls: .5 });
      }
    };
  }

  function symBoard(c, nl) {
    const connected = pid => {
      const net = netInfoOf(nl, c, pid);
      return net && net.nodes.length > 1;
    };
    const keep = CS.pinsOf(c).filter(p => {
      if (p.id === 'NC') return false;
      if (/^ICSP/.test(p.id)) return connected(p.id);
      if (['5V', '3V3', 'RESET', 'VIN'].includes(p.id) || /^GND/.test(p.id)) return true;
      return connected(p.id);
    });
    // 電源在左、訊號在右（利於佈線）
    const LEFT_KEY = { RESET: 0, '3V3': 1, '5V': 2, IOREF: 3, VIN: 9 };
    const rightKey = id => {
      if (/^D\d+$/.test(id)) return parseInt(id.slice(1), 10);
      if (id === 'SCL') return 100; if (id === 'SDA') return 101; if (id === 'AREF') return 102;
      if (/^A\d+$/.test(id)) return 200 + parseInt(id.slice(1), 10);
      if (/^ICSP/.test(id)) return 300;
      return 400;
    };
    const left = [], right = [];
    for (const p of keep) {
      const nm = p.id.replace(/^GND\d?$/, 'GND').replace(/^GND_[AB]$/, 'GND').replace(/^5V_[AB]$/, '5V');
      if (/^GND/.test(p.id) || LEFT_KEY[p.id] !== undefined || /^5V/.test(p.id))
        left.push({ id: p.id, name: nm, k: LEFT_KEY[p.id] !== undefined ? LEFT_KEY[p.id] : 5 });
      else right.push({ id: p.id, name: nm, k: rightKey(p.id) });
    }
    left.sort((a, b) => a.k - b.k);
    right.sort((a, b) => a.k - b.k);
    const names = { uno: 'Arduino UNO R3', mega: 'Arduino MEGA 2560', nano: 'Arduino NANO' };
    return symBox(names[c.type], names[c.type], left, right, { w: 190 });
  }

  function symbolFor(c, nl) {
    switch (c.type) {
      case 'resistor': return symResistor(c);
      case 'capacitor': return symCapacitor(c);
      case 'led': return symLed(c);
      case 'transistor': return symTransistor(c);
      case 'vcm': case 'airpump': return symMotor(c);
      case 'psu': return symPsu(c);
      case 'uno': case 'mega': case 'nano': return symBoard(c, nl);
      case 'abp':
        return symBox('SSC', 'HONEYWELL SSC 060MDAA5',
          [{ id: '1', name: '1 NC' }, { id: '2', name: '2 Vs' }, { id: '3', name: '3 Vout' }, { id: '4', name: '4 GND' }],
          [{ id: '8', name: 'NC 8' }, { id: '7', name: 'NC 7' }, { id: '6', name: 'NC 6' }, { id: '5', name: 'NC 5' }], { w: 180 });
      case 'lcd1602': case 'lcd2004':
        return symBox('LCD', (c.type === 'lcd1602' ? 'LCD 1602' : 'LCD 2004') + ' I²C ' + c.props.addr,
          ['GND', 'VCC', 'SDA', 'SCL'].map(id => ({ id, name: id })), [], { w: 150 });
      case 'keypad':
        return symBox('KEYPAD', '4×4 MATRIX KEYPAD',
          ['R1', 'R2', 'R3', 'R4'].map(id => ({ id, name: id })),
          ['C1', 'C2', 'C3', 'C4'].map(id => ({ id, name: id })), { w: 150 });
      case 'l298n':
        return symBox('L298N', 'L298N DUAL H-BRIDGE',
          ['VS', 'GND', '5V', 'ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'].map(id => ({ id, name: id === 'VS' ? 'VS +12V' : id })),
          ['OUT1', 'OUT2', 'OUT3', 'OUT4'].map(id => ({ id, name: id })), { w: 170 });
      case 'header': {
        const rows = c.props.rows > 1 ? 2 : 1, n = CS.clamp(c.props.n | 0 || 1, 1, 40);
        const L = [], R = [];
        for (let i = 1; i <= n; i++) {
          L.push({ id: `r1p${i}`, name: String(rows > 1 ? i * 2 - 1 : i) });
          if (rows > 1) R.push({ id: `r2p${i}`, name: String(i * 2) });
        }
        return symBox('J', `PIN HEADER ${rows}×${n}`, L, R, { w: 120 });
      }
      default: return symBox(c.type, c.type, [], []);
    }
  }

  /* ================= 端點裝飾 ================= */

  function drawFlag(g, ex, ey, side, net) {   // 網路標籤旗標
    const dir = side === 'l' ? -1 : side === 'r' ? 1 : 0;
    const vdir = side === 't' ? -1 : side === 'b' ? 1 : 0;
    const label = net.name;
    const tw = label.length * 6.4 + 10;
    if (dir !== 0) {
      E(g, 'path', {
        d: dir > 0
          ? `M ${ex} ${ey} L ${ex + 6} ${ey - 8} L ${ex + tw} ${ey - 8} L ${ex + tw} ${ey + 8} L ${ex + 6} ${ey + 8} Z`
          : `M ${ex} ${ey} L ${ex - 6} ${ey - 8} L ${ex - tw} ${ey - 8} L ${ex - tw} ${ey + 8} L ${ex - 6} ${ey + 8} Z`,
        fill: '#eef4fb', stroke: NETC, 'stroke-width': 1.1
      });
      TXT(g, dir > 0 ? ex + 6 + (tw - 6) / 2 : ex - 6 - (tw - 6) / 2, ey, label, { size: 9.5, fill: NETC, weight: 600 });
    } else {
      E(g, 'path', {
        d: `M ${ex} ${ey} L ${ex - 8} ${ey + vdir * 6} L ${ex - 8} ${ey + vdir * 22} L ${ex + 8} ${ey + vdir * 22} L ${ex + 8} ${ey + vdir * 6} Z`,
        fill: '#eef4fb', stroke: NETC, 'stroke-width': 1.1
      });
      TXT(g, ex, ey + vdir * 14, label, { size: 8.6, fill: NETC, weight: 600 });
    }
  }

  // collect 非 null（實線模式）時：訊號腳只畫 20px 短樁並回報端點
  function drawTerminal(g, x, y, side, net, collect) {
    const dir = side === 'l' ? -1 : side === 'r' ? 1 : 0;
    const vdir = side === 't' ? -1 : side === 'b' ? 1 : 0;
    const sig = net && net.nodes.length >= 2 && net.kind === 'sig';

    if (collect && sig) {
      const ex = x + dir * 20, ey = y + vdir * 20;
      LN(g, x, y, ex, ey);
      collect.push({ net, x: ex, y: ey, side });
      return;
    }

    const STUB = 16;
    const ex = x + dir * STUB, ey = y + vdir * STUB;
    LN(g, x, y, ex, ey);

    if (!net || net.nodes.length < 2) {          // 未連接 → ×
      const s = 3.4;
      LN(g, ex - s, ey - s, ex + s, ey + s, 1.3);
      LN(g, ex - s, ey + s, ex + s, ey - s, 1.3);
      return;
    }
    if (net.kind === 'gnd') {                    // 接地符號（緊湊型）
      const gx = ex + dir * 8, gy = ey + (vdir !== 0 ? vdir * 8 : 0);
      if (dir !== 0) LN(g, ex, ey, gx, ey); else LN(g, ex, ey, ex, gy);
      const bx = dir !== 0 ? gx : ex, by = dir !== 0 ? ey + 4.5 : gy + 4.5;
      LN(g, bx, dir !== 0 ? ey : gy, bx, by - .5, 1.4);
      LN(g, bx - 5.5, by, bx + 5.5, by, 1.8);
      LN(g, bx - 3.4, by + 2.8, bx + 3.4, by + 2.8, 1.8);
      LN(g, bx - 1.4, by + 5.6, bx + 1.4, by + 5.6, 1.8);
      return;
    }
    if (net.kind === 'pwr') {                    // 電源橫槓（標籤在側邊）
      if (dir !== 0) {
        const px = ex + dir * 8;
        LN(g, ex, ey, px, ey);
        LN(g, px, ey, px, ey - 6);
        LN(g, px - 6, ey - 6, px + 6, ey - 6, 2.2);
        TXT(g, px + dir * 9, ey - 5, net.name,
          { size: 9.5, fill: PWR, weight: 700, anchor: dir > 0 ? 'start' : 'end' });
      } else {
        const py = ey + vdir * 8;
        LN(g, ex, ey, ex, py);
        LN(g, ex - 6, py, ex + 6, py, 2.2);
        TXT(g, ex, py + vdir * 9, net.name, { size: 9.5, fill: PWR, weight: 700 });
      }
      return;
    }
    drawFlag(g, ex, ey, side, net);              // 標籤模式的訊號
  }

  /* ================= 電路圖佈線（多目標 Dijkstra）================= */

  function Heap() {
    const a = [];
    return {
      push(it) {
        a.push(it);
        let i = a.length - 1;
        while (i > 0) { const p = (i - 1) >> 1; if (a[p].f <= a[i].f) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
      },
      pop() {
        const top = a[0], last = a.pop();
        if (a.length) {
          a[0] = last;
          let i = 0;
          for (;;) {
            const l = i * 2 + 1, r = l + 1; let m = i;
            if (l < a.length && a[l].f < a[m].f) m = l;
            if (r < a.length && a[r].f < a[m].f) m = r;
            if (m === i) break;
            [a[m], a[i]] = [a[i], a[m]]; i = m;
          }
        }
        return top;
      },
      get size() { return a.length; }
    };
  }

  // groups: [{net, pts:[{x,y,side}]}]；halos: 接腳端子裝飾區（樁、電源/接地符號、標籤）
  // 回傳 {ok:[{net, polylines, junctions}], fail:[group]}
  function routeSchNets(groups, obstacles, halos, W, H) {
    const gw = Math.round(W / GRID), gh = Math.round(H / GRID), N = gw * gh;
    const boxC = new Float32Array(N), pinC = new Float32Array(N);
    const usedH = new Uint8Array(N), usedV = new Uint8Array(N);
    const idxOf = p => Math.round(p.y / GRID) * gw + Math.round(p.x / GRID);

    const stamp = (r, cost, arr) => {
      const x0 = Math.max(0, Math.floor(r.x / GRID)), x1 = Math.min(gw - 1, Math.ceil((r.x + r.w) / GRID));
      const y0 = Math.max(0, Math.floor(r.y / GRID)), y1 = Math.min(gh - 1, Math.ceil((r.y + r.h) / GRID));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) arr[y * gw + x] += cost;
    };
    for (const r of obstacles) stamp({ x: r.x - 6, y: r.y - 6, w: r.w + 12, h: r.h + 12 }, 90, boxC);
    // 端子暈區：走線避免壓過任何接腳的樁與電源/接地符號（自家端點進出仍可，只是付出成本）
    for (const r of halos) stamp(r, 40, boxC);
    // 圖框內緣與標題欄
    stamp({ x: 0, y: 0, w: W, h: 30 }, 90, boxC);
    stamp({ x: 0, y: H - 30, w: W, h: 30 }, 90, boxC);
    stamp({ x: 0, y: 0, w: 30, h: H }, 90, boxC);
    stamp({ x: W - 30, y: 0, w: 30, h: H }, 90, boxC);
    stamp({ x: W - 20 - 310, y: H - 20 - 84, w: 320, h: 94 }, 90, boxC);

    for (const gr of groups) for (const p of gr.pts) pinC[idxOf(p)] += 60;

    const items = groups.filter(g => g.pts.length >= 2)
      .map(g => {
        const xs = g.pts.map(p => p.x), ys = g.pts.map(p => p.y);
        return { g, size: Math.max(...xs) - Math.min(...xs) + Math.max(...ys) - Math.min(...ys) };
      })
      .sort((a, b) => a.size - b.size);

    const DIRS = [[1, 0, 0], [-1, 0, 0], [0, 1, 1], [0, -1, 1]];  // dx,dy,orient(0=H,1=V)

    function dijkstra(startIdx, targets) {
      const best = new Map();
      const heap = Heap();
      heap.push({ f: 0, idx: startIdx, o: -1, prev: null });
      let guard = 0;
      while (heap.size) {
        if (++guard > 200000) return null;
        const cur = heap.pop();
        if (targets.has(cur.idx) && cur.idx !== startIdx) {
          const cells = [];
          for (let n = cur; n; n = n.prev) cells.push(n.idx);
          return cells.reverse();
        }
        const key = cur.idx * 3 + (cur.o + 1);
        const seen = best.get(key);
        if (seen !== undefined && seen <= cur.f) continue;
        best.set(key, cur.f);
        const cx = cur.idx % gw, cy = (cur.idx / gw) | 0;
        for (const [dx, dy, o] of DIRS) {
          const nx = cx + dx, ny = cy + dy;
          if (nx < 1 || ny < 1 || nx >= gw - 1 || ny >= gh - 1) continue;
          const nidx = ny * gw + nx;
          let cost = 1 + boxC[nidx] + pinC[nidx]
            + (o === 0 ? usedH[nidx] : usedV[nidx]) * 50
            + (o === 0 ? usedV[nidx] : usedH[nidx]) * 1.2;
          if (cur.o !== -1 && cur.o !== o) cost += 6;
          const f = cur.f + cost;
          const nkey = nidx * 3 + (o + 1);
          const s = best.get(nkey);
          if (s !== undefined && s <= f) continue;
          heap.push({ f, idx: nidx, o, prev: cur });
        }
      }
      return null;
    }

    const ok = [], fail = [];
    for (const { g } of items) {
      for (const p of g.pts) pinC[idxOf(p)] -= 60;      // 自家腳位開放
      const tree = new Set([idxOf(g.pts[0])]);
      const polylines = [], junctions = [];
      let failed = false;
      for (let i = 1; i < g.pts.length; i++) {
        const cells = dijkstra(idxOf(g.pts[i]), tree);
        if (!cells) { failed = true; break; }
        if (i >= 2) {
          const j = cells[cells.length - 1];
          junctions.push([(j % gw) * GRID, ((j / gw) | 0) * GRID]);
        }
        cells.forEach(idx => tree.add(idx));
        polylines.push(cells.map(idx => [(idx % gw) * GRID, ((idx / gw) | 0) * GRID]));
      }
      for (const p of g.pts) pinC[idxOf(p)] += 60;
      if (failed) { fail.push(g); continue; }
      // 佔用標記（供之後的網路避讓）
      for (const pl of polylines)
        for (let i = 0; i < pl.length - 1; i++) {
          const o = pl[i][1] === pl[i + 1][1] ? 0 : 1;
          const a = (pl[i][1] / GRID) * gw + pl[i][0] / GRID;
          const b = (pl[i + 1][1] / GRID) * gw + pl[i + 1][0] / GRID;
          if (o === 0) { if (usedH[a] < 250) usedH[a]++; if (usedH[b] < 250) usedH[b]++; }
          else { if (usedV[a] < 250) usedV[a]++; if (usedV[b] < 250) usedV[b]++; }
        }
      ok.push({ net: g.net, polylines, junctions });
    }
    return { ok, fail };
  }

  function simplifyPl(pts) {
    if (pts.length < 3) return pts;
    const out = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, py] = out[out.length - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
      if ((px === cx && cx === nx) || (py === cy && cy === ny)) continue;
      out.push(pts[i]);
    }
    out.push(pts[pts.length - 1]);
    return out;
  }

  /* ================= 版面配置與繪製 ================= */
  sch.mode = 'wires';       // 'wires' 實線連接 | 'labels' 網路標籤
  sch.showNames = false;    // 於符號下方標示元件英文名稱

  sch.render = function () {
    const nl = sch.buildNetlist();
    const svg = document.createElementNS(NS, 'svg');
    const wireG = E(null, 'g');       // 連線層（墊在符號下）
    const root = E(null, 'g');

    const boards = nl.comps.filter(IS_BOARD);
    const others = nl.comps.filter(c => !IS_BOARD(c));
    const ORDER = ['lcd1602', 'lcd2004', 'keypad', 'abp', 'header', 'transistor', 'resistor', 'capacitor', 'led', 'vcm', 'airpump', 'psu'];
    others.sort((a, b) => ORDER.indexOf(a.type) - ORDER.indexOf(b.type));

    const M = 70;
    const COL_GAP = 150, ROW_GAP = 50, COL_BUDGET = 720;
    const snap = v => Math.round(v / GRID) * GRID;
    let maxX = 0, maxY = 0;

    const place = [];
    let bx = M + 50, by = M + 30;
    for (const c of boards) {
      const s = symbolFor(c, nl);
      place.push({ c, s, x: snap(bx), y: snap(by) });
      by = snap(by + s.h + ROW_GAP + 20);
      maxX = Math.max(maxX, bx + s.w); maxY = Math.max(maxY, by);
    }

    // 依「所接開發板腳位的高度」排序周邊，減少交叉
    const boardPinY = new Map();
    for (const pl of place) {
      for (const p of pl.s.pins) {
        const net = netInfoOf(nl, pl.c, p.id);
        if (net && net.kind === 'sig') {
          if (!boardPinY.has(net)) boardPinY.set(net, []);
          boardPinY.get(net).push(pl.y + p.y);
        }
      }
    }
    const compKey = c => {
      let sum = 0, n = 0;
      for (const p of CS.pinsOf(c)) {
        const net = netInfoOf(nl, c, p.id);
        const ys = net && boardPinY.get(net);
        if (ys) { sum += ys.reduce((a, b) => a + b, 0); n += ys.length; }
      }
      return n ? sum / n : 1e9;
    };
    const keyed = others.map(c => ({ c, k: compKey(c) }));
    keyed.sort((a, b) => a.k - b.k || 0);

    let cx = Math.max(maxX + COL_GAP + 40, 460), cy = M + 30, colW = 0;
    for (const { c } of keyed) {
      const s = symbolFor(c, nl);
      if (cy + s.h > M + COL_BUDGET && cy > M + 30) {
        cx = snap(cx + colW + COL_GAP); cy = M + 30; colW = 0;
      }
      place.push({ c, s, x: snap(cx), y: snap(cy) });
      colW = Math.max(colW, s.w);
      cy = snap(cy + s.h + ROW_GAP);
      maxX = Math.max(maxX, cx + s.w); maxY = Math.max(maxY, cy);
    }

    // 版面置中：先算內容範圍與圖紙大小，再把所有擺位平移到正中（下方保留標題欄）
    const bx0 = place.length ? Math.min(...place.map(p => p.x)) : 0;
    const by0 = place.length ? Math.min(...place.map(p => p.y)) : 0;
    const bx1 = place.length ? Math.max(...place.map(p => p.x + p.s.w)) : 800;
    const by1 = place.length ? Math.max(...place.map(p => p.y + p.s.h)) : 500;
    const TB_RESERVE = 130;
    const W = Math.max(bx1 - bx0 + 200, 900);
    const H = Math.max(by1 - by0 + 90 + TB_RESERVE, 620);
    const dx = snap((W - (bx1 - bx0)) / 2 - bx0);
    const dy = snap(((H - TB_RESERVE) - (by1 - by0)) / 2 - by0 + 16);
    for (const p of place) { p.x += dx; p.y += dy; }

    // 符號與端點
    const collect = sch.mode === 'wires' ? [] : null;
    const obstacles = [], halos = [];
    for (const { c, s, x, y } of place) {
      const g = E(root, 'g', { transform: `translate(${x} ${y})` });
      s.draw(g);
      TXT(g, s.w / 2, -14, nl.refOf.get(c.id), { size: 12, weight: 700 });
      let extraH = 0;
      if (sch.showNames && ENAME[c.type]) {
        TXT(g, s.w / 2, s.h + 13, ENAME[c.type](c), { size: 9.5, fill: DIM, italic: true, ls: .3 });
        extraH = 18;
      }
      obstacles.push({ x: x - 4, y: y - 26, w: s.w + 8, h: s.h + 32 + extraH });
      for (const p of s.pins) {
        const net = netInfoOf(nl, c, p.id);
        const before = collect ? collect.length : 0;
        drawTerminal(g, p.x, p.y, p.side, net, collect);
        // 端點轉為世界座標
        if (collect && collect.length > before) {
          const ep = collect[collect.length - 1];
          ep.x += x; ep.y += y;
        }
        // 端子裝飾暈區（樁 + 電源/接地符號 + 標籤外伸）
        const dir = p.side === 'l' ? -1 : p.side === 'r' ? 1 : 0;
        const wx = x + p.x, wy = y + p.y;
        if (dir !== 0) halos.push({ x: dir > 0 ? wx : wx - 60, y: wy - 14, w: 60, h: 28 });
        else halos.push({ x: wx - 14, y: (p.side === 'b') ? wy : wy - 60, w: 28, h: 60 });
      }
    }

    // 實線佈線
    if (collect) {
      const byNet = new Map();
      for (const ep of collect) {
        if (!byNet.has(ep.net)) byNet.set(ep.net, { net: ep.net, pts: [] });
        byNet.get(ep.net).pts.push(ep);
      }
      const { ok, fail } = routeSchNets([...byNet.values()], obstacles, halos, W, H);
      for (const r of ok) {
        for (const pl of r.polylines) {
          const pts = simplifyPl(pl);
          PH(wireG, 'M ' + pts.map(p => p.join(' ')).join(' L '), { class: 'net-wire', 'stroke-width': 1.7 });
        }
        for (const [jx, jy] of r.junctions)
          E(wireG, 'circle', { cx: jx, cy: jy, r: 3.2, fill: INK });
      }
      for (const g of fail)     // 罕見：擁塞到繞不出去 → 退回標籤，資訊不遺失
        for (const p of g.pts) drawFlag(wireG, p.x, p.y, p.side, g.net);
    }

    // 圖框與標題欄
    const frame = E(svg, 'g');
    E(frame, 'rect', { x: 0, y: 0, width: W, height: H, fill: '#ffffff' });
    E(frame, 'rect', { x: 14, y: 14, width: W - 28, height: H - 28, fill: 'none', stroke: INK, 'stroke-width': 2 });
    E(frame, 'rect', { x: 20, y: 20, width: W - 40, height: H - 40, fill: 'none', stroke: INK, 'stroke-width': .8 });
    svg.appendChild(wireG);
    svg.appendChild(root);

    const TB_W = 300, TB_H = 74, tx = W - 20 - TB_W, ty = H - 20 - TB_H;
    const tb = E(svg, 'g');
    E(tb, 'rect', { x: tx, y: ty, width: TB_W, height: TB_H, fill: '#fff', stroke: INK, 'stroke-width': 1.4 });
    LN(tb, tx, ty + 26, tx + TB_W, ty + 26, .8);
    LN(tb, tx, ty + 50, tx + TB_W, ty + 50, .8);
    LN(tb, tx + TB_W / 2, ty + 26, tx + TB_W / 2, ty + TB_H, .8);
    TXT(tb, tx + TB_W / 2, ty + 13, 'SCHEMATIC', { size: 12.5, weight: 700, ls: 2 });
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    TXT(tb, tx + 8, ty + 38, 'Tool: Circuit Studio', { size: 9.5, anchor: 'start', fill: DIM });
    TXT(tb, tx + TB_W / 2 + 8, ty + 38, `Date: ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, { size: 9.5, anchor: 'start', fill: DIM });
    TXT(tb, tx + 8, ty + 62, `Components: ${nl.comps.length}   Nets: ${[...nl.nets.values()].filter(n => n.nodes.length > 1).length}`, { size: 9.5, anchor: 'start', fill: DIM });
    TXT(tb, tx + TB_W / 2 + 8, ty + 62, 'Sheet 1 / 1', { size: 9.5, anchor: 'start', fill: DIM });

    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('width', W);
    svg.setAttribute('height', H);
    return { svg, W, H, nl };
  };

  /* ================= 檢視視窗 ================= */
  let lastSvg = null;
  let returnFocus = null;

  sch.isOpen = () => !document.getElementById('schModal').hidden;

  sch.handleKey = function (ev) {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      sch.close();
    } else if (ev.key === 'Tab') {
      const modal = document.getElementById('schModal');
      const controls = [...modal.querySelectorAll('input:enabled, button:enabled')];
      const index = controls.indexOf(document.activeElement);
      ev.preventDefault();
      if (!controls.length) return;
      const next = index < 0 ? (ev.shiftKey ? controls.length - 1 : 0)
        : (index + (ev.shiftKey ? -1 : 1) + controls.length) % controls.length;
      controls[next].focus();
    } else if (ev.key === 'Backspace' || ev.key === 'Delete' ||
               ((ev.ctrlKey || ev.metaKey) && ['d', 'v', 'y', 'z'].includes(ev.key.toLowerCase()))) {
      ev.preventDefault();
    }
  };

  sch.open = function () {
    const modal = document.getElementById('schModal');
    const body = document.getElementById('schBody');
    if (modal.hidden) {
      returnFocus = document.activeElement;
      // 從原生選單開啟時，先提交正在輸入的元件屬性再產生預覽。
      if (returnFocus?.closest?.('#propPanel')) returnFocus.blur();
      CS.editor.cancelInteraction();
    }
    body.innerHTML = '';
    const { svg } = sch.render();
    lastSvg = svg;
    body.appendChild(svg);
    const btn = document.getElementById('btnSchMode');
    if (btn) btn.textContent = sch.mode === 'wires' ? 'Wires ▾' : 'Net labels ▾';
    const chk = document.getElementById('chkSchNames');
    if (chk) chk.checked = sch.showNames;
    // 切換顯示模式時只更新圖，勿搶走焦點或蓋掉原本的返回位置。
    if (modal.hidden) {
      modal.hidden = false;
      document.getElementById('app').inert = true;
      document.getElementById('btnSchClose').focus();
    }
  };

  sch.toggleMode = function () {
    sch.mode = sch.mode === 'wires' ? 'labels' : 'wires';
    sch.open();
  };

  sch.close = function () {
    if (!sch.isOpen()) return;
    document.getElementById('schModal').hidden = true;
    document.getElementById('app').inert = false;
    document.getElementById('schBody').innerHTML = '';
    lastSvg = null;
    const target = returnFocus?.isConnected && !returnFocus.disabled && returnFocus !== document.body
      ? returnFocus : document.getElementById('btnSchematic');
    returnFocus = null;
    target.focus({ preventScroll: true });
  };

  sch.exportSVG = function () {
    if (!lastSvg) return;
    CS.dl('schematic.svg', new XMLSerializer().serializeToString(lastSvg), 'image/svg+xml');
  };

  sch.exportPNG = function () {
    if (!lastSvg) return;
    const W = +lastSvg.getAttribute('width'), H = +lastSvg.getAttribute('height');
    const src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(lastSvg));
    const img = new Image();
    img.onload = () => {
      const cv = document.createElement('canvas');
      cv.width = W * 2; cv.height = H * 2;
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(img, 0, 0, cv.width, cv.height);
      cv.toBlob(b => CS.dl('schematic.png', b));
    };
    img.src = src;
  };

  sch.exportKicad = function () {
    CS.dl('circuit.net', sch.exportKicadNetlist(), 'text/plain');
  };

})(window.CS);
