'use strict';
/* ============ Circuit Studio — boards.js: Arduino Uno / Mega 2560 / Nano ============ */
(function (CS) {
  const { E, G, T, RR, C, L, P } = CS;

  /* ---------- 共用 ---------- */
  function pcb(g, w, h, grad) {
    RR(g, 0, 0, w, h, 7, { fill: grad, stroke: 'rgba(0,0,0,.55)', 'stroke-width': 1.2, filter: 'url(#fShadow)' });
    RR(g, 1.5, 1.5, w - 3, h - 3, 6, { fill: 'none', stroke: 'rgba(255,255,255,.08)', 'stroke-width': 1 });
  }

  function usbB(g, x, y) {                    // USB-B 方型座（Uno / Mega）
    RR(g, x, y, 58, 46, 3, { fill: 'url(#gUSB)', stroke: '#6b737d', 'stroke-width': 1, filter: 'url(#fShadowS)' });
    RR(g, x, y + 4, 8, 38, 1.5, { fill: '#8f98a3' });
    RR(g, x + 46, y + 6, 12, 34, 2, { fill: '#5d656f' });
    RR(g, x + 8, y + 8, 36, 30, 2, { fill: 'none', stroke: 'rgba(255,255,255,.35)', 'stroke-width': 1 });
  }

  function dcJack(g, x, y) {                  // DC 電源圓孔座
    RR(g, x, y, 52, 42, 4, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .8, filter: 'url(#fShadowS)' });
    RR(g, x - 6, y + 6, 10, 30, 2, { fill: '#26292e', stroke: '#000', 'stroke-width': .6 });
    C(g, x - 4, y + 21, 9.5, { fill: '#101215', stroke: '#33373d', 'stroke-width': 2 });
    C(g, x - 4, y + 21, 3.2, { fill: '#0a0b0c', stroke: '#4b5158', 'stroke-width': 1.2 });
  }

  function icsp6(g, x0, y0, ids, pins) {      // 2×3 ICSP 公針；ids 依 [左上,右上,左中,右中,左下,右下]
    RR(g, x0 - 7.5, y0 - 7.5, 25, 25, 1.5, { fill: '#101114' });
    let i = 0;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) {
      CS.malePin(g, x0 + c * 10, y0 + r * 10);
      if (pins) pins.push({ id: ids[i], name: ids[i].replace('ICSP_', 'ICSP '), x: x0 + c * 10, y: y0 + r * 10 });
      i++;
    }
  }

  function vLabel(g, x, y, str, dir, color) { // 垂直腳位標籤；dir: 1=向下伸展 -1=向上
    T(g, x, y, str, {
      rotate: -90, size: 4.6, fill: color || '#dfe7ee',
      anchor: dir === 1 ? 'end' : 'start', baseline: 'middle', ls: .2
    });
  }

  function boardLeds(g, x, y, withOn) {
    const out = {};
    const rows = [['L', '#f7d84a', 'ledL'], ['TX', '#f2b13c', 'ledTX'], ['RX', '#f2b13c', 'ledRX']];
    rows.forEach(([lb, col, key], i) => {
      out[key] = CS.ledSmall(g, x, y + i * 11, '#5a5040');
      out[key].setAttribute('data-led', key);
      T(g, x + 9, y + i * 11, lb, { size: 4.4, fill: '#cfe0d8', anchor: 'start' });
    });
    if (withOn) {
      const on = CS.ledSmall(g, x, y + 33, '#3f5a46');
      on.setAttribute('data-led', 'ledON');
      T(g, x + 9, y + 33, 'ON', { size: 4.4, fill: '#cfe0d8', anchor: 'start' });
    }
    return out;
  }

  /* ================= Arduino UNO R3 ================= */
  const UNO_TOP1 = [['SCL', 'SCL'], ['SDA', 'SDA'], ['AREF', 'AREF'], ['GND3', 'GND'],
    ['D13', '13'], ['D12', '12'], ['D11', '~11'], ['D10', '~10'], ['D9', '~9'], ['D8', '8']];
  const UNO_TOP2 = [['D7', '7'], ['D6', '~6'], ['D5', '~5'], ['D4', '4'], ['D3', '~3'], ['D2', '2'], ['D1', 'TX→1'], ['D0', 'RX←0']];
  const UNO_PWR  = [['NC', ''], ['IOREF', 'IOREF'], ['RESET', 'RESET'], ['3V3', '3V3'], ['5V', '5V'], ['GND1', 'GND'], ['GND2', 'GND'], ['VIN', 'VIN']];
  const UNO_AN   = [['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'], ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5']];
  const ICSP_IDS = ['ICSP_MISO', 'ICSP_VCC', 'ICSP_SCK', 'ICSP_MOSI', 'ICSP_RST', 'ICSP_GND'];

  function unoPins() {
    const pins = [];
    UNO_TOP1.forEach(([id, lb], i) => pins.push({ id, name: lb.replace(/[~→←]/g, '') || id, x: 80 + i * 10, y: 10 }));
    UNO_TOP2.forEach(([id, lb], i) => pins.push({ id, name: lb.replace(/[~→←]/g, ''), x: 190 + i * 10, y: 10 }));
    UNO_PWR .forEach(([id, lb], i) => pins.push({ id, name: lb || 'Reserved', x: 80 + i * 10, y: 200 }));
    UNO_AN  .forEach(([id, lb], i) => pins.push({ id, name: lb, x: 170 + i * 10, y: 200 }));
    icsp6(G(null), 240, 90, ICSP_IDS, pins);   // 只取座標
    return pins;
  }

  CS.defineComponent({
    type: 'uno', name: 'Arduino Uno', sub: 'R3 · ATmega328P', category: 'boards',
    w: 270, h: 210,
    defaultProps: {},
    propSchema: () => [],
    pins: unoPins,
    draw(g) {
      pcb(g, 270, 210, 'url(#gPCBteal)');
      [[12, 12], [264, 60], [264, 196], [14, 192]].forEach(([x, y]) => CS.mountHole(g, x, y));

      usbB(g, -14, 24); dcJack(g, -8, 142);
      CS.crystal(g, 52, 92);
      CS.tactSwitch(g, 46, 24);
      T(g, 55, 50, 'RESET', { size: 3.8, fill: '#cfe3ea' });

      // 主晶片與周邊
      CS.chipDIP(g, 100, 130, 140, 32, 14, 'ATMEGA328P-PU', 'MICROCHIP');
      CS.chip(g, 74, 60, 26, 26, '16U2');
      boardLeds(g, 118, 62, true);

      // 絲印
      T(g, 178, 88, 'ARDUINO', { size: 15, fill: '#eef6f8', weight: 700, italic: true, ls: 1.5 });
      T(g, 178, 104, 'UNO  R3', { size: 7, fill: '#bfe3ea', ls: 2 });
      T(g, 170, 26, 'DIGITAL (PWM ~)', { size: 5, fill: '#bfe3ea', ls: 1 });
      T(g, 115, 184, 'POWER', { size: 5, fill: '#bfe3ea', ls: 1 });
      T(g, 195, 184, 'ANALOG IN', { size: 5, fill: '#bfe3ea', ls: 1 });
      T(g, 245, 76, 'ICSP', { size: 4.5, fill: '#bfe3ea' });

      // 排母與標籤
      CS.headerFemale(g, 80, 10, 10, 10);
      CS.headerFemale(g, 190, 10, 8, 10);
      UNO_TOP1.forEach(([, lb], i) => vLabel(g, 80 + i * 10, 21, lb, 1));
      UNO_TOP2.forEach(([, lb], i) => vLabel(g, 190 + i * 10, 21, lb, 1));
      CS.headerFemale(g, 80, 200, 8, 10);
      CS.headerFemale(g, 170, 200, 6, 10);
      UNO_PWR.forEach(([, lb], i) => lb && vLabel(g, 80 + i * 10, 193, lb, -1));
      UNO_AN .forEach(([, lb], i) => vLabel(g, 170 + i * 10, 193, lb, -1));
      icsp6(g, 240, 90, ICSP_IDS, null);
    }
  });

  /* ================= Arduino MEGA 2560 ================= */
  const MEGA_TOP1 = [['SCL', 'SCL'], ['SDA', 'SDA'], ['AREF', 'AREF'], ['GND3', 'GND'],
    ['D13', '13'], ['D12', '12'], ['D11', '11'], ['D10', '10'], ['D9', '9'], ['D8', '8']];
  const MEGA_TOP2 = [['D7', '7'], ['D6', '6'], ['D5', '5'], ['D4', '4'], ['D3', '3'], ['D2', '2'], ['D1', 'TX0 1'], ['D0', 'RX0 0']];
  const MEGA_COMM = [['D21', '21 SCL'], ['D20', '20 SDA'], ['D19', '19 RX1'], ['D18', '18 TX1'],
    ['D17', '17 RX2'], ['D16', '16 TX2'], ['D15', '15 RX3'], ['D14', '14 TX3']];
  const MEGA_PWR  = UNO_PWR;
  const MEGA_AN1  = ['A0', 'A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'];
  const MEGA_AN2  = ['A8', 'A9', 'A10', 'A11', 'A12', 'A13', 'A14', 'A15'];

  function megaPins() {
    const pins = [];
    MEGA_TOP1.forEach(([id, lb], i) => pins.push({ id, name: lb, x: 70 + i * 10, y: 10 }));
    MEGA_TOP2.forEach(([id, lb], i) => pins.push({ id, name: lb, x: 170 + i * 10, y: 10 }));
    MEGA_COMM.forEach(([id, lb], i) => pins.push({ id, name: lb, x: 250 + i * 10, y: 10 }));
    MEGA_PWR .forEach(([id, lb], i) => pins.push({ id, name: lb || 'Reserved', x: 70 + i * 10, y: 200 }));
    MEGA_AN1 .forEach((id, i) => pins.push({ id, name: id, x: 160 + i * 10, y: 200 }));
    MEGA_AN2 .forEach((id, i) => pins.push({ id, name: id, x: 250 + i * 10, y: 200 }));
    // 右側 2×18 雙排
    pins.push({ id: '5V_A', name: '5V', x: 370, y: 10 });
    pins.push({ id: '5V_B', name: '5V', x: 380, y: 10 });
    for (let r = 0; r < 16; r++) {
      pins.push({ id: 'D' + (22 + r * 2), name: String(22 + r * 2), x: 370, y: 20 + r * 10 });
      pins.push({ id: 'D' + (23 + r * 2), name: String(23 + r * 2), x: 380, y: 20 + r * 10 });
    }
    pins.push({ id: 'GND_A', name: 'GND', x: 370, y: 180 });
    pins.push({ id: 'GND_B', name: 'GND', x: 380, y: 180 });
    icsp6(G(null), 330, 90, ICSP_IDS, pins);
    return pins;
  }

  CS.defineComponent({
    type: 'mega', name: 'Arduino Mega', sub: '2560 R3 · 54 digital pins', category: 'boards',
    w: 400, h: 210,
    defaultProps: {},
    propSchema: () => [],
    pins: megaPins,
    draw(g) {
      pcb(g, 400, 210, 'url(#gPCBteal)');
      [[12, 12], [345, 16], [394, 102], [394, 194], [150, 192]].forEach(([x, y]) => CS.mountHole(g, x, y));
      usbB(g, -14, 24); dcJack(g, -8, 142);
      CS.crystal(g, 52, 92);
      CS.tactSwitch(g, 46, 24);

      // ATmega2560 TQFP-100（斜置方形晶片）
      const chipG = G(g, { transform: 'rotate(45 195 105)' });
      RR(chipG, 165, 75, 60, 60, 3, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .7, filter: 'url(#fShadowS)' });
      for (let i = 0; i < 14; i++) {
        const t = 169 + i * 3.8;
        RR(chipG, t, 71, 2, 4, .4, { fill: '#9aa3ae' }); RR(chipG, t, 135, 2, 4, .4, { fill: '#9aa3ae' });
        RR(chipG, 161, t - 94 + 75, 4, 2, .4, { fill: '#9aa3ae' }); RR(chipG, 225, t - 94 + 75, 4, 2, .4, { fill: '#9aa3ae' });
      }
      T(g, 195, 105, 'ATMEGA', { size: 6, fill: '#c8d0da', ls: 1 });
      T(g, 195, 113, '2560', { size: 6, fill: '#c8d0da', ls: 1 });
      CS.chip(g, 74, 60, 26, 26, '16U2');
      boardLeds(g, 118, 62, true);

      T(g, 280, 92, 'ARDUINO', { size: 14, fill: '#eef6f8', weight: 700, italic: true, ls: 1.5 });
      T(g, 280, 107, 'MEGA 2560', { size: 7.5, fill: '#bfe3ea', ls: 2 });
      T(g, 150, 26, 'PWM', { size: 5, fill: '#bfe3ea', ls: 1 });
      T(g, 290, 26, 'COMMUNICATION', { size: 4.6, fill: '#bfe3ea', ls: .8 });
      T(g, 105, 184, 'POWER', { size: 5, fill: '#bfe3ea', ls: 1 });
      T(g, 196, 184, 'ANALOG IN', { size: 5, fill: '#bfe3ea', ls: 1 });
      T(g, 335, 76, 'ICSP', { size: 4.5, fill: '#bfe3ea' });
      T(g, 375, 196, 'DIGITAL', { size: 4.6, fill: '#bfe3ea', ls: 1 });

      CS.headerFemale(g, 70, 10, 10, 10);
      CS.headerFemale(g, 170, 10, 8, 10);
      CS.headerFemale(g, 250, 10, 8, 10);
      MEGA_TOP1.forEach(([, lb], i) => vLabel(g, 70 + i * 10, 21, lb, 1));
      MEGA_TOP2.forEach(([, lb], i) => vLabel(g, 170 + i * 10, 21, lb, 1));
      MEGA_COMM.forEach(([, lb], i) => vLabel(g, 250 + i * 10, 21, lb, 1));
      CS.headerFemale(g, 70, 200, 8, 10);
      CS.headerFemale(g, 160, 200, 8, 10);
      CS.headerFemale(g, 250, 200, 8, 10);
      MEGA_PWR.forEach(([, lb], i) => lb && vLabel(g, 70 + i * 10, 193, lb, -1));
      MEGA_AN1.forEach((id, i) => vLabel(g, 160 + i * 10, 193, id, -1));
      MEGA_AN2.forEach((id, i) => vLabel(g, 250 + i * 10, 193, id, -1));

      // 右側 2×18 雙排排母
      RR(g, 362, 2, 26, 186, 2, { fill: '#17181c', stroke: '#000', 'stroke-width': .5 });
      CS.femalePin(g, 370, 10); CS.femalePin(g, 380, 10);
      T(g, 358, 10, '5V', { size: 3.7, fill: '#dfe7ee', anchor: 'end' });
      T(g, 392, 10, '5V', { size: 3.7, fill: '#dfe7ee', anchor: 'start' });
      for (let r = 0; r < 16; r++) {
        CS.femalePin(g, 370, 20 + r * 10); CS.femalePin(g, 380, 20 + r * 10);
        T(g, 358, 20 + r * 10, String(22 + r * 2), { size: 3.7, fill: '#dfe7ee', anchor: 'end' });
        T(g, 392, 20 + r * 10, String(23 + r * 2), { size: 3.7, fill: '#dfe7ee', anchor: 'start' });
      }
      CS.femalePin(g, 370, 180); CS.femalePin(g, 380, 180);
      T(g, 358, 180, 'GND', { size: 3.7, fill: '#dfe7ee', anchor: 'end' });
      T(g, 392, 180, 'GND', { size: 3.7, fill: '#dfe7ee', anchor: 'start' });

      icsp6(g, 330, 90, ICSP_IDS, null);
    }
  });

  /* ================= Arduino NANO ================= */
  const NANO_TOP = [['D13', 'D13'], ['3V3', '3V3'], ['AREF', 'REF'], ['A0', 'A0'], ['A1', 'A1'], ['A2', 'A2'],
    ['A3', 'A3'], ['A4', 'A4'], ['A5', 'A5'], ['A6', 'A6'], ['A7', 'A7'], ['5V', '5V'], ['RST', 'RST'], ['GND1', 'GND'], ['VIN', 'VIN']];
  const NANO_BOT = [['D12', 'D12'], ['D11', 'D11'], ['D10', 'D10'], ['D9', 'D9'], ['D8', 'D8'], ['D7', 'D7'],
    ['D6', 'D6'], ['D5', 'D5'], ['D4', 'D4'], ['D3', 'D3'], ['D2', 'D2'], ['GND2', 'GND'], ['RST2', 'RST'], ['D0', 'RX0'], ['D1', 'TX1']];

  CS.defineComponent({
    type: 'nano', name: 'Arduino Nano', sub: 'V3 · Breadboard compatible', category: 'boards',
    w: 180, h: 70,
    defaultProps: {},
    propSchema: () => [],
    pins() {
      const pins = [];
      NANO_TOP.forEach(([id, lb], i) => pins.push({ id, name: lb, x: 30 + i * 10, y: 10 }));
      NANO_BOT.forEach(([id, lb], i) => pins.push({ id, name: lb, x: 30 + i * 10, y: 60 }));
      return pins;
    },
    draw(g) {
      pcb(g, 180, 70, 'url(#gPCBnavy)');
      // mini-USB
      RR(g, -12, 21, 34, 28, 2.5, { fill: 'url(#gUSB)', stroke: '#6b737d', 'stroke-width': .8, filter: 'url(#fShadowS)' });
      RR(g, -12, 25, 5, 20, 1, { fill: '#79828d' });
      // 晶片（斜置 QFP）
      const cg = G(g, { transform: 'rotate(45 95 35)' });
      RR(cg, 81, 21, 28, 28, 2, { fill: 'url(#gDark)', stroke: '#000', 'stroke-width': .6 });
      T(g, 95, 33, 'ATMEGA', { size: 4, fill: '#c8d0da' });
      T(g, 95, 39, '328P', { size: 4, fill: '#c8d0da' });
      CS.crystal(g, 34, 30);
      CS.ledSmall(g, 45, 47, '#5a5040').setAttribute('data-led', 'ledL');
      T(g, 52, 47, 'L', { size: 4, fill: '#cfd8e2', anchor: 'start' });
      const on = CS.ledSmall(g, 132, 24, '#3f5a46'); on.setAttribute('data-led', 'ledON');
      T(g, 139, 24, 'ON', { size: 4, fill: '#cfd8e2', anchor: 'start' });
      T(g, 128, 52, 'NANO V3', { size: 6, fill: '#dfe9f5', weight: 700, italic: true, ls: 1 });
      // ICSP（右端，裝飾）
      for (let r = 0; r < 3; r++) for (let c = 0; c < 2; c++) CS.malePin(g, 166 + c * 8, 27 + r * 8);
      // 針腳與標籤
      NANO_TOP.forEach(([, lb], i) => { CS.malePin(g, 30 + i * 10, 10); vLabel(g, 30 + i * 10, 17, lb, 1, '#cfe0f2'); });
      NANO_BOT.forEach(([, lb], i) => { CS.malePin(g, 30 + i * 10, 60); vLabel(g, 30 + i * 10, 53, lb, -1, '#cfe0f2'); });
    }
  });

})(window.CS);
