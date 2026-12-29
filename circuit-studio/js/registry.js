'use strict';
/* ============ Circuit Studio — registry.js: 元件註冊表、專案狀態、電氣網路 ============ */
(function (CS) {

  CS.Components = {};          // type -> def
  CS.categories = [
    { id: 'boards',   name: 'Development Boards' },
    { id: 'proto',    name: 'Prototyping' },
    { id: 'basic',    name: 'Basic Components' },
    { id: 'power',    name: 'Power' },
    { id: 'sensact',  name: 'Sensors & Actuators' },
    { id: 'display',  name: 'Displays & Input' },
  ];

  /* def = {
       type, name, sub, category, w, h,
       defaultProps: {...},
       propSchema(inst) -> [{key,label,type,...}],
       pins(props) -> [{id, name, x, y, label?}],   // 座標為元件區域座標，需落在 10px 網格
       nets(props) -> [[pinId,...], ...]            // 元件內部相連的接腳群（如麵包板）
       draw(g, props, inst),
       zLayer: 0=底板(墊底) 1=一般
       thumb: {scale? pad?}
     } */
  CS.defineComponent = function (def) {
    def.zLayer = def.zLayer === undefined ? 1 : def.zLayer;   // 注意：zLayer 0（底板）是合法值
    CS.Components[def.type] = def;
  };

  /* ---------- 專案狀態 ---------- */
  CS.state = { seq: 1, comps: [], wires: [] };

  CS.newId = p => (p || 'c') + (CS.state.seq++);

  CS.getComp = id => CS.state.comps.find(c => c.id === id);
  CS.getWire = id => CS.state.wires.find(w => w.id === id);
  CS.defOf  = inst => CS.Components[inst.type];

  /* ---------- 接腳快取與座標 ---------- */
  CS.pinsOf = function (inst) {
    if (!inst._pins) {
      inst._pins = CS.defOf(inst).pins(inst.props);
      inst._pinMap = new Map(inst._pins.map(p => [p.id, p]));
    }
    return inst._pins;
  };
  CS.pinById = function (inst, pinId) {
    CS.pinsOf(inst);
    return inst._pinMap.get(pinId);
  };
  CS.invalidatePins = function (inst) { inst._pins = null; inst._pinMap = null; inst._nets = null; };

  CS.netsOfComp = function (inst) {
    const def = CS.defOf(inst);
    if (!def.nets) return null;
    if (!inst._nets) inst._nets = def.nets(inst.props);
    return inst._nets;
  };

  // 元件區域座標 -> 世界座標
  CS.pinWorldPos = function (inst, pinId) {
    const p = CS.pinById(inst, pinId);
    if (!p) return null;
    const [rx, ry] = CS.rotP(p.x, p.y, inst.rot || 0);
    return [inst.x + rx, inst.y + ry];
  };

  CS.compWorldBounds = function (inst) {
    const def = CS.defOf(inst);
    const sz = def.dynSize ? def.dynSize(inst.props) : def;
    const cs = [[0, 0], [sz.w, 0], [0, sz.h], [sz.w, sz.h]]
      .map(([x, y]) => CS.rotP(x, y, inst.rot || 0))
      .map(([x, y]) => [inst.x + x, inst.y + y]);
    const xs = cs.map(c => c[0]), ys = cs.map(c => c[1]);
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  };

  /* ---------- 電氣網路（net）索引 ----------
     以「compId:pinId」為節點，wire 與元件內部連通(nets)為邊，做 union-find */
  CS.netIndex = null;

  function UF() {
    const parent = new Map();
    const find = k => {
      if (!parent.has(k)) { parent.set(k, k); return k; }
      let r = k;
      while (parent.get(r) !== r) r = parent.get(r);
      let c = k;
      while (parent.get(c) !== c) { const n = parent.get(c); parent.set(c, r); c = n; }
      return r;
    };
    return {
      union(a, b) { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); },
      find,
      keys: () => [...parent.keys()]
    };
  }

  // opts.noConduct：忽略「元件導通」型內部連通（如電阻）。電路圖／網表需要
  // 元件兩端是獨立網路；插接與底板（麵包板）連通則永遠保留。
  CS.rebuildNets = function (opts) {
    const noConduct = opts && opts.noConduct;
    const uf = UF();
    const byPos = new Map();   // 同世界座標的接腳視為「插接」（元件插進麵包板孔／排母）
    for (const c of CS.state.comps) {
      const nets = noConduct && CS.defOf(c).conductive ? null : CS.netsOfComp(c);
      if (nets) for (const group of nets)
        for (let i = 1; i < group.length; i++)
          uf.union(c.id + ':' + group[0], c.id + ':' + group[i]);
      for (const p of CS.pinsOf(c)) {
        const node = c.id + ':' + p.id;
        uf.find(node);
        const [x, y] = CS.pinWorldPos(c, p.id);
        const key = Math.round(x) + ',' + Math.round(y);
        if (byPos.has(key)) uf.union(byPos.get(key), node);
        else byPos.set(key, node);
      }
    }
    for (const w of CS.state.wires)
      uf.union(w.a.c + ':' + w.a.p, w.b.c + ':' + w.b.p);

    const netOfPin = new Map(), members = new Map();
    for (const k of uf.keys()) {
      const root = uf.find(k);
      netOfPin.set(k, root);
      if (!members.has(root)) members.set(root, []);
      members.get(root).push(k);
    }
    CS.netIndex = { netOfPin, members };
    return CS.netIndex;
  };

  CS.netOf = function (compId, pinId) {
    if (!CS.netIndex) CS.rebuildNets();
    return CS.netIndex.netOfPin.get(compId + ':' + pinId) || null;
  };

  CS.netMembers = function (netId) {
    if (!CS.netIndex) CS.rebuildNets();
    return CS.netIndex.members.get(netId) || [];
  };

  /* ---------- 序列化 ---------- */
  CS.serialize = function () {
    return JSON.stringify({
      app: 'circuit-studio', version: CS.state.pcb ? 2 : 1,
      pcb: CS.state.pcb || undefined,
      seq: CS.state.seq,
      comps: CS.state.comps.map(c => ({ id: c.id, type: c.type, x: c.x, y: c.y, rot: c.rot || 0, props: c.props })),
      wires: CS.state.wires.map(w => ({ id: w.id, a: w.a, b: w.b, color: w.color, bend: w.bend || 0, route: w.route || null, solder: !!w.solder })),
      code: (document.getElementById('codeEditor') || {}).value || ''
    });
  };

  function readProject(json) {
    if (typeof json !== 'string') return json;
    try { return JSON.parse(json.replace(/^\uFEFF/, '')); }
    catch { throw new Error('The project is incomplete or contains invalid JSON.'); }
  }

  const isRecord = v => v !== null && typeof v === 'object' && !Array.isArray(v);

  // 依元件庫的欄位定義驗證。舊版缺少的選項沿用預設值，已存的自訂值優先。
  function projectProps(def, raw, id) {
    if (!isRecord(raw)) throw new Error(`Invalid properties for component ${id}.`);
    const props = { ...def.defaultProps, ...raw };
    const fields = def.propSchema ? def.propSchema({ props: def.defaultProps }) : [];
    for (const f of fields) {
      const value = props[f.key];
      let valid = false;
      switch (f.type) {
        case 'select': {
          const option = f.options.find(([v]) => v === value || String(v) === value);
          if (option) props[f.key] = option[0];
          valid = !!option;
          break;
        }
        case 'int':   valid = Number.isInteger(value) && value >= f.min && value <= f.max; break;
        case 'range': valid = Number.isFinite(value) && value >= f.min && value <= f.max; break;
        case 'eng':   valid = Number.isFinite(value) && value >= 0; break;
        case 'check': valid = typeof value === 'boolean'; break;
        case 'text':  valid = typeof value === 'string'; break;
      }
      if (!valid) throw new Error(`Invalid value for “${f.label}” on ${def.name} ${id}.`);
    }
    // 舊檔可能只記了型號。讓元件庫補齊該型號的尺寸或腳位，保留明確設定。
    if (def.normalizeProps && fields.some(f => raw[f.key] === undefined)) {
      const preset = { ...props };
      def.normalizeProps(preset);
      for (const f of fields) if (raw[f.key] === undefined) props[f.key] = preset[f.key];
    }
    return props;
  }

  // 先在本地建立完整的專案與接腳索引。驗證完成前不動目前畫布、程式及歷史。
  CS.parseProject = function (json) {
    const d = readProject(json);
    if (!isRecord(d) || !Array.isArray(d.comps) ||
        (d.app !== undefined && d.app !== 'circuit-studio'))
      throw new Error('Choose a Circuit Studio project file.');
    if (d.version !== undefined && d.version !== 1 && d.version !== 2)
      throw new Error('Unsupported project version. Choose a version 1 or 2 file.');
    if ((d.version === 2) !== (d.pcb !== undefined))
      throw new Error('The PCB data does not match the project version.');
    const { wires: rawWires = [], code = '' } = d;
    if (!Array.isArray(rawWires)) throw new Error('Invalid wire list.');
    if (typeof code !== 'string') throw new Error('The sketch must be plain text.');

    let seq = d.seq === undefined ? 1 : d.seq;
    const ids = new Set();
    function checkId(item, label) {
      if (!isRecord(item) || typeof item.id !== 'string' || !item.id.trim() || item.id.includes(':'))
        throw new Error(`${label} needs a valid ID.`);
      if (ids.has(item.id)) throw new Error(`${label} uses a duplicate ID (${item.id}).`);
      ids.add(item.id);
      // 舊檔若未記錄下一個編號，避免新增元件時重用既有的 cN 或 wN。
      if (/^[cw]\d+$/.test(item.id)) seq = Math.max(seq, Number(item.id.slice(1)) + 1);
    }
    if (!Number.isSafeInteger(seq) || seq < 1) throw new Error('Invalid project ID counter.');
    const byId = new Map();
    const comps = d.comps.map((item, i) => {
      checkId(item, `Component ${i + 1}`);
      const { id, type, x, y, rot = 0, props = {} } = item;
      if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(CS.Components, type))
        throw new Error(`Component ${id} has an unsupported type (${typeof type === 'string' ? type : 'unspecified'}).`);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isInteger(rot) || rot % 90 !== 0)
        throw new Error(`Invalid position or rotation for component ${id}.`);
      const c = { id, type, x, y, rot: (rot % 360 + 360) % 360, props: projectProps(CS.Components[type], props, id) };
      byId.set(id, c);
      return c;
    });

    function endpoint(ref, id) {
      const comp = isRecord(ref) && byId.get(ref.c);
      if (!comp || !CS.pinById(comp, ref.p)) throw new Error(`Wire ${id} refers to a missing component or pin.`);
      return { c: ref.c, p: ref.p };
    }
    const wires = rawWires.map((item, i) => {
      checkId(item, `Wire ${i + 1}`);
      const { id, color = '#e03131', bend = 0, route = null, solder = false } = item;
      const a = endpoint(item.a, id), b = endpoint(item.b, id);
      if (a.c === b.c && a.p === b.p) throw new Error(`Both ends of wire ${id} connect to the same pin.`);
      if (!Number.isFinite(bend) || typeof solder !== 'boolean' || typeof color !== 'string' || !color.trim())
        throw new Error(`Invalid properties for wire ${id}.`);
      if (route !== null && (!Array.isArray(route) || route.length < 2 ||
          !route.every(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite))))
        throw new Error(`Invalid routing coordinates for wire ${id}.`);
      return { id, a, b, color, bend, route: route && route.map(p => p.slice()), solder };
    });
    if (!Number.isSafeInteger(seq + 1)) throw new Error('The project has run out of available IDs.');
    const project = { seq, comps, wires, code };
    if (d.pcb !== undefined) project.pcb = CS.pcb.validate(d.pcb);
    return project;
  };

  CS.deserialize = function (json) {
    const data = readProject(json);
    const { code, ...state } = CS.parseProject(data);
    CS.state = state;
    CS.netIndex = null;
    // 復原畫布的快照刻意不帶 code，不回退程式編輯器的內容。
    if (data.code !== undefined) {
      const editor = document.getElementById('codeEditor');
      if (editor) editor.value = code;
    }
  };

})(window.CS);
