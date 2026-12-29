'use strict';
/* ============ Circuit Studio — modules.js: 麵包板 / 洞洞板 / I2C LCD / 4×4 鍵盤 ============ */
(function (CS) {
  const { G, T, RR, C, L, P } = CS;

  /* ================= 麵包板 830 孔 ================= */
  const BB_ROWS_TOP = ['a', 'b', 'c', 'd', 'e'];
  const BB_ROWS_BOT = ['f', 'g', 'h', 'i', 'j'];
  const bbColX = c => 30 + (c - 1) * 10;                 // c: 1..63
  const bbRailX = i => 50 + Math.floor((i - 1) / 5) * 60 + ((i - 1) % 5) * 10;   // i: 1..50

  CS.defineComponent({
    type: 'breadboard', name: 'Breadboard', sub: '830 holes · Split rails available', category: 'proto',
    w: 680, h: 250, zLayer: 0,
    defaultProps: { railSplit: false },
    propSchema: () => [
      { key: 'railSplit', label: 'Split power rails at the center', type: 'check' },
    ],
    pins(props) {
      const pins = [];
      for (let c = 1; c <= 63; c++) {
        BB_ROWS_TOP.forEach((r, i) => pins.push({ id: r + c, name: `${r}${c} · Rows a–e share this column`, x: bbColX(c), y: 70 + i * 10 }));
        BB_ROWS_BOT.forEach((r, i) => pins.push({ id: r + c, name: `${r}${c} · Rows f–j share this column`, x: bbColX(c), y: 140 + i * 10 }));
      }
      for (let i = 1; i <= 50; i++) {
        pins.push({ id: 'TP' + i, name: '+ Top power rail', x: bbRailX(i), y: 30 });
        pins.push({ id: 'TN' + i, name: '− Top ground rail', x: bbRailX(i), y: 40 });
        pins.push({ id: 'BP' + i, name: '+ Bottom power rail', x: bbRailX(i), y: 210 });
        pins.push({ id: 'BN' + i, name: '− Bottom ground rail', x: bbRailX(i), y: 220 });
      }
      return pins;
    },
    nets(props) {
      const nets = [];
      for (let c = 1; c <= 63; c++) {
        nets.push(BB_ROWS_TOP.map(r => r + c));
        nets.push(BB_ROWS_BOT.map(r => r + c));
      }
      const rail = pre => {
        const ids = []; for (let i = 1; i <= 50; i++) ids.push(pre + i);
        if (props.railSplit) nets.push(ids.slice(0, 25), ids.slice(25));
        else nets.push(ids);
      };
      rail('TP'); rail('TN'); rail('BP'); rail('BN');
      return nets;
    },
    draw(g, props) {
      RR(g, 0, 0, 680, 250, 7, { fill: 'url(#gBread)', stroke: '#c9c4b6', 'stroke-width': 1.4, filter: 'url(#fShadow)' });
      // 中央溝槽
      RR(g, 0, 118, 680, 14, 0, { fill: '#dbd7cb' });
      L(g, 0, 118, 680, 118, { stroke: '#bcb7a8', 'stroke-width': 1 });
      L(g, 0, 132, 680, 132, { stroke: '#ffffff', 'stroke-width': 1, opacity: .8 });
      // 電源軌標線
      const rails = (yR, yB, yHplus, yHminus) => {
        L(g, 40, yR, 640, yR, { stroke: '#d23b3b', 'stroke-width': 2 });
        L(g, 40, yB, 640, yB, { stroke: '#3b62d2', 'stroke-width': 2 });
        [[22, yR, '#d23b3b', '＋'], [658, yR, '#d23b3b', '＋'], [22, yB, '#3b62d2', '−'], [658, yB, '#3b62d2', '−']]
          .forEach(([x, y, colr, s]) => T(g, x, y, s, { size: 8, fill: colr, weight: 700 }));
        if (props.railSplit) {
          RR(g, 335, Math.min(yHplus, yHminus) - 7, 10, 24, 2, { fill: '#dbd7cb', stroke: '#c3beb0', 'stroke-width': .7 });
        }
      };
      rails(18, 52, 30, 40);
      rails(198, 232, 210, 220);
      // 插孔
      for (let i = 1; i <= 50; i++) {
        CS.bbHole(g, bbRailX(i), 30); CS.bbHole(g, bbRailX(i), 40);
        CS.bbHole(g, bbRailX(i), 210); CS.bbHole(g, bbRailX(i), 220);
      }
      for (let c = 1; c <= 63; c++) {
        for (let i = 0; i < 5; i++) { CS.bbHole(g, bbColX(c), 70 + i * 10); CS.bbHole(g, bbColX(c), 140 + i * 10); }
      }
      // 行列標示
      for (let c = 1; c <= 63; c++) {
        if (c === 1 || c % 5 === 0) {
          T(g, bbColX(c), 61, String(c), { size: 4.6, fill: '#8a8f98' });
          T(g, bbColX(c), 189, String(c), { size: 4.6, fill: '#8a8f98' });
        }
      }
      BB_ROWS_TOP.forEach((r, i) => { T(g, 16, 70 + i * 10, r, { size: 4.8, fill: '#8a8f98' }); T(g, 664, 70 + i * 10, r, { size: 4.8, fill: '#8a8f98' }); });
      BB_ROWS_BOT.forEach((r, i) => { T(g, 16, 140 + i * 10, r, { size: 4.8, fill: '#8a8f98' }); T(g, 664, 140 + i * 10, r, { size: 4.8, fill: '#8a8f98' }); });
    }
  });

  /* ================= 洞洞板（電木萬用板）================= */
  // 常用型號預設（孔距皆 2.54mm；選型號後仍可手動微調孔數）
  const PERF_MODELS = {
    'KT-8':     { cols: 15, rows: 25 },   // 47×73mm（CHAMPION，含預接線銅箔）
    'KT-9':     { cols: 15, rows: 25 },   // 47×73mm（含縱向匯流排預接線）
    'KT-10':    { cols: 15, rows: 25 },   // 47×73mm
    'KT-112CS': { cols: 36, rows: 60 },   // 100×160mm（丙級檢定板）
  };

  // CHAMPION KT 系列銅箔預接線 — 皆依使用者實體照片逐區放大判讀。
  const mkGroups = build => {
    const groups = [];
    const H = (r, c0, c1) => { const g = []; for (let c = c0; c <= c1; c++) g.push([c, r]); groups.push(g); };
    const V = (c, r0, r1) => { const g = []; for (let r = r0; r <= r1; r++) g.push([c, r]); groups.push(g); };
    build(H, V);
    return groups;
  };

  // KT-8：10–12、15–17 排每欄直向 3 孔；13、14 排整排匯流排；
  //        其餘排左端 (1,2)、右端 (14,15) 相連，中間獨立。
  const KT8_GROUPS = mkGroups((H, V) => {
    for (const r of [1, 2, 3, 4, 5, 6, 7, 8, 9, 18, 19, 20, 21, 22, 23, 24, 25]) {
      H(r, 1, 2); H(r, 14, 15);
    }
    for (let c = 1; c <= 15; c++) { V(c, 10, 12); V(c, 15, 17); }
    H(13, 1, 15); H(14, 1, 15);
  });

  // KT-9：第 7、8 欄各一條縱向貫穿匯流排（rows 1–25）；
  //        rows 2–25 每排 (1-3)(4-6)(9-11) 三孔組；rows 2–24 右端 (14,15) 兩孔組；
  //        row 1 其餘獨立、row 25 右側 12–15 獨立。
  const KT9_GROUPS = mkGroups((H, V) => {
    V(7, 1, 25); V(8, 1, 25);
    for (let r = 2; r <= 25; r++) { H(r, 1, 3); H(r, 4, 6); H(r, 9, 11); }
    for (let r = 2; r <= 24; r++) H(r, 14, 15);
  });

  const CHAMPION_MODELS = {
    'KT-8': { top: 'CHAMPION', bottom: 'KT-8', groups: KT8_GROUPS, roundRows: [1, 5, 20, 25] },
    'KT-9': { top: 'KT-9', bottom: '', groups: KT9_GROUPS, roundRows: [1, 5, 10, 15, 20, 25] },
  };

  function drawChampion(g, spec) {
    const w = 180, h = 280;
    RR(g, 0, 0, w, h, 6, { fill: 'url(#gBakeKT)', stroke: '#9a6a1c', 'stroke-width': 1.3, filter: 'url(#fShadow)' });
    RR(g, 2, 2, w - 4, h - 4, 5, { fill: 'none', stroke: 'rgba(255,255,255,.18)', 'stroke-width': 1 });
    [[10, 10], [w - 10, 10], [10, h - 10], [w - 10, h - 10]].forEach(([x, y]) => {
      C(g, x, y, 4, { fill: '#f2efe4' });
      C(g, x, y, 2.6, { fill: '#251804' });
    });
    if (spec.top) T(g, w / 2, 11, spec.top, { size: 6.5, fill: '#f7f4ea', weight: 700, ls: 2 });
    if (spec.bottom) T(g, w / 2, h - 9, spec.bottom, { size: 6.5, fill: '#f7f4ea', weight: 700, ls: 1.5 });
    [5, 10, 15, 20, 25].forEach(r => {
      const y = 20 + (r - 1) * 10;
      T(g, 8.5, y, String(r), { size: 4.6, fill: '#f7f4ea' });
      T(g, w - 8.5, y, String(r), { size: 4.6, fill: '#f7f4ea' });
    });
    const X = c => 20 + (c - 1) * 10, Y = r => 20 + (r - 1) * 10;
    const PADSTYLE = { fill: '#efe9d8', stroke: '#c9c0a2', 'stroke-width': .6 };
    const hole = (c, r) => C(g, X(c), Y(r), 2, { fill: '#2a1c0a' });
    const covered = new Set();
    const rounds = new Set(spec.roundRows);
    for (const grp of spec.groups) {
      const cs = grp.map(p => p[0]), rs = grp.map(p => p[1]);
      const c0 = Math.min(...cs), c1 = Math.max(...cs), r0 = Math.min(...rs), r1 = Math.max(...rs);
      RR(g, X(c0) - 4.3, Y(r0) - 4.3, (c1 - c0) * 10 + 8.6, (r1 - r0) * 10 + 8.6, 4.3, PADSTYLE);
      grp.forEach(([c, r]) => { covered.add(c + '_' + r); hole(c, r); });
    }
    for (let r = 1; r <= 25; r++)
      for (let c = 1; c <= 15; c++) {
        if (covered.has(c + '_' + r)) continue;
        if (rounds.has(r)) C(g, X(c), Y(r), 4.2, PADSTYLE);
        else RR(g, X(c) - 4.3, Y(r) - 4.3, 8.6, 8.6, 1.2, PADSTYLE);
        hole(c, r);
      }
  }
  CS.defineComponent({
    type: 'perfboard', name: 'Perfboard', sub: 'KT series', category: 'proto',
    w: 280, h: 220, zLayer: 0,
    defaultProps: { model: 'custom', cols: 24, rows: 18 },
    normalizeProps(p) {
      const m = PERF_MODELS[p.model];
      if (m && p._m !== p.model) { p.cols = m.cols; p.rows = m.rows; }
      p._m = p.model;
    },
    dynSize: p => ({ w: CS.clamp(p.cols | 0, 4, 64) * 10 + 30, h: CS.clamp(p.rows | 0, 4, 64) * 10 + 30 }),
    propSchema: (inst) => {
      const fields = [{
        key: 'model', label: 'Model', type: 'select', options: [
          ['custom', 'Custom size'],
          ['KT-8', 'KT-8 · 47×73 mm · Copper strips'],
          ['KT-9', 'KT-9 · 47×73 mm · Vertical buses'],
          ['KT-10', 'KT-10 · 47×73 mm · 15×25'],
          ['KT-112CS', 'KT-112CS · 100×160 mm · 36×60'],
        ]
      }];
      if (!CHAMPION_MODELS[inst.props.model]) {   // 預接線板佈局固定，不開放改孔數
        fields.push({ key: 'cols', label: 'Columns (4–64)', type: 'int', min: 4, max: 64 });
        fields.push({ key: 'rows', label: 'Rows (4–64)', type: 'int', min: 4, max: 64 });
      }
      return fields;
    },
    nets(props) {
      const spec = CHAMPION_MODELS[props.model];
      if (!spec) return [];
      return spec.groups.map(grp => grp.map(([c, r]) => `h${c}_${r}`));
    },
    pins(props) {
      const cols = CS.clamp(props.cols | 0, 4, 64), rows = CS.clamp(props.rows | 0, 4, 64);
      const note = new Map();
      const spec = CHAMPION_MODELS[props.model];
      if (spec)
        for (const grp of spec.groups) {
          const s = grp.length >= 15 ? ' · Bus' : ` · ${grp.length} connected holes`;
          grp.forEach(([c, r]) => note.set(`h${c}_${r}`, s));
        }
      const pins = [];
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const id = `h${i + 1}_${j + 1}`;
          pins.push({ id, name: `Hole (${i + 1}, ${j + 1})${note.get(id) || ''}`, x: 20 + i * 10, y: 20 + j * 10 });
        }
      return pins;
    },
    draw(g, props) {
      const spec = CHAMPION_MODELS[props.model];
      if (spec) { drawChampion(g, spec); return; }
      const cols = CS.clamp(props.cols | 0, 4, 64), rows = CS.clamp(props.rows | 0, 4, 64);
      const w = cols * 10 + 30, h = rows * 10 + 30;
      RR(g, 0, 0, w, h, 5, { fill: 'url(#gBake)', stroke: '#7d5c30', 'stroke-width': 1.3, filter: 'url(#fShadow)' });
      RR(g, 2, 2, w - 4, h - 4, 4, { fill: 'none', stroke: 'rgba(255,255,255,.14)', 'stroke-width': 1 });
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++)
          CS.padRing(g, 20 + i * 10, 20 + j * 10);
      if (PERF_MODELS[props.model])
        T(g, 14, h - 7, props.model, { size: 4.8, fill: 'rgba(60,38,10,.8)', anchor: 'start', weight: 700 });
      T(g, w - 14, h - 7, `${cols}×${rows}`, { size: 4.6, fill: 'rgba(60,38,10,.7)', anchor: 'end' });
    }
  });

  /* ================= I2C 字元 LCD（共用繪製）================= */
  function drawI2cLcd(g, props, cfg) {
    const { W, H, cells, rows, bezel, pinsY } = cfg;
    // I2C 背板（露出左側，先畫在 PCB 底下的針腳）
    RR(g, 2, pinsY[0] - 14, 24, (pinsY.length - 1) * 10 + 28, 3, { fill: '#15181d', stroke: '#000', 'stroke-width': .8 });
    ['GND', 'VCC', 'SDA', 'SCL'].forEach((lb, i) => {
      L(g, 2, pinsY[i], 14, pinsY[i], { stroke: 'url(#gMetalH)', 'stroke-width': 3 });
      C(g, 2, pinsY[i], 2.6, { fill: 'url(#gGold)', stroke: '#7a5a16', 'stroke-width': .5 });
    });
    // PCB
    RR(g, 12, 0, W - 12, H, 5, { fill: 'url(#gPCBgrn)', stroke: 'rgba(0,0,0,.5)', 'stroke-width': 1.1, filter: 'url(#fShadow)' });
    [[22, 10], [W - 10, 10], [22, H - 10], [W - 10, H - 10]].forEach(([x, y]) => CS.mountHole(g, x, y, 4.5));
    ['GND', 'VCC', 'SDA', 'SCL'].forEach((lb, i) =>
      T(g, 18, pinsY[i], lb, { size: 4.4, fill: '#dfe7ee', anchor: 'start' }));
    // 螢幕邊框與玻璃
    RR(g, bezel.x, bezel.y, bezel.w, bezel.h, 3, { fill: '#101215', stroke: '#000', 'stroke-width': 1, filter: 'url(#fShadowS)' });
    const scr = RR(g, bezel.x + 8, bezel.y + 7, bezel.w - 16, bezel.h - 14, 1.5,
      { fill: 'url(#gLCD)', 'data-role': 'lcd-screen' });
    // 字元格
    const cw = 14, chH = 26;
    const sx = (bezel.x + bezel.w / 2) - cells * cw / 2;
    const rowY = r => bezel.y + bezel.h / 2 - rows * (chH + 6) / 2 + 3 + r * (chH + 6);
    const textG = G(g, { 'data-role': 'lcd-text', 'data-cells': cells, 'data-rows': rows });
    for (let r = 0; r < rows; r++)
      for (let i = 0; i < cells; i++) {
        RR(g, sx + i * cw + .8, rowY(r), cw - 1.6, chH, 1, { fill: 'rgba(255,255,255,.07)' });
        T(textG, sx + i * cw + cw / 2, rowY(r) + chH / 2 + .5, '', { size: 15, fill: '#f2f8ff', mono: true, weight: 600 })
          .setAttribute('data-cell', r + '_' + i);
      }
    // 絲印
    T(g, W - 16, H - 16, cfg.silk, { size: 5, fill: '#bfe3cf', anchor: 'end', ls: 1 });
    T(g, W - 16, H - 8.5, 'I²C ' + props.addr, { size: 4.4, fill: '#9fcdb4', anchor: 'end' });
  }

  const LCD_ADDR_OPTS = [['0x27', '0x27 (PCF8574, default)'], ['0x3F', '0x3F (PCF8574A)']];

  CS.defineComponent({
    type: 'lcd1602', name: 'LCD 1602', sub: 'I²C · 16 × 2', category: 'display',
    w: 330, h: 140,
    defaultProps: { addr: '0x27' },
    propSchema: () => [{ key: 'addr', label: 'I²C address', type: 'select', options: LCD_ADDR_OPTS }],
    pins() {
      return ['GND', 'VCC', 'SDA', 'SCL'].map((id, i) => ({ id, name: id + ' (I²C)', x: 0, y: 50 + i * 10 }));
    },
    draw(g, props) {
      drawI2cLcd(g, props, {
        W: 330, H: 140, cells: 16, rows: 2,
        bezel: { x: 46, y: 28, w: 250, h: 86 },
        pinsY: [50, 60, 70, 80], silk: 'LCD 1602A'
      });
    }
  });

  CS.defineComponent({
    type: 'lcd2004', name: 'LCD 2004', sub: 'I²C · 20 × 4', category: 'display',
    w: 390, h: 230,
    defaultProps: { addr: '0x27' },
    propSchema: () => [{ key: 'addr', label: 'I²C address', type: 'select', options: LCD_ADDR_OPTS }],
    pins() {
      return ['GND', 'VCC', 'SDA', 'SCL'].map((id, i) => ({ id, name: id + ' (I²C)', x: 0, y: 100 + i * 10 }));
    },
    draw(g, props) {
      drawI2cLcd(g, props, {
        W: 390, H: 230, cells: 20, rows: 4,
        bezel: { x: 50, y: 32, w: 300, h: 166 },
        pinsY: [100, 110, 120, 130], silk: 'LCD 2004A'
      });
    }
  });

  /* ================= 4×4 薄膜數字鍵盤 ================= */
  const KEYS = [['1', '2', '3', 'A'], ['4', '5', '6', 'B'], ['7', '8', '9', 'C'], ['*', '0', '#', 'D']];
  CS.defineComponent({
    type: 'keypad', name: '4×4 Keypad', sub: '8-pin membrane', category: 'display',
    w: 270, h: 350,
    defaultProps: {},
    propSchema: () => [],
    pins() {
      return ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4']
        .map((id, i) => ({ id, name: id.startsWith('R') ? `Row ${id}` : `Column ${id}`, x: 100 + i * 10, y: 340 }));
    },
    draw(g) {
      // 面板
      RR(g, 0, 0, 270, 300, 13, { fill: '#22252b', stroke: '#000', 'stroke-width': 1.2, filter: 'url(#fShadow)' });
      RR(g, 5, 5, 260, 290, 9, { fill: 'none', stroke: 'rgba(255,255,255,.09)', 'stroke-width': 1.4 });
      // 按鍵
      for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
        const x = 21 + c * 60, y = 22 + r * 68;
        const cap = G(g, { class: 'key-cap', 'data-key': KEYS[r][c] });
        RR(cap, x, y, 48, 52, 9, { fill: '#31353d', stroke: '#14161a', 'stroke-width': 1.2, filter: 'url(#fShadowS)' });
        RR(cap, x + 3, y + 3, 42, 20, 6, { fill: 'rgba(255,255,255,.07)' });
        const isFn = 'ABCD'.includes(KEYS[r][c]);
        T(cap, x + 24, y + 28, KEYS[r][c], { size: 19, fill: isFn ? '#7fc4ff' : '#eef2f8', weight: 700 });
      }
      // 排線
      P(g, 'M 105 300 L 165 300 L 160 326 L 110 326 Z', { fill: '#2c3038', stroke: '#101215', 'stroke-width': 1 });
      for (let i = 0; i < 8; i++) L(g, 112 + i * 6.6, 302, 111 + i * 6.8, 324, { stroke: 'rgba(255,255,255,.14)', 'stroke-width': 1.6 });
      RR(g, 93, 326, 84, 12, 2.5, { fill: '#17181c', stroke: '#000', 'stroke-width': .7 });
      ['R1', 'R2', 'R3', 'R4', 'C1', 'C2', 'C3', 'C4'].forEach((lb, i) => {
        CS.malePin(g, 100 + i * 10, 340);
        T(g, 100 + i * 10, 331.5, lb, { size: 3.6, fill: '#cfd6e0' });
      });
    }
  });

})(window.CS);
