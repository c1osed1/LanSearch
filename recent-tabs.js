// Управление последними использованными вкладками
(function() {
  {
    const h = (window.location.hostname || '').toLowerCase();
    if (
      h === 'msgtp.langame.ru'
      || h === 'msgpublic.langame.ru'
      || h === 'global.langame.ru'
      || h.endsWith('.global.langame.ru')
      || h.endsWith('.msgtp.langame.ru')
      || h.endsWith('.msgpublic.langame.ru')
    ) return;
  }
  class RecentTabsManager {
  constructor() {
    this.storageKey = 'lanSearchRecentTabs';
    this.favoritesKey = 'lanSearchFavoriteTabs';
    this.maxTabs = 10;
    this.maxFavorites = 20;
    
    // Кэш для избранных вкладок
    this.favoritesCache = null;
    this.favoritesCacheTime = 0;
    this.CACHE_DURATION = 1000; // 1 секунда

    // Очередь записей и защита от дублей слушателей
    this._saveQueue = Promise.resolve();
    this._trackedMenus = new WeakSet();
    this._lastTrackedUrl = null;
    this._lastTrackedHadMenuLink = false;
    
    // Проверяем доступность chrome.storage
    if (!chrome.storage || !chrome.storage.local) {
      console.warn('Lan-Search: chrome.storage.local недоступен');
    }
    
    // Доступные цвета для избранных
    this.availableColors = [
      { name: 'Красный', value: '#ff6b6b', bg: 'rgba(255, 107, 107, 0.1)', border: 'rgba(255, 107, 107, 1)' },
      { name: 'Оранжевый', value: '#ffa726', bg: 'rgba(255, 167, 38, 0.1)', border: 'rgba(255, 167, 38, 1)' },
      { name: 'Желтый', value: '#ffd54f', bg: 'rgba(255, 213, 79, 0.1)', border: 'rgba(255, 213, 79, 1)' },
      { name: 'Зеленый', value: '#66bb6a', bg: 'rgba(102, 187, 106, 0.1)', border: 'rgba(102, 187, 106, 1)' },
      { name: 'Голубой', value: '#4fc3f7', bg: 'rgba(79, 195, 247, 0.1)', border: 'rgba(79, 195, 247, 1)' },
      { name: 'Синий', value: '#42a5f5', bg: 'rgba(66, 165, 245, 0.1)', border: 'rgba(66, 165, 245, 1)' },
      { name: 'Фиолетовый', value: '#ab47bc', bg: 'rgba(171, 71, 188, 0.1)', border: 'rgba(171, 71, 188, 1 )' },
      { name: 'Розовый', value: '#ec407a', bg: 'rgba(236, 64, 122, 0.1)', border: 'rgba(236, 64, 122, 1)' }
    ];
  }

  // Функция для определения подходящих доменов
  isSuitableDomain(hostname) {
    if (!hostname) return false;
    const domain = hostname.toLowerCase();
    if (
      domain === 'msgtp.langame.ru'
      || domain === 'msgpublic.langame.ru'
      || domain === 'global.langame.ru'
      || domain.endsWith('.global.langame.ru')
      || domain.endsWith('.msgtp.langame.ru')
      || domain.endsWith('.msgpublic.langame.ru')
    ) {
      return false;
    }
    return domain.includes('langame') || domain.includes('cls') || domain.includes('f5center');
  }

  // Получение текущего домена
  getCurrentDomain() {
    return window.location.hostname.toLowerCase();
  }

  // Проверка, подходит ли текущий домен
  isCurrentDomainSuitable() {
    return this.isSuitableDomain(this.getCurrentDomain());
  }

  // Получение списка всех подходящих доменов
  getSuitableDomains() {
    return ['langame', 'cls', 'f5center'];
  }

  // Проверка, содержит ли домен любой из подходящих поддоменов
  isSuitableDomainWithSubdomains(hostname) {
    if (!hostname) return false;
    const domain = hostname.toLowerCase();
    const suitableDomains = this.getSuitableDomains();
    return suitableDomains.some(suitable => domain.includes(suitable));
  }

  // Нормализация same-origin ссылки
  normalizeHref(rawHref) {
    if (!rawHref || typeof rawHref !== 'string') return null;
    const trimmed = rawHref.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('javascript:') || trimmed.startsWith('mailto:') || trimmed.startsWith('tel:')) {
      return null;
    }
    try {
      const url = new URL(trimmed, window.location.origin);
      if (url.hostname.toLowerCase() !== window.location.hostname.toLowerCase()) {
        return null;
      }
      const pathname = url.pathname || '/';
      const normalizedPath = (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname).toLowerCase();
      return {
        href: pathname + (url.search || ''),
        pathname,
        normalizedPath
      };
    } catch (_) {
      return null;
    }
  }

  normalizePath(rawHref) {
    const parsed = this.normalizeHref(rawHref);
    return parsed ? parsed.normalizedPath : '';
  }

  // Какие внутренние страницы можно записывать в «Последние вкладки»
  shouldTrackPath(pathname) {
    if (!pathname || typeof pathname !== 'string') return false;
    const norm = (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname).toLowerCase();
    if (norm === '/' || norm === '/dashboard' || norm === '/index.php' || norm === '/index.html') {
      return false;
    }
    const excludedPrefixes = [
      '/auth',
      '/login',
      '/logout',
      '/signin',
      '/signup',
      '/register',
      '/callback',
      '/oauth',
      '/sso',
      '/ajax/',
      '/api/',
      '/404',
      '/500',
      '/error'
    ];
    if (norm.endsWith('auth.php')) return false;
    for (const prefix of excludedPrefixes) {
      if (norm === prefix || norm.startsWith(prefix + '/') || (prefix.endsWith('/') && norm.startsWith(prefix))) {
        return false;
      }
    }
    return true;
  }

  // Сохранение вкладки в историю (единый атомарный запрос в storage + очередь)
  saveTab(tabInfo) {
    if (!tabInfo || !tabInfo.href) return Promise.resolve(false);
    const parsed = this.normalizeHref(tabInfo.href);
    if (!parsed || !this.shouldTrackPath(parsed.pathname)) {
      return Promise.resolve(false);
    }

    const task = () => new Promise((resolve) => {
      try {
        if (!chrome.storage || !chrome.storage.local) {
          resolve(false);
          return;
        }
        chrome.storage.local.get([this.storageKey, this.favoritesKey], (result) => {
          if (chrome.runtime.lastError) {
            console.error('Ошибка чтения recent tabs:', chrome.runtime.lastError);
            resolve(false);
            return;
          }
          const recentTabs = Array.isArray(result[this.storageKey]) ? result[this.storageKey] : [];
          const favorites = Array.isArray(result[this.favoritesKey]) ? result[this.favoritesKey] : [];
          const targetNorm = parsed.normalizedPath;

          const isFavorite = favorites.some(fav =>
            fav && (fav.id === tabInfo.id || (targetNorm && this.normalizePath(fav.href) === targetNorm))
          );

          // Удаляем дубликаты по id или нормализованному пути
          const filteredTabs = recentTabs.filter(tab =>
            tab && tab.id !== tabInfo.id && (!targetNorm || this.normalizePath(tab.href) !== targetNorm)
          );

          const updatedTabInfo = {
            ...tabInfo,
            href: parsed.href,
            timestamp: tabInfo.timestamp || Date.now(),
            isFavorite
          };
          filteredTabs.unshift(updatedTabInfo);

          const limitedTabs = filteredTabs.slice(0, this.maxTabs);

          chrome.storage.local.set({ [this.storageKey]: limitedTabs }, () => {
            if (chrome.runtime.lastError) {
              console.error('Ошибка сохранения в recent tabs:', chrome.runtime.lastError);
              resolve(false);
            } else {
              resolve(true);
            }
          });
        });
      } catch (error) {
        console.error('Ошибка сохранения вкладки:', error);
        resolve(false);
      }
    });

    this._saveQueue = this._saveQueue.then(task, task);
    return this._saveQueue;
  }

  // Получение списка последних вкладок
  getRecentTabs() {
    return new Promise((resolve) => {
      try {
        // Проверяем, доступен ли chrome.storage
        if (!chrome.storage || !chrome.storage.local) {
          console.warn('chrome.storage.local недоступен');
          resolve([]);
          return;
        }
        
        chrome.storage.local.get([this.storageKey], (result) => {
          if (chrome.runtime.lastError) {
            console.error('Ошибка chrome.storage.local.get:', chrome.runtime.lastError);
            resolve([]);
            return;
          }
          const tabs = result[this.storageKey] || [];
          resolve(tabs);
        });
      } catch (error) {
        console.error('Ошибка получения истории вкладок:', error);
        resolve([]);
      }
    });
  }

  // Очистка истории
  clearHistory() {
    try {
      chrome.storage.local.remove([this.storageKey]);
      return true;
    } catch (error) {
      console.error('Ошибка очистки истории:', error);
      return false;
    }
  }

  // Удаление конкретной вкладки
  removeTab(tabId) {
    return new Promise((resolve) => {
      try {
        this.getRecentTabs().then(recentTabs => {
          const filteredTabs = recentTabs.filter(tab => tab.id !== tabId);
          chrome.storage.local.set({ [this.storageKey]: filteredTabs }, () => {
            if (chrome.runtime.lastError) {
              console.error('Ошибка сохранения в recent tabs (removeTab):', chrome.runtime.lastError);
              resolve(false);
            } else {
              resolve(true);
            }
          });
        }).catch(error => {
          console.error('Ошибка удаления вкладки:', error);
          resolve(false);
        });
      } catch (error) {
        console.error('Ошибка удаления вкладки:', error);
        resolve(false);
      }
    });
  }

  // Получение списка избранных вкладок
  getFavoriteTabs() {
    return new Promise((resolve) => {
      try {
        const now = Date.now();
        
        // Проверяем кэш
        if (this.favoritesCache !== null && (now - this.favoritesCacheTime) < this.CACHE_DURATION) {
          resolve(this.favoritesCache);
          return;
        }
        
        // Проверяем, доступен ли chrome.storage
        if (!chrome.storage || !chrome.storage.local) {
          console.warn('chrome.storage.local недоступен');
          resolve([]);
          return;
        }
        
        chrome.storage.local.get([this.favoritesKey], (result) => {
          if (chrome.runtime.lastError) {
            console.error('Ошибка chrome.storage.local.get:', chrome.runtime.lastError);
            resolve([]);
            return;
          }
          const tabs = result[this.favoritesKey] || [];
          
          // Обновляем кэш
          this.favoritesCache = tabs;
          this.favoritesCacheTime = now;
          
          resolve(tabs);
        });
      } catch (error) {
        console.error('Ошибка получения избранных вкладок:', error);
        resolve([]);
      }
    });
  }

  // Добавление в избранное
  addToFavorites(tabInfo) {
    return new Promise((resolve) => {
      try {
        this.getFavoriteTabs().then(favorites => {
          // Проверяем, не превышен ли лимит
          if (favorites.length >= this.maxFavorites) {
            resolve({ success: false, message: 'Достигнут лимит избранных вкладок (20)' });
            return;
          }
          
          // Проверяем, не добавлена ли уже
          const exists = favorites.find(tab => tab.id === tabInfo.id);
          if (exists) {
            resolve({ success: false, message: 'Вкладка уже в избранном' });
            return;
          }
          
          // Добавляем в избранное
          favorites.push({ ...tabInfo, isFavorite: true });
          chrome.storage.local.set({ [this.favoritesKey]: favorites }, () => {
            if (chrome.runtime.lastError) {
              console.error('Ошибка сохранения в favorites (addToFavorites):', chrome.runtime.lastError);
            } else {
              // Обновляем кэш
              this.favoritesCache = favorites;
              this.favoritesCacheTime = Date.now();
            }
          });
          
                      // Обновляем статус в недавних вкладках
            this.getRecentTabs().then(recentTabs => {
              const updatedRecentTabs = recentTabs.map(tab => 
                tab.id === tabInfo.id ? { ...tab, isFavorite: true } : tab
              );
              chrome.storage.local.set({ [this.storageKey]: updatedRecentTabs }, () => {
                if (chrome.runtime.lastError) {
                  console.error('Ошибка обновления recent tabs (addToFavorites):', chrome.runtime.lastError);
                }
              });
            });
          
          resolve({ success: true, message: 'Добавлено в избранное' });
        });
      } catch (error) {
        console.error('Ошибка добавления в избранное:', error);
        resolve({ success: false, message: 'Ошибка добавления в избранное' });
      }
    });
  }

  // Удаление из избранного
  removeFromFavorites(tabId) {
    return new Promise((resolve) => {
      try {
        this.getFavoriteTabs().then(favorites => {
          const filteredFavorites = favorites.filter(tab => tab.id !== tabId);
          chrome.storage.local.set({ [this.favoritesKey]: filteredFavorites }, () => {
            if (chrome.runtime.lastError) {
              console.error('Ошибка сохранения в favorites (removeFromFavorites):', chrome.runtime.lastError);
            } else {
              // Обновляем кэш
              this.favoritesCache = filteredFavorites;
              this.favoritesCacheTime = Date.now();
            }
          });
          
                      // Обновляем статус в недавних вкладках
            this.getRecentTabs().then(recentTabs => {
              const updatedRecentTabs = recentTabs.map(tab => 
                tab.id === tabId ? { ...tab, isFavorite: false } : tab
              );
              chrome.storage.local.set({ [this.storageKey]: updatedRecentTabs }, () => {
                if (chrome.runtime.lastError) {
                  console.error('Ошибка обновления recent tabs (removeFromFavorites):', chrome.runtime.lastError);
                }
              });
            });
          
          resolve(true);
        });
      } catch (error) {
        console.error('Ошибка удаления из избранного:', error);
        resolve(false);
      }
    });
  }

  // Проверка, находится ли вкладка в избранном
  isFavorite(tabId) {
    return new Promise((resolve) => {
      this.getFavoriteTabs().then(favorites => {
        const isFavorite = favorites.some(tab => tab.id === tabId);
        resolve(isFavorite);
      });
    });
  }

  // Установка цвета для избранной вкладки
  setFavoriteColor(tabId, colorValue) {
    return new Promise((resolve) => {
      try {
        this.getFavoriteTabs().then(favorites => {
          const updatedFavorites = favorites.map(tab => 
            tab.id === tabId ? { ...tab, color: colorValue } : tab
          );
          chrome.storage.local.set({ [this.favoritesKey]: updatedFavorites }, () => {
            if (chrome.runtime.lastError) {
              console.error('Ошибка сохранения цвета (setFavoriteColor):', chrome.runtime.lastError);
              resolve({ success: false, message: 'Ошибка сохранения цвета' });
            } else {
              // Обновляем кэш до резолва
              this.favoritesCache = updatedFavorites;
              this.favoritesCacheTime = Date.now();
              resolve({ success: true, message: 'Цвет установлен' });
            }
          });
        });
      } catch (error) {
        console.error('Ошибка установки цвета:', error);
        resolve({ success: false, message: 'Ошибка установки цвета' });
      }
    });
  }

  // Удаление цвета из избранной вкладки
  removeFavoriteColor(tabId) {
    return new Promise((resolve) => {
      try {
        this.getFavoriteTabs().then(favorites => {
          const updatedFavorites = favorites.map(tab => {
            if (tab.id === tabId) {
              const { color, ...tabWithoutColor } = tab;
              return tabWithoutColor;
            }
            return tab;
          });
          chrome.storage.local.set({ [this.favoritesKey]: updatedFavorites }, () => {
            if (chrome.runtime.lastError) {
              console.error('Ошибка удаления цвета (removeFavoriteColor):', chrome.runtime.lastError);
              resolve({ success: false, message: 'Ошибка удаления цвета' });
            } else {
              // Обновляем кэш до резолва
              this.favoritesCache = updatedFavorites;
              this.favoritesCacheTime = Date.now();
              resolve({ success: true, message: 'Цвет удален' });
            }
          });
        });
      } catch (error) {
        console.error('Ошибка удаления цвета:', error);
        resolve({ success: false, message: 'Ошибка удаления цвета' });
      }
    });
  }

  getUseHref(el) {
    if (!el) return null;
    const use = el.querySelector ? el.querySelector('use') : null;
    if (!use) return null;
    const href = use.getAttribute('href') || use.getAttribute('xlink:href') || '';
    const id = href.replace(/^#/, '').trim();
    return id || null;
  }

  symbolExists(id) {
    return !!(id && document.getElementById(id));
  }

  // Новый фронт: SVG-спрайт #aside-icon-*, иначе legacy data-icon
  extractSvgIconId(linkElement) {
    if (!linkElement) return null;

    const own =
      this.getUseHref(linkElement.querySelector('.nav__link-icon')) ||
      this.getUseHref(linkElement);
    if (own) return own;

    const navItem = linkElement.closest('li.nav__item');
    if (navItem) {
      const parentIcon =
        this.getUseHref(navItem.querySelector(':scope > .nav__link .nav__link-icon')) ||
        this.getUseHref(navItem.querySelector(':scope > .nav__link'));
      if (parentIcon) return parentIcon;
    }

    let dataIcon = linkElement.getAttribute('data-icon');
    if (!dataIcon) {
      let parent = linkElement.parentElement;
      while (parent) {
        const categoryLink = parent.querySelector?.(':scope > a[data-icon], :scope > .nav__link[data-icon]');
        if (categoryLink?.getAttribute('data-icon')) {
          dataIcon = categoryLink.getAttribute('data-icon');
          break;
        }
        if (parent.classList?.contains('nav__item')) {
          const useId = this.getUseHref(parent.querySelector(':scope > .nav__link'));
          if (useId) return useId;
        }
        parent = parent.parentElement;
        if (parent && (parent.id === 'nav-accordion-parent' || parent.classList?.contains('nav__content'))) break;
      }
    }

    if (dataIcon) {
      const candidate = dataIcon.startsWith('aside-icon-') ? dataIcon : `aside-icon-${dataIcon}`;
      if (this.symbolExists(candidate)) return candidate;
    }

    if (linkElement.id) {
      const byId = `aside-icon-${linkElement.id}`;
      if (this.symbolExists(byId)) return byId;
    }

    return null;
  }

  resolveIconSvgId(tab) {
    if (!tab) return null;
    if (tab.iconSvgId && this.symbolExists(tab.iconSvgId)) return tab.iconSvgId;

    if (tab.icon) {
      const fromLegacy = tab.icon.startsWith('aside-icon-') ? tab.icon : `aside-icon-${tab.icon}`;
      if (this.symbolExists(fromLegacy)) return fromLegacy;
    }

    if (tab.id) {
      const byId = `aside-icon-${tab.id}`;
      if (this.symbolExists(byId)) return byId;
    }

    // Дотянуть иконку из текущего меню (для старых записей в storage)
    try {
      const href = tab.href;
      let link = null;
      if (tab.id) link = document.getElementById(tab.id);
      if (!link && href) {
        link = document.querySelector(`#nav-accordion-parent a[href="${CSS.escape(href)}"], .nav__content a[href="${CSS.escape(href)}"]`);
      }
      if (!link && href) {
        const path = href.split('?')[0];
        link = [...document.querySelectorAll('#nav-accordion-parent a[href], .nav__content a[href]')]
          .find(a => (a.getAttribute('href') || '').split('?')[0] === path);
      }
      if (link) return this.extractSvgIconId(link);
    } catch (e) {
      // ignore
    }

    return tab.iconSvgId || null;
  }

  extractTabInfo(linkElement) {
    if (!linkElement) return null;
    const rawHref = linkElement.getAttribute('href');
    const parsed = this.normalizeHref(rawHref);
    if (!parsed || !this.shouldTrackPath(parsed.pathname)) {
      return null;
    }

    const rawTitle = (linkElement.getAttribute('title') || linkElement.textContent || '').replace(/\s+/g, ' ').trim();
    const title = rawTitle || parsed.pathname.replace(/^\/|\/$/g, '');
    const id = linkElement.getAttribute('id') || parsed.href;
    const iconSvgId = this.extractSvgIconId(linkElement);
    const dataIcon = linkElement.getAttribute('data-icon') || (iconSvgId ? iconSvgId.replace(/^aside-icon-/, '') : null);
    const iconStyles = this.getIconStyles(dataIcon);

    return {
      id: id,
      title: title,
      href: parsed.href,
      icon: dataIcon,
      iconSvgId: iconSvgId,
      iconStyles: iconStyles,
      timestamp: Date.now(),
      isFavorite: false
    };
  }

  getIconStyles(dataIcon) {
    if (!dataIcon) return null;

    const styles = Array.from(document.styleSheets);
    let iconStyles = null;

    for (const sheet of styles) {
      try {
        const rules = Array.from(sheet.cssRules || sheet.rules || []);
        for (const rule of rules) {
          if (rule.selectorText && rule.selectorText.includes(`[data-icon="${dataIcon}"]`)) {
            if (rule.selectorText.includes(':before') && rule.style.backgroundImage) {
              iconStyles = {
                backgroundImage: rule.style.backgroundImage,
                backgroundSize: '18px 18px',
                backgroundPosition: 'center',
                backgroundRepeat: 'no-repeat'
              };
              break;
            }
          }
        }
        if (iconStyles) break;
      } catch (e) {
        continue;
      }
    }

    return iconStyles;
  }

  // Fallback функция для получения эмодзи иконки
  getFallbackIcon(dataIcon) {
    if (!dataIcon) return '📄';

    // Маппинг data-icon на эмодзи
    const iconMap = {
      'dashboard': '📊',
      'partners': '🤝',
      'help': '❓',
      'cat_global_settings': '⚙️',
      'cat_deal_with_staff': '👥',
      'cat_deal_with_guests': '👤',
      'cat_games_accounts': '🎮',
      'cat_process_control': '🔧',
      'cat_advertising': '📢',
      'cat_boss_tools': '👑',
      'cat_products': '🛍️',
      'cat_mails': '📧',
      'cat_more_modals': '🔌',
      'cat_analytics': '📈',
      'cat_domain_teh_stat': '📊',
      'all_clubs_pc': '💻',
      'cat_guests': '👥',
      'cat_documents': '📋',
      'cat_statistics': '📊',
      'cat_lockers': '🔒',
      'reservation': '📅',
      'messages': '💬',
      'ticked_control': '🎫',
      'global_config': '⚙️',
      'list_clubs': '🏢',
      'packets_type_PC': '💻',
      'client_is_version': '🔗',
      'tariff': '💰',
      'payments_config': '💳',
      'list_expenses_income_param_dir': '📊',
      'list_working_shift_expenses_income': '💰',
      'certificates_config': '🎁',
      'config_temperature': '🌡️',
      'deleting_at_startup': '🗑️',
      'freeze_exclude_registry': '🔒',
      'freeze_exclude': '❄️',
      'freeze_config': '❄️',
      'subscription': '💳',
      'connection_sbp': '🏦',
      'terminals': '🏧',
      'hosts_overrides': '🌐',
      'tablets': '📱',
      'administrators': '👨‍💼',
      'global_menu': '🔐',
      'messages_control': '🔔',
      'alert4admins': '📢',
      'ticked_config': '🎫',
      'working_shift_calc_zp': '💰',
      'guests_groups': '👥',
      'autobonuses_rules': '🎁',
      'guests_search': '🔍',
      'guests_visits_history': '📋',
      'temp_guests_log': '📝',
      'guests': '👤',
      'guests_log_balance': '💰',
      'guests_log_food_sale': '🍔',
      'guests_log_to_admin': '🔗',
      'anketa_config': '📋',
      'refunds_log': '↩️',
      'black_list_phone': '🚫',
      'guests_lost_item': '🔍',
      'cert_creator': '🎁',
      'guests_notifications': '📢',
      'loyality_report': '💎',
      'sound_notifs': '🔊',
      'mlm_config': '🌐',
      'mlm_activation_log': '🔗',
      'mlm_reward_log': '💰',
      'black_list_log': '🚫',
      'guests_log_import': '📥',
      'acc_games': '🎮',
      'acc_steam': '🎮',
      'games_accounts_config': '⚙️',
      'acc_email_steam_guard': '📧',
      'logs_game_acc_request': '📋',
      'lack_of_accounts': '⚠️',
      'launchers_accounts_unbound': '🔗',
      'session_games_chart': '📊',
      'process_groups': '🔧',
      'process_monitor': '👁️',
      'process_exclude': '✅',
      'process_kill': '❌',
      'advertising': '📢',
      'langame_news': '📰',
      'advertising_mfu': '📱',
      'advertising_terminal': '🏧',
      'shop_banners': '🛍️',
      'cashbox_director': '💰',
      'reports_working_shift_week': '📊',
      'cashbox_analytics': '📈',
      'reports_working_shift': '📊',
      'report_food_expense': '🍔',
      'refunds_requests': '↩️',
      'terminals_encashments': '🏧',
      'bonus_operations_log': '💰',
      'all_operations_log': '📋',
      'products': '🛍️',
      'products_groups': '📁',
      'products_suppliers': '🚚',
      'products_list': '📋',
      'products_orders': '📦',
      'products_arrival': '📥',
      'products_invent': '📊',
      'products_invent_list': '📋',
      'products_writeoffs': '🗑️',
      'products_adjusted': '📋',
      'products_sales_by_stock_price': '💰',
      'products_vending_filling': '🏪',
      'products_auto_order': '🤖',
      'products_auto_order_requisites': '📋',
      'products_stock_logs': '📋',
      'products_settings': '⚙️',
      'email': '📧',
      'telegram': '📱',
      'club_schema': '🗺️',
      'club_schema_admin': '🗺️',
      'guests_phone_codes': '📞',
      'freenas_wrap': '💾',
      'nicehash': '⛏️',
      'computers_rent': '💻',
      'booking_calc': '🧮',
      'logs': '📋',
      'service_stop_analytic': '⏹️',
      'teh_PC': '🔧',
      'tehstatus_analytic': '📊',
      'pc_block_analytic': '🔓',
      'reservation_analytics': '📅',
      'log_balance_by_card': '💳',
      'guests_log_report_problems': '⚠️',
      'pc_conf_change_log': '🔧',
      'loading': '📊',
      'temperature_control': '🌡️',
      'guests_visits': '📊',
      'bad_words': '🚫',
      'admin_events': '👨‍💼',
      'analytics_average_session_duration': '⏱️',
      'analytics_sticky_factor': '📈',
      'analytics_rolling_retention': '📊',
      'analytics_new_guests': '👤',
      'analytics_balance_up': '💰',
      'analitycs_profit': '💰',
      'analytics_sessions_reg_to_sessions_full': '📊',
      'analytics_sessions_sum': '📊',
      'analytics_uniq_session_guests': '👥',
      'analytics_avg_balance_up': '💰',
      'analytics_packet_used': '📦',
      'analytics_average_session_duration_by_type': '⏱️',
      'analytics_balance_up_percent': '📊',
      'analytics_rezerv_type_percent': '📅',
      'analytics_depth_rezerv_time': '⏰',
      'analytics_arpu': '💰',
      'analytics_frequency_of_visits': '📊',
      'analytics_qr_auth': '📱',
      'analytics_average_session_duration_visit': '⏱️',
      'analytics_change_pwd_before_session': '🔐',
      'analytics_avg_output_pc': '💻',
      'analitycs_profit_refills': '💰',
      'tariff_purchases': '💰',
      'analytics_mlm_activations': '🔗',
      'analytics_mlm_revenue': '💰',
      'analytics_mlm_dashboard': '📊',
      'remote_access_log': '🔗',
      'analytics_device_temperatures': '🌡️',
      'logs_map_club_auth': '🔐',
      'call_services_analytics': '📞',
      'cp_transactions_info': '💳',
      'refunds': '↩️',
      'use_rights': '📋',
      'book_rights': '📋',
      'public_offer': '📄',
      'gpo_info': 'ℹ️',
      'gpo_vacancies': '💼',
      'gpo_help': '❓',
      'gpo_privacy': '🔒',
      'gpo_faq': '❓',
      'gpo_price_list': '💰',
      'loading_channel': '📊',
      'lockers_settings': '🔒',
      'lockers_history': '📋'
    };

    return iconMap[dataIcon] || '📄';
  }

  // Поиск ссылки в левом меню, соответствующей текущей странице
  findMenuLinkForPath(pathname, search = '') {
    const links = document.querySelectorAll('#nav-accordion-parent a[href], .nav__content a[href], #globalMenuAccordion a[href]');
    if (!links || links.length === 0) return null;

    const targetNormPath = (pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname).toLowerCase();
    const targetFull = targetNormPath + (search || '').toLowerCase();

    let pathMatch = null;
    for (const link of links) {
      const parsed = this.normalizeHref(link.getAttribute('href'));
      if (!parsed) continue;
      const linkFull = parsed.normalizedPath + ((parsed.href.includes('?') ? parsed.href.slice(parsed.href.indexOf('?')) : '').toLowerCase());
      if (search && linkFull === targetFull) {
        return link;
      }
      if (!pathMatch && parsed.normalizedPath === targetNormPath) {
        pathMatch = link;
      }
    }
    return pathMatch;
  }

  // Извлечение метаданных текущей открытой страницы (работает при переходе с любой вкладки, по любой ссылке или прямому URL)
  extractCurrentPageTabInfo() {
    if (!this.isCurrentDomainSuitable()) return null;

    const pathname = window.location.pathname || '/';
    const search = window.location.search || '';
    if (!this.shouldTrackPath(pathname)) return null;

    const menuLink = this.findMenuLinkForPath(pathname, search);
    if (menuLink) {
      const info = this.extractTabInfo(menuLink);
      if (info) {
        return { tabInfo: info, fromMenu: true };
      }
    }

    // Фоллбэк: заголовок страницы или очищенный document.title (не hostname)
    let title = '';
    const headingSelectors = [
      'main h1',
      '.layout__content h1',
      '.page-title',
      '.layout__title',
      '.content-header h1',
      '.container-fluid h1',
      '.container-fluid .h2',
      'h1'
    ];
    for (const sel of headingSelectors) {
      const el = document.querySelector(sel);
      if (!el) continue;
      if (el.closest('#recentTabsContainer, #guestSearchContainer, #js-partners-page, .modal')) continue;
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim();
      if (text && text.length >= 2) {
        title = text.slice(0, 80);
        break;
      }
    }

    if (!title) {
      const docTitle = (document.title || '').replace(/\s+/g, ' ').trim();
      const host = (window.location.hostname || '').toLowerCase();
      const hostWithPort = (window.location.host || '').toLowerCase();
      if (docTitle && docTitle.toLowerCase() !== host && docTitle.toLowerCase() !== hostWithPort) {
        title = docTitle.slice(0, 80);
      }
    }

    if (!title) {
      title = pathname.replace(/^\/|\/$/g, '') || pathname;
    }

    const href = pathname + search;
    return {
      tabInfo: {
        id: pathname,
        title,
        href,
        icon: null,
        iconSvgId: null,
        iconStyles: null,
        timestamp: Date.now(),
        isFavorite: false
      },
      fromMenu: false
    };
  }

  // Запись текущей открытой страницы в «Последние вкладки»
  trackCurrentPage(allowRetry = true) {
    if (!this.isCurrentDomainSuitable()) return Promise.resolve(false);
    const currentUrl = (window.location.pathname || '/') + (window.location.search || '');
    if (!this.shouldTrackPath(window.location.pathname || '/')) {
      return Promise.resolve(false);
    }

    const extracted = this.extractCurrentPageTabInfo();
    if (!extracted || !extracted.tabInfo) return Promise.resolve(false);

    if (this._lastTrackedUrl === currentUrl && (this._lastTrackedHadMenuLink || !extracted.fromMenu)) {
      return Promise.resolve(true);
    }

    this._lastTrackedUrl = currentUrl;
    this._lastTrackedHadMenuLink = extracted.fromMenu;

    const resultPromise = this.saveTab(extracted.tabInfo);

    // Если меню ещё не успело отрендериться, один раз дотянем иконку/точное название через 500 мс
    if (allowRetry && !extracted.fromMenu) {
      setTimeout(() => {
        const nowUrl = (window.location.pathname || '/') + (window.location.search || '');
        if (nowUrl !== currentUrl) return;
        const retryMenuLink = this.findMenuLinkForPath(window.location.pathname || '/', window.location.search || '');
        if (retryMenuLink) {
          const info = this.extractTabInfo(retryMenuLink);
          if (info) {
            this._lastTrackedHadMenuLink = true;
            this.saveTab(info);
          }
        }
      }, 500);
    }

    return resultPromise;
  }

  // Отслеживание кликов по навигации (подстраховка для target="_blank" / средней кнопки мыши)
  startTracking(menuRoot) {
    if (!menuRoot || this._trackedMenus.has(menuRoot)) return;
    this._trackedMenus.add(menuRoot);

    const handleNavClick = (event) => {
      const link = event.target.closest('a[href]');
      if (!link) return;

      const tabInfo = this.extractTabInfo(link);
      if (tabInfo) {
        this.saveTab(tabInfo);
      }
    };

    menuRoot.addEventListener('click', handleNavClick);
  }

    // Отображение последних вкладок на главной странице для удобства или кому либо лишнее будет не ебу
        displayOnMainPage(attempts = 0) {
          // Проверяем, что мы на подходящем домене
          if (!this.isCurrentDomainSuitable()) {
            return;
          }

    if (window.location.pathname !== '/' && window.location.pathname !== '/dashboard/') {
      return;
    }

    Promise.all([this.getRecentTabs(), this.getFavoriteTabs()]).then(([recentTabs, favoriteTabs]) => {
      if (recentTabs.length === 0 && favoriteTabs.length === 0) return;

      console.log('Lan-Search: Отображение избранных вкладок в порядке:', favoriteTabs.map(f => f.title));

    if (document.getElementById('recentTabsContainer')) return;

    // Контейнер собираем только когда якорь уже найден: иначе на каждой
    // неудачной попытке создавался и выбрасывался лишний DOM.
    const guestSearch = document.getElementById('guestSearchContainer');
    if (guestSearch && guestSearch.parentNode) {
      guestSearch.parentNode.insertBefore(this.createTabsContainer(recentTabs, favoriteTabs), guestSearch);
      return;
    }

    const legacy = document.getElementById('langameSubscriptionWrapper');
    if (legacy && legacy.parentNode) {
      legacy.parentNode.insertBefore(this.createTabsContainer(recentTabs, favoriteTabs), legacy.nextSibling);
      return;
    }

    const insertMainDashboardWidget = window.lanSearchInsertMainDashboardWidget;
    if (typeof insertMainDashboardWidget === 'function' &&
        insertMainDashboardWidget(this.createTabsContainer(recentTabs, favoriteTabs))) {
      return;
    }

    if (attempts < 15) {
      setTimeout(() => this.displayOnMainPage(attempts + 1), 200);
    } else {
      console.warn('Lan-Search: не удалось вставить блок recent tabs (нет якоря на главной)');
    }
  });
  }

  createTabsContainer(recentTabs, favoriteTabs) {
    const container = document.createElement('div');
    container.id = 'recentTabsContainer';
    container.className = 'lgs-tabs-panel';

    if (favoriteTabs.length > 0) {
      const favoritesSection = document.createElement('section');
      favoritesSection.className = 'lgs-tabs-section';

      const favoritesHeader = document.createElement('div');
      favoritesHeader.className = 'lgs-tabs-header';
      favoritesHeader.innerHTML = `
        <div class="lgs-tabs-title-wrap">
          <h3 class="lgs-tabs-title">Избранные вкладки</h3>
        </div>
      `;

      const favoritesGrid = document.createElement('div');
      favoritesGrid.className = 'favorites-grid lgs-tabs-grid';

      favoriteTabs.forEach(tab => {
        favoritesGrid.appendChild(this.createTabCard(tab, true));
      });

      favoritesSection.appendChild(favoritesHeader);
      favoritesSection.appendChild(favoritesGrid);
      container.appendChild(favoritesSection);
    }

    if (recentTabs.length > 0) {
      const recentSection = document.createElement('section');
      recentSection.className = 'lgs-tabs-section';

      const recentHeader = document.createElement('div');
      recentHeader.className = 'lgs-tabs-header';
      recentHeader.innerHTML = `
        <div class="lgs-tabs-title-wrap">
          <h3 class="lgs-tabs-title">Последние вкладки</h3>
        </div>
      `;

      const recentGrid = document.createElement('div');
      recentGrid.className = 'lgs-tabs-grid';

      recentTabs.forEach(tab => {
        recentGrid.appendChild(this.createTabCard(tab, false));
      });

      recentSection.appendChild(recentHeader);
      recentSection.appendChild(recentGrid);
      container.appendChild(recentSection);
    }

    return container;
  }

  createTabCard(tab, isFavorite = false) {
    const card = document.createElement('div');
    card.className = 'lgs-tab-card';
    if (isFavorite) {
      card.classList.add('favorite-card');
      card.setAttribute('data-favorite', 'true');
    }

    if (isFavorite && tab.color) {
      const colorConfig = this.availableColors.find(c => c.value === tab.color);
      if (colorConfig) {
        card.classList.add('has-color');
        card.style.setProperty('--lgs-tab-accent', colorConfig.value);
        card.style.setProperty('--lgs-tab-tint', colorConfig.bg);
        card.style.setProperty('--lgs-tab-border', colorConfig.border);
      }
    }

    card.addEventListener('click', () => {
      window.location.href = tab.href;
    });

    const icon = document.createElement('span');
    icon.className = 'lgs-tab-icon';
    icon.setAttribute('aria-hidden', 'true');

    const svgId = this.resolveIconSvgId(tab);
    if (svgId && this.symbolExists(svgId)) {
      const symbol = document.getElementById(svgId);
      const viewBox = symbol?.getAttribute('viewBox') || '0 0 24 24';
      icon.innerHTML = `<svg class="lgs-tab-svg" viewBox="${viewBox}" focusable="false" aria-hidden="true"><use href="#${svgId}" xlink:href="#${svgId}"></use></svg>`;
    } else if (tab.iconStyles?.backgroundImage && tab.iconStyles.backgroundImage !== 'none') {
      icon.classList.add('has-bg');
      icon.style.backgroundImage = tab.iconStyles.backgroundImage;
    } else if (tab.icon) {
      icon.classList.add('is-fallback');
      icon.textContent = this.getFallbackIcon(tab.icon);
    } else {
      icon.classList.add('is-placeholder');
      icon.innerHTML = `
        <svg class="lgs-tab-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" focusable="false">
          <path d="M3 7h18M3 12h18M3 17h12"></path>
        </svg>
      `;
    }
    card.appendChild(icon);

    const info = document.createElement('div');
    info.className = 'lgs-tab-info';

    const title = document.createElement('div');
    title.className = 'lgs-tab-name';
    title.textContent = tab.title;

    const path = document.createElement('div');
    path.className = 'lgs-tab-path';
    path.textContent = tab.href;

    info.appendChild(title);
    info.appendChild(path);
    card.appendChild(info);

    const buttonsContainer = document.createElement('div');
    buttonsContainer.className = 'lgs-tab-actions';

    const favoriteBtn = document.createElement('button');
    favoriteBtn.type = 'button';
    favoriteBtn.className = 'lgs-tab-action is-favorite' + (isFavorite ? ' is-active' : '');
    favoriteBtn.title = isFavorite ? 'Убрать из избранного' : 'В избранное';
    favoriteBtn.setAttribute('aria-label', favoriteBtn.title);
    favoriteBtn.innerHTML = isFavorite
      ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 17.3l-6.2 3.7 1.6-7.1L2 9.2l7.2-.6L12 2l2.8 6.6 7.2.6-5.4 4.7 1.6 7.1z"/></svg>'
      : '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 17.3l-6.2 3.7 1.6-7.1L2 9.2l7.2-.6L12 2l2.8 6.6 7.2.6-5.4 4.7 1.6 7.1z"/></svg>';

    favoriteBtn.addEventListener('click', (e) => {
      e.stopPropagation();

      if (isFavorite) {
        this.removeFromFavorites(tab.id).then(success => {
          if (success) this.refreshDisplay();
        });
      } else {
        this.addToFavorites(tab).then(result => {
          if (result.success) {
            this.showNotification(result.message, 'success');
            this.refreshDisplay();
          } else {
            this.showNotification(result.message, 'error');
          }
        });
      }
    });

    if (isFavorite) {
      const colorBtn = document.createElement('button');
      colorBtn.type = 'button';
      colorBtn.className = 'lgs-tab-action is-color';
      colorBtn.title = 'Цвет';
      colorBtn.setAttribute('aria-label', 'Выбрать цвет');
      colorBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="3"></circle><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"></path></svg>';
      colorBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.showColorPicker(tab, card);
      });
      buttonsContainer.appendChild(colorBtn);
    }

    if (!isFavorite) {
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'lgs-tab-action is-remove';
      removeBtn.title = 'Удалить';
      removeBtn.setAttribute('aria-label', 'Удалить из недавних');
      removeBtn.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
      removeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        Promise.resolve(this.removeTab(tab.id)).then((removed) => {
          if (!removed) return;
          card.remove();
          return Promise.all([this.getRecentTabs(), this.getFavoriteTabs()]).then(([recentTabs, favoriteTabs]) => {
            const container = document.getElementById('recentTabsContainer');
            if (container && recentTabs.length === 0 && favoriteTabs.length === 0) {
              container.remove();
            }
          });
        });
      });
      buttonsContainer.appendChild(removeBtn);
    }

    buttonsContainer.appendChild(favoriteBtn);
    card.appendChild(buttonsContainer);

    return card;
  }

  // Обновление отображения
  refreshDisplay() {
    const container = document.getElementById('recentTabsContainer');
    if (container) {
      container.remove();
      this.displayOnMainPage();
      
      // Инициализируем drag & drop для новых карточек
      setTimeout(() => {
        if (window.initFavoritesDragDrop) {
          window.initFavoritesDragDrop();
        }
      }, 500);
    }
  }

  showColorPicker(tab, card) {
    document.querySelectorAll('.lan-search-color-picker, .lgs-tabs-picker-overlay').forEach(el => el.remove());

    const overlay = document.createElement('div');
    overlay.className = 'lgs-tabs-picker-overlay';

    const picker = document.createElement('div');
    picker.className = 'lan-search-color-picker lgs-tabs-picker';
    picker.innerHTML = `
      <h3 class="lgs-tabs-picker-title">Цвет избранной вкладки</h3>
      <div class="lgs-tabs-picker-grid"></div>
      <button type="button" class="lgs-tabs-picker-close">Закрыть</button>
    `;

    const colorsGrid = picker.querySelector('.lgs-tabs-picker-grid');

    const noColorBtn = document.createElement('button');
    noColorBtn.type = 'button';
    noColorBtn.className = 'lgs-tabs-picker-none';
    noColorBtn.textContent = 'Без цвета';
    noColorBtn.addEventListener('click', () => {
      this.removeFavoriteColor(tab.id).then(result => {
        if (result.success) {
          this.showNotification(result.message, 'success');
          this.refreshDisplay();
        } else {
          this.showNotification(result.message, 'error');
        }
        picker.remove();
        overlay.remove();
      });
    });
    colorsGrid.appendChild(noColorBtn);

    this.availableColors.forEach(color => {
      const colorBtn = document.createElement('button');
      colorBtn.type = 'button';
      colorBtn.className = 'lgs-tabs-picker-swatch';
      colorBtn.title = color.name;
      colorBtn.style.setProperty('--swatch', color.value);
      colorBtn.style.setProperty('--swatch-bg', color.bg);
      colorBtn.addEventListener('click', () => {
        this.setFavoriteColor(tab.id, color.value).then(result => {
          if (result.success) {
            this.showNotification(result.message, 'success');
            this.refreshDisplay();
          } else {
            this.showNotification(result.message, 'error');
          }
          picker.remove();
          overlay.remove();
        });
      });
      colorsGrid.appendChild(colorBtn);
    });

    picker.querySelector('.lgs-tabs-picker-close').addEventListener('click', () => {
      picker.remove();
      overlay.remove();
    });

    overlay.addEventListener('click', () => {
      picker.remove();
      overlay.remove();
    });

    document.body.appendChild(overlay);
    document.body.appendChild(picker);
  }

  // Показ уведомлений
  showNotification(message, type = 'info') {
    const notification = document.createElement('div');
    notification.textContent = message;
    notification.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      padding: 12px 20px;
      border-radius: 8px;
      color: white;
      font-size: 14px;
      font-weight: 500;
      z-index: 10000;
      max-width: 300px;
      word-wrap: break-word;
      box-shadow: 0 4px 12px rgba(0,0,0,0.15);
      transition: background-color 0.3s ease, border-color 0.3s ease, color 0.3s ease, transform 0.3s ease;
    `;

    if (type === 'success') {
      notification.style.background = '#28a745';
    } else if (type === 'error') {
      notification.style.background = '#dc3545';
    } else {
      notification.style.background = '#17a2b8';
    }

    document.body.appendChild(notification);

    // Анимация появления
    setTimeout(() => {
      notification.style.transform = 'translateX(0)';
    }, 100);

    // Автоматическое удаление
    setTimeout(() => {
      notification.style.transform = 'translateX(100%)';
      notification.style.opacity = '0';
      setTimeout(() => {
        if (notification.parentNode) {
          notification.parentNode.removeChild(notification);
        }
      }, 300);
    }, 3000);
  }
}

// Функция для подключения темы
function injectThemeCSS() {
  if (document.documentElement.dataset.lgsEarlyTheme !== '1' && !document.getElementById('lan-search-theme-css')) {
    const themeLink = document.createElement("link");
    themeLink.id = 'lan-search-theme-css';
    themeLink.rel = "stylesheet";
    themeLink.href = chrome.runtime.getURL("theme.css");
    document.head.appendChild(themeLink);
  }
}

// Создаем глобальный экземпляр
window.recentTabsManager = new RecentTabsManager();

// Глобальные переменные для кэширования темы
let currentTheme = 'dark';
let themeApplied = false;

// Функция для получения темы из storage
function getCurrentTheme(callback) {
  if (themeApplied) {
    callback(currentTheme);
    return;
  }
  
  try {
    // Проверяем доступность chrome.storage
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
      chrome.storage.sync.get(['theme'], function(result) {
        try {
          currentTheme = result.theme || 'dark';
          themeApplied = true;
          callback(currentTheme);
        } catch (e) {
          // Fallback при ошибке в callback
          try {
            currentTheme = localStorage.getItem('lanSearchTheme') || 'dark';
          } catch (e2) {
            currentTheme = 'dark';
          }
          themeApplied = true;
          callback(currentTheme);
        }
      });
    } else {
      // Fallback если chrome.storage недоступен
      try {
        currentTheme = localStorage.getItem('lanSearchTheme') || 'dark';
      } catch (e2) {
        currentTheme = 'dark';
      }
      themeApplied = true;
      callback(currentTheme);
    }
  } catch (e) {
    // Fallback на localStorage
    try {
      currentTheme = localStorage.getItem('lanSearchTheme') || 'dark';
    } catch (e2) {
      currentTheme = 'dark';
    }
    themeApplied = true;
    callback(currentTheme);
  }
}

function setDocumentThemeAttrs(theme) {
  const t = (theme === 'amoled' || theme === 'light' || theme === 'dark') ? theme : 'dark';
  const attr = t === 'amoled' ? 'dark' : t;
  const wantAmoled = t === 'amoled';
  document.documentElement.setAttribute('data-theme', attr);
  document.documentElement.classList.toggle('lgs-amoled', wantAmoled);
}

// Функция для применения темы к странице
function applyThemeToPage() {
  // Сначала применяем тему синхронно для предотвращения FOUC
  try {
    const theme = localStorage.getItem('lanSearchTheme') || 'dark';
    setDocumentThemeAttrs(theme);
  } catch (e) {
    // Fallback если localStorage недоступен
    setDocumentThemeAttrs(document.documentElement.classList.contains('lgs-amoled')?'amoled':document.documentElement.getAttribute('data-theme')||'dark');
  }
  
  // Затем получаем актуальную тему из chrome.storage
  getCurrentTheme((theme) => {
    setDocumentThemeAttrs(theme);
    // Сохраняем в localStorage для быстрого доступа
    try {
      localStorage.setItem('lanSearchTheme', theme);
    } catch (e) {
      // Игнорируем ошибки localStorage
    }
  });
}

// Функция для применения темы к новым элементам (оптимизировано: точечно по узлам, без обхода #layoutStatusPC и без повторных записей)
const _LGS_THEME_SELECTOR = `
  .content-wrapper, .main-content, .container-fluid, .container,
  .wrapper, .page-wrapper, .app-wrapper, .main, .content, .section,
  .panel, .block, .box, .sidebar-wrapper, .nav-wrapper, .menu-wrapper,
  .footer, .footer-wrapper, .header, .header-wrapper,
  .card, .card-header, .form-control, .form-select, .btn-light,
  .navbar, .dropdown-menu, .modal-content, .modal-header, .modal-footer,
  .table, .list-group-item, .alert-light, .badge-light, .alert-info,
  .progress, .page-link, .tooltip-inner, .popover, .popover-header,
  .popover-body, select.form-control, select.form-select, .form-check-input,
  textarea.form-control, .bg-light, .bg-white, .text-dark, .text-muted,
  .dt-container, .dt-input, .dt-paging-button,
  .border, .langame-content, .langame-wrapper, .cls-content, .cls-wrapper,
  .px-1, .p-lg-3
`;

const _LGS_SKIP_TABLE_TAGS = new Set(['TR', 'TD', 'TH']);

function _setStyleIfChanged(el, prop, val) {
  if (el.style[prop] !== val) el.style[prop] = val;
}

function _applyDarkInlineToElement(element, amoled) {
  // Карточки ПК в #layoutStatusPC полностью стилизованы CSS — не трогаем их inline-стилями
  if (element.closest && element.closest('#layoutStatusPC')) return;

  const cl = element.classList;
  if (cl.contains('content-wrapper') ||
      cl.contains('main-content') ||
      cl.contains('container-fluid') ||
      cl.contains('container') ||
      cl.contains('wrapper') ||
      cl.contains('page-wrapper') ||
      cl.contains('app-wrapper') ||
      cl.contains('main') ||
      cl.contains('content') ||
      cl.contains('section') ||
      cl.contains('px-1') ||
      cl.contains('p-lg-3')) {
    const inHeader = element.closest('#js-header, .header, .header-wrapper, .layout__header');
    if (amoled) {
      if (element.style.getPropertyValue('background-color') !== '#000000') {
        element.style.setProperty('background-color', '#000000', 'important');
      }
    } else {
      _setStyleIfChanged(element, 'backgroundColor', inHeader ? 'var(--bg-secondary)' : 'var(--bg-color)');
    }
  }

  if (cl.contains('panel') ||
      cl.contains('block') ||
      cl.contains('box') ||
      cl.contains('sidebar-wrapper') ||
      cl.contains('nav-wrapper') ||
      cl.contains('menu-wrapper') ||
      cl.contains('footer') ||
      cl.contains('footer-wrapper') ||
      cl.contains('header') ||
      cl.contains('header-wrapper')) {
    _setStyleIfChanged(element, 'backgroundColor', 'var(--bg-secondary)');
    _setStyleIfChanged(element, 'borderColor', 'transparent');
  }

  if (cl.contains('card')) {
    _setStyleIfChanged(element, 'backgroundColor', 'var(--bg-secondary)');
    _setStyleIfChanged(element, 'borderColor', 'var(--border-color)');
  }

  if (cl.contains('form-control') || cl.contains('form-select') || element.tagName === 'SELECT') {
    _setStyleIfChanged(element, 'backgroundColor', 'var(--bg-secondary)');
    _setStyleIfChanged(element, 'borderColor', 'var(--border-color)');
    _setStyleIfChanged(element, 'color', 'var(--text-color)');
  }

  if (cl.contains('alert-info')) {
    _setStyleIfChanged(element, 'backgroundColor', 'color-mix(in srgb, #17a2b8 18%, var(--bg-color))');
    _setStyleIfChanged(element, 'borderColor', 'color-mix(in srgb, #17a2b8 35%, transparent)');
    _setStyleIfChanged(element, 'color', 'var(--text-color)');
  }

  if (cl.contains('dt-container')) {
    _setStyleIfChanged(element, 'backgroundColor', 'var(--bg-secondary)');
    _setStyleIfChanged(element, 'color', 'var(--text-color)');
  }

  if (cl.contains('dt-input') || cl.contains('dt-paging-button')) {
    _setStyleIfChanged(element, 'backgroundColor', 'var(--bg-color)');
    _setStyleIfChanged(element, 'borderColor', 'var(--border-color)');
    _setStyleIfChanged(element, 'color', 'var(--text-color)');
  }

  if (cl.contains('btn-light')) {
    _setStyleIfChanged(element, 'backgroundColor', 'var(--bg-secondary)');
    _setStyleIfChanged(element, 'borderColor', 'var(--border-color)');
    _setStyleIfChanged(element, 'color', 'var(--text-color)');
  }

}

function applyThemeToNewElements(roots) {
  getCurrentTheme((theme) => {
    if (theme !== 'dark' && theme !== 'amoled') return;
    const amoled = document.documentElement.classList.contains('lgs-amoled');
    const targets = roots && roots.length ? roots : [document];
    const seen = new Set();

    for (const root of targets) {
      if (!root) continue;
      if (root !== document) {
        if (!root.isConnected || _LGS_SKIP_TABLE_TAGS.has(root.tagName) || (root.closest && root.closest('#layoutStatusPC'))) continue;
        if (root.matches && root.matches(_LGS_THEME_SELECTOR) && !seen.has(root)) {
          seen.add(root);
          _applyDarkInlineToElement(root, amoled);
        }
      }
      if (root.querySelectorAll) {
        const list = root.querySelectorAll(_LGS_THEME_SELECTOR);
        for (let i = 0; i < list.length; i++) {
          const el = list[i];
          if (seen.has(el)) continue;
          seen.add(el);
          _applyDarkInlineToElement(el, amoled);
        }
      }
    }
  });
}

let _rtThemeDebounce = 0;
function scheduleFullThemeRefresh(delay = 120) {
  clearTimeout(_rtThemeDebounce);
  _rtThemeDebounce = setTimeout(() => applyThemeToNewElements(), delay);
}

// Функция для наблюдения за изменениями DOM (батчинг добавленных узлов, игнор #layoutStatusPC)
function observeDOMChanges() {
  if (!document.body) return;
  const pendingRoots = new Set();
  let flushTimer = 0;

  const flush = () => {
    flushTimer = 0;
    if (!pendingRoots.size) return;
    const batch = Array.from(pendingRoots).filter(node=>{
      if(!node.isConnected)return false;
      for(let p=node.parentElement;p;p=p.parentElement)if(pendingRoots.has(p))return false;
      return true;
    });
    pendingRoots.clear();
    if(batch.length)applyThemeToNewElements(batch);
  };

  const observer = new MutationObserver(function(mutations) {
    if (currentTheme !== 'dark' && currentTheme !== 'amoled') return;
    for (let i = 0; i < mutations.length; i++) {
      const m = mutations[i];
      if (m.type !== 'childList' || !m.addedNodes.length) continue;
      if (m.target && m.target.closest && m.target.closest('#layoutStatusPC')) continue;
      for (let j = 0; j < m.addedNodes.length; j++) {
        const node = m.addedNodes[j];
        if (node.nodeType === 1 && node.id !== 'layoutStatusPC' && !_LGS_SKIP_TABLE_TAGS.has(node.tagName)) {
          pendingRoots.add(node);
        }
      }
    }
    if (pendingRoots.size && !flushTimer) {
      flushTimer = setTimeout(flush, 80);
    }
  });

  observer.observe(document.body, {
    childList: true,
    subtree: true
  });
}

// Подключаем CSS темы и применяем тему при загрузке
injectThemeCSS();
applyThemeToPage();
observeDOMChanges();

// Слушатель изменений темы
try {
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener(function(changes, namespace) {
      if (namespace === 'sync' && changes.theme) {
        const newTheme = changes.theme.newValue || 'dark';
        currentTheme = newTheme;
        setDocumentThemeAttrs(newTheme);
        scheduleFullThemeRefresh(50);
      }
    });
  }
} catch (e) {
  // Игнорируем ошибки если chrome.storage недоступен
}

// Слушатель для событий навигации (для SPA и возврата по кнопке «Назад»)
const onSpaNavigation = () => {
  scheduleFullThemeRefresh(150);
  if (window.recentTabsManager) {
    setTimeout(() => window.recentTabsManager.trackCurrentPage(), 80);
  }
};

window.addEventListener('popstate', onSpaNavigation);

window.addEventListener('pageshow', function(event) {
  if (!window.recentTabsManager) return;
  if (event.persisted && (window.location.pathname === '/' || window.location.pathname === '/dashboard/')) {
    window.recentTabsManager.refreshDisplay();
  }
});

const originalPushState = history.pushState;
const originalReplaceState = history.replaceState;

history.pushState = function(...args) {
  originalPushState.apply(history, args);
  onSpaNavigation();
};

history.replaceState = function(...args) {
  originalReplaceState.apply(history, args);
  onSpaNavigation();
};

// Экспортируем функции для совместимости
window.lanSearchSaveTab = (tabInfo) => window.recentTabsManager.saveTab(tabInfo);
window.lanSearchTrackCurrentPage = () => window.recentTabsManager.trackCurrentPage();
window.lanSearchGetRecentTabs = () => window.recentTabsManager.getRecentTabs();
window.lanSearchDisplayRecentTabs = () => window.recentTabsManager.displayOnMainPage();
window.lanSearchGetFavoriteTabs = () => window.recentTabsManager.getFavoriteTabs();
window.lanSearchAddToFavorites = (tabInfo) => window.recentTabsManager.addToFavorites(tabInfo);
window.lanSearchRemoveFromFavorites = (tabId) => window.recentTabsManager.removeFromFavorites(tabId);

// Экспортируем функции для определения подходящих доменов
window.lanSearchIsSuitableDomain = (hostname) => window.recentTabsManager.isSuitableDomain(hostname);
window.lanSearchGetCurrentDomain = () => window.recentTabsManager.getCurrentDomain();
window.lanSearchIsCurrentDomainSuitable = () => window.recentTabsManager.isCurrentDomainSuitable();
window.lanSearchGetSuitableDomains = () => window.recentTabsManager.getSuitableDomains();
window.lanSearchIsSuitableDomainWithSubdomains = (hostname) => window.recentTabsManager.isSuitableDomainWithSubdomains(hostname);

// Экспортируем функции для работы с цветами избранных
window.lanSearchSetFavoriteColor = (tabId, colorValue) => window.recentTabsManager.setFavoriteColor(tabId, colorValue);
window.lanSearchRemoveFavoriteColor = (tabId) => window.recentTabsManager.removeFavoriteColor(tabId);
})();
