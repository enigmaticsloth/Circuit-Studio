'use strict';
/* ============ Circuit Studio — router.js: 跳線自動佈線（A* 直角走線）============
   - 10px 網格上的 4 向 A*；轉彎與「壓過元件」「與其他線重疊」皆有成本
   - 逐條佈線並累積使用度 → 平行線自動錯開成多車道
   - 產出 w.route = [[x,y],...]（世界座標折線，渲染時加圓角） */
(function (CS) {

  const G = CS.PITCH;            // 10
  const TURN_COST = 7;           // 轉彎懲罰
  const OVER_COMP = 9;           // 壓過元件的每格加價
  const OVER_WIRE = 6;           // 與既有線同格的每格加價
  const NEAR_WIRE = 1.5;         // 鄰格有線的小加價（讓車道留縫）

  /* ---- 二元堆積 ---- */
  function Heap() {
    const a = [];
    return {
      push(item) {
        a.push(item);
        let i = a.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (a[p].f <= a[i].f) break;
          [a[p], a[i]] = [a[i], a[p]]; i = p;
        }
      },
      pop() {
        const top = a[0], last = a.pop();
        if (a.length) {
          a[0] = last;
          let i = 0;
          for (;;) {
            const l = i * 2 + 1, r = l + 1;
            let m = i;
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

  function buildContext() {
    // 場景邊界（格座標）
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    const grow = (bx0, by0, bx1, by1) => {
      x0 = Math.min(x0, bx0); y0 = Math.min(y0, by0);
      x1 = Math.max(x1, bx1); y1 = Math.max(y1, by1);
    };
    const compCells = [];
    for (const c of CS.state.comps) {
      const b = CS.compWorldBounds(c);
      grow(b.x0, b.y0, b.x1, b.y1);
      compCells.push(b);
    }
    for (const w of CS.state.wires) {
      const A = CS.pinWorldPos(CS.getComp(w.a.c), w.a.p);
      const B = CS.pinWorldPos(CS.getComp(w.b.c), w.b.p);
      if (A) grow(A[0], A[1], A[0], A[1]);
      if (B) grow(B[0], B[1], B[0], B[1]);
    }
    if (x0 > x1) return null;
    const M = 8;   // 外擴格數
    const gx0 = Math.floor(x0 / G) - M, gy0 = Math.floor(y0 / G) - M;
    const gx1 = Math.ceil(x1 / G) + M, gy1 = Math.ceil(y1 / G) + M;
    const W = gx1 - gx0 + 1, H = gy1 - gy0 + 1;

    // 元件覆蓋成本
    const compCost = new Float32Array(W * H);
    for (const b of compCells) {
      const cx0 = Math.max(gx0, Math.floor(b.x0 / G)), cx1 = Math.min(gx1, Math.ceil(b.x1 / G));
      const cy0 = Math.max(gy0, Math.floor(b.y0 / G)), cy1 = Math.min(gy1, Math.ceil(b.y1 / G));
      for (let gy = cy0; gy <= cy1; gy++)
        for (let gx = cx0; gx <= cx1; gx++)
          compCost[(gy - gy0) * W + (gx - gx0)] += OVER_COMP;
    }
    const usage = new Float32Array(W * H);
    return { gx0, gy0, gx1, gy1, W, H, compCost, usage };
  }

  function markUsage(ctx, pts) {
    // 沿折線把每格使用度 +1（世界座標 → 格）
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1];
      const steps = Math.max(Math.abs(bx - ax), Math.abs(by - ay)) / G;
      for (let s = 0; s <= steps; s++) {
        const gx = Math.round((ax + (bx - ax) * (s / Math.max(1, steps))) / G) - ctx.gx0;
        const gy = Math.round((ay + (by - ay) * (s / Math.max(1, steps))) / G) - ctx.gy0;
        if (gx >= 0 && gy >= 0 && gx < ctx.W && gy < ctx.H) ctx.usage[gy * ctx.W + gx] += 1;
      }
    }
  }

  const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];

  function astar(ctx, ax, ay, bx, by) {
    // 座標為格座標（已扣 gx0/gy0）。回傳格座標路徑或 null
    const { W, H, compCost, usage } = ctx;
    // 每條線的搜尋範圍：兩端點包絡 + 24 格
    const PAD = 24;
    const sx0 = Math.max(0, Math.min(ax, bx) - PAD), sy0 = Math.max(0, Math.min(ay, by) - PAD);
    const sx1 = Math.min(W - 1, Math.max(ax, bx) + PAD), sy1 = Math.min(H - 1, Math.max(ay, by) + PAD);

    const best = new Map();   // key = (idx<<2)|dir → g
    const heap = Heap();
    const h = (x, y) => Math.abs(x - bx) + Math.abs(y - by);
    heap.push({ x: ax, y: ay, dir: -1, g: 0, f: h(ax, ay), prev: null });

    let guard = 0;
    while (heap.size) {
      if (++guard > 250000) return null;
      const cur = heap.pop();
      if (cur.x === bx && cur.y === by) {
        const pts = [];
        for (let n = cur; n; n = n.prev) pts.push([n.x, n.y]);
        return pts.reverse();
      }
      const idx = cur.y * W + cur.x;
      const key = (idx << 3) | (cur.dir + 1);
      const seen = best.get(key);
      if (seen !== undefined && seen <= cur.g) continue;
      best.set(key, cur.g);

      for (let d = 0; d < 4; d++) {
        const nx = cur.x + DIRS[d][0], ny = cur.y + DIRS[d][1];
        if (nx < sx0 || ny < sy0 || nx > sx1 || ny > sy1) continue;
        const nidx = ny * W + nx;
        let cost = 1 + compCost[nidx] + usage[nidx] * OVER_WIRE;
        // 鄰格有線 → 小加價，讓平行線留出縫隙
        if (nx + 1 < W && usage[nidx + 1]) cost += NEAR_WIRE;
        if (nx - 1 >= 0 && usage[nidx - 1]) cost += NEAR_WIRE;
        if (ny + 1 < H && usage[nidx + W]) cost += NEAR_WIRE;
        if (ny - 1 >= 0 && usage[nidx - W]) cost += NEAR_WIRE;
        if (cur.dir !== -1 && cur.dir !== d) cost += TURN_COST;
        const g = cur.g + cost;
        const nkey = (nidx << 3) | (d + 1);
        const s = best.get(nkey);
        if (s !== undefined && s <= g) continue;
        heap.push({ x: nx, y: ny, dir: d, g, f: g + h(nx, ny), prev: cur });
      }
    }
    return null;
  }

  function simplify(pts) {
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

  /* ---- 對外：為一組線佈線（互相感知、車道錯開）---- */
  CS.router = {
    routeWires(wires) {
      const ctx = buildContext();
      if (!ctx) return 0;
      // 先短後長，短線先佔近路
      const list = wires
        .map(w => {
          const A = CS.pinWorldPos(CS.getComp(w.a.c), w.a.p);
          const B = CS.pinWorldPos(CS.getComp(w.b.c), w.b.p);
          return A && B ? { w, A, B, d: Math.abs(A[0] - B[0]) + Math.abs(A[1] - B[1]) } : null;
        })
        .filter(Boolean)
        .sort((p, q) => p.d - q.d);

      let done = 0;
      for (const { w, A, B } of list) {
        const ax = Math.round(A[0] / G) - ctx.gx0, ay = Math.round(A[1] / G) - ctx.gy0;
        const bx = Math.round(B[0] / G) - ctx.gx0, by = Math.round(B[1] / G) - ctx.gy0;
        if (ax === bx && ay === by) { w.route = null; continue; }
        const cells = astar(ctx, ax, ay, bx, by);
        if (!cells) { w.route = null; continue; }
        const pts = simplify(cells.map(([x, y]) => [(x + ctx.gx0) * G, (y + ctx.gy0) * G]));
        // 端點對齊實際腳位（避免捨入半格差）
        pts[0] = [A[0], A[1]];
        pts[pts.length - 1] = [B[0], B[1]];
        w.route = pts;
        markUsage(ctx, pts);
        done++;
      }
      return done;
    }
  };

})(window.CS);
