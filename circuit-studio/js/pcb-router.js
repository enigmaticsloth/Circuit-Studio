'use strict';
/* Single-sided copper. Each waypoint is a bend on the bottom layer, never a
   layer change. A candidate may only be accepted if the full segments (not
   just sampled points on the search grid) meet the editor's clearance rules. */
(function (pcb) {
  const { gap, edge, clearance } = pcb.rules;
  const round = n => Math.round(n * 1e4) / 1e4;
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  const directions = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const octile = (a, b) => {
    const x = Math.abs(a.x - b.x), y = Math.abs(a.y - b.y);
    return Math.max(x, y) + (Math.SQRT2 - 1) * Math.min(x, y);
  };

  // A spatial index keeps the inner search loop local. Expand each obstacle
  // by one diagonal step so a move need only query its starting cell.
  function copper(board, model, width, step) {
    const keep = edge + width / 2;
    const inside = p => p.x >= keep && p.y >= keep && p.x <= board.width - keep && p.y <= board.height - keep;
    const size = step * 12, stride = Math.ceil(board.width / size) + 1;
    const cells = new Map(), all = [];
    let budget = 1500000;

    function add(a, b, diameter, net) {
      const radius = (width + diameter) / 2 + clearance;
      const obstacle = {
        a, b, net, radius,
        left: Math.min(a.x, b.x) - radius, top: Math.min(a.y, b.y) - radius,
        right: Math.max(a.x, b.x) + radius, bottom: Math.max(a.y, b.y) + radius
      };
      all.push(obstacle);
      const dx = b.x - a.x, dy = b.y - a.y;
      const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / size));
      const margin = radius + Math.SQRT2 * step;
      for (let i = 0; i < n; i++) {
        const x = a.x + dx * (i + .5) / n, y = a.y + dy * (i + .5) / n;
        const rx = margin + Math.abs(dx) / (2 * n);
        const ry = margin + Math.abs(dy) / (2 * n);
        const x0 = Math.floor((x - rx) / size), x1 = Math.floor((x + rx) / size);
        const y0 = Math.floor((y - ry) / size), y1 = Math.floor((y + ry) / size);
        for (let row = y0; row <= y1; row++) for (let col = x0; col <= x1; col++) {
          if (--budget < 0) return;
          const key = row * stride + col;
          const list = cells.get(key);
          if (!list) cells.set(key, [obstacle]);
          else if (list[list.length - 1] !== obstacle) list.push(obstacle);
        }
      }
    }
    for (const p of model.pads) add(p, p, p.diameter, p.net);
    for (const s of model.segments) add(s.a, s.b, s.width, s.net);

    function free(a, b, net, local = false) {
      const nearby = local ? cells.get(Math.floor(a.y / size) * stride + Math.floor(a.x / size)) : all;
      if (!nearby) return true;
      const x0 = Math.min(a.x, b.x), y0 = Math.min(a.y, b.y);
      const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
      for (const ob of nearby) {
        if (net === ob.net || ob.right <= x0 || ob.bottom <= y0 || ob.left >= x1 || ob.top >= y1) continue;
        if (gap(a, b, ob.a, ob.b) < ob.radius - 1e-8) return false;
      }
      return true;
    }

    // Exact 45°/axis leads preserve both off-grid endpoint coordinates.
    function direct(a, b, net) {
      const dx = b.x - a.x, dy = b.y - a.y;
      const d = Math.min(Math.abs(dx), Math.abs(dy));
      if (d < 1e-7 || Math.abs(Math.abs(dx) - Math.abs(dy)) < 1e-7)
        return free(a, b, net) ? [b] : null;
      const x = Math.sign(dx) * d, y = Math.sign(dy) * d;
      for (const p of [{ x: round(a.x + x), y: round(a.y + y) }, { x: round(b.x - x), y: round(b.y - y) }])
        if (inside(p) && free(a, p, net) && free(p, b, net)) return [p, b];
      return null;
    }
    return { add, direct, free, inside, full: () => budget < 0 };
  }

  // Binary heap by estimated remaining length, including a small bend cost.
  class Queue {
    constructor() { this.items = []; }
    push(item) {
      const a = this.items;
      let i = a.length;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (a[p].f <= item.f) break;
        a[i] = a[p];
        i = p;
      }
      a[i] = item;
    }
    pop() {
      const a = this.items, first = a[0], last = a.pop();
      if (a.length) {
        let i = 0;
        while (i * 2 + 1 < a.length) {
          let j = i * 2 + 1;
          if (j + 1 < a.length && a[j + 1].f < a[j].f) j++;
          if (a[j].f >= last.f) break;
          a[i] = a[j];
          i = j;
        }
        a[i] = last;
      }
      return first;
    }
  }

  function search(ctx, grid, a, b) {
    const { step, stride } = ctx;
    const best = new Map([[0, 0]]), queue = new Queue();
    queue.push({ p: a, i: 0, j: 0, g: 0, f: 0, dir: -1, prev: null });
    let budget = 24000;
    while (queue.items.length && --budget >= 0 && --ctx.left >= 0) {
      const cur = queue.pop();
      if (cur.g > best.get(cur.i + stride * cur.j)) continue;
      if (distance(cur.p, b) <= step * 2) {
        const tail = grid.direct(cur.p, b, a.net);
        if (tail) {
          const points = [];
          for (let node = cur; node; node = node.prev) points.push(node.p);
          return points.reverse().concat(tail);
        }
      }
      for (let dir = 0; dir < 8; dir++) {
        const turn = cur.dir < 0 ? 0 : Math.min(Math.abs(cur.dir - dir), 8 - Math.abs(cur.dir - dir));
        if (turn >= 4) continue;
        const i = cur.i + directions[dir][0], j = cur.j + directions[dir][1];
        const key = i + stride * j;
        const g = cur.g + (dir % 2 ? Math.SQRT2 : 1) + turn * 1.5;
        if (best.get(key) <= g) continue;
        const p = { x: round(a.x + step * i), y: round(a.y + step * j) };
        if (!grid.inside(p) || !grid.free(cur.p, p, a.net, true)) continue;
        best.set(key, g);
        queue.push({ i, j, p, dir, g, f: g + 1.08 * octile(p, b) / step, prev: cur });
      }
    }
    return null;
  }

  function simplify(points) {
    const out = [];
    for (const p of points) {
      const a = out[out.length - 2], b = out[out.length - 1];
      if (b && distance(p, b) < 1e-7) continue;
      if (a && Math.sign(b.x - a.x) === Math.sign(p.x - b.x) &&
          Math.sign(b.y - a.y) === Math.sign(p.y - b.y)) out.pop();
      out.push(p);
    }
    return out;
  }

  // A single offset run often clears a row of header pads in two bends.
  // Look near the centerline before a grid search adds short zigzags.
  function parallelRun(grid, a, b, step) {
    const horizontal = Math.abs(b.x - a.x) > Math.abs(b.y - a.y);
    const u = horizontal ? 'x' : 'y', v = horizontal ? 'y' : 'x';
    const sign = Math.sign(b[u] - a[u]);
    const center = (a[v] + b[v]) / 2;
    for (let i = 0; i <= 32; i++) {
      const line = round(center + Math.ceil(i / 2) * step * (i % 2 ? -1 : 1));
      const start = { [u]: round(a[u] + sign * Math.abs(a[v] - line)), [v]: line };
      const end = { [u]: round(b[u] - sign * Math.abs(b[v] - line)), [v]: line };
      if (sign * (end[u] - start[u]) <= 0 || !grid.inside(start) || !grid.inside(end)) continue;
      if (grid.free(a, start, a.net) && grid.free(end, b, a.net) && grid.free(start, end, a.net))
        return [a, start, end, b];
    }
    return null;
  }

  function route(board, model, width, links, ctx) {
    const tracks = [];
    const grid = copper(board, model, width, ctx.step);
    let segments = (board.tracks || []).reduce((n, t) => n + 1 + t.via.length, 0);
    for (const { a, b } of links) {
      if (grid.full() || tracks.length + (board.tracks?.length || 0) >= 3000 || segments >= 8000) break;
      if (!a.net || a.net !== b.net || !grid.inside(a) || !grid.inside(b) || distance(a, b) < 1e-7) continue;
      const direct = grid.direct(a, b, a.net);
      const path = direct ? [a, ...direct] :
        parallelRun(grid, a, b, ctx.step) || search(ctx, grid, a, b);
      if (!path) continue;
      const pts = simplify(path);
      if (segments + pts.length - 1 > 8000) continue;
      // Recheck the final rounded geometry against every obstacle.
      if (pts.some((p, i) => i > 0 && !grid.free(pts[i - 1], p, a.net))) continue;
      for (let i = 1; i < pts.length; i++) grid.add(pts[i - 1], pts[i], width, a.net);
      tracks.push({ a: a.key, b: b.key, via: pts.slice(1, -1).map(p => [p.x, p.y]), width });
      segments += pts.length - 1;
    }
    return tracks;
  }

  pcb.autoRoute = function (board, model, width = .4) {
    if (!Number.isFinite(width) || width < .2 || width > 3 || !model.missing.length) return [];
    // 10 mil on typical boards. Cap the grid and search work for large or
    // unroutable layouts. A second click can continue from accepted tracks.
    const step = Math.max(.254, Math.ceil(Math.max(board.width, board.height)) / 1000);
    const ctx = { step, stride: Math.ceil(board.width / step) + 2, left: 140000 };
    const sorted = model.missing.slice().sort((u, v) => distance(u.a, u.b) - distance(v.a, v.b)).slice(0, 256);
    const first = route(board, model, width, sorted, ctx);
    if (first.length === sorted.length || sorted.length > 80 || ctx.left < 10000) return first;
    // A greedy single-layer route can fence off later pads. Try a different
    // ordering and grid origin without ripping up the user's existing traces.
    const alternate = sorted.reverse().map(({ a, b }) => ({ a: b, b: a }));
    const second = route(board, model, width, alternate, ctx);
    return second.length > first.length ? second : first;
  };
})(window.CS.pcb);
