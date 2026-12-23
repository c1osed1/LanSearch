document.addEventListener('DOMContentLoaded', function() {
  function isLanSearchExcludedUrl(url) {
    try {
      const h = new URL(url || '').hostname.toLowerCase();
      return h === 'msgtp.langame.ru'
        || h === 'msgpublic.langame.ru'
      || h === 'global.langame.ru'
      || h.endsWith('.global.langame.ru')
        || h.endsWith('.msgtp.langame.ru')
        || h.endsWith('.msgpublic.langame.ru');
    } catch (_) {
      return false;
    }
  }

  const LAN_SEARCH_SUITABLE_HOSTS = [
    'langame.com', 'langame.ru', 'langame.net', 'langame.org',
    'cls.com', 'cls.ru', 'cls.net', 'cls.org', 'cls.expert',
    'langamesoft.ru', 'langamesoftware.ru', 'langamecloud.ru',
    'langamesftw.ru', 'langame-pr.ru', 'langamepro.ru',
    'langame.global', 'langame-soft.ru', 'langame-server.ru',
    'f5center.com'
  ];

  function isLanSearchSuitableUrl(url) {
    try {
      const u = new URL(url || '');
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
      const h = u.hostname.toLowerCase();
      if (isLanSearchExcludedUrl(url)) return false;
      return LAN_SEARCH_SUITABLE_HOSTS.some((d) => h === d || h.endsWith('.' + d));
    } catch (_) {
      return false;
    }
  }

  function withActiveTab(fn) {
    if (typeof chrome === 'undefined' || !chrome.tabs) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs[0] || !tabs[0].id || !isLanSearchSuitableUrl(tabs[0].url)) return;
      fn(tabs[0]);
    });
  }

  // Элементы интерфейса
  const authSection = document.getElementById('authSection');
  const loginBtn = document.getElementById('loginBtn');
  const authError = document.getElementById('authError');
  
  const accountInfo = document.getElementById('accountInfo');
  const accountUsername = document.getElementById('accountUsername');
  const logoutBtn = document.getElementById('logoutBtn');
  
  const mainContent = document.getElementById('mainContent');
  const favoritesTab = document.getElementById('favoritesTab');
  const searchTab = document.getElementById('searchTab');
  const settingsTab = document.getElementById('settingsTab');
  const favoritesList = document.getElementById('favoritesList');
  const searchInput = document.getElementById('searchInput');
  const categorySelect = document.getElementById('categorySelect');
  const searchResultsList = document.getElementById('searchResultsList');
  const searchResultsCount = document.getElementById('searchResultsCount');
  
  const tabs = document.querySelectorAll('.tab');
  const tabContents = document.querySelectorAll('.tab-content');
  
  // Данные для поиска
  let allWikiFiles = [];
  let categories = [];
  
  // Элементы настроек
  const checkUpdateBtn = document.getElementById('checkUpdateBtn');
  const updateStatus = document.getElementById('updateStatus');
  const themeToggle = document.getElementById('themeToggle');
  const modalBypassToggle = document.getElementById('modalBypassToggle');
  const newUiToggle = document.getElementById('newUiToggle');
  const newUiAllClubsPcToggle = document.getElementById('newUiAllClubsPcToggle');
  const pcStylesToggle = document.getElementById('pcStylesToggle');
  const tableOptimizationToggle = document.getElementById('tableOptimizationToggle');
  const hideCheckboxesToggle = document.getElementById('hideCheckboxesToggle');
  const hideCommentsToggle = document.getElementById('hideCommentsToggle');
  const hideRemoteDownloadToggle = document.getElementById('hideRemoteDownloadToggle');
  const autoLoginToggle = document.getElementById('autoLoginToggle');
  const autoLoginPanel = document.getElementById('autoLoginPanel');
  const autoLoginUsernameInput = document.getElementById('autoLoginUsername');
  const autoLoginPasswordInput = document.getElementById('autoLoginPassword');
  const autoLoginSaveBtn = document.getElementById('autoLoginSaveBtn');
  const autoLoginClearBtn = document.getElementById('autoLoginClearBtn');
  const autoLoginStatus = document.getElementById('autoLoginStatus');
  const customWebSocketToggle = document.getElementById('customWebSocketToggle');

  async function syncAuthFromStorage() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      const data = await new Promise(function (resolve) {
        chrome.storage.local.get(['wikiToken', 'wikiUser', 'msgtpSessionToken'], resolve);
      });
      if (data.wikiToken && data.wikiUser) {
        localStorage.setItem('wikiToken', data.wikiToken);
        var userVal = data.wikiUser;
        localStorage.setItem('wikiUser', typeof userVal === 'string' ? userVal : JSON.stringify(userVal));
      }
      if (data.msgtpSessionToken) {
        localStorage.setItem('msgtpSessionToken', data.msgtpSessionToken);
      }
    }
  }

  function sendAuthMessage(type) {
    return new Promise(function (resolve, reject) {
      chrome.runtime.sendMessage({ type: type }, function (response) {
        const err = chrome.runtime.lastError;
        if (err) reject(new Error(err.message));
        else resolve(response || {});
      });
    });
  }

  const updateBannerDownload = document.getElementById('updateBannerDownload');
  const updateBannerCurrent = document.getElementById('updateBannerCurrent');
  const updateBannerNext = document.getElementById('updateBannerNext');
  const updateBannerCopy = document.getElementById('updateBannerCopy');
  const updateBannerFile = document.getElementById('updateBannerFile');
  let updateDownloadUrl = 'https://github.com/c1osed1/LanSearch/releases/latest';

  function zipNameFromUrl(url) {
    try {
      const name = decodeURIComponent(new URL(url).pathname.split('/').pop() || '');
      return /\.zip$/i.test(name) ? name : 'LanSearch.zip';
    } catch (_) {
      return 'LanSearch.zip';
    }
  }

  function hideUpdateBanner() {
    document.body.classList.remove('update-required');
  }

  function showUpdateBanner(state) {
    const current = state.version || chrome.runtime.getManifest().version;
    const next = state.releaseVersion || current;
    updateDownloadUrl = state.downloadUrl || updateDownloadUrl;
    updateBannerCurrent.textContent = current;
    updateBannerNext.textContent = next;
    updateBannerFile.textContent = zipNameFromUrl(updateDownloadUrl);
    updateBannerCopy.textContent = current === next
      ? 'Вышла новая сборка ' + next + '. Скачайте ZIP с GitHub и замените расширение.'
      : 'Эта сборка больше не принимается. Скачайте актуальный ZIP с GitHub и замените расширение.';
    document.body.classList.add('update-required');
    authSection.style.display = 'none';
    accountInfo.classList.remove('visible');
    mainContent.style.display = 'none';
    authError.style.display = 'none';
  }

  if (updateBannerDownload) {
    updateBannerDownload.addEventListener('click', function () {
      chrome.runtime.sendMessage({ type: 'LANSEARCH_OPEN_RELEASE', url: updateDownloadUrl });
    });
  }

  // Проверка авторизации при загрузке
  async function checkAuth() {
    await syncAuthFromStorage();
    try {
      const state = await sendAuthMessage('LANSEARCH_AUTH_STATE');
      if (!state.matches && state.releaseVersion) {
        loginBtn.disabled = true;
        showUpdateBanner(state);
        return;
      }
      hideUpdateBanner();
      if (!state.matches) {
        showAuthForm();
        loginBtn.disabled = true;
        showAuthError(state.error || 'Не удалось проверить актуальность сборки.');
        return;
      }
      loginBtn.disabled = false;
      if (state.devMode && !wikiAPI.isAuthenticated()) {
        // Wiki без токена недоступна, поэтому открываем «Скрипты»
        document.querySelector('.tab[data-tab="scripts"]').click();
        showMainContent({ username: 'Dev режим' });
        return;
      }
      if (state.ok && wikiAPI.isAuthenticated()) {
        const user = state.user || wikiAPI.getUser();
        showMainContent(user);
        return;
      }
    } catch (e) {
      hideUpdateBanner();
      showAuthForm();
      showAuthError((e && e.message) ? e.message : 'Не удалось проверить сессию.');
      return;
    }
    showAuthForm();
  }

  // Показать форму авторизации
  function showAuthForm() {
    hideUpdateBanner();
    authSection.style.display = 'block';
    accountInfo.classList.remove('visible');
    mainContent.style.display = 'none';
    authError.style.display = 'none';
  }

  // Показать основной контент
  function showMainContent(user) {
    hideUpdateBanner();
    authSection.style.display = 'none';
    accountInfo.classList.add('visible');
    accountUsername.textContent = user.username || 'Пользователь';
    mainContent.style.display = 'block';
    
    // Загружаем избранные файлы если открыта вкладка избранных
    const activeTab = document.querySelector('.tab.active');
    if (activeTab && activeTab.dataset.tab === 'favorites') {
      loadFavoriteFiles();
    }
  }

  // SSO: открыть страницу авторизации на msgtp
  loginBtn.addEventListener('click', function() {
    authError.style.display = 'none';
    if (loginBtn.disabled) return;
    loginBtn.disabled = true;
    loginBtn.textContent = 'Открываю...';
    const extId = chrome.runtime?.id;
    const baseUrl = 'https://msgtp.langame.ru';
    // Firefox использует moz-extension://; бэкенд должен редиректить на этот протокол
    const isFirefox = (chrome.runtime?.getURL?.('') || '').startsWith('moz-extension://');
    let ssoUrl = extId
      ? baseUrl + '/lansearch-sso?ext_id=' + encodeURIComponent(extId)
      : baseUrl + '/auth';
    if (extId && isFirefox) {
      ssoUrl += '&proto=moz-extension';
    }
    chrome.tabs.create({ url: ssoUrl }, function() {
      loginBtn.disabled = false;
      loginBtn.textContent = 'Авторизоваться через msgtp';
      if (window.top !== window) window.parent.postMessage({ lgsPanel: 'close' }, '*');
      else window.close();
    });
  });

  // Показать ошибку авторизации
  function showAuthError(message) {
    authError.textContent = message;
    authError.style.display = 'block';
  }

  // Выход
  logoutBtn.addEventListener('click', function() {
    wikiAPI.logout();
    sendAuthMessage('LANSEARCH_LOGOUT').catch(function () {});
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      chrome.storage.local.remove(['wikiToken', 'wikiUser', 'msgtpSessionToken', 'lansearchSessionToken']);
    }
    try {
      localStorage.removeItem('msgtpSessionToken');
    } catch (e) {}
    showAuthForm();
  });

  function setSwitchState(el, enabled) {
    if (!el) return;
    el.classList.toggle('enabled', !!enabled);
    el.setAttribute('aria-checked', enabled ? 'true' : 'false');
    el.textContent = enabled ? 'Включен' : 'Выключен';
  }

  // Переключение вкладок
  tabs.forEach(tab => {
    tab.addEventListener('click', function() {
      const targetTab = this.dataset.tab;
      
      tabs.forEach(t => {
        t.classList.remove('active');
        t.setAttribute('aria-selected', 'false');
      });
      tabContents.forEach(tc => tc.classList.remove('active'));
      
      this.classList.add('active');
      this.setAttribute('aria-selected', 'true');
      document.getElementById(`${targetTab}Tab`).classList.add('active');
      
      if (targetTab === 'favorites') {
        loadFavoriteFiles();
      } else if (targetTab === 'search') {
        loadSearchData();
      }
    });
  });

  // Загрузка избранных файлов
  async function loadFavoriteFiles() {
    favoritesList.innerHTML = '<div class="loading">Загрузка избранных файлов...</div>';
    
    try {
      const files = await wikiAPI.getFavoriteFiles();
      
      if (files.length === 0) {
        favoritesList.innerHTML = `
          <div class="empty-favorites">
            <div class="empty-favorites-icon">⭐</div>
            <div>Нет избранных файлов</div>
            <div style="margin-top: 8px; font-size: 11px; color: #666;">Добавьте файлы в избранное в Wiki</div>
          </div>
        `;
        return;
      }
      
      favoritesList.innerHTML = '';
      files.forEach(file => {
        const item = createFavoriteItem(file);
        favoritesList.appendChild(item);
      });
    } catch (error) {
      favoritesList.innerHTML = `
        <div class="empty-favorites">
          <div style="color: #dc3545;">Ошибка загрузки: ${escapeHtml(error.message)}</div>
        </div>
      `;
    }
  }

  // Создание элемента избранного файла
  function createFavoriteItem(file) {
    const item = document.createElement('div');
    item.className = 'favorite-item';
    
    // Форматируем размер файла
    const formatFileSize = (bytes) => {
      if (bytes === 0) return '0 B';
      const k = 1024;
      const sizes = ['B', 'KB', 'MB', 'GB'];
      const i = Math.floor(Math.log(bytes) / Math.log(k));
      return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
    };
    
    // Форматируем дату
    const formatDate = (dateString) => {
      const date = new Date(dateString);
      return date.toLocaleDateString('ru-RU');
    };
    
    item.innerHTML = `
      <div class="favorite-item-name">${escapeHtml(file.original_filename)}</div>
      <div class="favorite-item-footer">
        <div class="favorite-item-meta">
          ${formatFileSize(file.file_size)} • ${formatDate(file.created_at)}
        </div>
        <div class="favorite-item-actions">
          <button class="favorite-btn" data-action="download" data-file-id="${file.id}">Скачать</button>
          <button class="favorite-btn secondary" data-action="copy" data-file-id="${file.id}">Скопировать</button>
        </div>
      </div>
    `;
    
    // Обработчики кнопок
    const downloadBtn = item.querySelector('[data-action="download"]');
    const copyBtn = item.querySelector('[data-action="copy"]');
    
    downloadBtn.addEventListener('click', async function(e) {
      e.stopPropagation();
      try {
        await wikiAPI.downloadFile(file);
      } catch (error) {
        alert('Ошибка скачивания: ' + error.message);
      }
    });
    
    copyBtn.addEventListener('click', async function(e) {
      e.stopPropagation();
      try {
        const success = await wikiAPI.copyCommand(file);
        if (success) {
          const originalText = copyBtn.textContent;
          copyBtn.textContent = 'Скопировано!';
          setTimeout(() => {
            copyBtn.textContent = originalText;
          }, 2000);
        } else {
          alert('Не удалось скопировать команду');
        }
      } catch (error) {
        alert('Ошибка копирования: ' + error.message);
      }
    });
    
    return item;
  }

  // Экранирование HTML
  function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  // Загрузка данных для поиска
  async function loadSearchData() {
    try {
      // Загружаем файлы и категории параллельно
      const [files, cats] = await Promise.all([
        wikiAPI.getWikiFiles(),
        wikiAPI.getCategories()
      ]);
      
      allWikiFiles = files;
      categories = cats;
      
      // Заполняем селект категорий
      categorySelect.innerHTML = '<option value="">Все категории</option><option value="-1">Без категории</option>';
      cats.forEach(cat => {
        const option = document.createElement('option');
        option.value = cat.id;
        option.textContent = cat.name;
        categorySelect.appendChild(option);
      });
      
      // Применяем текущие фильтры
      performSearch();
    } catch (error) {
      searchResultsList.innerHTML = `
        <div class="empty-favorites">
          <div style="color: #dc3545;">Ошибка загрузки: ${escapeHtml(error.message)}</div>
        </div>
      `;
    }
  }

  // Выполнение поиска
  function performSearch() {
    const query = searchInput.value.trim().toLowerCase();
    const selectedCategory = categorySelect.value;
    
    let filteredFiles = allWikiFiles;
    
    // Фильтр по категории
    if (selectedCategory !== '') {
      if (selectedCategory === '-1') {
        // Файлы без категории
        filteredFiles = filteredFiles.filter(file => 
          !file.category_id && (!file.category_ids || file.category_ids.length === 0)
        );
      } else {
        const categoryId = parseInt(selectedCategory);
        filteredFiles = filteredFiles.filter(file => 
          file.category_id === categoryId || 
          (file.category_ids && file.category_ids.includes(categoryId))
        );
      }
    }
    
    // Фильтр по поисковому запросу
    if (query) {
      filteredFiles = filteredFiles.filter(file => 
        file.original_filename.toLowerCase().includes(query) ||
        (file.short_description && file.short_description.toLowerCase().includes(query)) ||
        (file.full_description && file.full_description.toLowerCase().includes(query))
      );
    }
    
    // Показываем результаты
    displaySearchResults(filteredFiles);
  }

  // Отображение результатов поиска
  function displaySearchResults(files) {
    if (files.length === 0) {
      searchResultsList.innerHTML = `
        <div class="empty-favorites">
          <div class="empty-favorites-icon">🔍</div>
          <div>Ничего не найдено</div>
        </div>
      `;
      searchResultsCount.textContent = 'Найдено: 0';
      return;
    }
    
    searchResultsCount.textContent = `Найдено: ${files.length}`;
    searchResultsList.innerHTML = '';
    
    files.forEach(file => {
      const item = createFavoriteItem(file);
      searchResultsList.appendChild(item);
    });
  }

  // Обработчики поиска
  searchInput.addEventListener('input', performSearch);
  categorySelect.addEventListener('change', performSearch);

