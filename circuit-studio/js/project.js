'use strict';
/* 一扇視窗只有一份使用中的專案。正式儲存、復原用草稿、畫布復原紀錄各自獨立。 */
(function (CS) {
  const project = CS.project = {};
  const $ = id => document.getElementById(id);
  const native = window.webkit?.messageHandlers?.csProject;
  const send = (action, data = {}) => native.postMessage({ action, ...data });
  const draftKey = 'cs-autosave';
  const picker = extensions => ({ types: [
    { description: 'Circuit Studio Project', accept: { 'application/json': extensions } }
  ] });
  let name = '', handle = null, baseline = '', dirty = false, busy = false;
  let recovery = null, ownsDraft = false, draftStatus = '', draftTicket = 0, codeTimer;
  let lastTitle = '';

  function updateStatus() {
    const label = name || 'Untitled';
    const title = (dirty ? '● ' : '') + label;
    $('projectName').textContent = title;
    $('projectName').title = label;
    $('projectName').classList.toggle('dirty', dirty);
    $('btnRecover').hidden = !recovery;
    $('saveState').className = draftStatus === 'failed' ? 'error' : dirty ? 'dirty' : '';
    $('saveState').textContent = draftStatus === 'failed' ? 'Draft save failed. Save the project manually.' :
      dirty ? (draftStatus === 'ok' ? 'Unsaved · Draft saved' : 'Unsaved') : '';
    if (title !== lastTitle) {
      document.title = title + ' — Circuit Studio';
      if (native) send('title', { name: label, dirty }).catch(console.warn);
      lastTitle = title;
    }
  }

  // 原生版以磁碟寫入結果為準。清除草稿時也清掉舊版留下的 WebView 快取。
  async function writeDraft(value) {
    const ticket = ++draftTicket;
    try {
      if (native) {
        await send('draft', { value });
        try { localStorage.removeItem(draftKey); } catch {}
      } else if (value === null) localStorage.removeItem(draftKey);
      else localStorage.setItem(draftKey, value);
      if (ticket === draftTicket) draftStatus = value === null ? '' : 'ok';
    } catch {
      if (ticket === draftTicket) draftStatus = 'failed';
    }
    updateStatus();
  }

  function releaseDraft() {
    clearTimeout(codeTimer);
    codeTimer = null;
    if (!ownsDraft) return;
    ownsDraft = false;
    // 如果這次編輯的是別份專案，之前尚未取用的草稿仍可在下次啟動時復原。
    return writeDraft(recovery);
  }

  function flushCode() {
    if (!codeTimer) return;
    clearTimeout(codeTimer);
    codeTimer = null;
    project.changed();
  }

  project.changed = function () {
    clearTimeout(codeTimer);
    codeTimer = null;
    $('canvasHint').hidden = CS.state.comps.length > 0 || !!$('codeEditor').value;
    const snapshot = CS.serialize();
    dirty = snapshot !== baseline;
    if (dirty) {
      ownsDraft = true;
      draftStatus = 'pending';
      writeDraft(snapshot);
    } else releaseDraft();
    updateStatus();
  };

  function editedCode() {
    CS.sim.clearResolvedError();
    $('canvasHint').hidden = CS.state.comps.length > 0 || !!$('codeEditor').value;
    dirty = true;
    draftStatus = 'pending';
    updateStatus();
    clearTimeout(codeTimer);
    codeTimer = setTimeout(flushCode, 250);
  }

  // 使用原生 dialog 維持焦點。舊版 WebKit 以相同按鈕與鍵盤操作代替。
  function ask(title, detail, accept, discard = false) {
    const dialog = $('projectDialog'), previous = document.activeElement;
    $('dialogTitle').textContent = title;
    $('dialogText').textContent = detail;
    $('dialogAccept').textContent = accept;
    $('dialogDiscard').hidden = !discard;
    return new Promise(resolve => {
      const fallback = !dialog.showModal;
      function finish(result) {
        if (fallback) {
          dialog.removeAttribute('open');
          dialog.classList.remove('fallback');
          dialog.open = false;
        } else dialog.close();
        dialog.oncancel = dialog.onkeydown = null;
        previous?.focus({ preventScroll: true });
        resolve(result);
      }
      $('dialogCancel').onclick = () => finish('cancel');
      $('dialogAccept').onclick = () => finish('accept');
      $('dialogDiscard').onclick = () => finish('discard');
      dialog.oncancel = e => { e.preventDefault(); finish('cancel'); };
      if (fallback) {
        dialog.open = true;
        dialog.setAttribute('open', '');
        dialog.classList.add('fallback');
        dialog.onkeydown = e => {
          if (e.key === 'Escape') { e.preventDefault(); finish('cancel'); }
          if (e.key === 'Tab') {
            const buttons = [...dialog.querySelectorAll('button:not([hidden])')];
            const index = buttons.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1);
            e.preventDefault();
            buttons[(index + buttons.length) % buttons.length].focus();
          }
        };
      } else dialog.showModal();
      $('dialogCancel').focus();
    });
  }

  // 不讓同一時刻的兩次開檔、匯入或關閉交錯完成。
  async function perform(action) {
    if (busy) return false;
    busy = true;
    try {
      const current = document.activeElement;
      if (current?.closest('#propPanel')) current.blur();
      CS.editor.cancelInteraction();
      flushCode();
      return await action();
    } catch (e) {
      if (e.name !== 'AbortError') CS.ui.toast(e.message || String(e));
      return false;
    } finally { busy = false; }
  }

  async function save(asNew) {
    const text = CS.serialize(), suggestedName = (name.replace(/\.(json|cstudio)$/i, '') || 'Untitled') + '.cstudio';
    // 第一次儲存舊版 .json 一律另存，保留原始檔。
    if (/\.json$/i.test(name)) asNew = true;
    try {
      if (native) {
        const result = await send('save', { text, suggestedName, asNew });
        if (!result) return false;
        name = result.name;
      } else if (window.showSaveFilePicker) {
        const file = !asNew && handle ? handle :
          await window.showSaveFilePicker({ ...picker(['.cstudio']), suggestedName });
        const writable = await file.createWritable();
        await writable.write(text);
        await writable.close();
        handle = file;
        name = file.name;
      } else {
        CS.dl(suggestedName, text, 'application/json');
        const answer = await ask('Did the download finish?', 'Check your downloads for “' +
          suggestedName + '”. If the file is missing, choose Cancel to keep your changes marked as unsaved.', 'Downloaded');
        if (answer !== 'accept') return false;
        name = suggestedName;
      }
    } catch (e) {
      if (e.name !== 'AbortError') CS.ui.toast('Save failed. Try again or choose Save As. ' + (e.message || e));
      return false;
    }
    baseline = text;
    dirty = CS.serialize() !== text;
    if (!dirty) await releaseDraft();
    updateStatus();
    CS.ui.toast(dirty ? 'New changes were made while saving. Save again.' : 'Saved “' + name + '”');
    return !dirty;
  }

  async function canLeave() {
    flushCode();
    if (!dirty) return true;
    const answer = await ask('Save changes to “' + (name || 'Untitled') + '”?',
      'If you discard these changes, you cannot recover them.', 'Save', true);
    if (answer === 'accept') return save(false);
    return answer === 'discard';
  }

  async function switchTo(source, options = {}) {
    // 驗證先於離開確認。讀取或驗證失敗時，連執行中的模擬也維持原狀。
    let parsed;
    try { parsed = CS.parseProject(source); }
    catch (e) { CS.ui.toast('Could not open the file. Your project is unchanged. ' + e.message); return false; }
    if (options.imported && await ask('Import “' + options.sourceName + '”?',
      CS.exchange.report(options.warnings,
        parsed.comps.length + (parsed.comps.length === 1 ? ' part' : ' parts') +
        ' · ' + parsed.wires.length + (parsed.wires.length === 1 ? ' wire' : ' wires') +
        (parsed.code ? ' · Includes code' : '') + '\nSave the imported design as a new project. The original file will stay unchanged.'), 'Import') !== 'accept') return false;
    const hadChanges = dirty;
    if (!await canLeave()) return false;
    // 若重新開啟的正好是剛才存回的檔案，不可再套用儲存前讀到的舊內容。
    const justSaved = hadChanges && !dirty;
    let sameFile = false;
    if (native) {
      const result = await send('activate', { opened: !!options.nativeFile });
      sameFile = result.sameFile;
    } else if (justSaved && handle && options.handle) {
      sameFile = handle === options.handle || await handle.isSameEntry(options.handle);
    }
    if (justSaved && sameFile) parsed = CS.parseProject(baseline);
    await CS.sim.stopAndWait();
    await releaseDraft();
    CS.pcb.close();
    CS.schematic.close();
    CS.ui.resetSearch();
    await CS.sim.reset();
    const { code, ...state } = parsed;
    CS.state = state;
    CS.netIndex = null;
    $('codeEditor').value = code;
    $('codeEditor').scrollTop = $('codeEditor').scrollLeft = 0;
    $('codeEditor').setSelectionRange(0, 0);
    document.querySelector('.tab[data-tab="props"]').click();
    $('tab-props').scrollTop = $('tab-code').scrollTop = 0;
    CS.editor.resetProject();
    name = options.name || '';
    handle = options.handle || null;
    dirty = !!(options.recovered || options.imported);
    baseline = dirty ? null : CS.serialize();
    if (options.recovered) recovery = null;
    if (dirty) project.changed();
    updateStatus();
    $('canvas').focus({ preventScroll: true });
    CS.ui.toast(options.message || 'Opened “' + name + '”');
    return true;
  }

  function readText(file) {
    if (file.text) return file.text();
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('Could not read the file. Your project is unchanged.'));
      reader.readAsText(file);
    });
  }

  async function importDesign(files) {
    const { project, warnings } = await CS.exchange.convert(files);
    const sourceName = files.find(f => !/\.ino$/i.test(f.name))?.name || files[0].name;
    return switchTo(project, { imported: true, sourceName, warnings,
      message: 'Imported “' + sourceName + '”. Save it as a new project.' });
  }
  project.importDesign = files => perform(() => importDesign(files));
  project.exportDesign = format => perform(() => CS.exchange.download(format, ask));
  project.confirm = (title, detail, label) => perform(async () => await ask(title, detail, label) === 'accept');

  async function openText(text, options) {
    if (/\.json$/i.test(options.name) && CS.exchange.isExternal(text))
      return importDesign([{ name: options.name, text: async () => text }]);
    return switchTo(text, options);
  }
  async function openFile(file, fileHandle) {
    return openText(await readText(file), { name: file.name, handle: fileHandle });
  }

  project.openIncoming = () => perform(async () => {
    const file = await send('incoming');
    return !!file && openText(file.text, { name: file.name, nativeFile: true });
  });
  CS.ui.openProject = () => perform(async () => {
    if (native) {
      const file = await send('open');
      return !!file && openText(file.text, { name: file.name, nativeFile: true });
    }
    if (window.showOpenFilePicker) {
      const [file] = await window.showOpenFilePicker(picker(['.cstudio', '.json']));
      return openFile(await file.getFile(), file);
    }
    $('fileOpen').click();
  });
  CS.ui.newProject = () => perform(() => switchTo({ seq: 1, comps: [], wires: [], code: '' },
    { message: 'New project created' }));
  CS.ui.saveProject = (asNew = false) => perform(() => save(asNew));
  project.demo = () => perform(() => switchTo(CS.demoProject(), { message: 'Blink example loaded' }));
  project.requestClose = () => perform(async () => {
    if (!await canLeave()) return false;
    await releaseDraft();
    return true;
  });

  async function replaceCode(text, label) {
    if (CS.sim.isRunning()) return false;
    const editor = $('codeEditor');
    if (editor.value.trim() && text !== editor.value &&
        await ask('Replace the current sketch?', 'Loading “' + label + '” will replace the code and keep your circuit.', 'Replace') !== 'accept')
      return false;
    if (CS.sim.isRunning()) return false;
    editor.value = text;
    CS.sim.clearResolvedError();
    project.changed();
    document.querySelector('.tab[data-tab="code"]').click();
    CS.ui.toast('Loaded “' + label + '”');
    return true;
  }
  project.replaceCode = (text, label) => perform(() => replaceCode(text, label));
  project.importCode = file => perform(async () => replaceCode(await readText(file), file.name));

  project.init = function () {
    $('codeEditor').value = '';
    CS.editor.resetProject();
    baseline = CS.serialize();
    recovery = window.__CS_NATIVE_AUTOSAVE || null;
    if (!recovery) {
      try { recovery = localStorage.getItem(draftKey); } catch {}
    }
    updateStatus();
    $('btnNew').onclick = CS.ui.newProject;
    $('btnOpen').onclick = CS.ui.openProject;
    $('btnSave').onclick = () => CS.ui.saveProject();
    $('btnSaveAs').onclick = () => CS.ui.saveProject(true);
    $('btnRecover').onclick = () => perform(() => switchTo(recovery,
      { recovered: true, message: 'Draft recovered. Save it as a project.' }));
    $('fileOpen').onchange = e => {
      const file = e.target.files[0];
      e.target.value = '';
      if (file) perform(() => openFile(file));
    };
    $('codeEditor').addEventListener('input', editedCode);
    $('codeEditor').addEventListener('blur', flushCode);
    document.addEventListener('visibilitychange', () => { if (document.hidden) flushCode(); });
    window.addEventListener('pagehide', flushCode);
    if (!native) window.addEventListener('beforeunload', e => {
      flushCode();
      if (dirty) { e.preventDefault(); e.returnValue = ''; }
    });
  };
})(window.CS);
