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
