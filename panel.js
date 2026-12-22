// Плавающая панель Lan-Search: тот же popup.html во фрейме, но в закруглённой карточке поверх страницы.
(() => {
  'use strict';
  if (window.top !== window || window.__lgsPanelInit) return;
  window.__lgsPanelInit = true;

  const MARGIN = 12;
  const WIDTH = 380;
  let host = null, frame = null, closing = false;

  function fit(h) {
    if (!host) return;
    const max = Math.max(240, window.innerHeight - MARGIN * 2);
    const height = Math.min(max, Math.max(240, Math.ceil(Number(h) || 0)));
    host.style.height = height + 'px';
  }

  function close() {
    if (!host || closing) return;
    closing = true;
    const el = host;
    el.classList.remove('open');
    const done = () => {
      el.remove();
      if (host === el) { host = null; frame = null; }
      closing = false;
    };
    setTimeout(done, 180);
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('message', onMessage);
  }

  function onOutside(e) {
    if (host && !e.composedPath().includes(host)) close();
  }
  function onKey(e) {
    if (e.key === 'Escape') close();
  }
  function onMessage(e) {
    if (!frame || e.source !== frame.contentWindow) return;
    const d = e.data;
    if (!d || typeof d !== 'object' || !d.lgsPanel) return;
    if (d.lgsPanel === 'size') fit(d.h);
    else if (d.lgsPanel === 'close') close();
  }

  function open() {
    host = document.createElement('div');
    host.id = 'lgs-panel-host';
    host.style.cssText = 'all:initial;position:fixed;top:' + MARGIN + 'px;right:' + MARGIN + 'px;width:' + WIDTH +
      'px;height:560px;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .card {
        position: absolute; inset: 0;
        border-radius: 22px; overflow: hidden; background: #171717;
        box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 24px 64px rgba(0,0,0,.55), 0 6px 18px rgba(0,0,0,.35);
        opacity: 0; transform: translateY(-8px) scale(.985); transform-origin: top right;
        transition: opacity 160ms cubic-bezier(.2,.8,.2,1), transform 160ms cubic-bezier(.2,.8,.2,1);
      }
      :host(.open) .card { opacity: 1; transform: none; }
      iframe { display: block; width: 100%; height: 100%; border: 0; background: #171717; color-scheme: dark; }
    `;
    const card = document.createElement('div');
    card.className = 'card';
    frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL('popup.html');
    frame.setAttribute('title', 'Lan-Search');
    card.append(frame);
    root.append(style, card);
    (document.body || document.documentElement).append(host);
    const opened = host;
    setTimeout(() => { if (host === opened) opened.classList.add('open'); }, 30);
    document.addEventListener('pointerdown', onOutside, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('message', onMessage);
  }

  chrome.runtime.onMessage.addListener((m, sender, reply) => {
    if (!m || m.type !== 'lgsTogglePanel' || sender.id !== chrome.runtime.id) return;
    if (host) close(); else open();
    reply({ ok: true });
  });
})();
