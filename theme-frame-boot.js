/* document_start: sync data-theme inside Langame subframes (React iframes) */
(function () {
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