async function initScripts() {

    const manager = new ScriptManager("scriptsList");

    await manager.load();

}


  // ========== НАСТРОЙКИ ==========

  function initThushima() {
    const toggle = document.getElementById('thushimaToggle');
    if (!toggle) return;
    const paint = (enabled) => {
      toggle.classList.toggle('enabled', enabled);
      toggle.setAttribute('aria-checked', enabled ? 'true' : 'false');
      toggle.textContent = enabled ? 'Включен' : 'Выключен';
    };
    chrome.storage.local.get(['thushimaVersion'], (stored) => {
      paint(stored && stored.thushimaVersion === true);
    });
    toggle.addEventListener('click', () => {
      const next = toggle.getAttribute('aria-checked') !== 'true';
      paint(next);
      toggle.disabled = true;
      chrome.runtime.sendMessage({ type: 'THUSHIMA_SET', enabled: next }, () => {
        toggle.disabled = false;
        if (chrome.runtime.lastError) paint(!next);
      });
    });
  }
  
  // Инициализация всех настроек
  function initSettings() {
    initThushima();
    initModalBypass();
    initNewUi();
    initPCStyles();
    initTableOptimization();
    initHideCheckboxes();
    initHideComments();
    initHideRemoteDownload();
    initAutoLogin();
    initCustomWebSocket();
  }

 
  // Обход модальных окон
  let modalBypassEnabled = false;
  
  function initModalBypass() {
    const apply = (enabled) => {
      modalBypassEnabled = !!enabled;
      setModalBypassState(modalBypassEnabled);
      try {
        localStorage.setItem('lanSearchModalBypass', modalBypassEnabled.toString());
      } catch (_) {}
    };

    try {
      if (typeof chrome === 'undefined' || !chrome.storage) {
        apply(localStorage.getItem('lanSearchModalBypass') === 'true');
        return;
      }

      chrome.storage.local.get(['modalBypass'], function(localResult) {
        if (!chrome.runtime.lastError && localResult && localResult.modalBypass !== undefined) {
          apply(localResult.modalBypass);
          return;
        }
        chrome.storage.sync.get(['modalBypass'], function(syncResult) {
          if (!chrome.runtime.lastError && syncResult && syncResult.modalBypass !== undefined) {
            apply(syncResult.modalBypass);
            try { chrome.storage.local.set({ modalBypass: !!syncResult.modalBypass }); } catch (_) {}
            return;
          }
          apply(localStorage.getItem('lanSearchModalBypass') === 'true');
        });
      });
    } catch (e) {
      apply(false);
    }
  }

  function setModalBypassState(enabled) {
    setSwitchState(modalBypassToggle, enabled);
  }

  function syncModalBypassToActiveTab() {
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs[0] || isLanSearchExcludedUrl(tabs[0].url)) return;
      chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        world: 'ISOLATED',
        func: () => {
          if (window.lanSearchSyncModalBypass) window.lanSearchSyncModalBypass();
        }
      }).catch(() => {});
    });
  }

  function toggleModalBypass() {
    modalBypassEnabled = !modalBypassEnabled;
    setModalBypassState(modalBypassEnabled);
    try {
      localStorage.setItem('lanSearchModalBypass', modalBypassEnabled.toString());
    } catch (_) {}

    const payload = { modalBypass: modalBypassEnabled };
    const afterStore = () => syncModalBypassToActiveTab();

    if (typeof chrome !== 'undefined' && chrome.storage) {
      let pending = 0;
      const done = () => {
        pending -= 1;
        if (pending <= 0) afterStore();
      };
      try {
        pending += 1;
        chrome.storage.local.set(payload, done);
      } catch (_) {}
      try {
        pending += 1;
        chrome.storage.sync.set(payload, done);
      } catch (_) {}
      if (pending === 0) afterStore();
    } else {
      afterStore();
    }
  }

  modalBypassToggle.addEventListener('click', toggleModalBypass);

  // Новый UI — отдельно общий и /all_clubs_pc/
  let newUiEnabled = false;
  let newUiAllClubsPcEnabled = false;

  function syncNewUiToActiveTab() {
    if (typeof chrome === 'undefined' || !chrome.tabs || !chrome.scripting) return;
    chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
      if (!tabs[0] || isLanSearchExcludedUrl(tabs[0].url)) return;
      chrome.scripting.executeScript({
        target: { tabId: tabs[0].id },
        func: () => {
          if (window.lanSearchSyncNewUi) window.lanSearchSyncNewUi();
        }
      }).catch(() => {});
    });
  }

  function persistNewUiFlags() {
    try {
      localStorage.setItem('lanSearchNewUi', newUiEnabled.toString());
      localStorage.setItem('lanSearchNewUiAllClubsPc', newUiAllClubsPcEnabled.toString());
    } catch (_) {}
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.set({
        newUi: newUiEnabled,
        newUiAllClubsPc: newUiAllClubsPcEnabled
      }, syncNewUiToActiveTab);
    } else {
      syncNewUiToActiveTab();
    }
  }

  function initNewUi() {
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['newUi', 'newUiAllClubsPc'], function(result) {
          newUiEnabled = result && result.newUi === undefined ? true : !!(result && result.newUi);
          newUiAllClubsPcEnabled = result && result.newUiAllClubsPc === undefined
            ? newUiEnabled
            : !!(result && result.newUiAllClubsPc);
          setNewUiState(newUiEnabled);
          setNewUiAllClubsPcState(newUiAllClubsPcEnabled);
          try {
            localStorage.setItem('lanSearchNewUi', newUiEnabled.toString());
            localStorage.setItem('lanSearchNewUiAllClubsPc', newUiAllClubsPcEnabled.toString());
          } catch (_) {}
          if (result && (result.newUi === undefined || result.newUiAllClubsPc === undefined)) {
            chrome.storage.sync.set({
              newUi: newUiEnabled,
              newUiAllClubsPc: newUiAllClubsPcEnabled
            });
          }
        });
        return;
      }

      const localNewUi = localStorage.getItem('lanSearchNewUi');
      const localPc = localStorage.getItem('lanSearchNewUiAllClubsPc');
      newUiEnabled = localNewUi === null ? true : localNewUi === 'true';
      newUiAllClubsPcEnabled = localPc === null ? newUiEnabled : localPc === 'true';
      setNewUiState(newUiEnabled);
      setNewUiAllClubsPcState(newUiAllClubsPcEnabled);
    } catch (e) {
      newUiEnabled = true;
      newUiAllClubsPcEnabled = true;
      setNewUiState(true);
      setNewUiAllClubsPcState(true);
    }
  }

  function setNewUiState(enabled) {
    setSwitchState(newUiToggle, enabled);
  }

  function setNewUiAllClubsPcState(enabled) {
    setSwitchState(newUiAllClubsPcToggle, enabled);
  }

  function toggleNewUi() {
    newUiEnabled = !newUiEnabled;
    setNewUiState(newUiEnabled);
    persistNewUiFlags();
  }

  function toggleNewUiAllClubsPc() {
    newUiAllClubsPcEnabled = !newUiAllClubsPcEnabled;
    setNewUiAllClubsPcState(newUiAllClubsPcEnabled);
    persistNewUiFlags();
  }

  if (newUiToggle) {
    newUiToggle.addEventListener('click', toggleNewUi);
  }
  if (newUiAllClubsPcToggle) {
    newUiAllClubsPcToggle.addEventListener('click', toggleNewUiAllClubsPc);
  }

  // Стили карт ПК
  let pcStylesEnabled = false;
  
  function initPCStyles() {
    try {
      const localStyles = localStorage.getItem('lanSearchPCStyles');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['pcStyles'], function(result) {
          const hasSync = result && result.pcStyles !== undefined;
          pcStylesEnabled = hasSync ? !!result.pcStyles : (localStyles === 'true');
          setPCStylesState(pcStylesEnabled);
          try { localStorage.setItem('lanSearchPCStyles', pcStylesEnabled.toString()); } catch (_) {}
        });
      } else {
        pcStylesEnabled = localStyles === 'true';
        setPCStylesState(pcStylesEnabled);
      }
    } catch (e) {
      pcStylesEnabled = false;
      setPCStylesState(false);
    }
  }

  function setPCStylesState(enabled) {
    setSwitchState(pcStylesToggle, enabled);
  }

  function togglePCStyles() {
    pcStylesEnabled = !pcStylesEnabled;
    setPCStylesState(pcStylesEnabled);
    localStorage.setItem('lanSearchPCStyles', pcStylesEnabled.toString());
    
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.set({ pcStyles: pcStylesEnabled }, function() {
        chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
          if (tabs[0] && !isLanSearchExcludedUrl(tabs[0].url)) {
            chrome.scripting.executeScript({
              target: { tabId: tabs[0].id },
              func: () => {
                if (window.lanSearchSyncPCStyles) {
                  window.lanSearchSyncPCStyles();
                }
              }
            }).catch(() => {});
          }
        });
      });
    }
  }

  pcStylesToggle.addEventListener('click', togglePCStyles);

  const lanVncToggle=document.getElementById('lanVncToggle');
  chrome.storage.sync.get({lanVncButton:true},data=>{
    setSwitchState(lanVncToggle,data?.lanVncButton!==false);
    lanVncToggle.disabled=false;
  });
  lanVncToggle.addEventListener('click',()=>{
    const value=lanVncToggle.getAttribute('aria-checked')!=='true';
    lanVncToggle.disabled=true;
    chrome.storage.sync.set({lanVncButton:value},()=>{
      if(!chrome.runtime.lastError)setSwitchState(lanVncToggle,value);
      lanVncToggle.disabled=false;
    });
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='sync' && changes.lanVncButton)setSwitchState(lanVncToggle,changes.lanVncButton.newValue!==false);
  });

  // Оптимизация таблиц
  let tableOptimizationEnabled = false;
  
  function initTableOptimization() {
    try {
      const localOptimization = localStorage.getItem('lanSearchTableOptimization');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['tableOptimization'], function(result) {
          const hasSync = result && result.tableOptimization !== undefined;
          tableOptimizationEnabled = hasSync ? !!result.tableOptimization : (localOptimization === 'true');
          setTableOptimizationState(tableOptimizationEnabled);
          try { localStorage.setItem('lanSearchTableOptimization', tableOptimizationEnabled.toString()); } catch (_) {}
        });
      } else {
        tableOptimizationEnabled = localOptimization === 'true';
        setTableOptimizationState(tableOptimizationEnabled);
      }
    } catch (error) {
      tableOptimizationEnabled = false;
      setTableOptimizationState(false);
    }
  }

  function setTableOptimizationState(enabled) {
    setSwitchState(tableOptimizationToggle, enabled);
  }

  function toggleTableOptimization() {
    tableOptimizationEnabled = !tableOptimizationEnabled;
    setTableOptimizationState(tableOptimizationEnabled);
    localStorage.setItem('lanSearchTableOptimization', tableOptimizationEnabled.toString());
    
    chrome.storage.sync.set({ tableOptimization: tableOptimizationEnabled }, function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (tabs[0] && !isLanSearchExcludedUrl(tabs[0].url)) {
          chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            func: () => {
              if (window.lanSearchSyncTableOptimization) {
                window.lanSearchSyncTableOptimization();
              }
            }
          }).catch(() => {});
        }
      });
    });
  }

  tableOptimizationToggle.addEventListener('click', toggleTableOptimization);

  // Скрытие чекбоксов
  let hideCheckboxesEnabled = true;
  
  function initHideCheckboxes() {
    try {
      const localHideCheckboxes = localStorage.getItem('lanSearchHideCheckboxes');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['hideCheckboxes'], function(result) {
          const missing = !result || result.hideCheckboxes === undefined;
          hideCheckboxesEnabled = missing ? (localHideCheckboxes !== null ? localHideCheckboxes === 'true' : true) : !!result.hideCheckboxes;
          setHideCheckboxesState(hideCheckboxesEnabled);
          if (missing) {
            try { chrome.storage.sync.set({ hideCheckboxes: hideCheckboxesEnabled }); } catch (_) {}
          }
          try { localStorage.setItem('lanSearchHideCheckboxes', hideCheckboxesEnabled.toString()); } catch (_) {}
        });
      } else {
        hideCheckboxesEnabled = localHideCheckboxes !== null ? localHideCheckboxes === 'true' : true;
        setHideCheckboxesState(hideCheckboxesEnabled);
      }
    } catch (error) {
      hideCheckboxesEnabled = true;
      setHideCheckboxesState(true);
    }
  }

  function setHideCheckboxesState(enabled) {
    setSwitchState(hideCheckboxesToggle, enabled);
  }

  function toggleHideCheckboxes() {
    hideCheckboxesEnabled = !hideCheckboxesEnabled;
    setHideCheckboxesState(hideCheckboxesEnabled);
    localStorage.setItem('lanSearchHideCheckboxes', hideCheckboxesEnabled.toString());
    
    chrome.storage.sync.set({ hideCheckboxes: hideCheckboxesEnabled }, function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (tabs[0] && !isLanSearchExcludedUrl(tabs[0].url)) {
          chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            func: () => {
              if (window.lanSearchSyncHideCheckboxes) {
                window.lanSearchSyncHideCheckboxes();
              }
            }
          }).catch(() => {});
        }
      });
    });
  }

  hideCheckboxesToggle.addEventListener('click', toggleHideCheckboxes);

  // Скрытие комментариев
  let hideCommentsEnabled = true;
  
  function initHideComments() {
    try {
      const localHideComments = localStorage.getItem('lanSearchHideComments');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['hideComments'], function(result) {
          const missing = !result || result.hideComments === undefined;
          hideCommentsEnabled = missing ? (localHideComments !== null ? localHideComments === 'true' : true) : !!result.hideComments;
          setHideCommentsState(hideCommentsEnabled);
          if (missing) {
            try { chrome.storage.sync.set({ hideComments: hideCommentsEnabled }); } catch (_) {}
          }
          try { localStorage.setItem('lanSearchHideComments', hideCommentsEnabled.toString()); } catch (_) {}
        });
      } else {
        hideCommentsEnabled = localHideComments !== null ? localHideComments === 'true' : true;
        setHideCommentsState(hideCommentsEnabled);
      }
    } catch (error) {
      hideCommentsEnabled = true;
      setHideCommentsState(true);
    }
  }

  function setHideCommentsState(enabled) {
    setSwitchState(hideCommentsToggle, enabled);
  }

  function toggleHideComments() {
    hideCommentsEnabled = !hideCommentsEnabled;
    setHideCommentsState(hideCommentsEnabled);
    localStorage.setItem('lanSearchHideComments', hideCommentsEnabled.toString());
    
    chrome.storage.sync.set({ hideComments: hideCommentsEnabled }, function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (tabs[0] && !isLanSearchExcludedUrl(tabs[0].url)) {
          chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            func: () => {
              if (window.lanSearchSyncHideComments) {
                window.lanSearchSyncHideComments();
              }
            }
          }).catch(() => {});
        }
      });
    });
  }

  hideCommentsToggle.addEventListener('click', toggleHideComments);

  // Скрыть «ПО для управления»
  let hideRemoteDownloadEnabled = true;

  function initHideRemoteDownload() {
    if (!hideRemoteDownloadToggle) return;
    try {
      const local = localStorage.getItem('lanSearchHideRemoteDownload');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['hideRemoteDownload'], function(result) {
          const missing = !result || result.hideRemoteDownload === undefined;
          hideRemoteDownloadEnabled = missing ? (local !== null ? local === 'true' : true) : !!result.hideRemoteDownload;
          setHideRemoteDownloadState(hideRemoteDownloadEnabled);
          if (missing) {
            try { chrome.storage.sync.set({ hideRemoteDownload: hideRemoteDownloadEnabled }); } catch (_) {}
          }
          try { localStorage.setItem('lanSearchHideRemoteDownload', hideRemoteDownloadEnabled.toString()); } catch (_) {}
        });
      } else {
        hideRemoteDownloadEnabled = local !== null ? local === 'true' : true;
        setHideRemoteDownloadState(hideRemoteDownloadEnabled);
      }
    } catch (error) {
      hideRemoteDownloadEnabled = true;
      setHideRemoteDownloadState(true);
    }
  }

  function setHideRemoteDownloadState(enabled) {
    if (!hideRemoteDownloadToggle) return;
    hideRemoteDownloadToggle.textContent = enabled ? 'Включен' : 'Выключен';
    hideRemoteDownloadToggle.classList.toggle('enabled', enabled);
    hideRemoteDownloadToggle.setAttribute('aria-checked', enabled ? 'true' : 'false');
  }

  function toggleHideRemoteDownload() {
    hideRemoteDownloadEnabled = !hideRemoteDownloadEnabled;
    setHideRemoteDownloadState(hideRemoteDownloadEnabled);
    localStorage.setItem('lanSearchHideRemoteDownload', hideRemoteDownloadEnabled.toString());
    chrome.storage.sync.set({ hideRemoteDownload: hideRemoteDownloadEnabled }, function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (tabs[0] && !isLanSearchExcludedUrl(tabs[0].url)) {
          chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            func: () => {
              if (window.lanSearchSyncHideRemoteDownload) {
                window.lanSearchSyncHideRemoteDownload();
              }
            }
          }).catch(() => {});
        }
      });
    });
  }

  if (hideRemoteDownloadToggle) {
    hideRemoteDownloadToggle.addEventListener('click', toggleHideRemoteDownload);
  }

  // Автовход на домены (строго локально в chrome.storage.local)
  let autoLoginEnabled = false;
  let autoLoginHasSavedCreds = false;

  function setAutoLoginStatus(message, type) {
    if (!autoLoginStatus) return;
    autoLoginStatus.textContent = message || '';
    autoLoginStatus.classList.remove('is-success', 'is-error');
    if (type === 'success') autoLoginStatus.classList.add('is-success');
    if (type === 'error') autoLoginStatus.classList.add('is-error');
  }

  function setAutoLoginState(enabled) {
    if (!autoLoginToggle) return;
    autoLoginToggle.textContent = enabled ? 'Включен' : 'Выключен';
    autoLoginToggle.classList.toggle('enabled', enabled);
    autoLoginToggle.setAttribute('aria-checked', enabled ? 'true' : 'false');
    if (autoLoginPanel) {
      autoLoginPanel.hidden = !enabled;
    }
  }

  function updateAutoLoginClearButton() {
    if (!autoLoginClearBtn) return;
    autoLoginClearBtn.hidden = !autoLoginHasSavedCreds;
  }

  function initAutoLogin() {
    if (!autoLoginToggle) return;
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      autoLoginEnabled = false;
      autoLoginHasSavedCreds = false;
      setAutoLoginState(false);
      updateAutoLoginClearButton();
      return;
    }
    try {
      chrome.storage.local.get(['autoLoginEnabled', 'autoLoginUsername', 'autoLoginPassword'], function(result) {
        const data = result || {};
        const savedUser = typeof data.autoLoginUsername === 'string' ? data.autoLoginUsername : '';
        const savedPass = typeof data.autoLoginPassword === 'string' ? data.autoLoginPassword : '';
        autoLoginEnabled = !!data.autoLoginEnabled;
        autoLoginHasSavedCreds = !!(savedUser && savedPass);
        if (autoLoginUsernameInput) autoLoginUsernameInput.value = savedUser;
        if (autoLoginPasswordInput) autoLoginPasswordInput.value = savedPass;
        setAutoLoginState(autoLoginEnabled);
        updateAutoLoginClearButton();
        if (autoLoginEnabled) {
          if (autoLoginHasSavedCreds) {
            setAutoLoginStatus('Данные сохранены локально на этом ПК', '');
          } else {
            setAutoLoginStatus('Введите логин и пароль и нажмите «Сохранить»', '');
          }
        } else {
          setAutoLoginStatus('', '');
        }
      });
    } catch (_) {
      autoLoginEnabled = false;
      setAutoLoginState(false);
    }
  }

  function toggleAutoLogin() {
    autoLoginEnabled = !autoLoginEnabled;
    setAutoLoginState(autoLoginEnabled);
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        chrome.storage.local.set({ autoLoginEnabled: autoLoginEnabled });
      } catch (_) {}
    }
    if (autoLoginEnabled) {
      if (autoLoginHasSavedCreds) {
        setAutoLoginStatus('Данные сохранены локально на этом ПК', '');
      } else {
        setAutoLoginStatus('Введите логин и пароль и нажмите «Сохранить»', '');
        if (autoLoginUsernameInput) autoLoginUsernameInput.focus();
      }
    } else {
      setAutoLoginStatus('', '');
    }
  }

  function saveAutoLoginCredentials() {
    if (!autoLoginUsernameInput || !autoLoginPasswordInput) return;
    const username = autoLoginUsernameInput.value.trim();
    const password = autoLoginPasswordInput.value;
    if (!username || !password) {
      setAutoLoginStatus('Укажите логин и пароль', 'error');
      if (!username) {
        autoLoginUsernameInput.focus();
      } else {
        autoLoginPasswordInput.focus();
      }
      return;
    }
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) {
      setAutoLoginStatus('Локальное хранилище недоступно', 'error');
      return;
    }
    try {
      chrome.storage.local.set({
        autoLoginEnabled: true,
        autoLoginUsername: username,
        autoLoginPassword: password
      }, function() {
        autoLoginEnabled = true;
        autoLoginHasSavedCreds = true;
        setAutoLoginState(true);
        updateAutoLoginClearButton();
        setAutoLoginStatus('Сохранено локально на этом ПК', 'success');
      });
    } catch (_) {
      setAutoLoginStatus('Не удалось сохранить данные', 'error');
    }
  }

  function clearAutoLoginCredentials() {
    if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.local) return;
    try {
      chrome.storage.local.remove(['autoLoginUsername', 'autoLoginPassword'], function() {
        autoLoginHasSavedCreds = false;
        if (autoLoginUsernameInput) autoLoginUsernameInput.value = '';
        if (autoLoginPasswordInput) autoLoginPasswordInput.value = '';
        updateAutoLoginClearButton();
        setAutoLoginStatus('Локальные данные удалены', '');
      });
    } catch (_) {}
  }

  if (autoLoginToggle) {
    autoLoginToggle.addEventListener('click', toggleAutoLogin);
  }
  if (autoLoginSaveBtn) {
    autoLoginSaveBtn.addEventListener('click', saveAutoLoginCredentials);
  }
  if (autoLoginClearBtn) {
    autoLoginClearBtn.addEventListener('click', clearAutoLoginCredentials);
  }
  if (autoLoginUsernameInput) {
    autoLoginUsernameInput.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') saveAutoLoginCredentials();
    });
  }
  if (autoLoginPasswordInput) {
    autoLoginPasswordInput.addEventListener('keydown', function(e) {
      if (e.key === 'Enter') saveAutoLoginCredentials();
    });
  }

  // WebSocket
  let customWebSocketEnabled = false;
  
  function initCustomWebSocket() {
    try {
      const localWebSocket = localStorage.getItem('lanSearchCustomWebSocket');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['customWebSocket'], function(result) {
          const hasSync = result && result.customWebSocket !== undefined;
          customWebSocketEnabled = hasSync ? !!result.customWebSocket : (localWebSocket === 'true');
          setCustomWebSocketState(customWebSocketEnabled);
          try { localStorage.setItem('lanSearchCustomWebSocket', customWebSocketEnabled.toString()); } catch (_) {}
        });
      } else {
        customWebSocketEnabled = localWebSocket === 'true';
        setCustomWebSocketState(customWebSocketEnabled);
      }
    } catch (error) {
      customWebSocketEnabled = false;
      setCustomWebSocketState(false);
    }
  }

  function setCustomWebSocketState(enabled) {
    setSwitchState(customWebSocketToggle, enabled);
  }

  function toggleCustomWebSocket() {
    customWebSocketEnabled = !customWebSocketEnabled;
    setCustomWebSocketState(customWebSocketEnabled);
    localStorage.setItem('lanSearchCustomWebSocket', customWebSocketEnabled.toString());
    
    chrome.storage.sync.set({ customWebSocket: customWebSocketEnabled }, function() {
      chrome.tabs.query({ active: true, currentWindow: true }, function(tabs) {
        if (tabs[0] && !isLanSearchExcludedUrl(tabs[0].url)) {
          chrome.scripting.executeScript({
            target: { tabId: tabs[0].id },
            func: () => {
              if (window.lanSearchWebSocket) {
                if (window.lanSearchWebSocket.clearCache) {
                  window.lanSearchWebSocket.clearCache();
                }
                if (window.lanSearchWebSocket.getSetting) {
                  window.lanSearchWebSocket.getSetting((enabled) => {
                    if (enabled && window.lanSearchWebSocket.create) {
                      window.lanSearchWebSocket.create();
                    } else if (!enabled && window._lanSearchWebSocket) {
                      window._lanSearchWebSocket.close();
                    }
                  });
                }
              }
            }
          }).catch(() => {});
        }
      });
    });
  }

  customWebSocketToggle.addEventListener('click', toggleCustomWebSocket);

  // The worker is the single source of version information.
  async function checkForUpdates(){
    checkUpdateBtn.disabled=true;
    checkUpdateBtn.textContent='Проверяю...';
    updateStatus.textContent='Проверяем наличие обновлений...';
    const current=chrome.runtime.getManifest().version;
    const line=(value)=>{
      const el=document.createElement('div');el.style.marginBottom='6px';el.textContent=value;updateStatus.appendChild(el);
    };
    try{
      const result=await new Promise((resolve,reject)=>{
        chrome.runtime.sendMessage({type:'lgsCheckUpdates'},response=>{
          const err=chrome.runtime.lastError;
          if(err)reject(Error(err.message));else if(!response)reject(Error('Нет ответа фонового модуля.'));else resolve(response);
        });
      });
      updateStatus.textContent='';
      line('Локальная версия расширения: '+current);
      if(result.ok){
        line('Версия исходного проекта: '+result.version);
        line('Проверено: '+new Date(result.checkedAt).toLocaleString('ru-RU'));
        line('База этой сборки: '+result.baseVersion);
        const a=result.version.split('.').map(Number),b=result.baseVersion.split('.').map(Number);
        let cmp=0;for(let i=0;i<Math.max(a.length,b.length);i++){if((a[i]||0)!==(b[i]||0)){cmp=(a[i]||0)>(b[i]||0)?1:-1;break;}}
        line(cmp>0?'В исходном проекте есть обновление. Сборка LanVNC обновляется отдельно.':'Новых версий исходного проекта нет.');
      }else{
        line('Не удалось проверить версию. GitHub временно недоступен.');
        if(result.last){line('Последняя подтверждённая версия: '+result.last.version);line('Проверено: '+new Date(result.last.checkedAt).toLocaleString('ru-RU'));}
        if(result.error)line(result.error);
      }
    }catch(e){
      updateStatus.textContent='Не удалось выполнить проверку. Перезагрузите расширение и попробуйте снова.';
    }finally{
      const download=document.createElement('button');
      download.type='button';download.textContent='Открыть исходный проект';
      download.style.cssText='padding:6px 12px;background:#dc3545;color:white;border:0;border-radius:4px;cursor:pointer;font-size:11px;width:100%';
      download.addEventListener('click',()=>chrome.tabs.create({url:'https://github.com/c1osed1/LanSearch'}));
      updateStatus.appendChild(download);
      checkUpdateBtn.disabled=false;checkUpdateBtn.textContent='Проверить';
    }
  }

  checkUpdateBtn.addEventListener('click', checkForUpdates);

  // Функции для работы с темой (только для сайта, не для popup)
  let currentTheme = 'dark';
  
  function initTheme() {
    try {
      const localTheme = localStorage.getItem('lanSearchTheme');
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['theme'], function(result) {
          try {
            const missing = !result || result.theme === undefined;
            currentTheme = missing ? (localTheme || 'dark') : result.theme;
            setThemeButton(currentTheme);
            if (missing) {
              try { chrome.storage.sync.set({ theme: currentTheme }); } catch (_) {}
            }
            try {
              localStorage.setItem('lanSearchTheme', currentTheme);
            } catch (e) {}
          } catch (e) {
            currentTheme = localTheme || 'dark';
            setThemeButton(currentTheme);
          }
        });
      } else {
        currentTheme = localTheme || 'dark';
        setThemeButton(currentTheme);
      }
    } catch (e) {
      currentTheme = 'dark';
      setThemeButton('dark');
    }
  }
  
  function setThemeButton(theme) {
    if (!themeToggle) return;
    const label = theme === 'amoled' ? 'AMOLED' : theme === 'light' ? 'Светлая' : 'Тёмная';
    themeToggle.textContent = label;
    themeToggle.title = 'Сменить тему: светлая → тёмная → AMOLED';
  }
  
  function toggleTheme() {
    const order = ['light', 'dark', 'amoled'];
    const idx = order.indexOf(currentTheme);
    const newTheme = order[(idx < 0 ? 1 : idx + 1) % order.length];
    
    currentTheme = newTheme;
    setThemeButton(newTheme);
    
    // Сохраняем настройку темы
    try {
      localStorage.setItem('lanSearchTheme', newTheme);
    } catch (e) {}
    
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.set({ theme: newTheme }, function() {
          // Применяем тему только на открытых вкладках Langame/CLS/F5Center
          chrome.tabs.query({}, function(tabs) {
            tabs.forEach(tab => {
              if (!tab.id || !isLanSearchSuitableUrl(tab.url)) return;
              chrome.scripting.executeScript({
                target: { tabId: tab.id },
                func: (theme) => {
                  if (!document.documentElement) return;
                  const attr = theme === 'amoled' ? 'dark' : theme;
                  const darkLike = theme === 'dark' || theme === 'amoled';
                  document.documentElement.setAttribute('data-theme', attr);
                  document.documentElement.classList.toggle('lgs-amoled', theme === 'amoled');
                  if (document.body) {
                    document.body.classList.toggle('dark_theme', darkLike);
                    document.body.classList.toggle('light_theme', !darkLike);
                  }
                  try {
                    localStorage.setItem('lanSearchTheme', theme);
                  } catch (e) {}
                },
                args: [newTheme]
              }).catch(() => {});
            });
          });
        });
      }
    } catch (e) {}
  }
  
  if (themeToggle) {
    themeToggle.addEventListener('click', toggleTheme);
  }

  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area === 'local' && (changes.lansearchSessionToken || changes.wikiToken)) checkAuth();
    });
  }

  // Инициализация
  checkAuth();
  initSettings();
  initTheme();
  initScripts();

  // Внутри плавающей панели сообщаем странице нужную высоту.
  if (window.top !== window && typeof ResizeObserver === 'function') {
    const report = () => window.parent.postMessage({ lgsPanel: 'size', h: document.documentElement.scrollHeight }, '*');
    new ResizeObserver(report).observe(document.body);
    report();
  }
});
