'use strict';
/* Gerber X2：mm，4.6 固定位數，板左下角為原點，俯視不鏡射。
   銅箔與阻焊開窗由同一組圓形焊盤產生，Excellon 使用公制明示小數點。 */
(function (CS) {
  const pcb = CS.pcb;
  function plot(board, fn, flashes, lines) {
    const apertures = new Map();
    const tool = d => {
      if (!apertures.has(d)) apertures.set(d, apertures.size + 10);
      return apertures.get(d);
    };
    const commands = ['G01*'];
    let selected;
    function select(d) {
      if (selected === d) return;
      selected = d;
      commands.push('D' + tool(d) + '*');
    }
    const point = p => 'X' + Math.round(p.x * 1e6) + 'Y' + Math.round((board.height - p.y) * 1e6);
    for (const pad of flashes) {
      select(pad.diameter);
      commands.push(point(pad) + 'D03*');
    }
    for (const line of lines) {
      select(line.width);
      commands.push(point(line.a) + 'D02*', point(line.b) + 'D01*');
    }
    return [
      'G04 Circuit Studio*', '%TF.GenerationSoftware,Circuit Studio,Circuit Studio,1.1*%',
      '%TF.FileFunction,' + fn + '*%',
      ...(fn.startsWith('Profile') ? [] : ['%TF.FilePolarity,' + (fn.startsWith('Soldermask') ? 'Negative' : 'Positive') + '*%']),
      '%FSLAX46Y46*%', '%MOMM*%', '%LPD*%',
      ...Array.from(apertures, ([d, id]) => '%ADD' + id + 'C,' + d.toFixed(5) + '*%'),
      ...commands, 'M02*', ''
    ].join('\n');
  }

  function drill(board, pads) {
    const groups = new Map();
    for (const pad of pads) {
      if (!groups.has(pad.drill)) groups.set(pad.drill, []);
      groups.get(pad.drill).push(pad);
    }
    const output = ['M48', '; #@! TF.FileFunction,Plated,1,2,PTH', 'METRIC'];
    let i = 0;
    for (const d of groups.keys()) output.push('T' + (++i) + 'C' + d.toFixed(4));
    output.push('%', 'G90', 'G05');
    i = 0;
    for (const group of groups.values()) {
      output.push('T' + (++i));
      for (const p of group) output.push('X' + p.x.toFixed(5) + 'Y' + (board.height - p.y).toFixed(5));
    }
    return output.concat('M30', '').join('\n');
  }

  pcb.fabrication = function (layout) {
    const board = pcb.validate(layout);
    const { pads, segments, errors, missing } = pcb.inspect(board);
    if (errors.length || missing.length)
      throw new Error('Complete routing and resolve PCB issues before exporting Gerbers.' +
        (errors.length ? ' ' + errors[0] : ''));
    const corners = [[0, 0], [board.width, 0], [board.width, board.height], [0, board.height]]
      .map(([x, y]) => ({ x, y }));
    const profile = corners.map((a, i) => ({ a, b: corners[(i + 1) % 4], width: 0.05 }));
    const mask = pads.map(p => ({ ...p, diameter: p.diameter + 0.10 }));
    return new Map([
      ['circuit-F_Cu.gbr', plot(board, 'Copper,L1,Top', pads, [])],
      ['circuit-B_Cu.gbr', plot(board, 'Copper,L2,Bot', pads, segments)],
      ['circuit-F_Mask.gbr', plot(board, 'Soldermask,Top', mask, [])],
      ['circuit-B_Mask.gbr', plot(board, 'Soldermask,Bot', mask, [])],
      ['circuit-Edge_Cuts.gbr', plot(board, 'Profile,NP', [], profile)],
      ['circuit-PTH.drl', drill(board, pads)]
    ]);
  };
})(window.CS);
