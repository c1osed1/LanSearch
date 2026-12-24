/* document_start: класс Нового UI до первой отрисовки */
(function () {
  try {
    const host = (location.hostname || '').toLowerCase();
    if (
      host === 'msgtp.langame.ru'
      || host === 'msgpublic.langame.ru'
      || host === 'global.langame.ru'
      || host.endsWith('.global.langame.ru')
      || host.endsWith('.msgtp.langame.ru')
      || host.endsWith('.msgpublic.langame.ru')
    ) return;

    const path = location.pathname || '';
    if (path.includes('/pc_tasks_config')) return;
    try { if (sessionStorage.getItem('lgsThushima') === '1') return; } catch (_) {}
    // Content CSS is injected at document_start, before the site paints.
    const root=document.documentElement;
    root.dataset.lgsEarlyTheme='1';
    const validTheme=t=>t==='light'||t==='dark'||t==='amoled';
    let cachedTheme='';
    try{cachedTheme=localStorage.getItem('lanSearchTheme')||'';}catch(_){}
    let bootTheme=validTheme(cachedTheme)?cachedTheme:'dark';
    function paintTheme(t){
      bootTheme=validTheme(t)?t:'dark';
      const attr=bootTheme==='amoled'?'dark':bootTheme;
      if(root.getAttribute('data-theme')!==attr)root.setAttribute('data-theme',attr);
      root.classList.toggle('lgs-amoled',bootTheme==='amoled');
    }
    function syncBody(){
      if(!document.body)return false;
      document.body.classList.toggle('dark_theme',bootTheme!=='light');
      document.body.classList.toggle('light_theme',bootTheme==='light');
      return true;
    }
    if(!validTheme(cachedTheme))root.classList.add('lgs-theme-pending');
    paintTheme(bootTheme);
    let bootObserver;
    if(typeof MutationObserver!=='undefined'){
      bootObserver=new MutationObserver(()=>{paintTheme(bootTheme);syncBody();});
      bootObserver.observe(root,{attributes:true,attributeFilter:['data-theme'],childList:true});
    }
    const finishTheme=()=>{
      root.classList.remove('lgs-theme-pending');
      syncBody();
    };
    const revealTimer=setTimeout(finishTheme,300);
    document.addEventListener('DOMContentLoaded',()=>{bootObserver?.disconnect();finishTheme();},{once:true});
    const isPcPage = path.includes('/all_clubs_pc/');
    document.documentElement.classList.toggle('lgs-page-pc-tasks', /(?:^|\/)pc_tasks(?:\/|$)/.test(path));
    if(/(?:^|\/)pc_tasks(?:\/|$)/.test(path)){
      root.classList.add('lgs-task-initializing');
      // Safety release if the task content script could not start.
      setTimeout(()=>root.classList.remove('lgs-task-initializing'),8000);
    }
    const isAutoSwapExclusionsPage = path.includes('/freenas_auto_swap_exclusions');
    const isLockersSettingsPage = path.includes('/lockers_settings');
    const isProductsListPage = path.includes('/products_list');
    root.classList.toggle('lgs-page-auto-swap-config', /(?:^|\/)freenas_auto_swap_config(?:\/|$)/.test(path));
    root.classList.toggle('lgs-page-freenas-wrap', /(?:^|\/)freenas_wrap(?:\/|$)/.test(path));
    root.classList.toggle('lgs-page-products-invent', /(?:^|\/)products_invent(?:\/|$)/.test(path));
    document.documentElement.classList.toggle('lgs-page-auto-swap-exclusions', isAutoSwapExclusionsPage);
    document.documentElement.classList.toggle('lgs-page-lockers-settings', isLockersSettingsPage);
    document.documentElement.classList.toggle('lgs-page-products-list', isProductsListPage);

    /* Лёгкие метки вместо :has() в new-ui.css / theme.css / style_pc.css.
       Браузеру не нужно перепроверять содержимое блоков при каждом обновлении статуса. */
    (function initLayoutMarks() {
      const REMOTE = "button[data-target='#remoteControlDownloadModal']";
      const setClass = (el, cls, on) => { if (el.classList.contains(cls) !== on) el.classList.toggle(cls, on); };
      const syncSet = (cls, wanted) => {
        for (const el of Array.from(document.getElementsByClassName(cls))) if (!wanted.has(el)) el.classList.remove(cls);
        for (const el of wanted) setClass(el, cls, true);
      };
      function syncToolbar() {
        const clubs = new Set(), remoteRows = new Set(), remoteCols = new Set();
        for (const el of document.querySelectorAll('.row > .js-all-clubs-pc-clubs')) clubs.add(el.parentElement);
        for (const btn of document.querySelectorAll(REMOTE)) {
          for (let row = btn.closest('.row'); row; row = row.parentElement && row.parentElement.closest('.row')) remoteRows.add(row);
          if (btn.parentElement.matches(".row > [class*='col-']")) remoteCols.add(btn.parentElement);
        }
        syncSet('lgs-row-clubs', clubs);
        syncSet('lgs-row-remote', remoteRows);
        syncSet('lgs-remote-col', remoteCols);
      }
      // Порядок важен: при нескольких классах побеждает последний, как в каскаде style_pc.css.
      const TINTS = [['free', 'status-free'], ['busy', 'status-busy'], ['connection', 'status-connection'],
        ['warning', 'bg-warning'], ['success', 'bg-success'], ['danger', 'bg-danger'], ['info', 'bg-info'],
        ['secondary', 'bg-secondary'], ['primary', 'bg-primary']];
      function syncForm(form) {
        for (const box of form.querySelectorAll('.row, .input-group, .btn-group')) {
          const c = box.classList;
          if (c.contains('row') || c.contains('input-group')) {
            setClass(box, 'lgs-has-comment', !!box.querySelector(".comment_input, input[id^='comment_']"));
          }
          if (c.contains('row')) {
            setClass(box, 'lgs-row-power', !!box.querySelector('.poweron, .shutdown, .session_stop, .lgs-pc-power-pair'));
          }
          if (c.contains('btn-group')) {
            setClass(box, 'lgs-group-power', !!box.querySelector(':scope > .poweron, :scope > .shutdown'));
            setClass(box, 'lgs-group-stop', !!box.querySelector(':scope > .session_stop'));
          }
        }
        let tint = '';
        const status = form.querySelector('.lan-search-pc-status');
        if (status) for (const [name, cls] of TINTS) if (status.classList.contains(cls)) tint = name;
        if (tint) {
          if (form.getAttribute('data-lgs-tint') !== tint) form.setAttribute('data-lgs-tint', tint);
        } else if (form.hasAttribute('data-lgs-tint')) form.removeAttribute('data-lgs-tint');

        const drop = form.querySelector('.lan-search-dropdown');
        const shown = !!form.querySelector('.dropdown-menu.show');
        if (drop) setClass(drop, 'lgs-menu-shown', shown);
        const wrap = form.closest('#layoutStatusPC > [class*="float"]');
        if (wrap) setClass(wrap, 'lgs-menu-shown', shown || !!(drop && drop.classList.contains('menu-open')));
      }
      function syncLayout() {
        const layout = document.getElementById('layoutStatusPC');
        if (layout) setClass(layout, 'lgs-has-pc-cards', !!layout.querySelector('.lan-search-pc-card'));
      }
      function syncAlerts() {
        for (const el of document.querySelectorAll('.alert')) setClass(el, 'lgs-alert-actions', !!el.querySelector('button, .btn'));
      }
      const hasElement = nodes => {
        for (let i = 0; i < nodes.length; i++) if (nodes[i].nodeType === 1) return true;
        return false;
      };

      if (path.includes('/all_clubs_pc')) {
        const CLASS_TARGETS = 'button, a, .btn, .dropdown-menu, .lan-search-dropdown, .lan-search-pc-status, form.pc';
        new MutationObserver(records => {
          const forms = new Set();
          let toolbar = false, layout = false;
          for (const rec of records) {
            const el = rec.target;
            if (rec.type === 'attributes') {
              if (!el.matches(CLASS_TARGETS)) continue;
              const form = el.closest('form.pc');
              if (form) forms.add(form);
              if (form === el) layout = true;
              continue;
            }
            // Смена текста (таймеры, статусы) раскладку не меняет.
            if (!hasElement(rec.addedNodes) && !hasElement(rec.removedNodes)) continue;
            const form = el.closest && el.closest('form.pc');
            if (form) { forms.add(form); continue; }
            toolbar = layout = true;
            for (const node of rec.addedNodes) {
              if (node.nodeType !== 1) continue;
              if (node.matches('form.pc')) forms.add(node);
              else for (const f of node.querySelectorAll('form.pc')) forms.add(f);
            }
          }
          for (const form of forms) if (form.isConnected) syncForm(form);
          if (toolbar) syncToolbar();
          if (layout) syncLayout();
        }).observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
      } else {
        const products = root.classList.contains('lgs-page-products-invent');
        document.addEventListener('DOMContentLoaded', syncToolbar, { once: true });
        window.addEventListener('load', syncToolbar, { once: true });
        if (products) {
          new MutationObserver(records => {
            if (records.some(rec => hasElement(rec.addedNodes) || hasElement(rec.removedNodes))) syncAlerts();
          }).observe(root, { childList: true, subtree: true });
        }
      }
    })();

    const apply = (newUi, newUiAllClubsPc) => {
      const root = document.documentElement;
      root.classList.toggle('lgs-new-ui', !!newUi);
      root.classList.toggle('lgs-new-ui-pc', !!(isPcPage && newUiAllClubsPc));
      try {
        localStorage.setItem('lanSearchNewUi', (!!newUi).toString());
        localStorage.setItem('lanSearchNewUiAllClubsPc', (!!newUiAllClubsPc).toString());
      } catch (_) {}
    };

    // мгновенно из localStorage — без ключа = включено (дефолт после установки)
    let newUi = true;
    let newUiAllClubsPc = true;
    try {
      const ui = localStorage.getItem('lanSearchNewUi');
      newUi = ui === null ? true : ui === 'true';
      const pc = localStorage.getItem('lanSearchNewUiAllClubsPc');
      newUiAllClubsPc = pc === null ? newUi : pc === 'true';
    } catch (_) {}
    apply(newUi, newUiAllClubsPc);

    // и сразу из chrome.storage (если localStorage устарел)
    try {
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.sync) {
        chrome.storage.sync.get(['newUi', 'newUiAllClubsPc', 'theme'], function (result) {
          if (chrome.runtime && chrome.runtime.lastError) {clearTimeout(revealTimer);finishTheme();return;}
          if(validTheme(result?.theme)){
            paintTheme(result.theme);
            try{localStorage.setItem('lanSearchTheme',result.theme);}catch(_){}
          }
          clearTimeout(revealTimer);finishTheme();
          const n = result && result.newUi === undefined ? true : !!(result && result.newUi);
          const p = result && result.newUiAllClubsPc === undefined
            ? n
            : !!(result && result.newUiAllClubsPc);
          apply(n, p);
        });
      }
    } catch (_) {}
  } catch (_) {}
})();
