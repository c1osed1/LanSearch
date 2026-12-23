(() => {
  'use strict';
  if (window.top !== window || window.__lgsThushimaBoot) return;
  window.__lgsThushimaBoot = true;

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) resolve({ ok: false });
          else resolve(response || { ok: false });
        });
      } catch (_) {
        resolve({ ok: false });
      }
    });
  }

  function mark() {
    document.documentElement.dataset.lgsThushima = '1';
    try { sessionStorage.setItem('lgsThushima', '1'); } catch (_) {}
  }

  async function boot() {
    const state = await send({ type: 'THUSHIMA_STATE' });
    if (!state.enabled) {
      try {
        sessionStorage.setItem('lgsThushima', '0');
        localStorage.removeItem('lgsThushima');
      } catch (_) {}
      return;
    }
    try { localStorage.setItem('lgsThushima', '1'); } catch (_) {}
    mark();
    try { window.stop(); } catch (_) {}

    const page = await send({
      type: 'THUSHIMA_HTML',
      path: location.pathname || '/',
      search: location.search || '',
    });
    if (!page.ok || !page.html) return;

    try {
      localStorage.setItem('pass_api_base', location.origin);
    } catch (_) {}

    document.open();
    document.write(page.html);
    document.close();
    mark();
  }

  boot();
})();
