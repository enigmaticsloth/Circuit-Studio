'use strict';
/* ============ Circuit Studio — actuators.js: 音圈馬達 / 氣體幫浦 / Honeywell ABP 氣壓感測器 ============ */
(function (CS) {
  const { G, T, RR, C, L, P } = CS;

  // 倒鉤軟管接頭（barbed port），水平朝左
  function barbPortH(g, xTip, cy, len) {
    RR(g, xTip, cy - 4, len, 8, 2, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .6 });
    for (let i = 0; i < 3; i++) {
      const x = xTip + 2 + i * 6;
      P(g, `M ${x} ${cy - 5.2} L ${x + 4} ${cy - 4} L ${x + 4} ${cy + 4} L ${x} ${cy + 5.2} Z`,
        { fill: '#2e343c', stroke: '#000', 'stroke-width': .5 });
    }
    C(g, xTip + 1.2, cy, 2.2, { fill: '#0a0b0d' });
  }

  // 倒鉤接頭，垂直朝上
  function barbPortV(g, cx, yTip, len) {
    RR(g, cx - 4, yTip, 8, len, 2, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .6 });
    for (let i = 0; i < 3; i++) {
      const y = yTip + 2 + i * 6;
      P(g, `M ${cx - 5.2} ${y} L ${cx - 4} ${y + 4} L ${cx + 4} ${y + 4} L ${cx + 5.2} ${y} Z`,
        { fill: '#2e343c', stroke: '#000', 'stroke-width': .5 });
    }
    CS.E(g, 'ellipse', { cx, cy: yTip + 1.4, rx: 3.4, ry: 1.6, fill: '#0a0b0d' });
  }

  /* ================= 音圈馬達 VCM ================= */
  CS.defineComponent({
    type: 'vcm', name: 'Voice Coil Motor', sub: 'VCM', category: 'sensact',
    w: 100, h: 110,
    defaultProps: { note: '' },
    propSchema: () => [
      { key: 'note', label: 'Note (e.g. 5 mm stroke, 8 Ω)', type: 'text' },
    ],
    pins() {
      return [
        { id: 'P', name: '+ Coil', x: 30, y: 100 },
        { id: 'N', name: '− Coil', x: 70, y: 100 }
      ];
    },
    draw(g, props) {
      // 焊接端子
      [[30, '#c8352f'], [70, '#22262c']].forEach(([x, col]) => {
        P(g, `M ${x - 6} 84 L ${x + 6} 84 L ${x + 4} 97 L ${x - 4} 97 Z`, { fill: '#b9c1ca', stroke: '#7d858f', 'stroke-width': .7 });
        C(g, x, 91, 2.2, { fill: '#484f58' });
        L(g, x, 97, x, 100, { stroke: col, 'stroke-width': 3, 'stroke-linecap': 'round' });
      });
      // 外殼（鋼杯）
      C(g, 50, 46, 44, { fill: 'url(#gVCMring)', stroke: '#59616b', 'stroke-width': 1.4, filter: 'url(#fShadow)' });
      C(g, 50, 46, 36.5, { fill: 'none', stroke: 'rgba(0,0,0,.28)', 'stroke-width': 2 });
      // 固定螺絲
      [45, 135, 225, 315].forEach(a => {
        const r = 40, x = 50 + r * Math.cos(a * Math.PI / 180), y = 46 + r * Math.sin(a * Math.PI / 180);
        C(g, x, y, 3.2, { fill: 'url(#gScrew)', stroke: '#5d656f', 'stroke-width': .7 });
        L(g, x - 2, y, x + 2, y, { stroke: '#565e68', 'stroke-width': .9 });
      });
      // 磁鐵環
      C(g, 50, 46, 33, { fill: '#454c55', stroke: '#30353c', 'stroke-width': 1 });
      // 音圈（銅線圈）— 動子，模擬時振動
      const rotor = G(g, { 'data-role': 'vcm-rotor', style: 'transform-origin:50px 46px' });
      C(rotor, 50, 46, 27, { fill: 'none', stroke: '#b87333', 'stroke-width': 9 });
      C(rotor, 50, 46, 30.5, { fill: 'none', stroke: '#8a5626', 'stroke-width': 1 });
      C(rotor, 50, 46, 23.5, { fill: 'none', stroke: '#8a5626', 'stroke-width': 1 });
      for (let i = 0; i < 24; i++) {
        const a = i * 15 * Math.PI / 180;
        L(rotor, 50 + 23.8 * Math.cos(a), 46 + 23.8 * Math.sin(a), 50 + 30.2 * Math.cos(a), 46 + 30.2 * Math.sin(a),
          { stroke: 'rgba(60,32,10,.35)', 'stroke-width': .8 });
      }
      // 中心極芯
      C(rotor, 50, 46, 17, { fill: 'url(#gVCMcore)', stroke: '#2b3036', 'stroke-width': 1 });
      C(rotor, 50, 46, 6.5, { fill: '#22262c', stroke: '#0f1114', 'stroke-width': 1 });
      C(rotor, 44, 40, 3.5, { fill: 'rgba(255,255,255,.18)' });
      CS.componentLabel(g, 50, 108, 'VCM' + (props.note ? ' · ' + props.note : ''), 5.4);
      T(g, 30, 81, '＋', { size: 5.5, fill: '#ff8f8f', weight: 700 });
      T(g, 70, 81, '−', { size: 6, fill: '#cfd6e0', weight: 700 });
    }
  });

  /* ================= 氣體幫浦（隔膜泵）================= */
  CS.defineComponent({
    type: 'airpump', name: 'Air Pump', sub: '370 diaphragm', category: 'sensact',
    w: 190, h: 110,
    defaultProps: { rated: 6 },
    propSchema: () => [
      { key: 'rated', label: 'Rated voltage (V)', type: 'select', options: [[3, '3 V'], [5, '5 V'], [6, '6 V'], [12, '12 V']] },
    ],
    pins() {
      return [
        { id: 'P', name: '+ Supply (red)', x: 170, y: 100 },
        { id: 'N', name: '− Supply (black)', x: 150, y: 100 }
      ];
    },
    draw(g, props) {
      const body = G(g, { 'data-role': 'pump-body' });
      // 底座
      RR(body, 6, 86, 168, 10, 3, { fill: '#1c2027', stroke: '#000', 'stroke-width': .7 });
      RR(body, 14, 94, 20, 6, 2, { fill: '#101318' });
      RR(body, 146, 94, 20, 6, 2, { fill: '#101318' });
      // 出氣嘴（倒鉤）
      barbPortV(body, 28, 2, 24);
      // 泵頭
      RR(body, 8, 24, 78, 64, 9, { fill: 'url(#gPumpHead)', stroke: '#000', 'stroke-width': 1, filter: 'url(#fShadow)' });
      C(body, 47, 56, 26, { fill: '#31373f', stroke: '#171a1f', 'stroke-width': 1.4 });
      C(body, 47, 56, 19, { fill: '#262b32', stroke: '#14171b', 'stroke-width': 1 });
      [0, 90, 180, 270].forEach(a => {
        const x = 47 + 22.5 * Math.cos(a * Math.PI / 180), y = 56 + 22.5 * Math.sin(a * Math.PI / 180);
        C(body, x, y, 2.6, { fill: 'url(#gScrew)', stroke: '#4a525b', 'stroke-width': .6 });
      });
      T(body, 47, 56, 'AIR', { size: 6, fill: '#98a2ae', ls: 2 });
      // 馬達（銀色圓筒）
      RR(body, 84, 32, 86, 50, 24, { fill: 'url(#gMotor)', stroke: '#79828c', 'stroke-width': 1.1, filter: 'url(#fShadowS)' });
      RR(body, 84, 38, 86, 8, 4, { fill: 'rgba(255,255,255,.5)' });
      RR(body, 160, 34, 12, 46, 5, { fill: '#7f8893', stroke: '#5d656f', 'stroke-width': .8 });
      C(body, 166, 57, 3, { fill: '#454c55' });
      T(body, 122, 60, 'DC ' + props.rated + 'V', { size: 5.4, fill: '#5d6570', ls: 1 });
      T(body, 122, 68, 'MOTOR 370', { size: 4.2, fill: '#79828d', ls: .8 });
      // 電源線
      P(g, 'M 168 44 C 186 50 184 76 170 96', { fill: 'none', stroke: '#c8352f', 'stroke-width': 2.8, 'stroke-linecap': 'round' });
      P(g, 'M 168 68 C 178 76 160 86 150 96', { fill: 'none', stroke: '#22262c', 'stroke-width': 2.8, 'stroke-linecap': 'round' });
      C(g, 170, 100, 2.4, { fill: 'url(#gMetal)', stroke: '#7d858f', 'stroke-width': .5 });
      C(g, 150, 100, 2.4, { fill: 'url(#gMetal)', stroke: '#7d858f', 'stroke-width': .5 });
      CS.componentLabel(g, 176, 106, '＋', 5.5, 700);
      CS.componentLabel(g, 144, 106, '−', 6, 700);
    }
  });

  /* ================= L298N 雙 H 橋馬達驅動模組 ================= */
  const L298N_PINS = [
    { id: 'OUT1', name: 'OUT1 (motor A)', x: 0, y: 50 },
    { id: 'OUT2', name: 'OUT2 (motor A)', x: 0, y: 70 },
    { id: 'OUT3', name: 'OUT3 (motor B)', x: 170, y: 50 },
    { id: 'OUT4', name: 'OUT4 (motor B)', x: 170, y: 70 },
    { id: 'VS',   name: 'VS · +12 V supply', x: 30, y: 160 },
    { id: 'GND',  name: 'GND', x: 50, y: 160 },
    { id: '5V',   name: '+5 V regulated output', x: 70, y: 160 },
    { id: 'ENA',  name: 'ENA · Enable jumper / PWM', x: 100, y: 160 },
    { id: 'IN1',  name: 'IN1', x: 110, y: 160 },
    { id: 'IN2',  name: 'IN2', x: 120, y: 160 },
    { id: 'IN3',  name: 'IN3', x: 130, y: 160 },
    { id: 'IN4',  name: 'IN4', x: 140, y: 160 },
    { id: 'ENB',  name: 'ENB · Enable jumper / PWM', x: 150, y: 160 },
  ];

  CS.defineComponent({
    type: 'l298n', name: 'Motor Driver', sub: 'L298N · Dual H-bridge', category: 'sensact',
    w: 170, h: 170,
    defaultProps: {},
    propSchema: () => [],
    pins: () => L298N_PINS.map(p => Object.assign({}, p)),
    draw(g) {
      // PCB
      RR(g, 0, 0, 170, 170, 6, { fill: 'url(#gPCBred)', stroke: 'rgba(0,0,0,.55)', 'stroke-width': 1.2, filter: 'url(#fShadow)' });
      RR(g, 1.5, 1.5, 167, 167, 5, { fill: 'none', stroke: 'rgba(255,255,255,.10)', 'stroke-width': 1 });
      [[9, 9], [161, 9], [9, 120], [161, 120]].forEach(([x, y]) => CS.mountHole(g, x, y, 4.5));
      // 散熱片（直鰭）
      RR(g, 47, 2, 76, 44, 2.5, { fill: 'url(#gHeatsink)', stroke: '#0c0e10', 'stroke-width': .9, filter: 'url(#fShadowS)' });
      for (let i = 0; i < 9; i++)
        RR(g, 51 + i * 8, 4, 3.4, 40, 1, { fill: '#14171b' });
      T(g, 85, 55, 'L298N', { size: 6.5, fill: '#f2d9d5', weight: 700, ls: 1.5 });
      // 左右螺絲端子（OUT1–4）
      const term2 = (x, mirror) => {
        RR(g, x, 38, 26, 44, 2.5, { fill: 'url(#gTermBlue)', stroke: '#16295c', 'stroke-width': .9, filter: 'url(#fShadowS)' });
        [50, 70].forEach(y => {
          C(g, x + 13, y, 6, { fill: 'url(#gMetal)', stroke: '#5d656f', 'stroke-width': .8 });
          L(g, x + 9, y, x + 17, y, { stroke: '#494f57', 'stroke-width': 1.6 });
        });
      };
      term2(0); term2(144);
      T(g, 34, 50, 'OUT1', { size: 3.8, fill: '#f2d9d5', anchor: 'start' });
      T(g, 34, 70, 'OUT2', { size: 3.8, fill: '#f2d9d5', anchor: 'start' });
      T(g, 136, 50, 'OUT3', { size: 3.8, fill: '#f2d9d5', anchor: 'end' });
      T(g, 136, 70, 'OUT4', { size: 3.8, fill: '#f2d9d5', anchor: 'end' });
      // 電源端子（VS / GND / 5V）
      RR(g, 16, 132, 68, 34, 2.5, { fill: 'url(#gTermBlue)', stroke: '#16295c', 'stroke-width': .9, filter: 'url(#fShadowS)' });
      [[30, '+12V'], [50, 'GND'], [70, '+5V']].forEach(([x, lb]) => {
        C(g, x, 148, 6, { fill: 'url(#gMetal)', stroke: '#5d656f', 'stroke-width': .8 });
        L(g, x - 4, 148, x + 4, 148, { stroke: '#494f57', 'stroke-width': 1.6 });
        T(g, x, 127, lb, { size: 3.6, fill: '#f2d9d5' });
        C(g, x, 160, 2.2, { fill: 'url(#gGold)', stroke: '#7a5a16', 'stroke-width': .4 });
      });
      // 控制排針 ENA / IN1–IN4 / ENB
      RR(g, 94, 150, 62, 16, 1.5, { fill: '#141518', stroke: '#000', 'stroke-width': .6 });
      ['ENA', 'IN1', 'IN2', 'IN3', 'IN4', 'ENB'].forEach((lb, i) => {
        const x = 100 + i * 10;
        RR(g, x - 1.9, 158.1, 3.8, 3.8, .5, { fill: 'url(#gGold)', stroke: '#7a5a16', 'stroke-width': .4 });
        T(g, x, 145.5, lb, { size: 3.2, fill: '#f2d9d5', rotate: -90, anchor: 'start' });
      });
      // 跳帽 ×2 與穩壓、電容裝飾
      RR(g, 96, 96, 12, 10, 1.5, { fill: '#1d2026' });
      RR(g, 144, 96, 12, 10, 1.5, { fill: '#1d2026' });
      CS.chip(g, 14, 92, 26, 18, '7805');
      RR(g, 120, 92, 14, 22, 6, { fill: 'url(#gCapCan)', stroke: '#0d2247', 'stroke-width': .7 });
      CS.ledSmall(g, 46, 100, '#c23');
      T(g, 85, 122, 'DUAL H-BRIDGE', { size: 3.8, fill: '#e7c6c1', ls: 1 });
    }
  });

  /* ================= Honeywell SSC 060MDAA5 氣壓感測器 ================= */
  // 依使用者提供之 TruStability 原廠 datasheet（HWSCS05866）Table 8，analog 輸出 DIP 封裝 8 腳：
  //   Pin 1 = NC, Pin 2 = Vsupply, Pin 3 = OUTPUT, Pin 4 = GND, Pin 5–8 = NC
  //   類比輸出轉移函數：10% ~ 90% × Vsupply，量程 ±60 mbar（差壓）
  const ABP_PINS = [
    { id: '1', name: 'Pin 1 · NC',       x: 40, y: 60 },
    { id: '2', name: 'Pin 2 · Vsupply',  x: 50, y: 60 },
    { id: '3', name: 'Pin 3 · Vout',     x: 60, y: 60 },
    { id: '4', name: 'Pin 4 · GND',      x: 70, y: 60 },
    { id: '5', name: 'Pin 5 · NC',       x: 70, y: 0 },
    { id: '6', name: 'Pin 6 · NC',       x: 60, y: 0 },
    { id: '7', name: 'Pin 7 · NC',       x: 50, y: 0 },
    { id: '8', name: 'Pin 8 · NC',       x: 40, y: 0 },
  ];
  CS.defineComponent({
    type: 'abp', name: 'Pressure Sensor', sub: 'Honeywell SSC 060MDAA5', category: 'sensact',
    w: 106, h: 60,
    defaultProps: { pressure: 0 },
    propSchema: () => [
      { key: 'pressure', label: 'Pressure (±60 mbar)', type: 'range', min: -60, max: 60, step: 0.5 },
    ],
    pins: () => ABP_PINS.map(p => Object.assign({}, p)),
    draw(g, props) {
      // 接腳（DIP 兩排各 4 腳）
      [40, 50, 60, 70].forEach(x => {
        L(g, x, 52, x, 60, { stroke: '#b9c1ca', 'stroke-width': 2.4, 'stroke-linecap': 'round' });
        L(g, x, 0, x, 8, { stroke: '#b9c1ca', 'stroke-width': 2.4, 'stroke-linecap': 'round' });
      });
      // 本體
      RR(g, 26, 8, 74, 44, 4, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': 1, filter: 'url(#fShadow)' });
      RR(g, 28.5, 10.5, 69, 8, 2.5, { fill: 'rgba(255,255,255,.08)' });
      // 雙倒鉤壓力接口（差壓 P1 / P2）
      barbPortH(g, 0, 20, 26);
      barbPortH(g, 0, 40, 26);
      CS.componentLabel(g, 8, 12.5, 'P1', 4.2);
      CS.componentLabel(g, 8, 50, 'P2', 4.2);
      // 絲印
      T(g, 63, 24, 'HONEYWELL', { size: 5, fill: '#e8edf5', weight: 700, ls: .6 });
      T(g, 63, 32, 'SSC 060MDAA5', { size: 4.4, fill: '#c3ccd8', ls: .3 });
      T(g, 63, 39.5, '±60 mbar · 5V', { size: 3.9, fill: '#8f9aa8' });
      // Pin 1 標記與功能腳提示（2=Vs、3=Out、4=GND）
      C(g, 33, 55, 1.8, { fill: '#e8edf5' });
      T(g, 40, 47, '1', { size: 3.4, fill: '#8f9aa8' });
      T(g, 50, 47, 'V+', { size: 3.2, fill: '#9fd0e8' });
      T(g, 60, 47, 'Vo', { size: 3.2, fill: '#9fd0e8' });
      T(g, 70, 47, 'G', { size: 3.2, fill: '#9fd0e8' });
      T(g, 40, 13.5, '8', { size: 3.4, fill: '#8f9aa8' });
    }
  });

})(window.CS);
