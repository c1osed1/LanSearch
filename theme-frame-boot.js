/* document_start: sync data-theme inside Langame subframes (React iframes) */
(function () {
  /* Метки React-приложений на <html> вместо html:has(#...-root) в theme.css */
  try {
    const page = document.documentElement;
    const apps = [
      ['business-dashboard-root', 'lgs-app-business'],
      ['desktop-lan-root', 'lgs-app-desktop'],
      ['shop-map-generator-root', 'lgs-app-shopmap'],
    ];
    const mark = () => {
      let found = false;
      for (const [id, cls] of apps) {
        if (document.getElementById(id)) { page.classList.add(cls); found = true; }
      }
      return found;
    };
    if (!mark()) {
      const seek = new MutationObserver(() => { if (mark()) seek.disconnect(); });
      seek.observe(page, { childList: true, subtree: true });
      const last = () => { if (mark()) seek.disconnect(); };
      // После загрузки разметки следим только за прямыми детьми body — живые обновления карточек сюда не попадают.
      document.addEventListener('DOMContentLoaded', () => {
        seek.disconnect();
        if (!mark() && document.body) seek.observe(document.body, { childList: true });
      }, { once: true });
      window.addEventListener('load', () => { last(); setTimeout(last, 1500); }, { once: true });
    }
  } catch (_) {}
  try {
    if (window.self === window.top) return;
    const root = document.documentElement;
    const valid = t => t === 'light' || t === 'dark' || t === 'amoled';
    function apply(t) {
      const theme = valid(t) ? t : 'dark';
      const attr = theme === 'amoled' ? 'dark' : theme;
      if (root.getAttribute('data-theme') !== attr) root.setAttribute('data-theme', attr);
      root.classList.toggle('lgs-amoled', theme === 'amoled');
      root.style.colorScheme = attr === 'dark' ? 'dark' : 'light';
    }
    let cached = '';
    try { cached = localStorage.getItem('lanSearchTheme') || ''; } catch (_) {}
    apply(cached);
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['theme'], function (res) {
          if (chrome.runtime && chrome.runtime.lastError) return;
          if (valid(res && res.theme)) apply(res.theme);
        });
        if (chrome.storage.onChanged) {
          chrome.storage.onChanged.addListener(function (changes, area) {
            if (area === 'sync' && changes.theme && valid(changes.theme.newValue)) {
              apply(changes.theme.newValue);
            }
          });
        }
      }
    } catch (_) {}
    window.addEventListener('storage', function (e) {
      if (e.key === 'lanSearchTheme' && valid(e.newValue)) apply(e.newValue);
    });
  } catch (_) {}
})();
