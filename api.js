// API модуль для работы с backendwiki
class WikiAPI {
  constructor() {
    // Определяем базовый URL API
    // В расширении Chrome используем относительный путь или можно задать через настройки
    this.baseURL = this.getBaseURL();
  }

  getBaseURL() {
    // Пытаемся получить из localStorage
    const savedURL = localStorage.getItem('wikiApiUrl');
    if (savedURL) {
      return savedURL;
    }
    
    // В расширении Chrome window.location.origin возвращает chrome-extension://...
    // Поэтому используем явный URL по умолчанию
    return 'https://otdel404.langame.ru';
  }
  
  // Асинхронный метод для получения URL из активной вкладки (если нужно)
  async getBaseURLFromActiveTab() {
    try {
      if (typeof chrome !== 'undefined' && chrome.tabs) {
        const tabs = await new Promise((resolve) => {
          chrome.tabs.query({ active: true, currentWindow: true }, resolve);
        });
        
        if (tabs && tabs.length > 0 && tabs[0].url) {
          const url = new URL(tabs[0].url);
          return `${url.protocol}//${url.host}`;
        }
      }
    } catch (e) {
      console.error('Ошибка получения URL из вкладки:', e);
    }
    
    // Fallback на дефолтный URL
    return this.getBaseURL();
  }

  setBaseURL(url) {
    localStorage.setItem('wikiApiUrl', url);
    this.baseURL = url;
  }

  getToken() {
    return localStorage.getItem('wikiToken');
  }

  setToken(token) {
    if (token) {
      localStorage.setItem('wikiToken', token);
    } else {
      localStorage.removeItem('wikiToken');
    }
  }

  getUser() {
    const userStr = localStorage.getItem('wikiUser');
    if (!userStr) return null;
    try {
      return JSON.parse(userStr);
    } catch (e) {
      localStorage.removeItem('wikiUser');
      return null;
    }
  }

  setUser(user) {
    if (user) {
      localStorage.setItem('wikiUser', JSON.stringify(user));
    } else {
      localStorage.removeItem('wikiUser');
    }
  }

  async request(endpoint, options = {}) {
    // Убеждаемся, что baseURL установлен
    if (!this.baseURL || this.baseURL.startsWith('chrome-extension://')) {
      // Если URL не установлен или это chrome-extension, пытаемся получить из вкладки
      this.baseURL = await this.getBaseURLFromActiveTab();
    }
    
    const token = this.getToken();
    
    const headers = {
      'Content-Type': 'application/json',
      ...options.headers,
    };

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    const response = await fetch(`${this.baseURL}${endpoint}`, {
      ...options,
      headers,
      credentials: 'include',
    });

    if (!response.ok) {
      if (response.status === 401) {
        // Токен недействителен, очищаем данные везде (включая chrome.storage.local)
        this.setToken(null);
        this.setUser(null);
        try {
          if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
            chrome.storage.local.remove(['wikiToken', 'wikiUser']);
          }
        } catch (_) {}
        throw new Error(token
          ? 'Сессия истекла. Пожалуйста, войдите снова.'
          : 'Для доступа к Wiki нужна авторизация.');
      }
      
      const error = await response.json().catch(() => ({
        detail: `Ошибка: ${response.status} ${response.statusText}`,
      }));
      
      throw new Error(error.detail || 'Произошла ошибка');
    }

    return response.json();
  }

  // SSO: авторизация через msgtp (лентинг из popup, токен сохраняется в callback.html)
  // Метод login удалён — используется только SSO.

  // Выход
  logout() {
    this.setToken(null);
    this.setUser(null);
  }

  // Проверка авторизации
  isAuthenticated() {
    return !!this.getToken() && !!this.getUser();
  }

  // Получение информации о текущем пользователе
  async getCurrentUser() {
    return this.request('/api/me');
  }

  // Получение списка файлов Wiki (все файлы, избранные помечены флагом is_favorite)
  async getWikiFiles() {
    return this.request('/api/wiki/files');
  }

  // Получение только избранных файлов
  async getFavoriteFiles() {
    const files = await this.getWikiFiles();
    return files.filter(file => file.is_favorite === true);
  }

  // Генерация URL для скачивания файла
  getWikiFileDownloadUrl(fileId, filename) {
    if (filename) {
      // Создаем slug из имени файла
      const slug = filename
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .trim();
      return `${this.baseURL}/download/wiki/${fileId}-${slug}`;
    }
    return `${this.baseURL}/api/wiki/files/${fileId}/download`;
  }

  // Генерация команды cmd для файла
  generateCmdCommand(file) {
    const url = this.getWikiFileDownloadUrl(file.id, file.original_filename);
    const fullUrl = (url.startsWith('http') ? url : `${this.baseURL}${url}`).replace(/["&|%<>^\r\n]/g, '');
    const safeFilename = String(file.original_filename || 'file')
      .replace(/["&|%<>^\\/;\r\n\x00-\x1f]/g, '_')
      .replace(/^\.+/, '')
      .trim() || 'file';
    return `cmd /c curl -L "${fullUrl}" -o "%TEMP%\\${safeFilename}" && "%TEMP%\\${safeFilename}"`;
  }

  // Скачивание файла
  async downloadFile(file) {
    const url = this.getWikiFileDownloadUrl(file.id, file.original_filename);
    const fullUrl = url.startsWith('http') ? url : `${this.baseURL}${url}`;
    const token = this.getToken();
    const headers = {};
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (token) {
      try {
        const response = await fetch(fullUrl, { headers, credentials: 'include' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const blob = await response.blob();
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = file.original_filename || 'download';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        return;
      } catch (e) {
        console.warn('Blob download fallback:', e);
      }
    }

    const link = document.createElement('a');
    link.href = fullUrl;
    link.download = file.original_filename || 'download';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // Копирование команды в буфер обмена
  async copyCommand(file) {
    const command = this.generateCmdCommand(file);
    try {
      await navigator.clipboard.writeText(command);
      return true;
    } catch (err) {
      // Fallback для старых браузеров
      const textArea = document.createElement('textarea');
      textArea.value = command;
      textArea.style.position = 'fixed';
      textArea.style.opacity = '0';
      document.body.appendChild(textArea);
      textArea.select();
      try {
        document.execCommand('copy');
        document.body.removeChild(textArea);
        return true;
      } catch (e) {
        document.body.removeChild(textArea);
        return false;
      }
    }
  }

  // Получение категорий
  async getCategories() {
    return this.request('/api/categories');
  }
}

// Создаем и экспортируем экземпляр API
const wikiAPI = new WikiAPI();

// Экспортируем для использования в других скриптах
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { WikiAPI, wikiAPI };
}

