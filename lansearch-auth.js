/* global chrome, LanSearchIntegrity */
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

  function registerScripts() {
    return queueScripts(async () => {
      await unregisterScripts();
      await chrome.scripting.registerContentScripts(await contentScriptDefs());
    });
  }

  async function clearLocalAuth() {
    unlocked = false;
    await storageRemove([SESSION_KEY, 'wikiToken', 'wikiUser', 'msgtpSessionToken']);
    await queueScripts(unregisterScripts);
  }

  async function verifyStoredSession() {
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
    const integrity = await LanSearchIntegrity.collectIntegrity().catch((error) => ({
      matches: false,
      error: String(error && error.message ? error.message : error),
      downloadUrl: 'https://github.com/c1osed1/LanSearch/releases/latest',
    }));
    const sessionOk = integrity.matches ? await syncAuthState() : false;
    const stored = await storageGet(['wikiUser']);
    return {
      ok: sessionOk,
      matches: !!integrity.matches,
      version: integrity.version || chrome.runtime.getManifest().version,
      releaseVersion: integrity.releaseVersion || null,
      downloadUrl: integrity.downloadUrl,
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
  });
  chrome.runtime.onStartup.addListener(() => {
    syncAuthState();
  });
  if (chrome.alarms) {
    chrome.alarms.create('lgs-auth-check', { periodInMinutes: 30 });
    chrome.alarms.onAlarm.addListener((alarm) => {
      if (alarm && alarm.name === 'lgs-auth-check') syncAuthState();
    });
  }
  syncAuthState();

  root.LanSearchAuth = {
    isUnlocked: () => unlocked,
    syncAuthState,
    logout,
    registerScripts,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
