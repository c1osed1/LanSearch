/* global chrome, LanSearchIntegrity, DEV_MODE */
(function (root) {
  const API = 'https://msgtp.langame.ru';
  const SESSION_KEY = 'lansearchSessionToken';
  const HOST_MATCHES = [
    '*://*.langame.com/*',
    '*://*.langame.ru/*',
    '*://*.langame.net/*',
    '*://*.langame.org/*',
    '*://*.cls.com/*',
    '*://*.cls.ru/*',
    '*://*.cls.net/*',
    '*://*.cls.org/*',
    '*://*.langamesoft.ru/*',
    '*://*.langamesoftware.ru/*',
    '*://*.langamecloud.ru/*',
    '*://*.langamesftw.ru/*',
    '*://*.langame-pr.ru/*',
    '*://*.cls.expert/*',
    '*://*.langamepro.ru/*',
    '*://*.langame.global/*',
    '*://*.langame-soft.ru/*',
    '*://*.langame-server.ru/*',
    '*://*.f5center.com/*',
  ];
  const EXCLUDE_MATCHES = [
    '*://msgtp.langame.ru/*',
    '*://*.msgtp.langame.ru/*',
    '*://msgpublic.langame.ru/*',
    '*://*.msgpublic.langame.ru/*',
    '*://global.langame.ru/*',
    '*://*.global.langame.ru/*',
  ];
  const PC_MATCHES = HOST_MATCHES.map((pattern) => pattern.replace(/\/\*$/, '/*all_clubs_pc*'));

  let unlocked = false;
  let syncInFlight = null;
  let scriptsJob = Promise.resolve();
  let releaseGate = null;

  const CLUB_HOSTS = [
    'langame.com', 'langame.ru', 'langame.net', 'langame.org',
    'cls.com', 'cls.ru', 'cls.net', 'cls.org', 'cls.expert',
    'langamesoft.ru', 'langamesoftware.ru', 'langamecloud.ru',
    'langamesftw.ru', 'langame-pr.ru', 'langamepro.ru',
    'langame.global', 'langame-soft.ru', 'langame-server.ru',
    'f5center.com',
  ];

  function allowedReleaseUrl(url) {
    const fallback = 'https://github.com/c1osed1/LanSearch/releases/latest';
    try {
      const parsed = new URL(String(url || ''));
      if (parsed.protocol !== 'https:' || parsed.hostname !== 'github.com') return fallback;
      const path = parsed.pathname;
      if (path === '/c1osed1/LanSearch/releases/latest') return parsed.href;
      if (path.startsWith('/c1osed1/LanSearch/releases/download/') && /\.zip$/i.test(path)) return parsed.href;
      if (path.startsWith('/c1osed1/LanSearch/releases/tag/')) return parsed.href;
      return fallback;
    } catch (_) {
      return fallback;
    }
  }

  function isClubPage(url) {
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

  function bannerPayload(integrity) {
    return {
      type: 'lgsUpdateBanner',
      show: true,
      version: integrity.version || chrome.runtime.getManifest().version,
      releaseVersion: integrity.releaseVersion || null,
      downloadUrl: allowedReleaseUrl(integrity.downloadUrl),
    };
  }

  async function paintBanner(tab, integrity) {
    if (!tab || typeof tab.id !== 'number' || !isClubPage(tab.url)) return;
    const outdated = !!(integrity && integrity.releaseVersion && integrity.matches === false);
    try {
      if (!outdated) {
        await chrome.tabs.sendMessage(tab.id, { type: 'lgsUpdateBanner', show: false });
        return;
      }
      try {
        const reply = await chrome.tabs.sendMessage(tab.id, bannerPayload(integrity));
        if (reply && reply.ok) return;
      } catch (_) {}
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['lansearch-update-banner.js'] });
      await chrome.tabs.sendMessage(tab.id, bannerPayload(integrity));
    } catch (_) {}
  }

  async function syncUpdateBanners(integrity) {
    releaseGate = integrity || null;
    let tabs = [];
    try {
      tabs = await chrome.tabs.query({});
    } catch (_) {
      return;
    }
    await Promise.all((tabs || []).map((tab) => paintBanner(tab, integrity)));
  }

  async function refreshReleaseGate() {
    if (DEV_MODE) {
      await syncUpdateBanners({ matches: true });
      return releaseGate;
    }
    try {
      const integrity = await LanSearchIntegrity.collectIntegrity();
      await syncUpdateBanners(integrity);
      return integrity;
    } catch (_) {
      return releaseGate;
    }
  }

  function storageGet(keys) {
    return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
  }
  function storageSet(data) {
    return new Promise((resolve) => chrome.storage.local.set(data, resolve));
  }
  function storageRemove(keys) {
    return new Promise((resolve) => chrome.storage.local.remove(keys, resolve));
  }

  function extensionProto() {
    return (chrome.runtime.getURL('') || '').startsWith('moz-extension://')
      ? 'moz-extension'
      : 'chrome-extension';
  }

  async function apiPost(path, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(API + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || 'HTTP ' + res.status);
      err.code = data.error;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function thushimaEnabled() {
    const stored = await storageGet(['thushimaVersion']);
    return stored.thushimaVersion === true;
  }

  async function contentScriptDefs() {
    const thushima = await thushimaEnabled();
    const boot = [
      {
        id: 'lgs-thushima',
        matches: HOST_MATCHES,
        excludeMatches: EXCLUDE_MATCHES,
        js: ['thushima.js'],
        runAt: 'document_start',
      },
    ];
    if (thushima) {
      return boot.concat([
        {
          id: 'lgs-thushima-login',
          matches: ['https://dc3.effusion.ru/*'],
          js: ['thushima-login.js'],
          runAt: 'document_end',
          allFrames: true,
        },
        {
          id: 'lgs-main',
          matches: HOST_MATCHES,
          excludeMatches: EXCLUDE_MATCHES,
          js: ['panel.js'],
          runAt: 'document_end',
        },
      ]);
    }
    return boot.concat([
      {
        id: 'lgs-new-ui',
        matches: HOST_MATCHES,
        excludeMatches: EXCLUDE_MATCHES.concat(['*://*/pc_tasks_config/*', '*://*/pc_tasks_config']),
        js: ['new-ui-boot.js'],
        css: ['new-ui.css'],
        runAt: 'document_start',
      },
      {
        id: 'lgs-theme-frames',
        matches: HOST_MATCHES,
        excludeMatches: EXCLUDE_MATCHES.concat(['*://*/pc_tasks_config/*', '*://*/pc_tasks_config']),
        js: ['theme-frame-boot.js'],
        css: ['theme.css'],
        runAt: 'document_start',
        allFrames: true,
      },
      {
        id: 'lgs-main',
        matches: HOST_MATCHES,
        excludeMatches: EXCLUDE_MATCHES,
        js: ['recent-tabs.js', 'task-map-status.js', 'task-status.js', 'content.js', 'panel.js', 'tariff-studio.js'],
        runAt: 'document_end',
      },
      {
        id: 'lgs-lanvnc',
        matches: PC_MATCHES,
        excludeMatches: EXCLUDE_MATCHES,
        js: ['lanvnc.js'],
        runAt: 'document_end',
      },
      {
        id: 'lgs-chartjs',
        matches: HOST_MATCHES,
        excludeMatches: EXCLUDE_MATCHES.concat(['*://*/pc_tasks_config/*', '*://*/pc_tasks_config']),
        js: ['chartjs-dark.js'],
        runAt: 'document_idle',
        world: 'MAIN',
      },
    ]);
  }

  function queueScripts(task) {
    const run = scriptsJob.then(task, task);
    scriptsJob = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async function unregisterScripts() {
    const registered = await chrome.scripting.getRegisteredContentScripts();
    const ids = registered
      .map((script) => (script && typeof script.id === 'string' ? script.id : ''))
      .filter(Boolean);
    if (!ids.length) return;
    await chrome.scripting.unregisterContentScripts({ ids });
  }

  function scriptKey(script) {
    const files = (list) => (list || []).map((name) => String(name).replace(/^\//, ''));
    return JSON.stringify([
      script.id,
      [...(script.matches || [])].sort(),
      [...(script.excludeMatches || [])].sort(),
      files(script.js),
      files(script.css),
      script.runAt || 'document_idle',
      !!script.allFrames,
      script.world || 'ISOLATED',
    ]);
  }

  function sameScripts(registered, defs) {
    if (!Array.isArray(registered) || registered.length !== defs.length) return false;
    const known = new Set(registered.map(scriptKey));
    return defs.every((def) => known.has(scriptKey(def)));
  }

  function registerScripts() {
    return queueScripts(async () => {
      const defs = await contentScriptDefs();
      // Скрипты уже зарегистрированы и совпадают: не снимаем их, иначе вкладка,
      // открытая в этот момент, загрузится без части функций.
      const registered = await chrome.scripting.getRegisteredContentScripts();
      if (sameScripts(registered, defs)) return;
      await unregisterScripts();
      await chrome.scripting.registerContentScripts(defs);
    });
  }

  async function clearLocalAuth() {
    unlocked = DEV_MODE;
    await storageRemove([SESSION_KEY, 'wikiToken', 'wikiUser', 'msgtpSessionToken']);
    if (!DEV_MODE) await queueScripts(unregisterScripts);
  }

  async function verifyStoredSession() {
    if (DEV_MODE) {
      unlocked = true;
      await registerScripts();
      return true;
    }
    const stored = await storageGet([SESSION_KEY]);
    const token = stored[SESSION_KEY];
    if (!token) return false;
    const integrity = await LanSearchIntegrity.collectIntegrity();
    if (!integrity.matches) {
      await clearLocalAuth();
      return false;
    }
    try {
      await apiPost(
        '/api/lansearch/session',
        { version: integrity.version, rootHash: integrity.rootHash, files: integrity.files },
        token,
      );
      unlocked = true;
      await registerScripts();
      return true;
    } catch (_) {
      await clearLocalAuth();
      return false;
    }
  }

  function syncAuthState() {
    if (!syncInFlight) {
      syncInFlight = verifyStoredSession().finally(() => {
        syncInFlight = null;
      });
    }
    return syncInFlight;
  }

  async function exchangeCode(code) {
    const integrity = await LanSearchIntegrity.collectIntegrity();
    if (!integrity.matches) {
      const err = new Error('release_mismatch');
      err.code = 'release_mismatch';
      throw err;
    }
    const data = await apiPost('/api/lansearch/exchange', {
      code,
      extId: chrome.runtime.id,
      proto: extensionProto(),
      version: integrity.version,
      rootHash: integrity.rootHash,
      files: integrity.files,
    });
    await storageSet({
      [SESSION_KEY]: data.sessionToken,
      wikiToken: data.wikiToken,
      wikiUser: data.wikiUser,
    });
    unlocked = true;
    await registerScripts();
    return { ok: true };
  }

  async function logout() {
    const stored = await storageGet([SESSION_KEY]);
    if (stored[SESSION_KEY]) {
      try {
        await apiPost('/api/lansearch/logout', {}, stored[SESSION_KEY]);
      } catch (_) {}
    }
    await clearLocalAuth();
  }

  async function getAuthState() {
    if (DEV_MODE) {
      await syncUpdateBanners({ matches: true });
      await syncAuthState();
      const { wikiUser } = await storageGet(['wikiUser']);
      return { ok: true, matches: true, devMode: true, user: wikiUser || null };
    }
    const integrity = await LanSearchIntegrity.collectIntegrity().catch((error) => ({
      matches: false,
      error: String(error && error.message ? error.message : error),
      downloadUrl: 'https://github.com/c1osed1/LanSearch/releases/latest',
    }));
    await syncUpdateBanners(integrity.error ? { matches: true } : integrity);
    const sessionOk = integrity.matches ? await syncAuthState() : false;
    const stored = await storageGet(['wikiUser']);
    return {
      ok: sessionOk,
      matches: !!integrity.matches,
      version: integrity.version || chrome.runtime.getManifest().version,
      releaseVersion: integrity.releaseVersion || null,
      downloadUrl: allowedReleaseUrl(integrity.downloadUrl),
      error: integrity.error || null,
      user: stored.wikiUser || null,
    };
  }

  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'LANSEARCH_AUTH_STATE') {
      if (sender.id !== chrome.runtime.id) {
        reply({ ok: false });
        return;
      }
      getAuthState().then(reply, (error) => reply({ ok: false, error: String(error.message || error) }));
      return true;
    }
    if (message.type === 'LANSEARCH_LOGOUT') {
      if (sender.id !== chrome.runtime.id) {
        reply({ ok: false });
        return;
      }
      logout().then(() => reply({ ok: true }), (error) => reply({ ok: false, error: String(error.message || error) }));
      return true;
    }
    if (message.type === 'LANSEARCH_IS_UNLOCKED') {
      reply({ ok: unlocked });
      return;
    }
    if (message.type === 'LANSEARCH_OPEN_RELEASE') {
      if (sender.id !== chrome.runtime.id) {
        reply({ ok: false });
        return;
      }
      try {
        const created = chrome.tabs.create({ url: allowedReleaseUrl(message.url) });
        Promise.resolve(created).then(
          () => reply({ ok: true }),
          (error) => reply({ ok: false, error: String(error && error.message ? error.message : error) }),
        );
      } catch (error) {
        reply({ ok: false, error: String(error && error.message ? error.message : error) });
      }
      return true;
    }
  });

  chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
    const origin = sender && sender.origin ? sender.origin : '';
    if (origin !== 'https://msgtp.langame.ru') {
      reply({ ok: false });
      return;
    }
    if (message && message.type === 'LANSEARCH_INTEGRITY_REQUEST') {
      LanSearchIntegrity.collectIntegrity().then(
        (integrity) =>
          reply({
            version: integrity.version,
            rootHash: integrity.rootHash,
            files: integrity.files,
          }),
        () => reply({ ok: false }),
      );
      return true;
    }
    if (message && message.type === 'LANSEARCH_AUTH_CODE' && typeof message.code === 'string') {
      exchangeCode(message.code).then(reply, (error) =>
        reply({ ok: false, error: String(error && error.message ? error.message : error) }),
      );
      return true;
    }
  });

  chrome.runtime.onInstalled.addListener(() => {
    syncAuthState();
    refreshReleaseGate();
  });
  chrome.runtime.onStartup.addListener(() => {
    syncAuthState();
    refreshReleaseGate();
  });
  if (chrome.tabs && chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
      if (change.status !== 'complete' || !releaseGate) return;
      paintBanner(tab || { id: tabId, url: tab && tab.url }, releaseGate);
    });
  }
  if (chrome.alarms) {
    chrome.alarms.create('lgs-auth-check', { periodInMinutes: 30 });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm && alarm.name === 'lgs-auth-check') {
        syncAuthState();
        refreshReleaseGate();
      }
    });
  }
  syncAuthState();
  refreshReleaseGate();

  root.LanSearchAuth = {
    isUnlocked: () => unlocked,
    syncAuthState,
    logout,
    registerScripts,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
