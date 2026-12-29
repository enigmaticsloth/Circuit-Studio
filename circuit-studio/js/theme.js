'use strict';
// 在載入樣式前讀取偏好。切換只改介面，不重畫電路或觸發專案儲存。
(function () {
  const root = document.documentElement;
  const bridge = window.webkit?.messageHandlers?.csProject;
  let saved = window.__CS_NATIVE_THEME;
  if (!saved) {
    try { saved = localStorage.getItem('cs-theme'); } catch {}
  }
  root.dataset.theme = saved === 'dark' ? 'dark' : 'light';

  document.addEventListener('DOMContentLoaded', () => {
    const button = document.getElementById('btnTheme');
    function updateButton() {
      const dark = root.dataset.theme === 'dark';
      button.title = dark ? 'Switch to light mode' : 'Switch to dark mode';
      button.setAttribute('aria-pressed', String(dark));
    }
    button.onclick = () => {
      const theme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      root.dataset.theme = theme;
      updateButton();
      const warn = () => window.CS.ui.toast('Theme changed. Could not save your preference.');
      if (bridge) bridge.postMessage({ action: 'theme', theme }).catch(warn);
      else {
        try { localStorage.setItem('cs-theme', theme); } catch { warn(); }
      }
    };
    updateButton();
  });
})();
