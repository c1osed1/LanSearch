(() => {
  'use strict';
  if (window.top !== window || window.__lgsUpdateBanner) return;
  window.__lgsUpdateBanner = true;

  let host = null;

  function zipName(url) {
    try {
      const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      return /\.zip$/i.test(name) ? name : 'LanSearch.zip';
    } catch (_) {
      return 'LanSearch.zip';
    }
  }

  function dismissKey(data) {
    return String(data.releaseVersion || '') + ':' + String(data.version || '');
  }

  function hide() {
    if (!host) return;
    host.remove();
    host = null;
  }

  function show(data) {
    if (!data || !data.releaseVersion) return;
    try {
      if (sessionStorage.getItem('lgsUpdateBannerDismissed') === dismissKey(data)) return;
    } catch (_) {}

    hide();
    host = document.createElement('div');
    host.id = 'lgs-update-banner-host';
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial; }
      .scrim {
        position: fixed; inset: 0;
        display: grid; place-items: center;
        padding: 24px;
        background: rgba(8, 8, 8, 0.62);
        backdrop-filter: blur(18px);
        -webkit-backdrop-filter: blur(18px);
        font-family: "SF Pro Display", system-ui, -apple-system, "Segoe UI", sans-serif;
        color: #f5f5f5;
        animation: scrim-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
      }
      .card {
        position: relative;
        width: min(420px, 100%);
        overflow: hidden;
        padding: 28px 24px 22px;
        border-radius: 24px;
        background:
          radial-gradient(120% 90% at 0% 0%, rgba(255, 122, 24, 0.46) 0%, rgba(232, 60, 20, 0.16) 42%, transparent 68%),
          radial-gradient(90% 80% at 100% 100%, rgba(220, 50, 40, 0.28) 0%, transparent 64%),
          linear-gradient(180deg, #2a2a2a 0%, #161616 58%, #121212 100%);
        box-shadow: 0 0 0 1px rgba(255,255,255,.08), 0 28px 80px rgba(0,0,0,.55);
        animation: card-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1) both;
      }
      .logo {
        width: 44px; height: 44px; border-radius: 12px; display: block;
        box-shadow: 0 10px 28px rgba(255, 110, 20, 0.22);
      }
      .kicker {
        margin: 18px 0 8px;
        font-size: 11px; font-weight: 700; letter-spacing: 0.08em;
        text-transform: uppercase; color: #ffb070;
      }
      h1 {
        margin: 0;
        font-size: 32px; line-height: 1.05; letter-spacing: -0.035em;
        font-weight: 750; color: #fff;
      }
      .copy {
        margin: 12px 0 0;
        color: rgba(245, 245, 245, 0.72);
        font-size: 14px; line-height: 1.45;
      }
      .versions { display: flex; align-items: center; gap: 8px; margin-top: 18px; }
      .chip {
        min-width: 0; flex: 1;
        padding: 8px 10px; border-radius: 10px;
        background: rgba(255, 255, 255, 0.06);
        box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.06);
      }
      .chip span { display: block; font-size: 10px; color: #8a8a8a; font-weight: 600; }
      .chip strong { display: block; margin-top: 2px; font-size: 14px; color: #fff; }
      .arrow { color: rgba(255,255,255,.38); font-size: 16px; }
      button.download {
        appearance: none; border: 0; cursor: pointer;
        margin-top: 22px; width: 100%; min-height: 48px;
        border-radius: 12px; background: #fff; color: #171717;
        font: inherit; font-size: 15px; font-weight: 700;
        transition: transform 100ms cubic-bezier(0.2, 0.8, 0.2, 1), background 120ms cubic-bezier(0.2, 0.8, 0.2, 1);
      }
      button.download:hover { background: #f3f3f3; }
      button.download:active { transform: scale(0.97); }
      .file { margin: 8px 0 0; text-align: center; color: rgba(245,245,245,.48); font-size: 12px; }
      ol { margin: 18px 0 0; padding: 0; list-style: none; display: grid; gap: 8px; }
      li { display: grid; grid-template-columns: 22px 1fr; gap: 8px; align-items: start; color: rgba(245,245,245,.7); font-size: 13px; line-height: 1.35; }
      li b {
        width: 22px; height: 22px; border-radius: 50%;
        display: grid; place-items: center;
        background: rgba(255,255,255,.08); color: #fff; font-size: 11px;
      }
      button.later {
        appearance: none; border: 0; background: transparent; cursor: pointer;
        display: block; width: 100%; margin-top: 12px; padding: 8px;
        color: rgba(245,245,245,.55); font: inherit; font-size: 13px; font-weight: 600;
      }
      button.later:hover { color: #fff; }
      @keyframes scrim-in { from { opacity: 0; } to { opacity: 1; } }
      @keyframes card-in {
        from { opacity: 0; transform: translateY(10px) scale(0.985); }
        to { opacity: 1; transform: none; }
      }
      @media (prefers-reduced-motion: reduce) {
        .scrim, .card { animation: none; }
        button.download { transition: none; }
      }
    `;

    const current = data.version || '';
    const next = data.releaseVersion || current;
    const same = current === next;
    const downloadUrl = data.downloadUrl || 'https://github.com/c1osed1/LanSearch/releases/latest';

    const scrim = document.createElement('div');
    scrim.className = 'scrim';
    scrim.innerHTML =
      '<div class="card" role="dialog" aria-modal="true" aria-labelledby="lgs-update-title">' +
        '<img class="logo" alt="">' +
        '<p class="kicker">LanSearch</p>' +
        '<h1 id="lgs-update-title">Вышло новое обновление</h1>' +
        '<p class="copy"></p>' +
        '<div class="versions">' +
          '<div class="chip"><span>Сейчас</span><strong class="cur"></strong></div>' +
          '<div class="arrow" aria-hidden="true">→</div>' +
          '<div class="chip"><span>Нужна</span><strong class="next"></strong></div>' +
        '</div>' +
        '<button type="button" class="download">Скачать с GitHub</button>' +
        '<p class="file"></p>' +
        '<ol>' +
          '<li><b>1</b><span>Скачайте ZIP последнего релиза.</span></li>' +
          '<li><b>2</b><span>Распакуйте и замените папку расширения.</span></li>' +
          '<li><b>3</b><span>Нажмите «Обновить» в chrome://extensions и войдите снова.</span></li>' +
        '</ol>' +
        '<button type="button" class="later">Закрыть</button>' +
      '</div>';

    const logo = scrim.querySelector('.logo');
    logo.src = chrome.runtime.getURL('icons/logo128.png');
    scrim.querySelector('.copy').textContent = same
      ? 'Вышла новая сборка ' + next + '. Скачайте ZIP с GitHub и замените расширение.'
      : 'Эта сборка больше не принимается. Скачайте актуальный ZIP с GitHub и замените расширение.';
    scrim.querySelector('.cur').textContent = current;
    scrim.querySelector('.next').textContent = next;
    scrim.querySelector('.file').textContent = zipName(downloadUrl);
    scrim.querySelector('.download').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'LANSEARCH_OPEN_RELEASE', url: downloadUrl });
    });
    scrim.querySelector('.later').addEventListener('click', () => {
      try { sessionStorage.setItem('lgsUpdateBannerDismissed', dismissKey(data)); } catch (_) {}
      hide();
    });

    root.append(style, scrim);
    (document.body || document.documentElement).append(host);
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!message || message.type !== 'lgsUpdateBanner' || sender.id !== chrome.runtime.id) return;
    if (message.show) show(message);
    else hide();
    reply({ ok: true });
  });
})();
