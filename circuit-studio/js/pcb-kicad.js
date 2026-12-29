'use strict';
// KiCad 9 board export. The in-board footprint holds the actual round through-hole
// lands from our PCB editor. Library names identify their intended replacements.
(function (CS) {
  const pcb = CS.pcb;
  const q = value => JSON.stringify(String(value).replace(/[\x00-\x1f\x7f]/g, ' '));
  const mm = value => Number(value.toFixed(6));
  const pos = p => mm(p.x) + ' ' + mm(p.y);
  const uuid = (...keys) => '(uuid ' + q(CS.schematic.kicadPartId(':pcb:' + JSON.stringify(keys))) + ')';
  // KiCad assigns independent names even to pins with an explicit no-connect flag.
  const netName = p => p.net || `unconnected-(${p.ref}-${p.name === p.pad ? '' : p.name + '-'}Pad${p.pad})`;
  const layers = `  (layers
    (0 "F.Cu" signal) (2 "B.Cu" signal)
    (9 "F.Adhes" user "F.Adhesive") (11 "B.Adhes" user "B.Adhesive")
    (13 "F.Paste" user) (15 "B.Paste" user)
    (5 "F.SilkS" user "F.Silkscreen") (7 "B.SilkS" user "B.Silkscreen")
    (1 "F.Mask" user) (3 "B.Mask" user)
    (17 "Dwgs.User" user "User.Drawings") (19 "Cmts.User" user "User.Comments")
    (21 "Eco1.User" user "User.Eco1") (23 "Eco2.User" user "User.Eco2")
    (25 "Edge.Cuts" user) (27 "Margin" user)
    (31 "F.CrtYd" user "F.Courtyard") (29 "B.CrtYd" user "B.Courtyard")
    (35 "F.Fab" user) (33 "B.Fab" user))`;

  function footprint(piece, netCode, name) {
    const { id, ref, value, pads } = piece;
    const library = !netCode;
    // The standard libraries anchor the part at pad 1. The displays and keypad
    // use single-row headers oriented horizontally on our board, vertically in KiCad.
    const anchor = pads[0];
    const horizontal = ['lcd1602', 'lcd2004', 'keypad'].includes(piece.c.type);
    const angle = ((horizontal ? 90 : 0) - piece.angle + 360) % 360;
    const rotation = angle === 270 ? -90 : angle;
    const local = (x, y) => CS.rotP(x - anchor.x, y - anchor.y, angle).map(mm).join(' ');
    const describe = library ? '(version 20241229) (generator "CircuitStudio")' : '';
    const placement = library ? '' : `${uuid(id, 'footprint')} (at ${pos(anchor)} ${rotation})`;
    const field = (key, text, y, show) => {
      const p = local(piece.x, y);
      return `    (property ${q(key)} ${q(text)} (at ${p} 0) (layer "${show ? 'F.SilkS' : 'F.Fab'}")` +
        `${show ? '' : ' (hide yes)'} ${uuid(id, key)} (effects (font (size 1 1) (thickness 0.15))))`;
    };
    const lines = [
      `  (footprint ${q(name)} ${describe} (layer "F.Cu") ${placement}`,
      '    (descr "Circuit Studio round through-hole lands. Verify against the physical part before fabrication.")',
      field('Reference', library ? 'REF**' : ref, piece.y - piece.h / 2 - 1.1, true),
      field('Value', library ? name : value, piece.y + piece.h / 2 + 1.1, false),
      library ? '' : `    (path ${q('/' + CS.schematic.kicadPartId(id))}) (sheetname "/") (sheetfile "circuit.kicad_sch")`,
      '    (attr through_hole)'
    ];
    const start = local(piece.x - piece.w / 2, piece.y - piece.h / 2);
    const end = local(piece.x + piece.w / 2, piece.y + piece.h / 2);
    lines.push(`    (fp_rect (start ${start}) (end ${end}) (stroke (width 0.1) (type solid))` +
      ` (fill no) (layer "F.Fab") ${uuid(id, 'body')})`);
    for (const pad of pads) {
      const net = library ? '' : ` (net ${netCode.get(netName(pad))} ${q(netName(pad))})` +
        ` (pinfunction ${q(pad.name)}) (pintype ${q(pad.net ? 'passive' : 'passive+no_connect')})`;
      const dia = mm(pad.diameter);
      lines.push(`    (pad ${q(pad.pad)} thru_hole circle (at ${local(pad.x, pad.y)} ${library ? 0 : rotation})` +
        ` (size ${dia} ${dia}) (drill ${mm(pad.drill)}) (layers "*.Cu" "*.Mask") (remove_unused_layers no)` +
        `${net} ${uuid(id, 'pad', pad.id)})`);
    }
    return lines.concat('  )').join('\n');
  }

  function checked(input) {
    const board = pcb.validate(input);
    const { pieces, pads, segments, invalidTracks } = pcb.inspect(board);
    const confirmed = new Set(board.placements.filter(p => p.header).map(p => p.id));
    const unknown = pieces.filter(p => p.header && !confirmed.has(p.id));
    if (unknown.length) throw new Error('Confirm the external headers for ' + unknown.map(p => p.ref).join(', ') + ' before exporting.');
    if (invalidTracks.length) throw new Error('Some traces no longer connect to their original pads. Remove those traces before exporting.');
    return { board, pieces, pads, segments };
  }

  function writeBoard({ board, pieces, pads, segments }, footprints) {
    const netCode = new Map();
    for (const pad of pads) {
      const name = netName(pad);
      if (!netCode.has(name)) netCode.set(name, netCode.size + 1);
    }
    const lines = [
      '(kicad_pcb (version 20241229) (generator "CircuitStudio")',
      '  (general (thickness 1.6)) (paper "A4")', layers,
      '  (setup (pad_to_mask_clearance 0.05) (allow_soldermask_bridges_in_footprints no)' +
        ` (aux_axis_origin 0 ${mm(board.height)}))`,
      '  (net 0 "")'
    ];
    for (const [name, index] of netCode) lines.push(`  (net ${index} ${q(name)})`);
    for (const piece of pieces) {
      const name = footprints?.get(piece.id) || piece.footprint || 'CircuitStudio:' + localName(piece);
      lines.push(footprint(piece, netCode, name));
    }
    lines.push(`  (gr_rect (start 0 0) (end ${mm(board.width)} ${mm(board.height)})` +
      ` (stroke (width 0.05) (type solid)) (fill no) (layer "Edge.Cuts") ${uuid('outline')})`);
    segments.forEach(({ a, b, width, net }, i) => {
      if (pos(a) === pos(b)) return;
      lines.push(`  (segment (start ${pos(a)}) (end ${pos(b)}) (width ${mm(width)})` +
        ` (layer "B.Cu") (net ${netCode.get(net)}) ${uuid('segment', i)})`);
    });
    return lines.concat(')', '').join('\n');
  }

  const localName = p => (p.header ? 'External_' : '') + p.c.type + '_' + p.ref;
  pcb.kicad = input => writeBoard(checked(input));

  // Project exports embed matching local libraries rather than relying on the
  // user's KiCad installation to have our exact lands or alternative headers.
  pcb.kicadProject = function (input) {
    const model = checked(input);
    const names = new Map(model.pieces.map(p => [p.id, 'CircuitStudio:' + localName(p)]));
    const files = CS.schematic.exportKicadProject(names);
    files['circuit.kicad_pcb'] = writeBoard(model, names);
    files['fp-lib-table'] = '(fp_lib_table (version 7)\n' +
      '  (lib (name "CircuitStudio")(type "KiCad")(uri "${KIPRJMOD}/CircuitStudio.pretty")' +
      '(options "")(descr "Circuit Studio project footprints"))\n)\n';
    for (const piece of model.pieces) {
      const name = localName(piece);
      files['CircuitStudio.pretty/' + name + '.kicad_mod'] = footprint(piece, null, name).trim() + '\n';
    }
    return files;
  };
})(window.CS);
