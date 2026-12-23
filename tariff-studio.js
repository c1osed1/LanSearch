/**
 * Студия тарифов: экспорт, импорт, массовые цены и копирование через Master API.
 * Новый кабинет /tariff читает /tariffs/*; старая HTML-линейка больше не источник данных.
 */
(function () {
  'use strict';
  try { if (sessionStorage.getItem('lgsThushima') === '1') return; } catch (_) {}

  const HOST_ID = 'lansearch-tariff-studio';
  const CONCURRENCY = 6;

  {
    const h = (window.location.hostname || '').toLowerCase();
    if (
      h === 'msgtp.langame.ru'
      || h === 'msgpublic.langame.ru'
      || h.endsWith('.msgtp.langame.ru')
      || h.endsWith('.msgpublic.langame.ru')
    ) return;
  }

  if (window.__lansearchTariffStudio) return;
  window.__lansearchTariffStudio = true;

  const state = {
    open: false,
    tab: 'overview',
    loading: false,
    busy: false,
    cancelled: false,
    error: '',
    status: '',
    progress: null,
    catalog: null,
    periods: new Map(),
    overviewTariffId: null,
    overviewClubId: null,
    overviewZoneId: null,
    overviewDraft: false,
    exportTariffIds: new Set(),
    exportPairs: new Set(),
    exportDraft: true,
    exportQuery: '',
    priceTariffId: null,
    pricePairs: new Set(),
    priceDraft: false,
    priceGroupId: '',
    priceFrom: '',
    priceMode: 'set',
    priceValue: '',
    copyFromTariff: null,
    copyFromClub: null,
    copyFromZone: null,
    copyToTariff: null,
    copyToClub: null,
    copyToZone: null,
    importFileName: '',
    importRows: [],
    importTariffMap: {},
    importClubZoneMap: {},
    importGroupMap: {},
    importMode: 'add',
    importTargetDraft: false,
    queryTimer: 0
  };

  const host = document.createElement('div');
  host.id = HOST_ID;
  const shadow = host.attachShadow({ mode: 'open' });
  let root = null;
  let lastPath = '';

  function isTariffPath(pathname) {
    const path = String(pathname || '').replace(/\/+$/, '') || '/';
    return /(?:^|\/)tariffs?(?:\/|$)/.test(path);
  }

  function cookie(name) {
    const item = document.cookie.split(';').map(x => x.trim()).find(x => x.startsWith(name + '='));
    if (!item) return '';
    const raw = item.slice(name.length + 1);
    try { return decodeURIComponent(raw); } catch { return raw; }
  }

  function token() {
    const meta = document.querySelector('meta[name="MASTER_TOKEN"]')?.content?.trim();
    if (meta) return meta;
    return cookie('token_master_api')
      || localStorage.getItem('token_master_api')
      || cookie('token')
      || localStorage.getItem('token')
      || localStorage.getItem('pass_access_token')
      || '';
  }

  function apiBase() {
    const meta = document.querySelector('meta[name="MASTER_API_URL"]')?.content?.trim();
    if (meta) return meta.replace(/\/+$/, '');
    return new URL('/master_api', location.href).href.replace(/\/+$/, '');
  }

  async function masterApi(path, { method = 'GET', body } = {}) {
    if (state.cancelled) throw new Error('Остановлено');
    const auth = token();
    if (!auth) throw new Error('Не найден токен Master API. Обновите страницу клуба и войдите заново.');
    const response = await fetch(apiBase() + path, {
      method,
      credentials: 'include',
      headers: {
        Authorization: 'Bearer ' + auth,
        Language: document.querySelector('meta[name="language"]')?.content || 'ru',
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
      },
      body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const json = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error((json && json.error_message) || `HTTP ${response.status}: ${path}`);
    }
    if (!json || typeof json !== 'object') throw new Error('Master API вернул не-JSON ответ');
    if (json.error_code) throw new Error(json.error_message || `Ошибка Master API (${json.error_code})`);
    return json;
  }

  function itemsOf(json, label) {
    if (Array.isArray(json.items)) return json.items;
    if (Array.isArray(json.item)) return json.item;
    throw new Error(`Неожиданный формат списка: ${label}`);
  }

  async function listAll(path, label) {
    const join = path.includes('?') ? '&' : '?';
    const first = await masterApi(`${path}${join}for_export=1`);
    const rows = itemsOf(first, label);
    const total = Number(first.pagination?.total);
    const last = Number(first.pagination?.last_page);
    if (!Number.isFinite(last) || last <= 1 || (Number.isFinite(total) && rows.length >= total)) {
      return rows;
    }
    const all = rows.slice();
    const seen = new Set(all.map(item => String(item?.id ?? JSON.stringify(item))));
    for (let page = 2; page <= last && page <= 200; page++) {
      const json = await masterApi(`${path}${join}page=${page}&onpage=100`);
      for (const item of itemsOf(json, label)) {
        const key = String(item?.id ?? JSON.stringify(item));
        if (seen.has(key)) continue;
        seen.add(key);
        all.push(item);
      }
    }
    return all;
  }

  async function mapPool(list, limit, worker) {
    const out = new Array(list.length);
    let next = 0;
    async function run() {
      while (next < list.length) {
        if (state.cancelled) throw new Error('Остановлено');
        const i = next++;
        out[i] = await worker(list[i], i);
      }
    }
    const n = Math.max(1, Math.min(limit, list.length || 1));
    await Promise.all(Array.from({ length: list.length ? n : 0 }, run));
    return out;
  }

  function num(value) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }

  function norm(value) {
    return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/ё/g, 'е');
  }

  function hm(value) {
    const m = String(value || '').trim().match(/^(\d{1,2}):(\d{2})/);
    if (!m) return '';
    return `${String(Number(m[1])).padStart(2, '0')}:${m[2]}`;
  }

  const DAY_MIN = 1440;
  const HOURS = Array.from({ length: 24 }, (_, i) => i);

  function parseHm(raw) {
    const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
    if (!m) return 0;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function hmFromMin(min) {
    const clamped = ((Math.round(min) % DAY_MIN) + DAY_MIN) % DAY_MIN;
    return `${String(Math.floor(clamped / 60)).padStart(2, '0')}:${String(clamped % 60).padStart(2, '0')}`;
  }

  function paintPeriodMinutes(fromRaw, toRaw, paint) {
    const from = parseHm(fromRaw);
    let to = parseHm(toRaw);
    if (String(toRaw).split(':').length >= 3) to = Math.min(DAY_MIN, to + 1);
    if (to > from) paint(from, to);
    else {
      paint(from, DAY_MIN);
      paint(0, to);
    }
  }

  function buildRulerSegments(periods, dayGroupId, fields) {
    const slots = Array.from({ length: DAY_MIN }, () => ({ id: null, price: 0 }));
    for (const row of periods) {
      if (row.group_id !== dayGroupId) continue;
      const fromRaw = fields === 'visible' ? row.visible_time_from : row.time_from;
      const toRaw = fields === 'visible' ? row.visible_time_to : row.time_to;
      if (!fromRaw || !toRaw) continue;
      paintPeriodMinutes(fromRaw, toRaw, (start, end) => {
        for (let i = start; i < end && i < DAY_MIN; i++) slots[i] = { id: row.id, price: row.price };
      });
    }
    const out = [];
    let i = 0;
    while (i < DAY_MIN) {
      const cur = slots[i];
      let j = i + 1;
      while (j < DAY_MIN && slots[j].id === cur.id && slots[j].price === cur.price) j++;
      out.push({ id: cur.id, price: cur.price, widthMin: j - i, startHm: hmFromMin(i) });
      i = j;
    }
    return out;
  }

  function contrastingInk(background) {
    const m = String(background || '').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return '#111111';
    let h = m[1];
    if (h.length === 3) h = `${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`;
    const rgb = [0, 2, 4].map(i => Number.parseInt(h.slice(i, i + 2), 16) / 255);
    const lin = rgb.map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    const luminance = 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
    return luminance > 0.42 ? '#111111' : '#ffffff';
  }

  function tariffShowsVisibility(tariff) {
    return Boolean(tariff) && tariff.type !== 'basic' && tariff.type !== 'basic+';
  }

  function tariffIdFromPath() {
    const m = String(location.pathname || '').match(/\/tariffs?\/(\d+)(?:\/|$)/);
    return m ? Number(m[1]) : null;
  }

  function clubZones(clubId) {
    const club = clubById(clubId);
    return (club?.pc_types || []).map(id => zoneById(id)).filter(Boolean);
  }

  function money(value) {
    const n = Number(String(value ?? '').trim().replace(',', '.'));
    return Number.isFinite(n) ? n : null;
  }

  function pairKey(clubId, zoneId) {
    return `${clubId}:${zoneId}`;
  }

  function periodCacheKey(tariffId, draft, clubId, zoneId) {
    return draft ? `${tariffId}|draft` : `${tariffId}|${clubId}|${zoneId}`;
  }

  function csvEscape(value) {
    return `"${String(value ?? '').replace(/"/g, '""')}"`;
  }

  function downloadCsv(rows, filename) {
    const csv = '\uFEFF' + rows.map(row => row.map(csvEscape).join(';')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.documentElement.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  }

  function parseCsv(text) {
    const src = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = src.split(/\r?\n/, 1)[0] || '';
    const delim = (firstLine.split(';').length > firstLine.split(',').length) ? ';' : ',';
    const rows = [];
    let row = [], cell = '', quoted = false;
    for (let i = 0; i < src.length; i++) {
      const ch = src[i];
      if (quoted) {
        if (ch === '"') {
          if (src[i + 1] === '"') { cell += '"'; i++; }
          else quoted = false;
        } else cell += ch;
      } else if (ch === '"') quoted = true;
      else if (ch === delim) { row.push(cell); cell = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && src[i + 1] === '\n') i++;
        row.push(cell); cell = '';
        if (row.some(v => String(v).trim() !== '')) rows.push(row);
        row = [];
      } else cell += ch;
    }
    if (cell || row.length) {
      row.push(cell);
      if (row.some(v => String(v).trim() !== '')) rows.push(row);
    }
    if (quoted) throw new Error('Незакрытая кавычка в CSV');
    return rows;
  }

  const HEADER_ALIASES = {
    tariff: ['Тариф', 'Название тарифа', 'tariff', 'tariff_name'],
    tariffId: ['ID тарифа', 'tariff_id'],
    type: ['Тип', 'type'],
    draft: ['Шаблон', 'is_draft', 'draft'],
    club: ['Название Клуба', 'Клуб', 'club', 'club_name'],
    clubId: ['ID Клуба', 'club_id'],
    zone: ['Название Зоны', 'Зона', 'zone', 'zone_name'],
    zoneId: ['ID Зоны', 'zone_id'],
    group: ['Группа дней', 'Название группы дней', 'group', 'group_name'],
    groupId: ['ID Групп Дней', 'ID группы дней', 'group_ids', 'group_id'],
    timeFrom: ['Старт От', 'Старт от', 'time_from'],
    timeTo: ['Старт До', 'Старт до', 'time_to'],
    visFrom: ['Отображение От', 'Отображение от', 'visible_time_from'],
    visTo: ['Отображение До', 'Отображение до', 'visible_time_to'],
    price: ['Цена', 'price']
  };

  function headerIndex(headers) {
    const map = {};
    const normalized = headers.map(h => String(h || '').trim());
    for (const [key, aliases] of Object.entries(HEADER_ALIASES)) {
      map[key] = normalized.findIndex(h => aliases.some(alias => norm(alias) === norm(h)));
    }
    return map;
  }

  function cell(row, index) {
    return index >= 0 ? String(row[index] ?? '').trim() : '';
  }

  function typeLabel(type) {
    const map = {
      basic: 'Поминутный',
      'basic+': 'Поминутный+',
      packet_duration: 'Пакет',
      packet: 'Пакет',
      packet_stop_time: 'Пакет до времени',
      subscription: 'Абонемент'
    };
    return map[type] || type || 'Тариф';
  }

  function catalog() {
    if (!state.catalog) throw new Error('Справочники ещё не загружены');
    return state.catalog;
  }

  function clubById(id) {
    return catalog().clubs.find(c => c.id === id) || null;
  }

  function zoneById(id) {
    return catalog().zones.find(z => z.id === id) || null;
  }

  function tariffById(id) {
    return catalog().tariffs.find(t => t.id === id) || null;
  }

  function groupById(id) {
    return catalog().dayGroups.find(g => g.id === id) || null;
  }

  function clubName(id) {
    return clubById(id)?.name || (id == null ? 'Шаблон' : `Клуб ${id}`);
  }

  function zoneName(id) {
    return zoneById(id)?.name || (id == null ? 'Шаблон' : `Зона ${id}`);
  }

  function allPairs() {
    const pairs = [];
    for (const club of catalog().clubs) {
      for (const zoneId of club.pc_types || []) {
        if (!zoneById(zoneId)) continue;
        pairs.push({ clubId: club.id, zoneId, clubName: club.name, zoneName: zoneName(zoneId), active: club.active !== false });
      }
    }
    return pairs;
  }

  async function loadCatalog(force) {
    if (state.catalog && !force) return state.catalog;
    state.loading = true;
    state.error = '';
    render();
    try {
      const [tariffs, dayGroups, clubs, zones] = await Promise.all([
        listAll('/tariffs/type-groups/list?' + new URLSearchParams({
          order_by: 'sort',
          order_dir: 'asc',
          'filters[0][type]': 'equals',
          'filters[0][field]': 'is_deleted',
          'filters[0][value]': '0'
        }), 'тарифы'),
        listAll('/tariffs/day-groups/list', 'группы дней'),
        listAll('/clubs/list_clubs/list?' + new URLSearchParams({ order_by: 'sort', order_dir: 'asc' }), 'клубы'),
        listAll('/zones/list?' + new URLSearchParams({ order_by: 'sort', order_dir: 'asc' }), 'зоны')
      ]);
      state.catalog = {
        tariffs: tariffs.map(row => ({
          id: Number(row.id),
          name: String(row.name || `Тариф ${row.id}`),
          type: String(row.type || ''),
          is_deleted: Boolean(row.is_deleted)
        })).filter(row => Number.isFinite(row.id)),
        dayGroups: dayGroups.map(row => ({
          id: Number(row.id),
          name: String(row.name || `Группа ${row.id}`),
          color: String(row.color || '#64748b'),
          days_names: Array.isArray(row.days_names) ? row.days_names : []
        })).filter(row => Number.isFinite(row.id)),
        clubs: clubs.map(row => ({
          id: Number(row.id),
          name: String(row.name || `Клуб ${row.id}`),
          active: row.active !== false,
          pc_types: Array.isArray(row.pc_types) ? row.pc_types.map(Number).filter(Number.isFinite) : []
        })).filter(row => Number.isFinite(row.id)),
        zones: zones.map(row => ({
          id: Number(row.id),
          name: String(row.name || `Зона ${row.id}`)
        })).filter(row => Number.isFinite(row.id))
      };
      state.periods.clear();
      const pathTariffId = tariffIdFromPath();
      if (pathTariffId && state.catalog.tariffs.some(t => t.id === pathTariffId)) {
        state.overviewTariffId = pathTariffId;
      }
      if (!state.overviewTariffId) state.overviewTariffId = state.catalog.tariffs[0]?.id ?? null;
      const firstClub = state.catalog.clubs.find(c => c.active !== false) || state.catalog.clubs[0];
      if (!state.overviewClubId) state.overviewClubId = firstClub?.id ?? null;
      const zonesForClub = firstClub?.pc_types || [];
      if (!state.overviewZoneId) state.overviewZoneId = zonesForClub[0] ?? null;
      if (!state.exportTariffIds.size && state.overviewTariffId) state.exportTariffIds.add(state.overviewTariffId);
      if (!state.exportPairs.size) {
        for (const pair of allPairs()) state.exportPairs.add(pairKey(pair.clubId, pair.zoneId));
      }
      if (!state.pricePairs.size) {
        for (const pair of allPairs()) state.pricePairs.add(pairKey(pair.clubId, pair.zoneId));
      }
      if (!state.priceTariffId) state.priceTariffId = state.overviewTariffId;
      if (!state.copyFromTariff) state.copyFromTariff = state.overviewTariffId;
      if (!state.copyToTariff) state.copyToTariff = state.overviewTariffId;
      if (!state.copyFromClub) state.copyFromClub = state.overviewClubId;
      if (!state.copyToClub) state.copyToClub = state.overviewClubId;
      if (!state.copyFromZone) state.copyFromZone = state.overviewZoneId;
      state.status = `Загружено тарифов: ${state.catalog.tariffs.length}, клубов: ${state.catalog.clubs.length}`;
    } catch (error) {
      state.error = error.message || String(error);
    } finally {
      state.loading = false;
      render();
    }
    return state.catalog;
  }

  async function loadPeriods(tariffId, { draft = false, clubId = null, zoneId = null } = {}) {
    const key = periodCacheKey(tariffId, draft, clubId, zoneId);
    if (state.periods.has(key)) return state.periods.get(key);
    const sp = new URLSearchParams({ tariff_id: String(tariffId), is_draft: draft ? '1' : '0' });
    if (!draft) {
      sp.set('club_id', String(clubId));
      sp.set('zone_id', String(zoneId));
    }
    const json = await masterApi('/tariffs/time-periods?' + sp.toString());
    const rows = itemsOf(json, 'периоды').map(row => ({
      id: Number(row.id),
      tariff_id: Number(row.tariff_id),
      club_id: row.club_id == null ? null : Number(row.club_id),
      zone_id: row.zone_id == null ? null : Number(row.zone_id),
      group_id: row.group_id == null ? null : Number(row.group_id),
      time_from: hm(row.time_from),
      time_to: hm(row.time_to),
      visible_time_from: row.visible_time_from ? hm(row.visible_time_from) : '',
      visible_time_to: row.visible_time_to ? hm(row.visible_time_to) : '',
      price: Number(row.price),
      is_draft: Boolean(row.is_draft)
    }));
    state.periods.set(key, rows);
    return rows;
  }

  async function loadTariffPeriods(tariffId, { draft = false, pairs = null } = {}) {
    if (draft) return loadPeriods(tariffId, { draft: true });
    const list = pairs || allPairs();
    const chunks = await mapPool(list, CONCURRENCY, pair => loadPeriods(tariffId, {
      draft: false,
      clubId: pair.clubId,
      zoneId: pair.zoneId
    }));
    return chunks.flat();
  }

  function selectedPairs(set) {
    return allPairs().filter(pair => set.has(pairKey(pair.clubId, pair.zoneId)));
  }

  function setProgress(done, total, text) {
    state.progress = { done, total, text };
    render();
  }

  async function withBusy(fn) {
    if (state.busy) return;
    state.busy = true;
    state.cancelled = false;
    state.error = '';
    render();
    try {
      await fn();
    } catch (error) {
      state.error = error.message || String(error);
    } finally {
      state.busy = false;
      state.progress = null;
      render();
    }
  }

  function periodBody(period, price) {
    const draft = Boolean(period.is_draft);
    return {
      tariffId: period.tariff_id,
      isDraft: draft,
      clubId: draft ? null : period.club_id,
      zoneId: draft ? null : period.zone_id,
      groupIds: period.group_id != null ? [period.group_id] : [],
      timeFrom: period.time_from,
      timeTo: period.time_to,
      visibleTimeFrom: period.visible_time_from || null,
      visibleTimeTo: period.visible_time_to || null,
      price
    };
  }

  async function updatePeriod(period, price) {
    await masterApi(`/tariffs/time-periods/${period.id}`, {
      method: 'POST',
      body: periodBody(period, price)
    });
  }

  async function createPeriod(payload) {
    const json = await masterApi('/tariffs/time-periods', { method: 'POST', body: payload });
    return itemsOf(json, 'создание периода');
  }

  async function deletePeriod(id) {
    await masterApi(`/tariffs/time-periods/${id}/delete`, { method: 'POST', body: {} });
  }

  function nextPrice(current) {
    const value = money(state.priceValue);
    if (value == null) throw new Error('Укажите число для изменения цены');
    if (state.priceMode === 'set') return value;
    if (state.priceMode === 'add') return Math.round((current + value) * 100) / 100;
    if (state.priceMode === 'percent') return Math.round(current * (1 + value / 100) * 100) / 100;
    throw new Error('Неизвестный режим изменения цены');
  }

  function exportRows(tariff, periods, draft) {
    const headerReady = [];
    for (const period of periods) {
      headerReady.push([
        tariff.name,
        tariff.id,
        typeLabel(tariff.type),
        draft ? '1' : '0',
        draft ? '' : clubName(period.club_id),
        draft ? '' : period.club_id,
        draft ? '' : zoneName(period.zone_id),
        draft ? '' : period.zone_id,
        groupById(period.group_id)?.name || '',
        period.group_id ?? '',
        period.time_from,
        period.time_to,
        period.visible_time_from,
        period.visible_time_to,
        period.price
      ]);
    }
    return headerReady;
  }

  const EXPORT_HEADERS = [
    'Тариф', 'ID тарифа', 'Тип', 'Шаблон',
    'Название Клуба', 'ID Клуба', 'Название Зоны', 'ID Зоны',
    'Группа дней', 'ID Групп Дней',
    'Старт От', 'Старт До', 'Отображение От', 'Отображение До', 'Цена'
  ];

  async function runExport() {
    await loadCatalog();
    const tariffIds = [...state.exportTariffIds];
    if (!tariffIds.length) throw new Error('Выберите хотя бы один тариф');
    const pairs = selectedPairs(state.exportPairs);
    if (!pairs.length && !state.exportDraft) throw new Error('Выберите хотя бы одну зону');
    const rows = [EXPORT_HEADERS];
    let done = 0;
    const total = tariffIds.length * ((state.exportDraft ? 1 : 0) + (pairs.length ? 1 : 0));
    for (const tariffId of tariffIds) {
      const tariff = tariffById(tariffId);
      if (!tariff) continue;
      if (pairs.length) {
        setProgress(done, total, `Читаю цены «${tariff.name}»`);
        const periods = await loadTariffPeriods(tariffId, { pairs });
        rows.push(...exportRows(tariff, periods, false));
        done++;
      }
      if (state.exportDraft) {
        setProgress(done, total, `Читаю шаблон «${tariff.name}»`);
        const draft = await loadTariffPeriods(tariffId, { draft: true });
        rows.push(...exportRows(tariff, draft, true));
        done++;
      }
    }
    if (rows.length < 2) throw new Error('Нет данных для экспорта: в выбранных зонах нет периодов');
    const stamp = new Date().toISOString().slice(0, 10);
    downloadCsv(rows, `tariffs_${location.hostname}_${stamp}.csv`);
    state.status = `Экспортировано периодов: ${rows.length - 1}`;
  }

  function uniqueBy(rows, keyFn) {
    const map = new Map();
    for (const row of rows) {
      const key = keyFn(row);
      if (!map.has(key)) map.set(key, row);
    }
    return [...map.values()];
  }

  function autoMapName(sourceName, items) {
    const key = norm(sourceName);
    if (!key) return '';
    const hits = items.filter(item => norm(item.name) === key);
    return hits.length === 1 ? String(hits[0].id) : '';
  }

  function prepareImportMaps(rows) {
    const tariffs = uniqueBy(rows, row => row.tariff || row.tariffId || 'current');
    state.importTariffMap = {};
    for (const row of tariffs) {
      const key = row.tariff || row.tariffId || 'current';
      state.importTariffMap[key] = autoMapName(row.tariff, catalog().tariffs)
        || (tariffById(Number(row.tariffId)) ? String(row.tariffId) : '')
        || (state.overviewTariffId ? String(state.overviewTariffId) : '');
    }
    const pairs = uniqueBy(rows.filter(row => row.draft !== '1'), row => `${row.club}|${row.zone}|${row.clubId}|${row.zoneId}`);
    state.importClubZoneMap = {};
    for (const row of pairs) {
      const key = `${row.club}|${row.zone}|${row.clubId}|${row.zoneId}`;
      const clubId = autoMapName(row.club, catalog().clubs) || (clubById(Number(row.clubId)) ? String(row.clubId) : '');
      const club = clubById(Number(clubId));
      const zoneItems = (club?.pc_types || []).map(id => zoneById(id)).filter(Boolean);
      const zoneId = autoMapName(row.zone, zoneItems) || (zoneItems.some(z => String(z.id) === String(row.zoneId)) ? String(row.zoneId) : '');
      state.importClubZoneMap[key] = { clubId, zoneId };
    }
    const groups = uniqueBy(rows, row => row.group || row.groupId);
    state.importGroupMap = {};
    for (const row of groups) {
      const key = row.group || row.groupId;
      const ids = String(row.groupId || '').split(',').map(v => v.trim()).filter(Boolean);
      state.importGroupMap[key] = autoMapName(row.group, catalog().dayGroups)
        || (ids.length === 1 && groupById(Number(ids[0])) ? ids[0] : '');
    }
  }

  async function readImportFile(file) {
    const text = await file.text();
    const table = parseCsv(text);
    if (table.length < 2) throw new Error('CSV пуст или без строк данных');
    const idx = headerIndex(table[0]);
    if (idx.timeFrom < 0 || idx.timeTo < 0 || idx.price < 0) {
      throw new Error('В CSV нет колонок времени или цены');
    }
    const rows = [];
    table.slice(1).forEach((raw, i) => {
      const price = money(cell(raw, idx.price));
      const timeFrom = hm(cell(raw, idx.timeFrom));
      const timeTo = hm(cell(raw, idx.timeTo));
      if (price == null || !timeFrom || !timeTo) {
        throw new Error(`Строка ${i + 2}: некорректное время или цена`);
      }
      rows.push({
        line: i + 2,
        tariff: cell(raw, idx.tariff),
        tariffId: cell(raw, idx.tariffId),
        type: cell(raw, idx.type),
        draft: /^(1|true|да|шаблон)$/i.test(cell(raw, idx.draft)) ? '1' : '0',
        club: cell(raw, idx.club),
        clubId: cell(raw, idx.clubId),
        zone: cell(raw, idx.zone),
        zoneId: cell(raw, idx.zoneId),
        group: cell(raw, idx.group),
        groupId: cell(raw, idx.groupId),
        timeFrom,
        timeTo,
        visFrom: hm(cell(raw, idx.visFrom)) || timeFrom,
        visTo: hm(cell(raw, idx.visTo)) || timeTo,
        price
      });
    });
    if (!rows.length) throw new Error('CSV не содержит периодов');
    state.importFileName = file.name;
    state.importRows = rows;
    prepareImportMaps(rows);
    state.status = `Прочитано строк: ${rows.length}`;
  }

  function mappedImportRows() {
    return state.importRows.map(row => {
      const tariffKey = row.tariff || row.tariffId || 'current';
      const tariffId = Number(state.importTariffMap[tariffKey]);
      const draft = row.draft === '1' || state.importTargetDraft;
      const pairKeyName = `${row.club}|${row.zone}|${row.clubId}|${row.zoneId}`;
      const mapped = state.importClubZoneMap[pairKeyName] || {};
      const groupKey = row.group || row.groupId;
      const mappedGroup = state.importGroupMap[groupKey];
      const groupIds = mappedGroup
        ? [Number(mappedGroup)]
        : String(row.groupId || '').split(',').map(v => Number(v.trim())).filter(id => groupById(id));
      return {
        ...row,
        tariffId,
        draft,
        clubId: draft ? null : Number(mapped.clubId),
        zoneId: draft ? null : Number(mapped.zoneId),
        groupIds
      };
    });
  }

  async function runImport() {
    await loadCatalog();
    const rows = mappedImportRows();
    if (!rows.length) throw new Error('Нет строк для импорта');
    for (const row of rows) {
      if (!tariffById(row.tariffId)) throw new Error(`Строка ${row.line}: не выбран целевой тариф`);
      if (!row.groupIds.length) throw new Error(`Строка ${row.line}: не сопоставлена группа дней`);
      if (!row.draft && (!clubById(row.clubId) || !zoneById(row.zoneId))) {
        throw new Error(`Строка ${row.line}: не сопоставлены клуб и зона`);
      }
      if (!(row.price > 0)) throw new Error(`Строка ${row.line}: цена должна быть больше нуля`);
    }

    if (state.importMode === 'replace') {
      const wipe = new Map();
      for (const row of rows) {
        const key = row.draft ? `${row.tariffId}|draft` : `${row.tariffId}|${row.clubId}|${row.zoneId}`;
        wipe.set(key, row);
      }
      let wiped = 0;
      for (const row of wipe.values()) {
        const existing = await loadPeriods(row.tariffId, {
          draft: row.draft,
          clubId: row.clubId,
          zoneId: row.zoneId
        });
        for (const period of existing) {
          await deletePeriod(period.id);
          wiped++;
          setProgress(wiped, wiped + rows.length, `Очищаю старые периоды: ${wiped}`);
        }
        state.periods.delete(periodCacheKey(row.tariffId, row.draft, row.clubId, row.zoneId));
      }
    }

    const errors = [];
    let ok = 0;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      setProgress(i, rows.length, `Импорт ${i + 1} из ${rows.length}`);
      try {
        await createPeriod({
          tariffId: row.tariffId,
          isDraft: row.draft,
          clubId: row.draft ? null : row.clubId,
          zoneId: row.draft ? null : row.zoneId,
          groupIds: row.groupIds,
          timeFrom: row.timeFrom,
          timeTo: row.timeTo,
          visibleTimeFrom: row.visFrom,
          visibleTimeTo: row.visTo,
          price: row.price
        });
        ok++;
      } catch (error) {
        errors.push(`Строка ${row.line}: ${error.message}`);
      }
    }
    state.periods.clear();
    state.status = `Импортировано: ${ok} из ${rows.length}`;
    if (errors.length) {
      state.error = errors.slice(0, 8).join('\n') + (errors.length > 8 ? `\n… ещё ${errors.length - 8}` : '');
    }
  }

  async function collectPriceTargets() {
    await loadCatalog();
    const tariffId = Number(state.priceTariffId);
    if (!tariffById(tariffId)) throw new Error('Выберите тариф');
    const from = money(state.priceFrom);
    const periods = state.priceDraft
      ? await loadTariffPeriods(tariffId, { draft: true })
      : await loadTariffPeriods(tariffId, { pairs: selectedPairs(state.pricePairs) });
    return periods.filter(period => {
      if (state.priceGroupId && String(period.group_id) !== String(state.priceGroupId)) return false;
      if (from != null && Math.abs(period.price - from) > 0.009) return false;
      return true;
    });
  }

  async function runPriceUpdate() {
    const targets = await collectPriceTargets();
    if (!targets.length) throw new Error('Нет периодов под выбранные условия');
    const preview = targets.slice(0, 5).map(p => `${p.price} → ${nextPrice(p.price)}`).join(', ');
    if (!confirm(`Будет изменено периодов: ${targets.length}.\nПримеры: ${preview}\n\nПродолжить?`)) return;
    let ok = 0;
    const errors = [];
    for (let i = 0; i < targets.length; i++) {
      const period = targets[i];
      const price = nextPrice(period.price);
      if (!(price > 0)) {
        errors.push(`Период ${period.id}: цена должна быть больше нуля`);
        continue;
      }
      setProgress(i, targets.length, `Цены ${i + 1} из ${targets.length}`);
      try {
        await updatePeriod(period, price);
        ok++;
      } catch (error) {
        errors.push(`Период ${period.id}: ${error.message}`);
      }
    }
    state.periods.clear();
    state.status = `Обновлено цен: ${ok} из ${targets.length}`;
    if (errors.length) state.error = errors.slice(0, 8).join('\n');
  }

  async function runCopy() {
    await loadCatalog();
    const body = {
      tariffId: Number(state.copyFromTariff),
      clubId: Number(state.copyFromClub),
      zoneId: Number(state.copyFromZone),
      newTariffId: Number(state.copyToTariff),
      newClubId: Number(state.copyToClub),
      newZoneId: Number(state.copyToZone)
    };
    if (Object.values(body).some(v => !Number.isFinite(v))) throw new Error('Заполните источник и назначение');
    if (
      body.tariffId === body.newTariffId
      && body.clubId === body.newClubId
      && body.zoneId === body.newZoneId
    ) throw new Error('Источник и назначение совпадают');
    const from = `${tariffById(body.tariffId)?.name} / ${clubName(body.clubId)} / ${zoneName(body.zoneId)}`;
    const to = `${tariffById(body.newTariffId)?.name} / ${clubName(body.newClubId)} / ${zoneName(body.newZoneId)}`;
    if (!confirm(`Скопировать цены?\n\nИз: ${from}\nВ: ${to}\n\nТекущие периоды назначения будут удалены.`)) return;
    await masterApi('/tariffs/time-periods/copy', { method: 'POST', body });
    state.periods.clear();
    state.status = `Скопировано: ${from} → ${to}`;
  }

  async function runApplyTemplate() {
    const tariffId = Number(state.overviewTariffId);
    const tariff = tariffById(tariffId);
    if (!tariff) throw new Error('Выберите тариф');
    if (!confirm(`Применить шаблон «${tariff.name}» ко всем клубам и зонам?\nТекущие цены будут заменены, черновик шаблона очистится.`)) return;
    await masterApi(`/tariffs/time-periods/${tariffId}/apply-template`, { method: 'POST', body: {} });
    state.periods.clear();
    state.status = `Шаблон «${tariff.name}» применён`;
  }

  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    if (attrs) {
      for (const [key, value] of Object.entries(attrs)) {
        if (value == null || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'text') node.textContent = value;
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
        else if (key === 'checked' || key === 'disabled' || key === 'selected') node[key] = Boolean(value);
        else node.setAttribute(key, value === true ? '' : String(value));
      }
    }
    for (const child of [].concat(children || [])) {
      if (child == null || child === false) continue;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    }
    return node;
  }

  function optionList(items, selected, placeholder) {
    const frag = document.createDocumentFragment();
    if (placeholder) frag.appendChild(el('option', { value: '', text: placeholder, selected: !selected }));
    for (const item of items) {
      frag.appendChild(el('option', {
        value: String(item.id),
        text: item.label || item.name,
        selected: String(item.id) === String(selected)
      }));
    }
    return frag;
  }

  function clubZonePicker(selectedSet, onChange, query) {
    const wrap = el('div', { class: 'tree' });
    const q = norm(query);
    for (const club of catalog().clubs) {
      const zones = (club.pc_types || []).map(id => zoneById(id)).filter(Boolean)
        .filter(zone => !q || norm(club.name).includes(q) || norm(zone.name).includes(q));
      if (!zones.length) continue;
      const clubKeys = zones.map(zone => pairKey(club.id, zone.id));
      const checkedCount = clubKeys.filter(key => selectedSet.has(key)).length;
      const box = el('label', { class: 'club' }, [
        el('input', {
          type: 'checkbox',
          checked: checkedCount === clubKeys.length,
          onChange: (event) => {
            for (const key of clubKeys) {
              if (event.target.checked) selectedSet.add(key);
              else selectedSet.delete(key);
            }
            onChange();
          }
        }),
        el('span', { text: club.name + (club.active === false ? ' · выкл' : '') })
      ]);
      const list = el('div', { class: 'zones' });
      for (const zone of zones) {
        const key = pairKey(club.id, zone.id);
        list.appendChild(el('label', { class: 'zone' }, [
          el('input', {
            type: 'checkbox',
            checked: selectedSet.has(key),
            onChange: (event) => {
              if (event.target.checked) selectedSet.add(key);
              else selectedSet.delete(key);
              onChange();
            }
          }),
          el('span', { text: zone.name })
        ]));
      }
      wrap.append(box, list);
    }
    return wrap;
  }

  function bindRulerHover(ruler) {
    ruler.addEventListener('mouseover', (event) => {
      const seg = event.target.closest('.seg');
      const id = seg?.getAttribute('data-id');
      ruler.querySelectorAll('.seg').forEach(node => {
        node.classList.toggle('lit', Boolean(id) && node.getAttribute('data-id') === id);
      });
    });
    ruler.addEventListener('mouseleave', () => {
      ruler.querySelectorAll('.seg.lit').forEach(node => node.classList.remove('lit'));
    });
  }

  function renderLane(group, periods, lane, showVisibility) {
    const segments = buildRulerSegments(periods, group.id, lane);
    const track = el('div', { class: 'lane-track' });
    for (const seg of segments) {
      const filled = seg.id != null && (lane === 'visible' || seg.price > 0);
      const node = el('span', {
        class: filled ? 'seg filled' : 'seg',
        title: filled ? `${seg.startHm} · ${seg.price}` : '',
        style: `flex-grow:${seg.widthMin};flex-basis:0;${filled ? `background:${group.color};color:${contrastingInk(group.color)}` : ''}`
      });
      if (seg.id != null) node.setAttribute('data-id', String(seg.id));
      if (filled && lane === 'price') node.textContent = String(seg.price);
      track.appendChild(node);
    }
    return el('div', { class: `lane lane-${lane}` }, [
      el('span', { class: 'lane-icon', text: lane === 'price' ? '₽' : '◉', title: lane === 'price' ? 'Цена' : 'Отображение' }),
      track
    ]);
  }

  function renderRuler({ title, periods, tariff, incomplete, actions }) {
    const showVisibility = tariffShowsVisibility(tariff);
    const hours = el('div', { class: 'hours' }, [
      ...HOURS.map(h => el('span', { text: String(h) })),
      el('span', { class: 'hours-end', text: 'дни' })
    ]);
    const ruler = el('section', { class: showVisibility ? 'ruler dual' : 'ruler' }, [
      el('div', { class: 'ruler-head' }, [
        el('h4', { class: 'ruler-title' }, [
          title,
          incomplete ? el('span', { class: 'badge', text: 'не задано полностью' }) : null
        ]),
        actions ? el('div', { class: 'row' }, actions) : null
      ]),
      hours
    ]);
    for (const group of catalog().dayGroups) {
      const stack = el('div', { class: 'stack-lanes' }, [
        renderLane(group, periods, 'price', showVisibility),
        showVisibility ? renderLane(group, periods, 'visible', showVisibility) : null
      ]);
      ruler.appendChild(el('div', { class: 'ruler-row' }, [
        stack,
        el('span', { class: 'ruler-label', title: group.name, text: group.name })
      ]));
    }
    bindRulerHover(ruler);
    return ruler;
  }

  function startCopyFrom(clubId, zoneId) {
    state.copyFromTariff = state.overviewTariffId;
    state.copyFromClub = clubId;
    state.copyFromZone = zoneId;
    state.copyToTariff = state.overviewTariffId;
    state.copyToClub = clubId;
    state.copyToZone = null;
    state.tab = 'copy';
    render();
  }

  async function fillOverview() {
    if (!state.open || state.tab !== 'overview' || !state.catalog || !state.overviewTariffId) return;
    const mount = shadow.getElementById('overview-matrix');
    if (!mount) return;
    mount.textContent = 'Загружаю линейки…';
    try {
      const tariff = tariffById(state.overviewTariffId);
      const blocks = [];
      if (state.overviewDraft) {
        const periods = await loadPeriods(state.overviewTariffId, { draft: true });
        blocks.push(renderRuler({
          title: `Шаблон · ${tariff?.name || ''}`,
          periods,
          tariff
        }));
      } else {
        const zones = clubZones(state.overviewClubId);
        if (!zones.length) {
          mount.textContent = 'У клуба нет зон';
          return;
        }
        const loaded = await mapPool(zones, CONCURRENCY, zone => loadPeriods(state.overviewTariffId, {
          draft: false,
          clubId: state.overviewClubId,
          zoneId: zone.id
        }));
        if (!state.open || state.tab !== 'overview') return;
        if (loaded.every((periods) => !periods?.length)) {
          blocks.push(el('p', { class: 'preview-note', text: 'У этого клуба цены для тарифа не заданы. Выберите другой клуб слева.' }));
        }
        zones.forEach((zone, index) => {
          const periods = loaded[index] || [];
          const covered = new Set(periods.filter(p => p.group_id != null).map(p => p.group_id));
          const incomplete = tariff && (tariff.type === 'basic' || tariff.type === 'basic+')
            && catalog().dayGroups.some(g => !covered.has(g.id));
          const club = clubName(state.overviewClubId);
          blocks.push(renderRuler({
            title: catalog().clubs.length > 1 ? `${club} — ${zone.name}` : zone.name,
            periods,
            tariff,
            incomplete,
            actions: [
              el('button', {
                type: 'button',
                class: 'ghost',
                text: 'Копировать',
                onClick: () => startCopyFrom(state.overviewClubId, zone.id)
              })
            ]
          }));
        });
      }
      if (!state.open || state.tab !== 'overview') return;
      mount.replaceChildren(...blocks);
      const stat = shadow.getElementById('overview-stat');
      if (stat) stat.textContent = `${catalog().dayGroups.length} групп дней · линейка как в кабинете`;
    } catch (error) {
      mount.textContent = error.message;
    }
  }

  function renderOverview() {
    const data = catalog();
    const clubs = data.clubs;
    const pickClub = !state.overviewDraft && clubs.length > 1;

    let aside = null;
    if (pickClub) {
      const list = el('div', { class: 'club-list' });
      for (const club of clubs) {
        list.appendChild(el('button', {
          type: 'button',
          class: club.id === state.overviewClubId ? 'club-item on' : 'club-item',
          text: club.name,
          onClick: () => {
            state.overviewClubId = club.id;
            state.overviewZoneId = club.pc_types?.[0] ?? null;
            render();
          }
        }));
      }
      const filter = () => {
        const q = norm(state.clubQuery || '');
        [...list.children].forEach((node) => { node.hidden = Boolean(q) && !norm(node.textContent).includes(q); });
      };
      filter();
      aside = el('aside', { class: 'card clubs' }, [
        el('input', {
          class: 'search',
          placeholder: `Поиск клуба · ${clubs.length}`,
          value: state.clubQuery || '',
          onInput: (e) => { state.clubQuery = e.target.value; filter(); }
        }),
        list
      ]);
    }

    const box = el('div', { class: 'stack' }, [
      el('div', { class: 'grid2' }, [
        el('label', null, ['Тариф', el('select', {
          onChange: (e) => { state.overviewTariffId = Number(e.target.value); render(); }
        }, [optionList(data.tariffs.map(t => ({ id: t.id, name: `${t.name} · ${typeLabel(t.type)}` })), state.overviewTariffId)])]),
        el('label', { class: 'check' }, [
          el('input', {
            type: 'checkbox',
            checked: state.overviewDraft,
            onChange: (e) => { state.overviewDraft = e.target.checked; render(); }
          }),
          'Показать шаблон, а не живые цены'
        ])
      ]),
      el('div', { class: pickClub ? 'overview' : 'overview wide' }, [
        aside,
        el('div', { class: 'stack' }, [
          el('div', { class: 'row between' }, [
            el('span', { id: 'overview-stat', class: 'muted' }),
            el('button', {
              class: 'ghost',
              type: 'button',
              text: 'Применить шаблон ко всем зонам',
              onClick: () => withBusy(runApplyTemplate)
            })
          ]),
          el('div', { id: 'overview-matrix', class: 'stack' }, ['Загружаю линейки…'])
        ])
      ])
    ]);
    queueMicrotask(fillOverview);
    return box;
  }

  function renderExport() {
    const data = catalog();
    const tariffs = el('div', { class: 'tariff-list' });
    for (const tariff of data.tariffs) {
      tariffs.appendChild(el('label', { class: 'check' }, [
        el('input', {
          type: 'checkbox',
          checked: state.exportTariffIds.has(tariff.id),
          onChange: (e) => {
            if (e.target.checked) state.exportTariffIds.add(tariff.id);
            else state.exportTariffIds.delete(tariff.id);
            render();
          }
        }),
        `${tariff.name} · ${typeLabel(tariff.type)}`
      ]));
    }
    return el('div', { class: 'stack' }, [
      el('p', { class: 'lead', text: 'Выгрузите несколько тарифов и зон в один CSV.' }),
      el('div', { class: 'split' }, [
        el('div', { class: 'card' }, [
          el('div', { class: 'row between' }, [
            el('h3', { text: 'Тарифы' }),
            el('div', { class: 'row' }, [
              el('button', { type: 'button', class: 'ghost sm', text: 'Все', onClick: () => { data.tariffs.forEach(t => state.exportTariffIds.add(t.id)); render(); } }),
              el('button', { type: 'button', class: 'ghost sm', text: 'Снять', onClick: () => { state.exportTariffIds.clear(); render(); } })
            ])
          ]),
          tariffs
        ]),
        el('div', { class: 'card' }, [
          el('div', { class: 'row between' }, [
            el('h3', { text: 'Клубы и зоны' }),
            el('div', { class: 'row' }, [
              el('button', { type: 'button', class: 'ghost sm', text: 'Все', onClick: () => { allPairs().forEach(p => state.exportPairs.add(pairKey(p.clubId, p.zoneId))); render(); } }),
              el('button', { type: 'button', class: 'ghost sm', text: 'Снять', onClick: () => { state.exportPairs.clear(); render(); } })
            ])
          ]),
          el('input', {
            class: 'search',
            placeholder: 'Поиск клуба или зоны',
            value: state.exportQuery,
            onInput: (e) => {
              state.exportQuery = e.target.value;
              const pos = e.target.selectionStart;
              render();
              const input = shadow.querySelector('.search');
              if (input) {
                input.focus();
                input.setSelectionRange(pos, pos);
              }
            }
          }),
          clubZonePicker(state.exportPairs, render, state.exportQuery)
        ])
      ]),
      el('label', { class: 'check' }, [
        el('input', {
          type: 'checkbox',
          checked: state.exportDraft,
          onChange: (e) => { state.exportDraft = e.target.checked; render(); }
        }),
        'Добавить шаблоны выбранных тарифов'
      ]),
      el('button', {
        type: 'button',
        class: 'primary',
        text: state.busy ? 'Выгружаю…' : 'Скачать CSV',
        disabled: state.busy,
        onClick: () => withBusy(runExport)
      })
    ]);
  }

  function renderImport() {
    const data = catalog();
    const box = el('div', { class: 'stack' }, [
      el('p', { class: 'lead', text: 'Клубы, зоны и группы дней сопоставляются по названию. Старые CSV тоже читаются.' }),
      el('input', {
        type: 'file',
        accept: '.csv,text/csv',
        onChange: (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          withBusy(async () => {
            await loadCatalog();
            await readImportFile(file);
          });
        }
      })
    ]);
    if (!state.importRows.length) return box;

    box.appendChild(el('div', { class: 'muted', text: `${state.importFileName}: ${state.importRows.length} строк` }));
    box.appendChild(el('div', { class: 'grid2' }, [
      el('label', null, ['Режим', el('select', {
        onChange: (e) => { state.importMode = e.target.value; render(); }
      }, [
        el('option', { value: 'add', text: 'Добавить периоды', selected: state.importMode === 'add' }),
        el('option', { value: 'replace', text: 'Очистить выбранные зоны и залить заново', selected: state.importMode === 'replace' })
      ])]),
      el('label', { class: 'check' }, [
        el('input', {
          type: 'checkbox',
          checked: state.importTargetDraft,
          onChange: (e) => { state.importTargetDraft = e.target.checked; render(); }
        }),
        'Писать в шаблон тарифа'
      ])
    ]));

    const tariffTable = el('table', { class: 'map' });
    tariffTable.appendChild(el('thead', null, [el('tr', null, [el('th', { text: 'Тариф из CSV' }), el('th', { text: 'Куда писать' })])]));
    const tariffBody = el('tbody');
    for (const [key, value] of Object.entries(state.importTariffMap)) {
      tariffBody.appendChild(el('tr', null, [
        el('td', { text: key }),
        el('td', null, [el('select', {
          onChange: (e) => { state.importTariffMap[key] = e.target.value; render(); }
        }, [optionList(data.tariffs, value, 'Выберите тариф')])])
      ]));
    }
    tariffTable.appendChild(tariffBody);
    box.appendChild(tariffTable);

    if (!state.importTargetDraft) {
      const pairTable = el('table', { class: 'map' });
      pairTable.appendChild(el('thead', null, [el('tr', null, [
        el('th', { text: 'Клуб / зона из CSV' }),
        el('th', { text: 'Клуб' }),
        el('th', { text: 'Зона' })
      ])]));
      const pairBody = el('tbody');
      for (const [key, mapped] of Object.entries(state.importClubZoneMap)) {
        const [club, zone] = key.split('|');
        const clubSelect = el('select', {
          onChange: (e) => {
            state.importClubZoneMap[key].clubId = e.target.value;
            state.importClubZoneMap[key].zoneId = '';
            render();
          }
        }, [optionList(data.clubs, mapped.clubId, 'Не импортировать')]);
        const clubObj = clubById(Number(mapped.clubId));
        const zones = (clubObj?.pc_types || []).map(id => zoneById(id)).filter(Boolean);
        const zoneSelect = el('select', {
          onChange: (e) => { state.importClubZoneMap[key].zoneId = e.target.value; render(); }
        }, [optionList(zones, mapped.zoneId, 'Выберите зону')]);
        pairBody.appendChild(el('tr', null, [
          el('td', { text: `${club || '—'} / ${zone || '—'}` }),
          el('td', null, [clubSelect]),
          el('td', null, [zoneSelect])
        ]));
      }
      pairTable.appendChild(pairBody);
      box.appendChild(pairTable);
    }

    const groupTable = el('table', { class: 'map' });
    groupTable.appendChild(el('thead', null, [el('tr', null, [el('th', { text: 'Группа дней из CSV' }), el('th', { text: 'Группа на сайте' })])]));
    const groupBody = el('tbody');
    for (const [key, value] of Object.entries(state.importGroupMap)) {
      groupBody.appendChild(el('tr', null, [
        el('td', { text: key || '—' }),
        el('td', null, [el('select', {
          onChange: (e) => { state.importGroupMap[key] = e.target.value; render(); }
        }, [optionList(data.dayGroups, value, 'Выберите группу')])])
      ]));
    }
    groupTable.appendChild(groupBody);
    box.appendChild(groupTable);

    const preview = el('table', { class: 'map' });
    preview.appendChild(el('thead', null, [el('tr', null, [
      'Строка', 'Время', 'Цена', 'Группа'
    ].map(text => el('th', { text })))]));
    const previewBody = el('tbody');
    mappedImportRows().slice(0, 12).forEach(row => {
      previewBody.appendChild(el('tr', null, [
        el('td', { text: String(row.line) }),
        el('td', { text: `${row.timeFrom}–${row.timeTo}` }),
        el('td', { text: String(row.price) }),
        el('td', { text: row.groupIds.map(id => groupById(id)?.name || id).join(', ') })
      ]));
    });
    preview.appendChild(previewBody);
    box.appendChild(el('h3', { text: 'Предпросмотр' }));
    box.appendChild(preview);
    box.appendChild(el('div', { id: 'import-preview', class: 'stack' }));
    box.appendChild(el('button', {
      type: 'button',
      class: 'primary',
      text: state.busy ? 'Импортирую…' : 'Применить импорт',
      disabled: state.busy,
      onClick: () => withBusy(runImport)
    }));
    queueMicrotask(fillImportPreview);
    return box;
  }

  async function fillImportPreview() {
    if (!state.open || state.tab !== 'import' || !state.importRows.length) return;
    const mount = shadow.getElementById('import-preview');
    if (!mount) return;
    const rows = mappedImportRows().filter(row => tariffById(row.tariffId) && row.groupIds.length && (row.draft || (clubById(row.clubId) && zoneById(row.zoneId))));
    if (!rows.length) {
      mount.replaceChildren(el('p', { class: 'preview-note', text: 'Соберите сопоставление — появится линейка импорта.' }));
      return;
    }
    const first = rows[0];
    const same = rows.filter(row => row.tariffId === first.tariffId && row.draft === first.draft && row.clubId === first.clubId && row.zoneId === first.zoneId);
    const periods = same.flatMap((row, index) => row.groupIds.map(groupId => ({
      id: index + 1,
      group_id: groupId,
      time_from: row.timeFrom,
      time_to: row.timeTo,
      visible_time_from: row.visFrom,
      visible_time_to: row.visTo,
      price: row.price
    })));
    const tariff = tariffById(first.tariffId);
    const title = first.draft
      ? `Линейка импорта · шаблон ${tariff?.name || ''}`
      : `Линейка импорта · ${tariff?.name || ''} · ${clubName(first.clubId)} — ${zoneName(first.zoneId)}`;
    mount.replaceChildren(renderRuler({ title, periods, tariff }));
  }

  async function fillPricePreview() {
    if (!state.open || state.tab !== 'prices' || !state.catalog) return;
    const mount = shadow.getElementById('price-preview');
    if (!mount) return;
    const tariff = tariffById(Number(state.priceTariffId));
    if (!tariff) {
      mount.replaceChildren(el('p', { class: 'preview-note', text: 'Выберите тариф для превью.' }));
      return;
    }
    mount.replaceChildren(el('p', { class: 'preview-note', text: 'Загружаю превью цен…' }));
    try {
      let periods;
      let title;
      if (state.priceDraft) {
        periods = await loadPeriods(tariff.id, { draft: true });
        title = `Шаблон · ${tariff.name}`;
      } else {
        const pair = selectedPairs(state.pricePairs)[0];
        if (!pair) {
          mount.replaceChildren(el('p', { class: 'preview-note', text: 'Выберите хотя бы одну зону.' }));
          return;
        }
        periods = await loadPeriods(tariff.id, { clubId: pair.clubId, zoneId: pair.zoneId });
        title = `${clubName(pair.clubId)} — ${zoneName(pair.zoneId)}`;
      }
      if (!state.open || state.tab !== 'prices') return;
      const from = money(state.priceFrom);
      const canPreview = money(state.priceValue) != null;
      const after = periods.map(period => {
        if (state.priceGroupId && String(period.group_id) !== String(state.priceGroupId)) return period;
        if (from != null && Math.abs(period.price - from) > 0.009) return period;
        if (!canPreview) return period;
        return { ...period, price: nextPrice(period.price) };
      });
      mount.replaceChildren(...[
        renderRuler({ title: `Сейчас · ${title}`, periods, tariff }),
        canPreview ? el('div', { class: 'preview-arrow', text: '↓ станет после изменения' }) : null,
        canPreview ? renderRuler({ title: `После · ${title}`, periods: after, tariff }) : null
      ].filter(Boolean));
    } catch (error) {
      mount.replaceChildren(el('p', { class: 'preview-note', text: error.message }));
    }
  }

  function renderPrices() {
    const data = catalog();
    const box = el('div', { class: 'stack' }, [
      el('p', { class: 'lead', text: 'Массово меняет цены. Ниже линейка первой выбранной зоны: сейчас и как станет.' }),
      el('div', { class: 'grid3' }, [
        el('label', null, ['Тариф', el('select', {
          onChange: (e) => { state.priceTariffId = Number(e.target.value); render(); }
        }, [optionList(data.tariffs, state.priceTariffId)])]),
        el('label', null, ['Группа дней', el('select', {
          onChange: (e) => { state.priceGroupId = e.target.value; render(); }
        }, [optionList(data.dayGroups, state.priceGroupId, 'Все группы')])]),
        el('label', null, ['Только текущая цена', el('input', {
          type: 'number',
          step: '0.01',
          value: state.priceFrom,
          placeholder: 'любая',
          onChange: (e) => { state.priceFrom = e.target.value; render(); }
        })])
      ]),
      el('label', { class: 'check' }, [
        el('input', {
          type: 'checkbox',
          checked: state.priceDraft,
          onChange: (e) => { state.priceDraft = e.target.checked; render(); }
        }),
        'Менять шаблон, а не живые цены'
      ]),
      state.priceDraft ? null : el('div', { class: 'card' }, [el('h3', { text: 'Клубы и зоны' }), clubZonePicker(state.pricePairs, render, '')]),
      el('div', { class: 'grid3' }, [
        el('label', null, ['Действие', el('select', {
          onChange: (e) => { state.priceMode = e.target.value; render(); }
        }, [
          el('option', { value: 'set', text: 'Поставить цену', selected: state.priceMode === 'set' }),
          el('option', { value: 'add', text: 'Прибавить сумму', selected: state.priceMode === 'add' }),
          el('option', { value: 'percent', text: 'Изменить на %', selected: state.priceMode === 'percent' })
        ])]),
        el('label', null, ['Значение', el('input', {
          type: 'number',
          step: '0.01',
          value: state.priceValue,
          onChange: (e) => { state.priceValue = e.target.value; render(); }
        })]),
        el('button', {
          type: 'button',
          class: 'primary',
          text: state.busy ? 'Обновляю…' : 'Применить к периодам',
          disabled: state.busy,
          onClick: () => withBusy(runPriceUpdate)
        })
      ]),
      el('div', { id: 'price-preview', class: 'stack' })
    ]);
    queueMicrotask(fillPricePreview);
    return box;
  }

  function clubZoneSelects(clubValue, zoneValue, onClub, onZone, zonePlaceholder) {
    const club = clubById(Number(clubValue));
    const zones = (club?.pc_types || []).map(id => zoneById(id)).filter(Boolean);
    return [
      el('select', { onChange: (e) => onClub(Number(e.target.value)) }, [optionList(catalog().clubs, clubValue)]),
      el('select', { onChange: (e) => onZone(Number(e.target.value)) }, [optionList(zones, zoneValue, zonePlaceholder)])
    ];
  }

  async function fillCopyPreview() {
    if (!state.open || state.tab !== 'copy' || !state.catalog) return;
    const mount = shadow.getElementById('copy-preview');
    if (!mount) return;
    const sourceReady = [state.copyFromTariff, state.copyFromClub, state.copyFromZone].every(v => Number.isFinite(Number(v)));
    const targetReady = [state.copyToTariff, state.copyToClub, state.copyToZone].every(v => Number.isFinite(Number(v)) && Number(v) > 0);
    if (!sourceReady || !targetReady) {
      mount.replaceChildren(el('p', { class: 'preview-note', text: 'Выберите зону назначения — покажем, что там сейчас и что станет после копирования.' }));
      return;
    }
    mount.replaceChildren(el('p', { class: 'preview-note', text: 'Загружаю превью…' }));
    try {
      const [sourcePeriods, targetPeriods] = await Promise.all([
        loadPeriods(Number(state.copyFromTariff), {
          clubId: Number(state.copyFromClub),
          zoneId: Number(state.copyFromZone)
        }),
        loadPeriods(Number(state.copyToTariff), {
          clubId: Number(state.copyToClub),
          zoneId: Number(state.copyToZone)
        })
      ]);
      if (!state.open || state.tab !== 'copy') return;
      const sourceTariff = tariffById(Number(state.copyFromTariff));
      const targetTariff = tariffById(Number(state.copyToTariff));
      const same = Number(state.copyFromTariff) === Number(state.copyToTariff)
        && Number(state.copyFromClub) === Number(state.copyToClub)
        && Number(state.copyFromZone) === Number(state.copyToZone);
      mount.replaceChildren(...[
        renderRuler({
          title: `Сейчас: ${targetTariff?.name || ''} · ${clubName(state.copyToClub)} — ${zoneName(state.copyToZone)}`,
          periods: targetPeriods,
          tariff: targetTariff
        }),
        targetPeriods.length ? null : el('p', { class: 'preview-note', text: 'В назначении пока нет периодов.' }),
        el('div', { class: 'preview-arrow', text: same ? 'Источник и назначение совпадают' : '↓ станет после копирования' }),
        renderRuler({
          title: `Источник: ${sourceTariff?.name || ''} · ${clubName(state.copyFromClub)} — ${zoneName(state.copyFromZone)}`,
          periods: sourcePeriods,
          tariff: sourceTariff
        }),
        sourcePeriods.length ? null : el('p', { class: 'preview-note', text: 'В источнике нет периодов — назначение очистится.' })
      ].filter(Boolean));
    } catch (error) {
      mount.replaceChildren(el('p', { class: 'preview-note', text: error.message }));
    }
  }

  function renderCopy() {
    const data = catalog();
    const [fromClub, fromZone] = clubZoneSelects(state.copyFromClub, state.copyFromZone, (id) => {
      state.copyFromClub = id;
      state.copyFromZone = clubById(id)?.pc_types?.[0] ?? null;
      render();
    }, (id) => { state.copyFromZone = id; render(); });
    const [toClub, toZone] = clubZoneSelects(state.copyToClub, state.copyToZone, (id) => {
      state.copyToClub = id;
      state.copyToZone = null;
      render();
    }, (id) => { state.copyToZone = id; render(); }, 'Выберите зону');
    const box = el('div', { class: 'stack' }, [
      el('p', { class: 'lead', text: 'Как в кабинете: сначала смотрим текущие цены назначения, затем линейку источника. После копирования назначение очищается и заполняется заново.' }),
      el('div', { class: 'split' }, [
        el('div', { class: 'stack' }, [
          el('h3', { text: 'Откуда' }),
          el('select', { onChange: (e) => { state.copyFromTariff = Number(e.target.value); render(); } }, [optionList(data.tariffs, state.copyFromTariff)]),
          fromClub, fromZone
        ]),
        el('div', { class: 'stack' }, [
          el('h3', { text: 'Куда' }),
          el('select', { onChange: (e) => { state.copyToTariff = Number(e.target.value); render(); } }, [optionList(data.tariffs, state.copyToTariff)]),
          toClub, toZone
        ])
      ]),
      el('div', { id: 'copy-preview', class: 'copy-preview stack' }),
      el('button', {
        type: 'button',
        class: 'primary',
        text: state.busy ? 'Копирую…' : 'Скопировать цены',
        disabled: state.busy || !state.copyToZone,
        onClick: () => withBusy(runCopy)
      })
    ]);
    queueMicrotask(fillCopyPreview);
    return box;
  }

  function renderPanel() {
    const tabs = [
      ['overview', 'Обзор'],
      ['export', 'Экспорт'],
      ['import', 'Импорт'],
      ['prices', 'Цены'],
      ['copy', 'Копирование']
    ];
    const body = el('div', { class: 'body' });
    if (state.loading) body.appendChild(el('div', { class: 'empty', text: 'Загружаю тарифы…' }));
    else if (!state.catalog) body.appendChild(el('div', { class: 'empty', text: state.error || 'Нет данных' }));
    else if (state.tab === 'overview') body.appendChild(renderOverview());
    else if (state.tab === 'export') body.appendChild(renderExport());
    else if (state.tab === 'import') body.appendChild(renderImport());
    else if (state.tab === 'prices') body.appendChild(renderPrices());
    else body.appendChild(renderCopy());

    const progress = state.progress
      ? el('div', { class: 'progress' }, [
        el('div', { class: 'bar', style: `width:${state.progress.total ? Math.round(state.progress.done / state.progress.total * 100) : 8}%` }),
        el('span', { text: state.progress.text || '' })
      ])
      : null;

    return el('section', { class: 'panel', role: 'dialog', 'aria-label': 'Студия тарифов' }, [
      el('header', { class: 'head' }, [
        el('div', null, [
          el('strong', { text: 'Студия тарифов' }),
          el('div', { class: 'muted', text: location.hostname })
        ]),
        el('div', { class: 'row' }, [
          el('button', { type: 'button', class: 'ghost', text: 'Обновить', onClick: () => loadCatalog(true) }),
          state.busy ? el('button', { type: 'button', class: 'ghost', text: 'Стоп', onClick: () => { state.cancelled = true; } }) : null,
          el('button', { type: 'button', class: 'ghost', text: 'Закрыть', onClick: () => { state.open = false; render(); } })
        ])
      ]),
      el('nav', { class: 'tabs' }, tabs.map(([id, label]) => el('button', {
        type: 'button',
        class: state.tab === id ? 'tab on' : 'tab',
        text: label,
        onClick: () => { state.tab = id; render(); }
      }))),
      state.error ? el('pre', { class: 'error', text: state.error }) : null,
      body,
      progress,
      el('footer', { class: 'foot', text: state.status || 'Готово к работе' })
    ]);
  }

  const SCROLLERS = ['.body', '.club-list', '.tree', '.tariff-list'];

  function siteIsDark() {
    for (const node of [document.body, document.documentElement]) {
      const rgb = node && getComputedStyle(node).backgroundColor.match(/[\d.]+/g);
      if (rgb && (rgb.length < 4 || Number(rgb[3]) > 0)) {
        return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2] < 128;
      }
    }
    return false;
  }

  function render() {
    if (!root) return;
    const onTariff = isTariffPath(location.pathname);
    host.style.display = onTariff ? 'block' : 'none';
    if (!onTariff) {
      state.open = false;
      root.replaceChildren();
      return;
    }
    host.toggleAttribute('data-dark', siteIsDark());
    const wasOpen = Boolean(root.querySelector('.scrim'));
    const scroll = SCROLLERS.map(sel => root.querySelector(sel)?.scrollTop || 0);
    const tabKept = root.querySelector('.panel')?.dataset.tab === state.tab;
    const fab = el('button', {
      type: 'button',
      class: 'fab',
      text: 'Тарифы',
      title: 'Студия тарифов',
      onClick: () => {
        state.open = true;
        render();
        if (!state.catalog) loadCatalog();
      }
    });
    root.replaceChildren(fab);
    if (!state.open) return;
    const panel = renderPanel();
    panel.dataset.tab = state.tab;
    root.appendChild(el('div', {
      class: wasOpen ? 'scrim' : 'scrim enter',
      onClick: (event) => {
        if (event.target === event.currentTarget && !state.busy) { state.open = false; render(); }
      }
    }, [panel]));
    if (tabKept) SCROLLERS.forEach((sel, i) => { const node = root.querySelector(sel); if (node) node.scrollTop = scroll[i]; });
  }

  const style = document.createElement('style');
  style.textContent = `
    :host {
      all: initial;
      --primary: #c83232; --surface: #ffffff; --soft: #f4f4f5; --sunken: #f9fafb;
      --text: #18181b; --muted: #71717a; --line: rgba(24,24,27,.10); --hover: rgba(24,24,27,.06);
      --font: 'SF Pro Display', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif;
      --ease: cubic-bezier(.2,.8,.2,1);
      color-scheme: light;
    }
    :host([data-dark]) {
      --surface: #171717; --soft: #212121; --sunken: #1a1a1a;
      --text: #f4f4f5; --muted: #a1a1aa; --line: rgba(255,255,255,.10); --hover: rgba(255,255,255,.07);
      color-scheme: dark;
    }
    * { box-sizing: border-box; font-family: var(--font); }
    button, input, select { font: inherit; font-size: 13px; color: var(--text); }
    button { cursor: pointer; }
    button:disabled { opacity: .4; cursor: default; }
    button:focus-visible, input:focus-visible, select:focus-visible { outline: 2px solid var(--primary); outline-offset: 2px; }
    .fab {
      position: fixed; left: 18px; bottom: 18px; z-index: 2147483000;
      height: 40px; padding: 0 18px; border: 0; border-radius: 10px;
      background: var(--primary); color: #fff; font-weight: 650;
      box-shadow: 0 10px 30px rgba(0,0,0,.18); transition: transform 100ms var(--ease);
    }
    .fab:active, .primary:active, .ghost:active { transform: scale(.97); }
    .scrim { position: fixed; inset: 0; z-index: 2147483001; display: grid; place-items: center; padding: 24px; background: rgba(0,0,0,.42); }
    .panel {
      width: min(1120px, 100%); height: min(860px, 100%); min-height: 0;
      display: flex; flex-direction: column; overflow: hidden;
      background: var(--surface); color: var(--text); border-radius: 16px; font-size: 13px;
      box-shadow: 0 24px 80px rgba(0,0,0,.28);
    }
    .scrim.enter { animation: fade 180ms var(--ease); }
    .scrim.enter .panel { animation: rise 220ms var(--ease); }
    @keyframes fade { from { opacity: 0; } }
    @keyframes rise { from { opacity: 0; transform: translateY(8px) scale(.985); } }
    .head { display: flex; justify-content: space-between; gap: 12px; align-items: center; padding: 16px 20px 12px; }
    .head strong { font-size: 18px; font-weight: 700; letter-spacing: -.02em; }
    .tabs { display: flex; gap: 2px; margin: 0 20px; padding: 3px; border-radius: 12px; background: var(--soft); width: fit-content; max-width: calc(100% - 40px); overflow-x: auto; flex: none; }
    .tab { height: 30px; padding: 0 14px; border: 0; border-radius: 9px; background: transparent; color: var(--muted); font-weight: 560; white-space: nowrap; }
    .tab:hover { color: var(--text); }
    .tab.on { background: var(--surface); color: var(--text); box-shadow: 0 1px 3px rgba(0,0,0,.14); }
    .ghost, .primary { height: 34px; padding: 0 14px; border: 0; border-radius: 10px; font-weight: 560; transition: transform 100ms var(--ease), background 120ms var(--ease); }
    .ghost { background: var(--soft); }
    .ghost:hover:not(:disabled) { background: var(--hover); }
    .ghost.sm { height: 28px; padding: 0 10px; font-size: 12px; border-radius: 8px; }
    .primary { width: fit-content; background: var(--primary); color: #fff; }
    .body { padding: 16px 20px 20px; overflow: auto; flex: 1; min-height: 0; }
    .foot { border-top: 1px solid var(--line); color: var(--muted); font-size: 12px; padding: 9px 20px; }
    .muted, .lead { color: var(--muted); }
    .lead { margin: 0; line-height: 1.45; }
    h3 { margin: 0; font-size: 13px; font-weight: 650; }
    .stack { display: flex; flex-direction: column; gap: 14px; }
    .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
    .between { justify-content: space-between; }
    .grid2, .grid3, .split { display: grid; gap: 14px; align-items: end; }
    .grid2, .split { grid-template-columns: minmax(0,1fr) minmax(0,1fr); }
    .split { align-items: start; }
    .grid3 { grid-template-columns: repeat(3, minmax(0,1fr)); }
    label { display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--muted); }
    .check, .club, .zone { flex-direction: row; align-items: center; gap: 8px; min-height: 30px; font-size: 13px; color: var(--text); cursor: pointer; }
    input[type="checkbox"] { width: 16px; height: 16px; margin: 0; flex: none; accent-color: var(--primary); }
    select, input[type="number"], input.search, input[type="file"] {
      width: 100%; height: 36px; border: 1px solid var(--line); background: var(--surface);
      border-radius: 10px; padding: 0 10px;
    }
    input[type="file"] { padding: 6px 10px; }
    .card { display: flex; flex-direction: column; gap: 10px; min-width: 0; padding: 14px; border-radius: 14px; background: var(--sunken); border: 1px solid var(--line); }
    .tree, .tariff-list { max-height: 300px; overflow: auto; }
    .tariff-list { display: flex; flex-direction: column; }
    .club { display: flex; font-weight: 650; }
    .zones { margin: 0 0 6px 24px; display: flex; flex-direction: column; }
    .overview { display: grid; grid-template-columns: 240px minmax(0,1fr); gap: 16px; align-items: start; }
    .overview.wide { grid-template-columns: minmax(0,1fr); }
    .clubs { position: sticky; top: 0; gap: 8px; }
    .club-list { display: flex; flex-direction: column; gap: 2px; max-height: 440px; overflow: auto; }
    .club-item { flex: none; min-height: 32px; padding: 6px 10px; border: 0; border-radius: 8px; background: transparent; text-align: left; overflow-wrap: anywhere; }
    .club-item:hover { background: var(--hover); }
    .club-item.on { background: color-mix(in srgb, var(--primary) 13%, transparent); color: var(--primary); font-weight: 650; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th { color: var(--muted); font-weight: 560; font-size: 12px; }
    th, td { border-bottom: 1px solid var(--line); padding: 8px; text-align: left; vertical-align: middle; }
    .error { white-space: pre-wrap; margin: 12px 20px 0; padding: 8px 12px; border-radius: 8px; background: color-mix(in srgb, #e03131 14%, transparent); }
    .progress { padding: 0 20px 10px; color: var(--muted); font-size: 12px; }
    .bar { height: 4px; margin-bottom: 6px; background: var(--primary); border-radius: 99px; }
    .empty { padding: 48px 8px; text-align: center; color: var(--muted); }
    .ruler { display: flex; flex-direction: column; gap: 8px; padding: 14px; border: 1px solid var(--line); border-radius: 14px; overflow-x: auto; flex: none; }
    .ruler-head { display: flex; justify-content: space-between; gap: 8px; align-items: center; flex-wrap: wrap; }
    .ruler-title { margin: 0; font-size: 13px; font-weight: 650; display: inline-flex; gap: 8px; align-items: center; }
    .badge { padding: 2px 8px; border-radius: 999px; background: color-mix(in srgb, var(--primary) 13%, transparent); color: var(--primary); font-size: 11px; font-weight: 560; }
    .hours, .ruler-row { display: grid; grid-template-columns: minmax(0, 1fr) 96px; gap: 10px; min-width: 660px; }
    .hours { grid-template-columns: repeat(24, minmax(0, 1fr)) 96px; gap: 0; column-gap: 0; font-size: 10px; color: var(--muted); text-align: center; padding-left: 22px; }
    .hours-end { text-align: left; padding-left: 10px; }
    .ruler-row { align-items: center; }
    .stack-lanes { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
    .lane { display: grid; grid-template-columns: 16px minmax(0, 1fr); gap: 6px; align-items: center; }
    .lane-icon { font-size: 11px; color: var(--muted); text-align: center; }
    .lane-track { display: flex; gap: 2px; min-height: 26px; border-radius: 8px; overflow: hidden; background: var(--soft); }
    .seg { min-width: 0; padding: 0 2px; font-size: 11px; font-weight: 600; font-variant-numeric: tabular-nums; text-align: center; line-height: 26px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
    .seg.filled { border-radius: 6px; }
    .lane-visible .seg.filled { opacity: .55; }
    .seg.lit { box-shadow: inset 0 0 0 2px var(--text); }
    .ruler-label { font-size: 12px; color: var(--muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .preview-note { margin: 0; padding: 12px; border-radius: 10px; background: var(--sunken); color: var(--muted); font-size: 12px; }
    .preview-arrow { align-self: center; padding: 4px 12px; border-radius: 999px; background: var(--soft); color: var(--muted); font-size: 11px; font-weight: 650; }
    @media (max-width: 800px) { .grid2, .grid3, .split, .overview { grid-template-columns: minmax(0,1fr); } .clubs { position: static; } .club-list { max-height: 180px; } }
    @media (prefers-reduced-motion: reduce) { .scrim.enter, .scrim.enter .panel { animation: none; } }
  `;

  root = document.createElement('div');
  shadow.append(style, root);
  document.documentElement.appendChild(host);

  function syncPath() {
    const path = location.pathname;
    if (path === lastPath) return;
    lastPath = path;
    render();
    if (state.open && isTariffPath(path) && !state.catalog) loadCatalog();
  }

  lastPath = location.pathname;
  render();
  window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && state.open && !state.busy) { state.open = false; render(); }
  });
  setInterval(syncPath, 400);
  window.addEventListener('popstate', syncPath);
})();
