'use strict';
/* ============ Circuit Studio — basic.js: 電阻 / 電容 / 電晶體 / LED / 排針 / 電源供應器 ============ */
(function (CS) {
  const { G, T, RR, C, L, P } = CS;

  // 元件外的標示也會疊在其他底板上。把描邊寫進 SVG，匯出時保留對比。
  CS.componentLabel = function (g, x, y, text, size, weight = 600, anchor = 'middle') {
    const label = T(g, x, y, text, { size, weight, anchor, fill: '#354e46' });
    label.setAttribute('paint-order', 'stroke fill');
    label.setAttribute('stroke', '#fffefa');
    label.setAttribute('stroke-width', '0.28em');
    label.setAttribute('stroke-linejoin', 'round');
    return label;
  };

  /* ================= 電阻 ================= */
  CS.defineComponent({
    type: 'resistor', name: 'Resistor', sub: 'Color bands', category: 'basic',
    w: 80, h: 32,
    dynSize: p => ({ w: (p.span || 6) * 10 + 20, h: 32 }),
    defaultProps: { value: 220, span: 6, showLabel: true },
    propSchema: () => [
      { key: 'value', label: 'Resistance (220, 4.7k, 1M)', type: 'eng', unit: 'Ω' },
      { key: 'span', label: 'Lead spacing', type: 'select', options: [[4, '10.16 mm (4 pitches)'], [6, '15.24 mm (6 pitches)'], [8, '20.32 mm (8 pitches)'], [10, '25.4 mm (10 pitches)']] },
      { key: 'showLabel', label: 'Show value', type: 'check' },
    ],
    pins(props) {
      const spanPx = (props.span || 6) * 10;
      return [
        { id: '1', name: 'Pin 1', x: 10, y: 10 },
        { id: '2', name: 'Pin 2', x: 10 + spanPx, y: 10 }
      ];
    },
    nets: () => [['1', '2']],   // 電阻視為導通（供網路追蹤與模擬）
    conductive: true,           // 電路圖／網表模式（noConduct）時兩端保持獨立網路
    draw(g, props) {
      const spanPx = (props.span || 6) * 10, x2 = 10 + spanPx, cx = 10 + spanPx / 2;
      const bw = Math.min(46, spanPx - 16), bx = cx - bw / 2;
      L(g, 10, 10, bx + 2, 10, { stroke: '#aeb6c0', 'stroke-width': 2.2, 'stroke-linecap': 'round' });
      L(g, bx + bw - 2, 10, x2, 10, { stroke: '#aeb6c0', 'stroke-width': 2.2, 'stroke-linecap': 'round' });
      C(g, 10, 10, 2.6, { fill: 'url(#gMetal)', stroke: '#7d858f', 'stroke-width': .5 });
      C(g, x2, 10, 2.6, { fill: 'url(#gMetal)', stroke: '#7d858f', 'stroke-width': .5 });
      // 本體（兩端微鼓）
      RR(g, bx, 2, bw, 16, 7.5, { fill: 'url(#gResBody)', stroke: '#8a6b3a', 'stroke-width': .8, filter: 'url(#fShadowS)' });
      RR(g, bx + 1.5, 3.6, bw - 3, 3.5, 2, { fill: 'rgba(255,255,255,.35)' });
      const bands = CS.resistorBands(props.value);
      const bandX = [bx + bw * .18, bx + bw * .34, bx + bw * .50];
      bands.forEach((col, i) => RR(g, bandX[i] - 2.1, 2.4, 4.2, 15.2, 1, { fill: col, stroke: 'rgba(0,0,0,.35)', 'stroke-width': .4 }));
      RR(g, bx + bw * .78 - 2.1, 2.4, 4.2, 15.2, 1, { fill: '#d9ab3c', stroke: 'rgba(0,0,0,.35)', 'stroke-width': .4 });
      if (props.showLabel)
        CS.componentLabel(g, cx, 27, CS.engFmt(props.value, 'Ω'), 7);
    }
  });

  /* ================= 電容 ================= */
  function capCode(farads) {   // 陶瓷電容三碼
    const pF = farads * 1e12;
    if (!(pF > 0)) return '—';
    const e = Math.floor(Math.log10(pF)) - 1;
    const d = Math.round(pF / Math.pow(10, e));
    return `${d}${e}`;
  }

  CS.defineComponent({
    type: 'capacitor', name: 'Capacitor', sub: 'Electrolytic / Ceramic', category: 'basic',
    w: 34, h: 58,
    defaultProps: { kind: 'elec', value: 100e-6, volt: 25, showLabel: true },
    propSchema: () => [
      { key: 'kind', label: 'Type', type: 'select', options: [['elec', 'Electrolytic (polarized)'], ['cer', 'Ceramic (nonpolar)']] },
      { key: 'value', label: 'Capacitance (100u, 10n, 220p)', type: 'eng', unit: 'F' },
      { key: 'volt', label: 'Voltage rating', type: 'select', options: [[10, '10 V'], [16, '16 V'], [25, '25 V'], [50, '50 V'], [100, '100 V']] },
      { key: 'showLabel', label: 'Show value', type: 'check' },
    ],
    pins() {
      return [
        { id: 'P', name: '+ Positive', x: 10, y: 50 },
        { id: 'N', name: '− Negative', x: 20, y: 50 }
      ];
    },
    draw(g, props) {
      if (props.kind === 'cer') {
        P(g, 'M 10 50 L 10 36 Q 10 30 12 28', { fill: 'none', stroke: '#aeb6c0', 'stroke-width': 2, 'stroke-linecap': 'round' });
        P(g, 'M 20 50 L 20 36 Q 20 30 18 28', { fill: 'none', stroke: '#aeb6c0', 'stroke-width': 2, 'stroke-linecap': 'round' });
        C(g, 15, 18, 11.5, { fill: 'url(#gCer)', stroke: '#8f6a1e', 'stroke-width': .9, filter: 'url(#fShadowS)' });
        C(g, 12, 14, 4, { fill: 'rgba(255,255,255,.3)' });
        T(g, 15, 18.5, capCode(props.value), { size: 5.5, fill: '#5d4713', weight: 700 });
        if (props.showLabel) CS.componentLabel(g, 15, 56, CS.engFmt(props.value, 'F'), 5.6);
      } else {
        L(g, 10, 40, 10, 50, { stroke: '#aeb6c0', 'stroke-width': 2, 'stroke-linecap': 'round' });
        L(g, 20, 40, 20, 50, { stroke: '#aeb6c0', 'stroke-width': 2, 'stroke-linecap': 'round' });
        RR(g, 2, 6, 26, 35, 3.5, { fill: 'url(#gCapCan)', stroke: '#0d2247', 'stroke-width': .9, filter: 'url(#fShadowS)' });
        // 負極色帶
        RR(g, 4.2, 7.5, 6, 32, 2, { fill: '#d7dde6', opacity: .85 });
        T(g, 7.2, 15, '−', { size: 7, fill: '#26314a', weight: 700 });
        T(g, 7.2, 33, '−', { size: 7, fill: '#26314a', weight: 700 });
        // 頂端鋁蓋與 K 型刻痕
        CS.E(g, 'ellipse', { cx: 15, cy: 6.5, rx: 12.6, ry: 3.4, fill: 'url(#gMetal)', stroke: '#79828c', 'stroke-width': .6 });
        L(g, 8, 6.5, 22, 6.5, { stroke: '#8b939d', 'stroke-width': .8 });
        L(g, 15, 4.2, 15, 8.8, { stroke: '#8b939d', 'stroke-width': .8 });
        if (props.showLabel) {
          T(g, 17.5, 20, CS.engFmt(props.value, 'F'), { size: 5.2, fill: '#e8edf5', weight: 600 });
          T(g, 17.5, 27, props.volt + 'V', { size: 4.6, fill: '#b9c4d6' });
        }
        CS.componentLabel(g, 10, 55.5, '+', 6, 700);
      }
    }
  });

  /* ================= 電晶體 TO-92 / TO-126 ================= */
  const PIN_FULL = { E: 'E · Emitter', B: 'B · Base', C: 'C · Collector' };
  // 常用型號預設（腳位皆為「面向正面、左→右」，依各原廠 datasheet）
  const TRANS_PRESETS = {
    '2N2222':  { kind: 'NPN', pinout: 'EBC', pkg: 'TO-92' },
    '2N3904':  { kind: 'NPN', pinout: 'EBC', pkg: 'TO-92' },
    '2N3906':  { kind: 'PNP', pinout: 'EBC', pkg: 'TO-92' },
    'BC547':   { kind: 'NPN', pinout: 'CBE', pkg: 'TO-92' },
    '2SC1815': { kind: 'NPN', pinout: 'ECB', pkg: 'TO-92' },
    '2SC1846': { kind: 'NPN', pinout: 'ECB', pkg: 'TO-126' },   // Panasonic 中功率，1E 2C(散熱面) 3B
  };
  CS.defineComponent({
    type: 'transistor', name: 'Transistor', sub: 'TO-92 / TO-126 · Configurable pinout', category: 'basic',
    w: 40, h: 46,
    dynSize: p => p.pkg === 'TO-126' ? { w: 40, h: 56 } : { w: 40, h: 46 },
    defaultProps: { preset: '2N2222', model: '2N2222', kind: 'NPN', pinout: 'EBC', pkg: 'TO-92' },
    normalizeProps(p) {
      const t = TRANS_PRESETS[p.preset];
      if (t && p._t !== p.preset) {
        p.model = p.preset; p.kind = t.kind; p.pinout = t.pinout; p.pkg = t.pkg;
      }
      p._t = p.preset;
    },
    propSchema: () => [
      {
        key: 'preset', label: 'Model preset', type: 'select',
        options: [['custom', 'Custom'], ...Object.keys(TRANS_PRESETS).map(k =>
          [k, `${k} (${TRANS_PRESETS[k].kind} · ${TRANS_PRESETS[k].pinout} · ${TRANS_PRESETS[k].pkg})`])]
      },
      { key: 'model', label: 'Part marking', type: 'text' },
      { key: 'kind', label: 'Polarity', type: 'select', options: [['NPN', 'NPN'], ['PNP', 'PNP']] },
      {
        key: 'pinout', label: 'Pinout (front view, left to right)', type: 'select',
        options: ['EBC', 'ECB', 'BCE', 'BEC', 'CBE', 'CEB'].map(o => [o, o.split('').join(' – ')])
      },
      { key: 'pkg', label: 'Package', type: 'select', options: [['TO-92', 'TO-92'], ['TO-126', 'TO-126 (mounting hole)']] },
    ],
    pins(props) {
      const order = (props.pinout || 'EBC').split('');
      const y = props.pkg === 'TO-126' ? 50 : 40;
      return order.map((ch, i) => ({ id: 'p' + (i + 1), name: PIN_FULL[ch] || ch, x: 10 + i * 10, y }));
    },
    draw(g, props) {
      if (props.pkg === 'TO-126') {
        // TO-126 正面視圖：矩形塑膠體 + 頂部金屬散熱安裝孔
        [10, 20, 30].forEach(x =>
          L(g, x, 30, x, 50, { stroke: '#b9c1ca', 'stroke-width': 2.6, 'stroke-linecap': 'round' }));
        RR(g, 3, 2, 34, 30, 2, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .8, filter: 'url(#fShadowS)' });
        RR(g, 4.5, 3.5, 31, 6, 1.5, { fill: 'rgba(255,255,255,.10)' });
        C(g, 20, 10, 4, { fill: 'url(#gMetal)', stroke: '#5d656f', 'stroke-width': .8 });
        C(g, 20, 10, 2.2, { fill: '#0d1117' });
        T(g, 20, 21, props.model || '', { size: 4.6, fill: '#d5dbe4', ls: .3 });
        T(g, 20, 27.5, props.kind, { size: 3.8, fill: '#98a2ae' });
        (props.pinout || 'ECB').split('').forEach((ch, i) =>
          CS.componentLabel(g, 10 + i * 10 + 3.6, 42, ch, 5.4, 700, 'start'));
        return;
      }
      // TO-92 上視圖（弓形，平面朝下）
      [10, 20, 30].forEach(x => {
        L(g, x, 22, x, 40, { stroke: '#b9c1ca', 'stroke-width': 2.4, 'stroke-linecap': 'round' });
      });
      P(g, 'M 3.5 22 A 16.5 16.5 0 1 1 36.5 22 Z', {
        fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .8, filter: 'url(#fShadowS)'
      });
      P(g, 'M 6.5 20 A 13.5 13.5 0 0 1 15 7.6', { fill: 'none', stroke: 'rgba(255,255,255,.22)', 'stroke-width': 1.6, 'stroke-linecap': 'round' });
      T(g, 20, 12.5, props.model || '', { size: 4.6, fill: '#d5dbe4', ls: .3 });
      T(g, 20, 18.5, props.kind, { size: 4, fill: '#98a2ae' });
      (props.pinout || 'EBC').split('').forEach((ch, i) =>
        CS.componentLabel(g, 10 + i * 10 + 3.6, 33, ch, 5.4, 700, 'start'));
    }
  });

  /* ================= LED ================= */
  const LED_COLORS = { red: ['#ff5252', '#a11'], green: ['#5aff7a', '#1a7'], blue: ['#5ab4ff', '#15a'], yellow: ['#ffe45a', '#a81'], white: ['#f5f8ff', '#99a'] };
  CS.defineComponent({
    type: 'led', name: 'LED', sub: '5 mm · Lights up in simulation', category: 'basic',
    w: 30, h: 46,
    defaultProps: { color: 'red' },
    propSchema: () => [
      { key: 'color', label: 'Color', type: 'select', options: [['red', 'Red'], ['green', 'Green'], ['blue', 'Blue'], ['yellow', 'Yellow'], ['white', 'White']] },
    ],
    pins() {
      return [
        { id: 'A', name: 'A · Anode (+)', x: 10, y: 40 },
        { id: 'K', name: 'K · Cathode (−)', x: 20, y: 40 }
      ];
    },
    draw(g, props) {
      const [lit, dark] = LED_COLORS[props.color] || LED_COLORS.red;
      L(g, 10, 26, 10, 40, { stroke: '#b9c1ca', 'stroke-width': 2.2, 'stroke-linecap': 'round' });
      L(g, 20, 28, 20, 40, { stroke: '#b9c1ca', 'stroke-width': 2.2, 'stroke-linecap': 'round' });
      // 底緣（陰極側切平）
      P(g, 'M 4 24 L 26 24 L 26 27.5 L 21.5 27.5 L 4 27.5 Z', { fill: dark, opacity: .8 });
      // 燈體
      const dome = P(g, 'M 5 24 L 5 14 A 10 10 0 0 1 25 14 L 25 24 Z', {
        fill: lit, opacity: .82, stroke: dark, 'stroke-width': .8, filter: 'url(#fShadowS)', 'data-role': 'led-dome'
      });
      dome.dataset && (dome.dataset.lit = lit);
      P(g, 'M 8.5 20 L 8.5 14 A 6.5 6.5 0 0 1 14 8', { fill: 'none', stroke: 'rgba(255,255,255,.55)', 'stroke-width': 1.8, 'stroke-linecap': 'round' });
      CS.componentLabel(g, 10, 45.5, '+', 5.5, 700);
      CS.componentLabel(g, 20, 45.5, '−', 5.5, 700);
    }
  });

  /* ================= 排針（長度、排數可自訂）================= */
  CS.defineComponent({
    type: 'header', name: 'Pin Header', sub: '1 or 2 rows', category: 'basic',
    w: 90, h: 20,   // 依 props 動態（見 dynSize）
    defaultProps: { n: 8, rows: 1, gender: 'male' },
    dynSize: props => ({ w: (Math.max(1, props.n) + 1) * 10, h: (props.rows > 1 ? 3 : 2) * 10 }),
    propSchema: () => [
      { key: 'n', label: 'Pins per row (1–40)', type: 'int', min: 1, max: 40 },
      { key: 'rows', label: 'Rows', type: 'select', options: [[1, 'Single'], [2, 'Double']] },
      { key: 'gender', label: 'Connector', type: 'select', options: [['male', 'Male header'], ['female', 'Female socket']] },
    ],
    pins(props) {
      const pins = [];
      const rows = props.rows > 1 ? 2 : 1, n = CS.clamp(props.n | 0 || 1, 1, 40);
      for (let r = 0; r < rows; r++)
        for (let i = 0; i < n; i++)
          pins.push({ id: `r${r + 1}p${i + 1}`, name: rows > 1 ? `Row ${r + 1} · Pin ${i + 1}` : `Pin ${i + 1}`, x: 10 + i * 10, y: 10 + r * 10 });
      return pins;
    },
    draw(g, props) {
      const rows = props.rows > 1 ? 2 : 1, n = CS.clamp(props.n | 0 || 1, 1, 40);
      if (props.gender === 'female') {
        RR(g, 4.5, 4.5, n * 10 + 1, rows * 10 + 1, 1.5, { fill: '#17181c', stroke: '#000', 'stroke-width': .6, filter: 'url(#fShadowS)' });
        for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) CS.femalePin(g, 10 + i * 10, 10 + r * 10);
      } else {
        for (let r = 0; r < rows; r++) for (let i = 0; i < n; i++) {
          RR(g, 5 + i * 10, 5 + r * 10, 10, 10, .8, { fill: '#141518', stroke: '#26282c', 'stroke-width': .6 });
          RR(g, 10 + i * 10 - 1.9, 10 + r * 10 - 1.9, 3.8, 3.8, .5, { fill: 'url(#gGold)', stroke: '#7a5a16', 'stroke-width': .4 });
        }
      }
    }
  });

  /* ================= 直流電源供應器 ================= */
  CS.defineComponent({
    type: 'psu', name: 'Power Supply', sub: 'DC · 0–24 V', category: 'power',
    w: 180, h: 120,
    defaultProps: { voltage: 5.0, ilim: 1.0 },
    propSchema: () => [
      { key: 'voltage', label: 'Voltage (V)', type: 'range', min: 0, max: 24, step: 0.1 },
      { key: 'ilim', label: 'Current limit (A)', type: 'range', min: 0.1, max: 5, step: 0.1 },
    ],
    pins() {
      return [
        { id: 'VP', name: '+ Positive output', x: 130, y: 120 },
        { id: 'VN', name: '− Negative output', x: 160, y: 120 }
      ];
    },
    draw(g, props) {
      RR(g, 0, 0, 180, 108, 9, { fill: 'url(#gPSU)', stroke: '#000', 'stroke-width': 1, filter: 'url(#fShadow)' });
      RR(g, 2, 2, 176, 104, 7.5, { fill: 'none', stroke: 'rgba(255,255,255,.07)', 'stroke-width': 1.2 });
      // 散熱孔
      for (let i = 0; i < 7; i++) L(g, 12 + i * 8, 6, 12 + i * 8 + 4, 6, { stroke: '#3a4150', 'stroke-width': 2, 'stroke-linecap': 'round' });
      // 顯示面板
      RR(g, 12, 14, 96, 52, 4, { fill: '#05070a', stroke: '#2b3345', 'stroke-width': 1 });
      T(g, 60, 34, Number(props.voltage).toFixed(1) + ' V', { size: 15, fill: '#5df08a', mono: true, weight: 700 });
      T(g, 60, 54, Number(props.ilim).toFixed(2) + ' A', { size: 9, fill: '#f0b95d', mono: true });
      T(g, 60, 72, 'DC  POWER  SUPPLY', { size: 4.6, fill: '#7c8698', ls: 1.5 });
      // 旋鈕
      C(g, 141, 34, 16, { fill: 'url(#gKnob)', stroke: '#565e69', 'stroke-width': 1.2, filter: 'url(#fShadowS)' });
      C(g, 141, 34, 11.5, { fill: 'none', stroke: 'rgba(0,0,0,.25)', 'stroke-width': 1 });
      const ang = (CS.clamp(props.voltage, 0, 24) / 24) * 270 - 225;
      L(g, 141, 34,
        141 + 12 * Math.cos(ang * Math.PI / 180), 34 + 12 * Math.sin(ang * Math.PI / 180),
        { stroke: '#20242a', 'stroke-width': 2.6, 'stroke-linecap': 'round' });
      T(g, 141, 58, 'VOLTAGE', { size: 4, fill: '#7c8698', ls: 1 });
      // 輸出端子（香蕉座）
      const post = (x, col, edge) => {
        L(g, x, 100, x, 120, { stroke: '#8f98a3', 'stroke-width': 3 });
        C(g, x, 90, 9.5, { fill: col, stroke: edge, 'stroke-width': 1.4, filter: 'url(#fShadowS)' });
        C(g, x, 90, 4.4, { fill: 'url(#gMetal)', stroke: '#666', 'stroke-width': .7 });
      };
      post(130, '#c8352f', '#7c1a16'); post(160, '#1e2126', '#000');
      T(g, 130, 76, '＋', { size: 7, fill: '#ff8f8f', weight: 700 });
      T(g, 160, 76, '−', { size: 8, fill: '#cfd6e0', weight: 700 });
    }
  });

})(window.CS);
