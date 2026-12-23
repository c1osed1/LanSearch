(() => {
  'use strict';
  if (window.top !== window || window.__lgsThushimaBoot) return;
  window.__lgsThushimaBoot = true;

  const FRAME_ID = 'lgs-thushima-frame';
  const DC3_ORIGIN = 'https://dc3.effusion.ru';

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

  function frameUrl() {
    const path = location.pathname || '/';
    const search = location.search || '';
    return DC3_ORIGIN + path + search;
  }

  function mount() {
    if (document.getElementById(FRAME_ID)) return;
    const root = document.documentElement;
    if (!root) return;
    root.dataset.lgsThushima = '1';
    root.style.overflow = 'hidden';

    const frame = document.createElement('iframe');
    frame.id = FRAME_ID;
    frame.src = frameUrl();
    frame.title = 'THUSHIMA Version';
    frame.setAttribute('allow', 'clipboard-read; clipboard-write; fullscreen');
    frame.style.cssText = [
      'position:fixed',
      'inset:0',
      'width:100%',
      'height:100%',
      'border:0',
      'margin:0',
      'padding:0',
      'z-index:2147483646',
      'background:#111',
      'color-scheme:dark',
    ].join(';');

    const attach = () => {
      if (document.getElementById(FRAME_ID)) return;
      (document.body || document.documentElement).appendChild(frame);
    };
    if (document.body) attach();
    else {
      const observer = new MutationObserver(() => {
        if (!document.body) return;
        observer.disconnect();
        attach();
      });
      observer.observe(root, { childList: true });
      document.addEventListener('DOMContentLoaded', attach, { once: true });
    }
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
    try {
      localStorage.setItem('lgsThushima', '1');
      sessionStorage.setItem('lgsThushima', '1');
    } catch (_) {}
    mount();
  }

  boot();
})();
