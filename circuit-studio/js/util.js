'use strict';
/* ============ Circuit Studio — util.js: SVG 繪圖與通用工具 ============ */
window.CS = window.CS || {};
(function (CS) {

  CS.SVGNS = 'http://www.w3.org/2000/svg';
  CS.PITCH = 10;                       // 10 px = 2.54 mm (0.1 in)
  CS.mm = v => v * (10 / 2.54);

  /* ---- 基本 SVG 元素建立 ---- */
  CS.E = function (parent, tag, attrs) {
    const el = document.createElementNS(CS.SVGNS, tag);
    if (attrs) for (const k in attrs) el.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(el);
    return el;
  };

  CS.G = (parent, attrs) => CS.E(parent, 'g', attrs);

  CS.T = function (parent, x, y, str, o) {
    o = o || {};
    const el = CS.E(parent, 'text', {
      x, y,
      'font-size': o.size || 5,
      fill: o.fill || '#e8edf5',
      'text-anchor': o.anchor || 'middle',
      'font-family': o.mono ? "'SF Mono', Menlo, Consolas, monospace" : "'Helvetica Neue', Arial, sans-serif",
      'font-weight': o.weight || 400,
      'dominant-baseline': o.baseline || 'middle',
      'letter-spacing': o.ls || 0,
      'pointer-events': 'none'
    });
    if (o.rotate) el.setAttribute('transform', `rotate(${o.rotate} ${x} ${y})`);
    if (o.italic) el.setAttribute('font-style', 'italic');
    el.textContent = str;
    return el;
  };

  CS.RR = (parent, x, y, w, h, r, attrs) =>
    CS.E(parent, 'rect', Object.assign({ x, y, width: w, height: h, rx: r, ry: r }, attrs || {}));

  CS.C = (parent, cx, cy, r, attrs) =>
    CS.E(parent, 'circle', Object.assign({ cx, cy, r }, attrs || {}));

  CS.L = (parent, x1, y1, x2, y2, attrs) =>
    CS.E(parent, 'line', Object.assign({ x1, y1, x2, y2 }, attrs || {}));

  CS.P = (parent, d, attrs) =>
    CS.E(parent, 'path', Object.assign({ d }, attrs || {}));

  /* ---- 全域 <defs>：材質漸層與濾鏡（整份文件共用）---- */
  CS.installDefs = function (svgRoot) {
    const defs = CS.E(svgRoot, 'defs');
    const lg = (id, stops, o) => {
      const g = CS.E(defs, 'linearGradient', Object.assign({ id, x1: 0, y1: 0, x2: 0, y2: 1 }, o || {}));
      stops.forEach(([off, col]) => CS.E(g, 'stop', { offset: off, 'stop-color': col }));
      return g;
    };
    const rg = (id, stops, o) => {
      const g = CS.E(defs, 'radialGradient', Object.assign({ id }, o || {}));
      stops.forEach(([off, col]) => CS.E(g, 'stop', { offset: off, 'stop-color': col }));
      return g;
    };

    lg('gMetal',  [[0, '#fdfdfe'], [.35, '#c7cdd6'], [.6, '#9aa3b0'], [1, '#dfe3e9']]);
    lg('gMetalH', [[0, '#f4f6f8'], [.5, '#aab2bd'], [1, '#e6e9ee']], { x2: 1, y2: 0 });
    lg('gGold',   [[0, '#f7dd8d'], [.45, '#d9ab3c'], [1, '#a8791f']]);
    lg('gUSB',    [[0, '#eef1f4'], [.4, '#b9c1cb'], [.7, '#8e97a3'], [1, '#c9cfd7']]);
    lg('gDark',   [[0, '#3a4048'], [.5, '#22262c'], [1, '#101215']]);
    lg('gResBody',[[0, '#f0dcae'], [.5, '#dbb877'], [1, '#b98f4e']]);
    lg('gCapCan', [[0, '#3d67b5'], [.18, '#274b8f'], [.55, '#1a3a78'], [1, '#122f63']]);
    lg('gCer',    [[0, '#f2c968'], [.6, '#dfa63f'], [1, '#c08a2e']]);
    lg('gLCD',    [[0, '#2f74ff'], [.5, '#1c54e0'], [1, '#0d3bb0']]);
    lg('gLCDoff', [[0, '#26304a'], [1, '#1a2237']]);
    lg('gPCBteal',[[0, '#12889b'], [1, '#0a6474']]);
    lg('gPCBred', [[0, '#c04036'], [1, '#8f231d']]);
    lg('gTermBlue',[[0, '#3d74d8'], [.6, '#2c58b0'], [1, '#234a96']]);
    lg('gHeatsink',[[0, '#3a3f46'], [.5, '#22262c'], [1, '#31363d']], { x2: 1, y2: 0 });
    lg('gPCBgrn', [[0, '#1c8a52'], [1, '#116338']]);
    lg('gPCBnavy',[[0, '#1e3f7a'], [1, '#142c58']]);
    lg('gBake',   [[0, '#caa46a'], [1, '#a9814b']]);
    lg('gBakeKT', [[0, '#e0a63c'], [.55, '#d3942e'], [1, '#bd7f22']]);
    lg('gBread',  [[0, '#f4f2ec'], [1, '#e2ded3']]);
    lg('gMotor',  [[0, '#f2f4f6'], [.3, '#c3cad2'], [.65, '#939ca7'], [1, '#c7cdd5']]);
    lg('gPumpHead',[[0, '#454c56'], [.5, '#2b3038'], [1, '#181b20']]);
    lg('gPSU',    [[0, '#262c38'], [1, '#161a23']]);
    lg('gKnob',   [[0, '#e8ebef'], [.55, '#aeb6c0'], [1, '#7b828d']]);
    rg('gLEDdome',[[0, '#ffffff'], [.25, '#ffd2d2'], [.8, '#e33'], [1, '#a11']]);
    rg('gVCMring',[[0, '#e9edf1'], [.55, '#b9c1ca'], [.8, '#8f98a3'], [1, '#6f7883']]);
    rg('gVCMcore',[[0, '#9aa3ae'], [.6, '#59616b'], [1, '#343a42']]);
    rg('gScrew',  [[0, '#f0f2f4'], [.6, '#b0b8c1'], [1, '#7d8590']]);

    const filt = (id, inner) => {
      const f = CS.E(defs, 'filter', { id, x: '-40%', y: '-40%', width: '180%', height: '180%' });
      f.innerHTML = inner;
      return f;
    };
    filt('fShadow',  `<feDropShadow dx="0" dy="1.6" stdDeviation="2.2" flood-color="#000" flood-opacity="0.45"/>`);
    filt('fShadowS', `<feDropShadow dx="0" dy="0.8" stdDeviation="1" flood-color="#000" flood-opacity="0.4"/>`);
    filt('fGlowSel', `<feDropShadow dx="0" dy="0" stdDeviation="2.5" flood-color="#4cc2ff" flood-opacity="0.9"/>`);
    filt('fGlowNet', `<feDropShadow dx="0" dy="0" stdDeviation="2.5" flood-color="#9ee6a8" flood-opacity="0.95"/>`);
    filt('fGlowHot', `<feDropShadow dx="0" dy="0" stdDeviation="2.2" flood-color="#ff5252" flood-opacity="0.9"/>`);
    filt('fGlowLED', `<feDropShadow dx="0" dy="0" stdDeviation="3.5" flood-color="#ffdd55" flood-opacity="0.95"/>`);
    return defs;
  };

  /* ---- 常用零件繪圖單元 ---- */

  // 母排針插孔（如 Arduino 的黑色排母）
  CS.femalePin = function (g, cx, cy) {
    CS.RR(g, cx - 4.2, cy - 4.2, 8.4, 8.4, 1, { fill: '#0c0d0f' });
    CS.RR(g, cx - 2.2, cy - 2.2, 4.4, 4.4, .6, { fill: '#2e3238' });
    CS.RR(g, cx - 1.4, cy - 1.4, 2.8, 2.8, .4, { fill: '#101215' });
  };

  // 公排針（金色方針）
  CS.malePin = function (g, cx, cy) {
    CS.RR(g, cx - 3.6, cy - 3.6, 7.2, 7.2, .8, { fill: '#141518' });
    CS.RR(g, cx - 1.9, cy - 1.9, 3.8, 3.8, .5, { fill: 'url(#gGold)', stroke: '#7a5a16', 'stroke-width': .4 });
  };

  // 麵包板插孔
  CS.bbHole = function (g, cx, cy) {
    CS.RR(g, cx - 3.4, cy - 3.4, 6.8, 6.8, 1.6, { fill: '#c9c4b6' });
    CS.RR(g, cx - 2.4, cy - 2.4, 4.8, 4.8, 1.2, { fill: '#26292f' });
  };

  // 洞洞板銅環焊點
  CS.padRing = function (g, cx, cy) {
    CS.C(g, cx, cy, 3.4, { fill: 'url(#gGold)', stroke: '#8a6420', 'stroke-width': .5 });
    CS.C(g, cx, cy, 1.5, { fill: '#221a0e' });
  };

  // 電路板固定孔
  CS.mountHole = function (g, cx, cy, r) {
    r = r || 5.5;
    CS.C(g, cx, cy, r, { fill: '#d8b44a', stroke: '#8a6d20', 'stroke-width': 1 });
    CS.C(g, cx, cy, r - 2.6, { fill: '#0d1117' });
  };

  // 排母條（含外殼），pins: [{x,y}] 需同列等距
  CS.headerFemale = function (g, x0, y0, n, pitch, vertical) {
    const w = vertical ? 13 : n * pitch + 3, h = vertical ? n * pitch + 3 : 13;
    const x = vertical ? x0 - 6.5 : x0 - pitch / 2 - 1.5, y = vertical ? y0 - pitch / 2 - 1.5 : y0 - 6.5;
    CS.RR(g, x, y, w, h, 1.6, { fill: '#17181c', stroke: '#000', 'stroke-width': .5 });
    for (let i = 0; i < n; i++)
      CS.femalePin(g, vertical ? x0 : x0 + i * pitch, vertical ? y0 + i * pitch : y0);
  };

  // 小晶片（貼片/DIP 裝飾用）
  CS.chip = function (g, x, y, w, h, label, sub) {
    CS.RR(g, x, y, w, h, 2, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .6, filter: 'url(#fShadowS)' });
    CS.C(g, x + 7, y + 7, 2.2, { fill: '#15171a', stroke: '#0a0b0c', 'stroke-width': .5 });
    if (label) CS.T(g, x + w / 2, y + h / 2 - (sub ? 3 : 0), label, { size: Math.min(6.5, h * .28), fill: '#cfd6df', ls: .5 });
    if (sub)   CS.T(g, x + w / 2, y + h / 2 + 5.5, sub, { size: 4.2, fill: '#8b95a3' });
  };

  // DIP 晶片（含兩側接腳裝飾）
  CS.chipDIP = function (g, x, y, w, h, nSide, label, sub) {
    for (let i = 0; i < nSide; i++) {
      const px = x + 6 + i * ((w - 12) / (nSide - 1));
      CS.RR(g, px - 1.7, y - 3.5, 3.4, 4, .5, { fill: 'url(#gMetalH)' });
      CS.RR(g, px - 1.7, y + h - .5, 3.4, 4, .5, { fill: 'url(#gMetalH)' });
    }
    CS.RR(g, x, y, w, h, 1.5, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .6, filter: 'url(#fShadowS)' });
    CS.P(g, `M ${x} ${y + h / 2 - 4} A 4 4 0 0 1 ${x} ${y + h / 2 + 4}`, { fill: '#101215' });
    if (label) CS.T(g, x + w / 2, y + h / 2 - (sub ? 3.5 : 0), label, { size: 6, fill: '#cdd4dd', ls: .8 });
    if (sub)   CS.T(g, x + w / 2, y + h / 2 + 5, sub, { size: 4.5, fill: '#8b95a3' });
  };

  // 小型 LED（板載）
  CS.ledSmall = function (g, x, y, color, cls) {
    CS.RR(g, x - 3, y - 2, 6, 4, .8, { fill: '#caced4' });
    const lit = CS.RR(g, x - 2, y - 1.4, 4, 2.8, .6, { fill: color, class: cls || '' });
    return lit;
  };

  // 石英振盪器
  CS.crystal = function (g, x, y) {
    CS.RR(g, x, y, 22, 9, 4.5, { fill: 'url(#gMetal)', stroke: '#767e88', 'stroke-width': .6, filter: 'url(#fShadowS)' });
    CS.T(g, x + 11, y + 4.7, '16.000', { size: 4, fill: '#5a626c' });
  };

  // 輕觸開關
  CS.tactSwitch = function (g, x, y) {
    CS.RR(g, x, y, 18, 18, 2, { fill: '#b9c1ca', stroke: '#818a94', 'stroke-width': .7 });
    CS.C(g, x + 9, y + 9, 5.2, { fill: '#d33f3f', stroke: '#8f2323', 'stroke-width': 1 });
  };

  /* ---- 數值格式化 ---- */
  CS.engFmt = function (v, unit) {
    if (!isFinite(v)) return '—';
    const abs = Math.abs(v);
    const table = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p']];
    for (const [f, p] of table) {
      if (abs >= f * 0.9995) {
        let n = v / f;
        let s = (Math.abs(n) >= 100 ? n.toFixed(0) : Math.abs(n) >= 10 ? n.toFixed(1) : n.toFixed(2))
          .replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
        return s + ' ' + p + (unit || '');
      }
    }
    return v + ' ' + (unit || '');
  };

  const ENG_POWERS = { p: -12, n: -9, u: -6, 'µ': -6, 'μ': -6, m: -3, r: 0, k: 3, M: 6, g: 9 };
  // 4k7、2M2、R47 的字母兼作小數點。整個輸入及單位都必須吻合。
  CS.parseEng = function (raw, unit) {
    if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : NaN;
    if (typeof raw !== 'string') return NaN;
    let s = raw.trim().replace(',', '.');
    const suffix = s.match(/(Ω|Ω|ohms?|f)$/i);
    if (suffix) {
      const actual = /^f$/i.test(suffix[1]) ? 'F' : 'Ω';
      if (unit && unit !== actual) return NaN;
      unit = actual;
      s = s.slice(0, -suffix[1].length).trimEnd();
    }
    s = s.replace(/^(\d*)([pPnNuUµμmMkKgGrR])(\d+)$/, '$1.$3$2');
    const m = s.match(/^(\d+(?:\.\d*)?|\.\d+)(?:[Ee]([+-]?\d+)|\s*([pPnNuUµμmMkKgGrR]))?$/);
    if (!m) return NaN;
    const prefix = m[3] === 'M' ? 'M' : (m[3] || '').toLowerCase();
    if (unit === 'F' && prefix === 'r') return NaN;
    const power = prefix ? ENG_POWERS[prefix] : (m[2] || 0);
    // 直接以十進位指數解析，讓 100 µF 與 0.0001 相等。非零數值不可下溢為 0。
    const value = Number(m[1] + 'e' + power);
    return Number.isFinite(value) && (value !== 0 || !/[1-9]/.test(m[1])) ? value : NaN;
  };

  /* ---- 電阻色環 ---- */
  const RES_COLORS = ['#141414', '#6b3226', '#c62828', '#ef6c00', '#f4cf1c',
                      '#2e7d32', '#1565c0', '#7b1fa2', '#8f979e', '#f5f5f5'];
  CS.resistorBands = function (ohms) {
    if (!(ohms > 0)) return ['#141414', '#141414', '#141414'];
    let exp = Math.floor(Math.log10(ohms)) - 1;
    let digits = Math.round(ohms / Math.pow(10, exp));
    if (digits >= 100) { digits = Math.round(digits / 10); exp += 1; }
    const d1 = Math.floor(digits / 10), d2 = digits % 10;
    let multColor;
    if (exp === -1) multColor = '#d9ab3c';        // 金 ×0.1
    else if (exp === -2) multColor = '#c0c0c0';   // 銀 ×0.01
    else multColor = RES_COLORS[Math.max(0, Math.min(9, exp))];
    return [RES_COLORS[d1] || '#141414', RES_COLORS[d2] || '#141414', multColor];
  };

  /* ---- 幾何 ---- */
  CS.rotP = function (x, y, rot) {
    switch (((rot % 360) + 360) % 360) {
      case 90:  return [-y, x];
      case 180: return [-x, -y];
      case 270: return [y, -x];
      default:  return [x, y];
    }
  };

  CS.snap = (v, grid) => Math.round(v / (grid || CS.PITCH)) * (grid || CS.PITCH);

  CS.clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  CS.dl = function (filename, text, type) {   // download helper
    const blob = text instanceof Blob ? text : new Blob([text], { type: type || 'application/octet-stream' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

})(window.CS);
