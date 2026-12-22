(function() {
  var params = new URLSearchParams(window.location.search);
  var token = params.get('token');
  var userStr = params.get('user');
  var msgtpToken = params.get('msgtp_token');
  var statusEl = document.getElementById('status');
  if (token && userStr) {
    try {
      var user;
      try {
        user = JSON.parse(userStr);
      } catch (_) {
        user = JSON.parse(decodeURIComponent(userStr));
      }
      var payload = { wikiToken: token, wikiUser: user };
      if (msgtpToken) {
        payload.msgtpSessionToken = msgtpToken;
      }
      chrome.storage.local.set(payload, function() {
        statusEl.textContent = 'Авторизация успешна! Закройте вкладку.';
        statusEl.className = 'success';
        try {
          var p = chrome.runtime.sendMessage({ type: 'LANSEARCH_AUTH_SUCCESS' });
          if (p && typeof p.catch === 'function') p.catch(function() {});
        } catch (_) {}
        setTimeout(function() {
          chrome.tabs.getCurrent(function(tab) { if (tab && tab.id) chrome.tabs.remove(tab.id); });
        }, 1500);
      });
    } catch (e) {
      statusEl.textContent = 'Ошибка: неверные данные.';
      statusEl.className = 'error';
    }
  } else {
    statusEl.textContent = 'Ошибка: токен не получен.';
    statusEl.className = 'error';
  }
})();
