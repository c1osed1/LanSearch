/* global chrome */
(function (root) {
  const RELEASE_URL = 'https://msgtp.langame.ru/api/lansearch/release';

  function toHex(buffer) {
    return Array.from(new Uint8Array(buffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }

  async function sha256Hex(data) {
    const digest = await crypto.subtle.digest('SHA-256', data);
    return toHex(digest);
  }

  async function hashLocalFile(path) {
    const res = await fetch(chrome.runtime.getURL(path), { cache: 'no-store' });
    if (!res.ok) throw new Error('Не удалось прочитать файл сборки: ' + path);
    return sha256Hex(await res.arrayBuffer());
  }

  async function rootHashOf(files) {
    const lines = Object.keys(files)
      .sort()
      .map((path) => path + ':' + files[path] + '\n')
      .join('');
    return sha256Hex(new TextEncoder().encode(lines));
  }

  async function fetchRelease() {
    const res = await fetch(RELEASE_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error('Не удалось получить актуальный релиз LanSearch.');
    const data = await res.json();
    if (!data || typeof data.version !== 'string' || typeof data.rootHash !== 'string' || !data.files) {
      throw new Error('Сервер вернул некорректный релиз LanSearch.');
    }
    return data;
  }

  async function collectIntegrity() {
    const release = await fetchRelease();
    const files = {};
    const paths = Object.keys(release.files).sort();
    let readable = true;
    for (const path of paths) {
      try {
        files[path] = await hashLocalFile(path);
      } catch (_) {
        readable = false;
        files[path] = '';
      }
    }
    const rootHash = await rootHashOf(files);
    const version = chrome.runtime.getManifest().version;
    const matches =
      readable &&
      version === release.version &&
      rootHash === release.rootHash &&
      paths.every((path) => files[path] === release.files[path]);
    return {
      version,
      rootHash,
      files,
      matches,
      releaseVersion: release.version,
      downloadUrl: release.downloadUrl || 'https://github.com/c1osed1/LanSearch/releases/latest',
    };
  }

  root.LanSearchIntegrity = { collectIntegrity, fetchRelease };
})(typeof globalThis !== 'undefined' ? globalThis : self);
