/* global chrome */
/* Вход в Workspace внутри фрейма THUSHIMA: домен клуба из вкладки, логин и пароль из «Автовхода». */
(() => {
  'use strict';
  // Только фрейм, вставленный расширением; обычная вкладка dc3 не заполняется.
  if (window.top === window || window.__lgsThushimaLogin) return;
  window.__lgsThushimaLogin = true;

  const RETRY_KEY = 'lgsThushimaLoginAt';
  const RETRY_MS = 30000;

  function send(message) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(message, (response) => {
          if (chrome.runtime.lastError) resolve(null);
          else resolve(response || null);
        });
      } catch (_) {
        resolve(null);
      }
    });
  }

  // React замечает значение только после нативного сеттера и события input.
  function setValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    setter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function fields() {
    const domain = document.getElementById('auth-api-base');
    const username = document.getElementById('auth-login');
    const password = document.getElementById('auth-password');
    return domain && username && password ? { domain, username, password } : null;
  }

  function recentlySubmitted() {
    try {
      return Date.now() - Number(sessionStorage.getItem(RETRY_KEY) || 0) < RETRY_MS;
    } catch (_) {
      return false;
    }
  }

  async function fill(found) {
    const data = await send({ type: 'THUSHIMA_CREDENTIALS' });
    if (!data || !data.ok) return;
    if (!found.domain.disabled && !found.domain.readOnly) setValue(found.domain, data.domain);
    if (!data.username || !data.password) return;
    setValue(found.username, data.username);
    setValue(found.password, data.password);

    // Неверный пароль не должен уходить повторно после каждой перезагрузки.
    if (recentlySubmitted()) return;
    setTimeout(() => {
      const button = found.password.form && found.password.form.querySelector('button[type="submit"]');
      if (!button || button.disabled) return;
      try { sessionStorage.setItem(RETRY_KEY, String(Date.now())); } catch (_) {}
      button.click();
    }, 100);
  }

  // Форма появляется после проверки сессии и снова после выхода из кабинета.
  let shown = null;
  let submittedOnce = false;
  function check() {
    const found = fields();
    if (!found || found.domain === shown || submittedOnce) return;
    shown = found.domain;
    submittedOnce = true; // после ручного выхода в этом фрейме сами не входим
    fill(found);
  }

  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true });
  check();
})();
