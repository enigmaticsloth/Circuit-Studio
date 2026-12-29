'use strict';
/* ============ Circuit Studio — simulator.js: Arduino 程式碼模擬（C 子集轉譯 + 電氣網路）============ */
(function (CS) {

  const sim = CS.sim = {};
  let running = false, stopReq = false;
  let vTime = 0;                       // 虛擬毫秒
  let speed = 1;                       // 0 = 最快
  let boardInst = null;
  let pinModes = new Map(), pinVolt = new Map();   // 板上腳位 id -> mode / 輸出電壓
  let lcdShims = [], keyQueue = [];
  let lastTx = 0, refreshTimer = null, refreshFrame = null;
  let runTask = Promise.resolve(), missingInput = null;
  const HALT = Symbol('halt');

  const $ = id => document.getElementById(id);

  /* ================= 轉譯器：Arduino C 子集 → async JS ================= */

  function stripComments(s) {
    let out = '', i = 0, mode = 0; // 0 code, 1 line comment, 2 block, 3 "str", 4 'char'
    while (i < s.length) {
      const c = s[i], n = s[i + 1];
      if (mode === 0) {
        if (c === '/' && n === '/') { mode = 1; i += 2; continue; }
        if (c === '/' && n === '*') { mode = 2; i += 2; continue; }
        if (c === '"') mode = 3; else if (c === "'") mode = 4;
        out += c; i++;
      } else if (mode === 1) { if (c === '\n') { mode = 0; out += c; } i++; }
      else if (mode === 2) { if (c === '*' && n === '/') { mode = 0; i += 2; } else i++; }
      else if (mode === 3) { out += c; if (c === '\\') { out += n; i++; } else if (c === '"') mode = 0; i++; }
      else { out += c; if (c === '\\') { out += n; i++; } else if (c === "'") mode = 0; i++; }
    }
    return out;
  }

  // 把 `= { ... }` 初始器的大括號（含巢狀）轉為方括號
  function convertInitializers(s) {
    const chars = s.split('');
    for (let i = 0; i < chars.length; i++) {
      if (chars[i] !== '=') continue;
      let j = i + 1;
      while (j < chars.length && /\s/.test(chars[j])) j++;
      if (chars[j] !== '{') continue;
      let depth = 0, k = j, str = 0;
      for (; k < chars.length; k++) {
        const c = chars[k];
        if (str) { if (c === '\\') k++; else if ((str === 1 && c === '"') || (str === 2 && c === "'")) str = 0; continue; }
        if (c === '"') { str = 1; continue; }
        if (c === "'") { str = 2; continue; }
        if (c === '{') { chars[k] = '['; depth++; }
        else if (c === '}') { chars[k] = ']'; depth--; if (depth === 0) break; }
      }
      i = k;
    }
    return chars.join('');
  }

  const TYPES = '(?:unsigned\\s+|signed\\s+|static\\s+|const\\s+|volatile\\s+)*(?:void|int|long|float|double|bool|boolean|byte|char|word|short|String|size_t|u?int(?:8|16|32|64)_t)';

  function transpile(src) {
    let s = stripComments(src.replace(/\r\n?/g, '\n'));
    s = s.replace(/^\s*#include.*$/gm, '');
    s = s.replace(/^\s*#define\s+(\w+)\s+(.+?)\s*$/gm, 'const $1 = $2;');
    s = s.replace(/^\s*#.*$/gm, '');
    s = convertInitializers(s);

    // 函式原型宣告（無函式體）直接移除，否則會變成不合法的 JS
    s = s.replace(new RegExp('^\\s*' + TYPES + '\\s*[\\*&]?\\s*\\w+\\s*\\([^)]*\\)\\s*;\\s*$', 'gm'), '');

    // 已知類別的物件宣告
    s = s.replace(/\b(LiquidCrystal_I2C|Keypad|Servo)\s+(\w+)\s*=\s*/g, 'let $2 = ');
    s = s.replace(/\b(LiquidCrystal_I2C|Keypad|Servo)\s+(\w+)\s*\(([\s\S]*?)\)\s*;/g, 'let $2 = $1($3);');

    // 函式定義 → async function
    const userFns = [];
    const funcRe = new RegExp('(^|[\\n;{}])\\s*' + TYPES + '\\s*[\\*&]?\\s*(\\w+)\\s*\\(([^)]*)\\)\\s*\\{', 'g');
    s = s.replace(funcRe, (m, lead, name, params) => {
      if (['if', 'for', 'while', 'switch', 'return', 'else'].includes(name)) return m;
      userFns.push(name);
      const cleaned = params.trim()
        ? params.split(',').map(p => p
            .replace(new RegExp(TYPES + '\\s*[\\*&]?\\s*', 'g'), '')
            .replace(/\[\s*\]/g, '').trim())
          .join(', ')
        : '';
      return `${lead} async function ${name}(${cleaned}) {`;
    });

    // 變數宣告
    s = s.replace(new RegExp('\\b' + TYPES + '\\s*[\\*&]?\\s+(\\w+)', 'g'), 'let $1');
    // 有初始化的陣列：去掉維度即可；未初始化的 C 陣列 → 歸零陣列（否則寫入會 TypeError）
    s = s.replace(/\blet\s+(\w+)\s*((?:\[[^\]]*\]\s*)+)=/g, 'let $1 =');
    s = s.replace(/\blet\s+(\w+)\s*((?:\[[^\]]*\]\s*)+)/g, (m, name, brackets) => {
      const dims = [...brackets.matchAll(/\[\s*([^\]]*?)\s*\]/g)].map(x => x[1]).filter(d => d !== '');
      return `let ${name} = __carr(${dims.join(', ')}) `;
    });
    // Arduino String 方法 → JS
    s = s.replace(/\.length\s*\(\s*\)/g, '.length');
    s = s.replace(/\.c_str\s*\(\s*\)/g, '');
    // 無大括號的忙等迴圈 while(...); → 自動讓步（排除 do…while 尾端）
    s = s.replace(/(^|[^}\s])(\s*)while\s*\(([^)]*)\)\s*;/g, '$1$2while ($3) { await __y(); }');

    // 轉型
    s = s.replace(/\(\s*(?:int|long|byte|word|char|float|double|u?int(?:8|16|32|64)_t)\s*\)\s*\(/g, 'Math.trunc(');
    s = s.replace(/\(\s*(?:int|long|byte|word|u?int(?:8|16|32|64)_t)\s*\)\s*(\w)/g, '$1');
    s = s.replace(/\bF\s*\(/g, '(');

    // 非同步呼叫加 await
    s = s.replace(/\bdelayMicroseconds\s*\(/g, 'await delayMicroseconds(');
    s = s.replace(/(?<!await\s)\bdelay\s*\(/g, 'await delay(');
    for (const fn of new Set(userFns)) {
      if (fn === 'setup' || fn === 'loop') continue;
      s = s.replace(new RegExp('(?<!function\\s)(?<!await\\s)\\b' + fn + '\\s*\\(', 'g'), 'await ' + fn + '(');
    }

    // 迴圈自動讓步（避免卡死並推進虛擬時間）
    s = s.replace(/\b(for|while)(\s*\([^{\n]*\))\s*\{/g, '$1$2 { await __y();');
    s = s.replace(/\bdo\s*\{/g, 'do { await __y();');

    return s;
  }
  sim._transpile = transpile;   // 供除錯 / 測試

  /* ================= 電氣網路電壓解析 ================= */

  function boardPinKey(p, analogCtx) {
    if (typeof p === 'string') {
      if (/^A\d+$/.test(p)) return p;
      const n = parseInt(p, 10);
      if (!isNaN(n)) p = n; else return p;
    }
    if (typeof p !== 'number' || !boardInst) return String(p);
    const base = boardInst.type === 'mega' ? 54 : 14;
    const nA = boardInst.type === 'mega' ? 16 : 8;
    if (analogCtx) {
      if (p >= base && p < base + nA) return 'A' + (p - base);
      if (p >= 0 && p < nA) return 'A' + p;
    }
    if (p >= base && p < base + nA) return 'A' + (p - base);
    return 'D' + p;
  }

  function computeNets() {
    const netVolt = new Map(), grounded = new Set();
    const drive = (compId, pinId, v) => {
      const net = CS.netOf(compId, pinId);
      if (!net) return;
      if (v === 0) grounded.add(net);
      const cur = netVolt.get(net);
      netVolt.set(net, cur === undefined ? v : Math.max(cur, v));
    };
    for (const c of CS.state.comps) {
      if (c.type === 'psu') { drive(c.id, 'VP', Number(c.props.voltage) || 0); drive(c.id, 'VN', 0); }
      if (c.type === 'uno' || c.type === 'mega' || c.type === 'nano') {
        for (const p of CS.pinsOf(c)) {
          if (/^5V/.test(p.id) || p.id === 'IOREF' || p.id === 'ICSP_VCC') drive(c.id, p.id, 5);
          else if (p.id === '3V3') drive(c.id, p.id, 3.3);
          else if (/^GND/.test(p.id) || p.id === 'ICSP_GND') drive(c.id, p.id, 0);
        }
        if (running && boardInst && c.id === boardInst.id)
          pinVolt.forEach((v, pid) => drive(c.id, pid, v));
      }
    }
    // 第二階段：主動模組（供電到位才輸出；「自動供電」開啟時，未接電源視為已供電）
    const auto = sim.autoPower !== false;
    for (const c of CS.state.comps) {
      if (c.type === 'abp') {
        const vsNet = CS.netOf(c.id, '2');   // SSC DIP：Pin 2 = Vsupply
        let vs = vsNet ? netVolt.get(vsNet) : undefined;
        if (vs === undefined && auto) vs = 5;
        if (vs !== undefined && vs >= 4) {
          const p = CS.clamp(Number(c.props.pressure) || 0, -60, 60);
          const vout = vs * (0.10 + 0.80 * (p + 60) / 120);   // 10%~90% 轉移函數
          drive(c.id, '3', vout);
        }
      }
      if (c.type === 'l298n') {
        const v = pid => { const n = CS.netOf(c.id, pid); return n ? netVolt.get(n) : undefined; };
        let vs = v('VS');
        if (vs === undefined && auto) vs = 12;
        if (vs === undefined || vs < 3) continue;
        drive(c.id, '5V', 5);                              // 板載 78M05 穩壓輸出
        const en = pid => { const x = v(pid); return x === undefined ? true : x >= 2.5; };  // 跳帽預設啟用
        const hi = pid => { const x = v(pid); return x !== undefined && x >= 2.5; };
        const bridge = (ena, a, b, o1, o2) => {
          const on = en(ena);
          drive(c.id, o1, on && hi(a) && !hi(b) ? vs : 0);
          drive(c.id, o2, on && hi(b) && !hi(a) ? vs : 0);
        };
        bridge('ENA', 'IN1', 'IN2', 'OUT1', 'OUT2');
        bridge('ENB', 'IN3', 'IN4', 'OUT3', 'OUT4');
      }
    }
    return { netVolt, grounded };
  }

  function netVoltOfBoardPin(pinId) {
    const { netVolt } = computeNets();
    const net = CS.netOf(boardInst.id, pinId);
    if (net === null || net === undefined) return undefined;
    return netVolt.get(net);
  }

  /* ================= 視覺回饋 ================= */

  function refreshVisuals() {
    refreshFrame = null;
    if (!running) return;
    const { netVolt, grounded } = computeNets();
    const auto = sim.autoPower !== false;
    const vOf = (cid, pid) => { const n = CS.netOf(cid, pid); return n === undefined || n === null ? undefined : netVolt.get(n); };
    // 自動供電：負極網路完全未接（無任何驅動）時視為已接地
    const gnd = (cid, pid) => grounded.has(CS.netOf(cid, pid)) || (auto && vOf(cid, pid) === undefined);

    for (const w of CS.state.wires) {
      const el = CS.editor.wireEl(w.id);
      if (!el) continue;
      const v = vOf(w.a.c, w.a.p);
      el.classList.toggle('hot', v !== undefined && v >= 2);
    }
    for (const c of CS.state.comps) {
      const el = CS.editor.compEl(c.id);
      if (!el) continue;
      if (c.type === 'uno' || c.type === 'mega' || c.type === 'nano') {
        const isTarget = boardInst && c.id === boardInst.id;
        setLed(el, 'ledON', isTarget, '#59f07d');
        const v13 = isTarget ? (pinVolt.get('D13') || 0) : 0;
        setLed(el, 'ledL', v13 >= 2, '#ffe45a');
        setLed(el, 'ledTX', isTarget && (performance.now() - lastTx < 140), '#ffd27a');
        setLed(el, 'ledRX', false, '#ffd27a');
      }
      if (c.type === 'led') {
        const dome = el.querySelector('[data-role="led-dome"]');
        if (dome) {
          const va = vOf(c.id, 'A');
          const on = va !== undefined && va >= 1.6 && gnd(c.id, 'K');
          dome.setAttribute('opacity', on ? 1 : .82);
          if (on) dome.setAttribute('filter', 'url(#fGlowLED)');
          else dome.removeAttribute('filter');
        }
      }
      if (c.type === 'airpump') {
        const body = el.querySelector('[data-role="pump-body"]');
        const vp = vOf(c.id, 'P');
        const on = vp !== undefined && vp >= 1.5 && gnd(c.id, 'N');
        body && body.classList.toggle('sim-pump-on', !!on);
      }
      if (c.type === 'vcm') {
        const rotor = el.querySelector('[data-role="vcm-rotor"]');
        const vp = vOf(c.id, 'P');
        const on = vp !== undefined && vp >= 1.2 && gnd(c.id, 'N');
        rotor && rotor.classList.toggle('sim-vcm-on', !!on);
      }
    }
  }

  function setLed(compEl, key, on, litColor) {
    const led = compEl.querySelector(`[data-led="${key}"]`);
    if (!led) return;
    if (on) { led.setAttribute('fill', litColor); led.setAttribute('filter', 'url(#fGlowLED)'); }
    else {
      led.removeAttribute('filter');
      led.setAttribute('fill', key === 'ledON' ? '#3f5a46' : '#5a5040');
    }
  }

  function scheduleRefresh() {
    if (refreshFrame === null && running) refreshFrame = requestAnimationFrame(refreshVisuals);
  }

  function cancelRefresh() {
    clearInterval(refreshTimer);
    if (refreshFrame != null) cancelAnimationFrame(refreshFrame);
    refreshTimer = refreshFrame = null;
  }

  /* ================= 時間與讓步 ================= */

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  let pendingReal = 0, yCount = 0;

  async function vDelay(ms) {
    if (stopReq) throw HALT;
    vTime += ms;
    if (speed > 0) {
      pendingReal += ms / speed;
      while (pendingReal >= 8) {
        const chunk = Math.min(50, pendingReal);
        pendingReal -= chunk;
        await sleep(chunk);
        if (stopReq) throw HALT;
      }
    } else if (++yCount % 200 === 0) {
      await sleep(0);
      if (stopReq) throw HALT;
    }
    scheduleRefresh();
  }

  async function __y() {
    if (stopReq) throw HALT;
    vTime += 0.02;                       // 讓 millis() 忙等迴圈能前進
    if (++yCount % 400 === 0) await sleep(0);
    if (stopReq) throw HALT;
  }

  /* ================= 週邊 shim ================= */

  function serialAppend(txt) {
    const mon = $('serialMon');
    mon.textContent += txt;
    const lines = mon.textContent.split('\n');
    if (lines.length > 400) mon.textContent = lines.slice(-400).join('\n');
    mon.scrollTop = mon.scrollHeight;
    lastTx = performance.now();
    scheduleRefresh();
  }

  function fmtNum(v, base) {
    if (typeof v !== 'number') return String(v);
    if (base === 16) return Math.trunc(v).toString(16).toUpperCase();
    if (base === 8) return Math.trunc(v).toString(8);
    // 0–6 視為小數位數（Arduino print(float, digits) 慣例；BIN 印整數的罕見用法不支援）
    if (typeof base === 'number' && Number.isInteger(base) && base >= 0 && base <= 6)
      return v.toFixed(base);
    if (!Number.isInteger(v)) return v.toFixed(2);
    return String(v);
  }

  // Arduino String 方法補齊（toInt / toFloat / equals…）
  for (const [k, fn] of Object.entries({
    toInt() { return parseInt(this, 10) || 0; },
    toFloat() { return parseFloat(this) || 0; },
    equals(s) { return String(this) === String(s); },
    equalsIgnoreCase(s) { return String(this).toLowerCase() === String(s).toLowerCase(); },
  })) {
    if (!String.prototype[k])
      Object.defineProperty(String.prototype, k, { value: fn, writable: true, configurable: true });
  }

  let serialIn = '';   // 序列輸入緩衝（監控視窗傳送列）

  sim.serialSend = function (text) {
    if (!running) { CS.ui.toast('Start the simulation first.'); return false; }
    serialIn += text + '\n';
    serialAppend('» ' + text + '\n');
    return true;
  };

  function makeSerial() {
    return {
      begin(baud) { serialAppend(`— Serial @ ${baud} baud —\n`); },
      print(v, b) { serialAppend(fmtNum(v, b)); },
      println(v, b) { serialAppend(v === undefined ? '\n' : fmtNum(v, b) + '\n'); },
      write(v) { serialAppend(typeof v === 'number' ? String.fromCharCode(v) : String(v)); },
      available: () => serialIn.length,
      read() { if (!serialIn.length) return -1; const c = serialIn.charCodeAt(0); serialIn = serialIn.slice(1); return c; },
      peek() { return serialIn.length ? serialIn.charCodeAt(0) : -1; },
      readString() { const s = serialIn; serialIn = ''; return s; },
      readStringUntil(t) {
        t = typeof t === 'number' ? String.fromCharCode(t) : String(t);
        const i = serialIn.indexOf(t);
        if (i < 0) { const s = serialIn; serialIn = ''; return s; }
        const s = serialIn.slice(0, i);
        serialIn = serialIn.slice(i + 1);
        return s;
      },
      parseInt() {
        const m = serialIn.match(/-?\d+/);
        if (!m) { serialIn = ''; return 0; }
        serialIn = serialIn.slice(m.index + m[0].length);
        return parseInt(m[0], 10);
      },
      parseFloat() {
        const m = serialIn.match(/-?\d+(\.\d+)?/);
        if (!m) { serialIn = ''; return 0; }
        serialIn = serialIn.slice(m.index + m[0].length);
        return parseFloat(m[0]);
      },
      setTimeout() {}, flush() {},
    };
  }

  function findLcd(addr) {
    const want = typeof addr === 'number' ? addr : parseInt(addr, 16);
    const lcds = CS.state.comps.filter(c => c.type === 'lcd1602' || c.type === 'lcd2004');
    return lcds.find(c => parseInt(c.props.addr, 16) === want) || lcds[0] || null;
  }

  function LiquidCrystal_I2C(addr, cols, rows) {
    const comp = findLcd(addr);
    const state = { col: 0, row: 0, cols: cols || 16, rows: rows || 2, comp, cellEls: null };
    if (comp) {
      const el = CS.editor.compEl(comp.id);
      state.cellEls = {};
      el.querySelectorAll('[data-cell]').forEach(t => state.cellEls[t.getAttribute('data-cell')] = t);
      state.screen = el.querySelector('[data-role="lcd-screen"]');
      const tg = el.querySelector('[data-role="lcd-text"]');
      state.cols = Math.min(state.cols, +tg.getAttribute('data-cells'));
      state.rows = Math.min(state.rows, +tg.getAttribute('data-rows'));
    } else {
      setStatus('Add an LCD to the canvas to see its output.');
    }
    lcdShims.push(state);
    const putc = ch => {
      if (!state.cellEls) return;
      if (state.col >= state.cols) return;
      const cell = state.cellEls[state.row + '_' + state.col];
      if (cell) cell.textContent = ch;
      state.col++;
    };
    const api = {
      init() { api.clear(); }, begin() { api.clear(); },
      backlight() { state.screen && state.screen.setAttribute('fill', 'url(#gLCD)'); },
      noBacklight() { state.screen && state.screen.setAttribute('fill', 'url(#gLCDoff)'); },
      clear() {
        state.col = 0; state.row = 0;
        if (state.cellEls) Object.values(state.cellEls).forEach(t => t.textContent = '');
      },
      home() { state.col = 0; state.row = 0; },
      setCursor(c, r) { state.col = c | 0; state.row = CS.clamp(r | 0, 0, state.rows - 1); },
      print(v, b) { String(fmtNum(v, b)).split('').forEach(putc); },
      write(v) { putc(typeof v === 'number' ? String.fromCharCode(v) : String(v)[0]); },
      cursor() {}, noCursor() {}, blink() {}, noBlink() {}, display() {}, noDisplay() {},
      createChar() {},
    };
    return api;
  }

  function Keypad() {
    sim._hasKeypad = true;
    return {
      getKey() { return keyQueue.length ? keyQueue.shift() : ''; },
      waitForKey: async () => { while (!keyQueue.length) { await vDelay(20); } return keyQueue.shift(); },
      getState: () => 0, setDebounceTime() {}, setHoldTime() {},
    };
  }

  function Servo() {
    return { attach() {}, write(v) {}, writeMicroseconds() {}, detach() {}, read: () => 0 };
  }

  sim.pressKey = function (key) {
    if (!running) return;
    keyQueue.push(key);
    if (keyQueue.length > 32) keyQueue.shift();
    if (!sim._hasKeypad) CS.ui.toast('Create a Keypad object in your sketch to read key presses.');
  };

  /* ================= API 環境 ================= */

  function makeApi() {
    const api = {
      HIGH: 1, LOW: 0, OUTPUT: 'out', INPUT: 'in', INPUT_PULLUP: 'in_pu',
      LED_BUILTIN: 13, NO_KEY: '', DEC: 10, HEX: 16, OCT: 8, BIN: 2,
      PI: Math.PI, TWO_PI: Math.PI * 2, HALF_PI: Math.PI / 2, DEG_TO_RAD: Math.PI / 180, RAD_TO_DEG: 180 / Math.PI,
      true: true, false: false,
      Serial: makeSerial(),
      LiquidCrystal_I2C, Keypad, Servo,
      makeKeymap: x => x,
      __y,
      delay: vDelay,
      delayMicroseconds: us => vDelay(us / 1000),
      millis: () => Math.floor(vTime),
      micros: () => Math.floor(vTime * 1000),
      pinMode(p, m) { pinModes.set(boardPinKey(p), m); },
      digitalWrite(p, v) {
        const key = boardPinKey(p);
        pinVolt.set(key, v ? 5 : 0);
        scheduleRefresh();
      },
      digitalRead(p) {
        const key = boardPinKey(p);
        const v = netVoltOfBoardPin(key);
        if (v === undefined) return pinModes.get(key) === 'in_pu' ? 1 : 0;
        return v >= 2.5 ? 1 : 0;
      },
      analogWrite(p, duty) {
        const key = boardPinKey(p);
        pinVolt.set(key, 5 * CS.clamp(duty, 0, 255) / 255);
        scheduleRefresh();
      },
      analogRead(p) {
        const key = boardPinKey(p, true);
        const v = netVoltOfBoardPin(key);
        if (v === undefined) return 300 + Math.floor(Math.random() * 120);   // 浮接雜訊
        return CS.clamp(Math.round(v / 5 * 1023), 0, 1023);
      },
      analogReference() {}, tone() {}, noTone() {}, attachInterrupt() {}, detachInterrupt() {},
      pulseIn: () => 0, shiftOut() {}, interrupts() {}, noInterrupts() {},
      map: (x, a, b, c, d) => (x - a) * (d - c) / (b - a) + c,
      constrain: (x, a, b) => Math.max(a, Math.min(b, x)),
      abs: Math.abs, min: Math.min, max: Math.max, pow: Math.pow, sqrt: Math.sqrt,
      sq: x => x * x, floor: Math.floor, ceil: Math.ceil, round: Math.round,
      sin: Math.sin, cos: Math.cos, tan: Math.tan,
      random: (a, b) => b === undefined ? Math.floor(Math.random() * a) : a + Math.floor(Math.random() * (b - a)),
      randomSeed() {}, isDigit: c => /\d/.test(c), isAlpha: c => /[a-z]/i.test(c),
      isnan: v => Number.isNaN(Number(v)),
      // C 陣列（未初始化）→ 歸零的一維／二維陣列
      __carr: (n, m) => m === undefined
        ? new Array(Math.max(0, n | 0)).fill(0)
        : Array.from({ length: Math.max(0, n | 0) }, () => new Array(Math.max(0, m | 0)).fill(0)),
      String: v => globalThis.String(v),
      Math, JSON, console,
    };
    for (let i = 0; i < 16; i++) api['A' + i] = 'A' + i;
    return api;
  }

  /* ================= 執行控制 ================= */

  const isBoard = c => ['uno', 'mega', 'nano'].includes(c.type);
  sim.isRunning = () => running;
  sim.run = function () {
    if (!running) runTask = startSimulation();
    return runTask;
  };

  async function startSimulation() {
    const code = $('codeEditor').value;
    if (!code.trim()) return setStatus('Enter or import an Arduino sketch.', 'err', 'code');

    const boardSel = $('simBoard');
    boardInst = CS.getComp(boardSel.value) || CS.state.comps.find(isBoard);
    if (!boardInst) return setStatus('Drag an Arduino board onto the canvas.', 'err', 'board');

    speed = parseFloat($('simSpeed').value);
    running = true; stopReq = false;
    vTime = 0; pendingReal = 0; yCount = 0;
    pinModes = new Map(); pinVolt = new Map();
    lcdShims = []; keyQueue = []; serialIn = ''; sim._hasKeypad = false;

    try {
      CS.editor.setSimMode(true);
      setRunUI(true);
      const boardName = boardSel.selectedOptions?.[0]?.textContent || CS.defOf(boardInst).name;
      setStatus(`Running · ${boardName} · ${speed ? speed + '×' : 'Max'}`, 'ok');
      refreshTimer = setInterval(scheduleRefresh, 130);
      scheduleRefresh();

      const js = transpile(code);
      const runner = new Function('api', `with (api) { return (async () => {
${js}
        if (typeof setup !== 'function') throw new Error('Add a setup() function to the sketch.');
        await setup();
        if (typeof loop === 'function') { while (true) { await __y(); await loop(); } }
      })(); }`);
      await runner(makeApi());
      setStatus('Sketch finished.', 'ok');
    } catch (e) {
      if (e !== HALT) {
        console.error(e);
        setStatus('Error · ' + (e && e.message ? e.message : e), 'err');
        serialAppend('\n[Simulation error] ' + (e && e.message ? e.message : e) + '\n');
        CS.ui.toast('Simulation failed. Check the Serial Monitor.');
      } else {
        setStatus('Simulation stopped.', '');
      }
    } finally {
      sim._finish();
    }
  }

  sim.stop = function () { stopReq = true; };

  // 必須等舊程式離開 delay / loop 並完成 finally，再替換畫布和程式。
  sim.stopAndWait = function () {
    if (running) sim.stop();
    return runTask;
  };

  sim.reset = async function () {
    if (running) await sim.stopAndWait();
    cancelRefresh();
    boardInst = null;
    vTime = pendingReal = yCount = lastTx = 0;
    pinModes.clear(); pinVolt.clear();
    lcdShims = []; keyQueue = []; serialIn = ''; sim._hasKeypad = false;
    $('simBoard').value = '';
    $('simExample').value = '';
    $('serialInput').value = '';
    $('serialMon').textContent = '';
    setStatus('');
  };

  function setRunUI(on) {
    for (const id of ['btnSimRun', 'btnSimRun2', 'simBoard', 'simSpeed', 'simExample', 'btnLoadIno', 'fileIno'])
      $(id).disabled = on;
    $('btnSimStop').disabled = $('btnSimStop2').disabled = !on;
    $('codeEditor').readOnly = on;
    CS.ui.setSimControls(on);
  }

  sim._finish = function () {
    running = false;
    cancelRefresh();
    CS.editor.setSimMode(false);
    setRunUI(false);
    // 還原板載 LED 與 LCD 背光保留最後狀態，但熄滅動畫
    for (const c of CS.state.comps) {
      const el = CS.editor.compEl(c.id);
      if (!el) continue;
      ['ledON', 'ledL', 'ledTX', 'ledRX'].forEach(k => setLed(el, k, false));
      if (c.type === 'led') {
        const dome = el.querySelector('[data-role="led-dome"]');
        dome && dome.removeAttribute('filter');
        dome && dome.setAttribute('opacity', .82);
      }
    }
  };

  function setStatus(msg, cls = '', missing = null) {
    missingInput = missing;
    const panel = $('simFeedback'), action = $('simAction');
    panel.hidden = !msg;
    panel.classList.toggle('sim-error', cls === 'err');
    $('simStatus').textContent = msg;
    $('simStatus').className = cls;
    action.hidden = !missing;
    action.textContent = missing === 'code' ? 'Edit code' : missing === 'board' ? 'Show boards' : '';
    action.onclick = missing ? focusMissingInput : null;
  }

  function focusMissingInput() {
    if (missingInput === 'code') {
      document.querySelector('.tab[data-tab="code"]').click();
      $('codeEditor').focus();
    } else if (missingInput === 'board') {
      CS.ui.resetSearch();
      const palette = $('paletteBody');
      palette.scrollTop = 0;
      // 元件庫第一類是開發板，保留可拖曳的卡片並顯示焦點。
      const board = palette.querySelector('.pal-item');
      if (board) { board.tabIndex = -1; board.focus({ preventScroll: true }); }
    }
  }

  sim.clearResolvedError = function () {
    if ((missingInput === 'code' && $('codeEditor').value.trim()) ||
        (missingInput === 'board' && CS.state.comps.some(isBoard))) setStatus('');
  };

  /* ================= 範例程式 ================= */

  sim.EXAMPLES = {
    blink: `// Blink the built-in LED.
void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_BUILTIN, HIGH);
  delay(500);
  digitalWrite(LED_BUILTIN, LOW);
  delay(500);
}`,
    lcd: `// Add an I2C LCD 1602 or 2004 to the canvas.
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("Hello, Maker!");
}

void loop() {
  lcd.setCursor(0, 1);
  lcd.print("t = ");
  lcd.print(millis() / 1000.0, 1);
  lcd.print("s ");
  delay(200);
}`,
    keypad: `// Click a key on the 4x4 keypad during simulation.
#include <Keypad.h>

char keys[4][4] = {
  {'1','2','3','A'},
  {'4','5','6','B'},
  {'7','8','9','C'},
  {'*','0','#','D'}
};
byte rowPins[4] = {9, 8, 7, 6};
byte colPins[4] = {5, 4, 3, 2};
Keypad kp = Keypad(makeKeymap(keys), rowPins, colPins, 4, 4);

void setup() {
  Serial.begin(9600);
  Serial.println("Click a key on the keypad.");
}

void loop() {
  char k = kp.getKey();
  if (k != NO_KEY) {
    Serial.print("Key pressed = ");
    Serial.println(k);
  }
  delay(20);
}`,
    pressure: `// Read the Honeywell SSC 060MDAA5 (+/-60 mbar, 10-90% output).
// Connect pin 2 (Vs) to 5V, pin 4 (GND) to GND, and pin 3 (Vout) to A0.
// Select the sensor and move the Pressure slider during simulation.
void setup() {
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(A0);
  float v = raw * 5.0 / 1023.0;
  float p = ((v / 5.0) - 0.10) / 0.80 * 120.0 - 60.0;
  Serial.print("Vout = ");
  Serial.print(v);
  Serial.print(" V, P = ");
  Serial.print(p);
  Serial.println(" mbar");
  delay(300);
}`,
    pwm: `// Ramp PWM on D9. Simulate a pump or motor using a driver.
void setup() {
  pinMode(9, OUTPUT);
}

void loop() {
  for (int d = 0; d <= 255; d += 5) {
    analogWrite(9, d);
    delay(30);
  }
  for (int d = 255; d >= 0; d -= 5) {
    analogWrite(9, d);
    delay(30);
  }
}`
  };

})(window.CS);
