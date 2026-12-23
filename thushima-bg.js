/* global chrome */
(function (root) {
  const STORAGE_KEY = 'thushimaVersion';
  const RULE_MAP_KEY = 'thushimaRuleMap';
  const RULE_NEXT_KEY = 'thushimaRuleNext';
  const DC3_ORIGIN = 'https://dc3.effusion.ru';
  const RULE_ID_MAX = 2147483644;
  let ruleJob = Promise.resolve();
  const CLUB_HOSTS = [
    'langame.com', 'langame.ru', 'langame.net', 'langame.org',
    'cls.com', 'cls.ru', 'cls.net', 'cls.org', 'cls.expert',
    'langamesoft.ru', 'langamesoftware.ru', 'langamecloud.ru',
    'langamesftw.ru', 'langame-pr.ru', 'langamepro.ru',
    'langame.global', 'langame-soft.ru', 'langame-server.ru',
    'f5center.com',
  ];

  function isClubUrl(url) {
    try {
      const parsed = new URL(url || '');
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
      const host = parsed.hostname.toLowerCase();
      if (
        host === 'msgtp.langame.ru' || host.endsWith('.msgtp.langame.ru') ||
        host === 'msgpublic.langame.ru' || host.endsWith('.msgpublic.langame.ru') ||
        host === 'global.langame.ru' || host.endsWith('.global.langame.ru')
      ) return false;
      return CLUB_HOSTS.some((domain) => host === domain || host.endsWith('.' + domain));
    } catch (_) {
      return false;
    }
  }

  function storageGet() {
    return new Promise((resolve) => chrome.storage.local.get([STORAGE_KEY], resolve));
  }

  async function isEnabled() {
    const stored = await storageGet();
    return stored[STORAGE_KEY] === true;
  }

  function queueRules(task) {
    const run = ruleJob.then(task, task);
    ruleJob = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  function sessionStore() {
    return chrome.storage.session || chrome.storage.local;
  }

  function sessionGet(keys) {
    return new Promise((resolve) => sessionStore().get(keys, resolve));
  }

  function sessionSet(data) {
    return new Promise((resolve) => sessionStore().set(data, resolve));
  }

  async function ruleIdsForTab(tabId) {
    const stored = await sessionGet([RULE_MAP_KEY, RULE_NEXT_KEY]);
    const map = stored[RULE_MAP_KEY] && typeof stored[RULE_MAP_KEY] === 'object' ? stored[RULE_MAP_KEY] : {};
    const key = String(tabId);
    const existing = map[key];
    if (Array.isArray(existing) && existing.length === 3 && existing.every((id) => Number.isInteger(id) && id >= 1)) {
      return existing;
    }
    let next = Number.isInteger(stored[RULE_NEXT_KEY]) && stored[RULE_NEXT_KEY] >= 1 ? stored[RULE_NEXT_KEY] : 1;
    if (next > RULE_ID_MAX) next = 1;
    const ids = [next, next + 1, next + 2];
    map[key] = ids;
    await sessionSet({ [RULE_MAP_KEY]: map, [RULE_NEXT_KEY]: next + 4 });
    return ids;
  }

  async function storedRuleIds(tabId) {
    const stored = await sessionGet([RULE_MAP_KEY]);
    const map = stored[RULE_MAP_KEY] && typeof stored[RULE_MAP_KEY] === 'object' ? stored[RULE_MAP_KEY] : {};
    const existing = map[String(tabId)];
    if (Array.isArray(existing) && existing.length === 3 && existing.every((id) => Number.isInteger(id) && id >= 1)) {
      return existing;
    }
    return null;
  }

  async function forgetTabRules(tabId) {
    const stored = await sessionGet([RULE_MAP_KEY]);
    const map = stored[RULE_MAP_KEY] && typeof stored[RULE_MAP_KEY] === 'object' ? stored[RULE_MAP_KEY] : {};
    const key = String(tabId);
    if (!map[key]) return;
    delete map[key];
    await sessionSet({ [RULE_MAP_KEY]: map });
  }

  function clearTabRules(tabId) {
    return queueRules(async () => {
      try {
        const ids = await storedRuleIds(tabId);
        if (ids) await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: ids });
      } catch (_) {}
      await forgetTabRules(tabId);
    });
  }

  function installTabRules(tabId) {
    return queueRules(async () => {
      const [redirectId, corsId, cspId] = await ruleIdsForTab(tabId);
      await chrome.declarativeNetRequest.updateSessionRules({
        removeRuleIds: [redirectId, corsId, cspId],
        addRules: [
        {
          id: redirectId,
          priority: 2,
          action: {
            type: 'redirect',
            redirect: {
              regexSubstitution: DC3_ORIGIN + '/\\1',
            },
          },
          condition: {
            tabIds: [tabId],
            regexFilter: '^https?://[^/]+/(assets/.*|brand/.*|img/.*|favicon\\.svg|icons\\.svg)$',
            resourceTypes: ['script', 'stylesheet', 'image', 'font', 'xmlhttprequest', 'other'],
          },
        },
        {
          id: corsId,
          priority: 2,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'Access-Control-Allow-Origin', operation: 'set', value: '*' },
            ],
          },
          condition: {
            tabIds: [tabId],
            urlFilter: '||dc3.effusion.ru/',
            resourceTypes: ['script', 'stylesheet', 'image', 'font', 'xmlhttprequest', 'other'],
          },
        },
        {
          id: cspId,
          priority: 2,
          action: {
            type: 'modifyHeaders',
            responseHeaders: [
              { header: 'content-security-policy', operation: 'remove' },
              { header: 'content-security-policy-report-only', operation: 'remove' },
            ],
          },
          condition: {
            tabIds: [tabId],
            resourceTypes: ['main_frame', 'sub_frame'],
          },
        },
      ],
    });
    });
  }

  async function syncTab(tab) {
    if (!tab || typeof tab.id !== 'number') return;
    if (!(await isEnabled()) || !isClubUrl(tab.url)) {
      await clearTabRules(tab.id);
      return;
    }
    await installTabRules(tab.id);
  }

  async function syncAllTabs() {
    const tabs = await chrome.tabs.query({});
    await Promise.all((tabs || []).map((tab) => syncTab(tab)));
  }

  async function reloadClubTabs() {
    const tabs = await chrome.tabs.query({});
    await Promise.all((tabs || []).map(async (tab) => {
      if (!tab || typeof tab.id !== 'number' || !isClubUrl(tab.url)) return;
      try {
        await chrome.scripting.executeScript({
          target: { tabId: tab.id },
          func: (enabled) => {
            try { sessionStorage.setItem('lgsThushima', enabled ? '1' : '0'); } catch (_) {}
          },
          args: [await isEnabled()],
        });
      } catch (_) {}
      try { await chrome.tabs.reload(tab.id); } catch (_) {}
    }));
  }

  function dc3Url(path, search) {
    const safePath = typeof path === 'string' && path.startsWith('/') ? path : '/';
    const safeSearch = typeof search === 'string' ? search : '';
    return DC3_ORIGIN + safePath + safeSearch;
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!message || typeof message.type !== 'string') return;
    if (sender.id !== chrome.runtime.id) return;

    if (message.type === 'THUSHIMA_STATE') {
      isEnabled().then((enabled) => reply({ ok: true, enabled }), () => reply({ ok: false, enabled: false }));
      return true;
    }

    if (message.type === 'THUSHIMA_HTML') {
      (async () => {
        if (!(await isEnabled())) return { ok: false, error: 'disabled' };
        if (!sender.tab || !isClubUrl(sender.tab.url)) return { ok: false, error: 'tab' };
        await installTabRules(sender.tab.id);
        const response = await fetch(dc3Url(message.path, message.search), { cache: 'no-store' });
        if (!response.ok) return { ok: false, error: 'HTTP ' + response.status };
        const html = await response.text();
        if (!html || html.indexOf('<') === -1) return { ok: false, error: 'empty' };
        return { ok: true, html };
      })().then(reply, (error) => reply({ ok: false, error: String(error && error.message ? error.message : error) }));
      return true;
    }

    if (message.type === 'THUSHIMA_SET') {
      (async () => {
        const enabled = message.enabled === true;
        await chrome.storage.local.set({ [STORAGE_KEY]: enabled });
        if (root.LanSearchAuth && typeof root.LanSearchAuth.registerScripts === 'function' && root.LanSearchAuth.isUnlocked()) {
          await root.LanSearchAuth.registerScripts();
        }
        await syncAllTabs();
        await reloadClubTabs();
        return { ok: true, enabled };
      })().then(reply, (error) => reply({ ok: false, error: String(error && error.message ? error.message : error) }));
      return true;
    }
  });

  chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
    if (change.status === 'loading' || change.url) syncTab(tab || { id: tabId, url: change.url });
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    clearTabRules(tabId);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[STORAGE_KEY]) syncAllTabs();
  });

  syncAllTabs();
  root.LanSearchThushima = { syncAllTabs, isEnabled };
})(typeof globalThis !== 'undefined' ? globalThis : self);
