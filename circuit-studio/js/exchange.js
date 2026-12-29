'use strict';
(function (CS) {
  const $ = id => document.getElementById(id);
  const code = () => $('codeEditor').value;
  const api = CS.exchange = {};
  const read = async file => {
    if (!file.text) {
      const reader = new FileReader();
      return new Promise((resolve, reject) => {
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(new Error('Could not read the file. Select it again.'));
        reader.readAsText(file);
      });
    }
    return file.text();
  };
  function identify(text) {
    let root;
    try { root = JSON.parse(text.replace(/^\uFEFF/, '')); } catch { return ''; }
    if (!root || typeof root !== 'object') return '';
    if (root.app === 'circuit-studio' || Array.isArray(root.comps)) return 'project';
    if (Array.isArray(root.parts) && Array.isArray(root.connections)) return 'wokwi';
    if (root.shape || root.dataStr || root.schematics || root.head?.docType) return 'easyeda';
    return '';
  }
  api.isExternal = text => ['wokwi', 'easyeda'].includes(identify(text));
  api.report = (warnings, detail) => {
    const issues = [...new Set(warnings || [])];
    return [detail, ...issues.slice(0, 50).map(x => '• ' + x),
      issues.length > 50 ? (issues.length - 50) + ' more warnings' : ''].filter(Boolean).join('\n');
  };
  async function readWokwiZip(bytes) {
    const entries = await CS.zip.read(bytes);
    const names = [...entries.keys()].filter(k => !k.startsWith('__MACOSX/'));
    const diagrams = names.filter(n => /(^|\/)diagram\.json$/i.test(n));
    if (diagrams.length !== 1) throw new Error('The Wokwi ZIP must contain exactly one diagram.json file.');
    const inos = names.filter(n => /\.ino$/i.test(n));
    if (inos.length > 1) throw new Error('This project contains multiple .ino files. Unzip it and select the diagram and main sketch.');
    const decode = key => new TextDecoder().decode(entries.get(key));
    const result = await CS.wokwi.import(decode(diagrams[0]), inos.length ? decode(inos[0]) : '');
    if (names.some(n => /\.(cpp|c|h|hpp|txt|toml)$/i.test(n)))
      result.warnings.push('Only the diagram and one .ino will be imported. Libraries, other code, and settings will be skipped.');
    return result;
  }

  api.convert = async files => {
    if (files.some(f => f.size > 48 * 1024 * 1024)) throw new Error('Choose a file smaller than 48 MB.');
    const design = files.filter(f => !/\.ino$/i.test(f.name)), ino = files.find(f => /\.ino$/i.test(f.name));
    if (design.length !== 1 || files.length > 2) throw new Error('Select one design file. For Wokwi, you can include one .ino sketch.');
    const file = design[0], ext = file.name.split('.').pop().toLowerCase();
    if (ino && ext !== 'json') throw new Error('Only Wokwi diagrams can be imported alongside an .ino sketch.');
    if (ext === 'fzz') return CS.fritzing.import(new Uint8Array(await file.arrayBuffer()));
    if (ext === 'zip') return readWokwiZip(new Uint8Array(await file.arrayBuffer()));
    const text = (await read(file)).replace(/^\uFEFF/, '');
    const type = identify(text);
    if (type === 'wokwi') return CS.wokwi.import(text, ino ? await read(ino) : '');
    if (ino) throw new Error('Select the Wokwi diagram.json file and an .ino sketch.');
    if (type === 'easyeda') return CS.easyeda.import(text);
    if (type === 'project') return { project: JSON.parse(text) };
    throw new Error('Choose a Fritzing .fzz, a Wokwi diagram or ZIP, or an EasyEDA Standard schematic JSON file.');
  };

  api.generate = async format => {
    const sch = CS.schematic;
    let name, data, warnings = [], type = 'application/octet-stream';
    if (format === 'Ino') {
      if (!code().trim()) throw new Error('Add an Arduino sketch in the code editor first.');
      return { name: 'sketch.ino', data: code(), type: 'text/plain', warnings };
    }
    if (!CS.state.comps.length) throw new Error('Add a part to the canvas first.');
    if (format === 'Schematic' || format === 'Netlist' || format === 'KiProject') {
      if (format === 'KiProject') {
        name = 'KiCad.zip';
        const board = CS.state.pcb && CS.pcb.layout(CS.pcb.parts(), CS.state.pcb);
        const files = board ? CS.pcb.kicadProject(board) : sch.exportKicadProject();
        if (board) {
          const { errors, missing } = CS.pcb.inspect(board);
          warnings.push(...errors);
          if (missing.length) warnings.push(missing.length + ' unrouted. You can finish routing in KiCad.');
        }
        data = await CS.zip.write(new Map(Object.entries(files)));
      } else {
        name = format === 'Schematic' ? 'circuit.kicad_sch' : 'circuit.net';
        data = format === 'Schematic' ? sch.exportKicadSchematic() : sch.exportKicadNetlist();
      }
      warnings.push(...sch.exportWarnings);
    } else if (format === 'Wokwi' || format === 'Diagram') {
      const sketch = code();
      ({ data, warnings } = await CS.wokwi.export());
      if (format === 'Wokwi') {
        name = 'Wokwi.zip';
        data = await CS.zip.write(new Map([['diagram.json', data], ['sketch.ino', sketch]]));
      } else name = 'diagram.json';
    } else if (format === 'Easyeda') {
      name = 'circuit-easyeda.json';
      ({ data, warnings } = await CS.easyeda.export());
    } else if (format === 'Fritzing') {
      name = 'circuit.fzz';
      ({ data, warnings } = await CS.fritzing.export());
    } else throw new Error('Unsupported export format.');
    if (name.endsWith('.json')) type = 'application/json';
    return { name, data, warnings, type };
  };
  api.download = async (format, ask) => {
    const { name, data, warnings, type } = await api.generate(format);
    if (warnings?.length && await ask('Review export', api.report(warnings, name + ' has the following conversion limits.'), 'Export anyway') !== 'accept') return false;
    CS.dl(name, data, type);
    return true;
  };
  api.init = function () {
    $('btnImport').onclick = () => $('fileImport').click();
    $('fileImport').onchange = e => {
      const files = Array.from(e.target.files);
      e.target.value = '';
      if (files.length === 1 && /\.ino$/i.test(files[0].name)) CS.project.importCode(files[0]);
      else if (files.length) CS.project.importDesign(files);
    };
    for (const id of ['Wokwi', 'Diagram', 'Fritzing', 'Ino', 'Easyeda', 'Netlist', 'Schematic', 'KiProject'])
      $('out' + id).onclick = () => CS.project.exportDesign(id);
    $('btnSchKicad').onclick = $('outNetlist').onclick;
    $('btnSchFile').onclick = $('outSchematic').onclick;
    $('btnSchPCB').onclick = $('outPCB').onclick = () => CS.pcb.open();
  };
})(window.CS);
