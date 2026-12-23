importScripts('config.js', 'lansearch-integrity.js', 'lansearch-auth.js', 'thushima-bg.js');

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

// A callback consumes runtime.lastError, including on Chromium forks with callback-only APIs.
function apiCall(owner, method, ...args) {
  return new Promise((resolve,reject)=>{
    if(!owner || typeof owner[method] !== 'function'){reject(Error('API '+method+' недоступен.'));return;}
    let done=false;
    const finish=(err,value)=>{
      if(done)return;
      done=true;
      err?reject(err):resolve(value);
    };
    try {
      const ret=owner[method](...args,value=>{
        const err=chrome.runtime.lastError;
        finish(err?Error(err.message||String(err)):null,value);
      });
      if(ret&&typeof ret.then==='function')ret.then(v=>finish(null,v),e=>finish(e));
    } catch(e){finish(e);}
  });
}
function failText(e){return String(e?.message||e||'Неизвестная ошибка');}
const storageGet=(area,keys)=>apiCall(chrome.storage[area],'get',keys);
const storageSet=(area,data)=>apiCall(chrome.storage[area],'set',data);
const UPDATE_NOTIFICATION='lgs-upstream-update';
const UPDATE_RETRY_MS=30*60*1000;
let alarmInFlight=null;

const RAW_MANIFEST_URL='https://raw.githubusercontent.com/c1osed1/LanSearch/main/manifest.json';
const MANIFEST_API='https://api.github.com/repos/c1osed1/LanSearch/contents/manifest.json?ref=main';
const UPSTREAM_BASE_VERSION='2.0.5';
const UPDATE_CHECK_ALARM='lgs-update-check';
const UPDATE_CHECK_INTERVAL_MS=6*60*60*1000;
let updateCheckInFlight=null;

function validVersion(value){
  return typeof value==='string' && /^\d+(?:\.\d+){1,3}$/.test(value) && value.split('.').every(x=>Number(x)<=65535);
}
function compareVersions(version1, version2){
  if(!validVersion(version1)||!validVersion(version2))return 0;
  const a=version1.split('.').map(Number),b=version2.split('.').map(Number);
  for(let i=0;i<Math.max(a.length,b.length);i++){
    if((a[i]||0)!==(b[i]||0))return (a[i]||0)>(b[i]||0)?1:-1;
  }
  return 0;
}
async function fetchJSON(url,headers={}){
  const control=new AbortController();
  const timeout=setTimeout(()=>control.abort(),8000);
  try{
    const response=await fetch(url,{signal:control.signal,cache:'no-store',headers});
    if(!response.ok){
      const err=Error('HTTP '+response.status);
      err.status=response.status;
      if(response.status===403||response.status===429){
        const retryAfter=response.headers.get('retry-after');
        const reset=Number(response.headers.get('x-ratelimit-reset'))*1000;
        const wait=retryAfter?(Number.isFinite(Number(retryAfter))?Date.now()+Number(retryAfter)*1000:Date.parse(retryAfter)):0;
        err.retryUntil=Math.max(Date.now()+UPDATE_RETRY_MS,Number.isFinite(reset)?reset:0,Number.isFinite(wait)?wait:0);
      }
      throw err;
    }
    return await response.json();
  }finally{clearTimeout(timeout);}
}
function checkForUpdates(force=false){
  if(updateCheckInFlight)return updateCheckInFlight;
  updateCheckInFlight=checkUpdatesImpl(force).finally(()=>{updateCheckInFlight=null;});
  return updateCheckInFlight;
}
async function checkUpdatesImpl(force){
  let stored={};
  try{
    stored=await storageGet('local',['lastUpdateCheckTs','lastUpdateAttemptTs','lastUpdateResult','lastUpdateError','githubRetryUntil','lastNotifiedVersion','lastKnownCommit']);
    stored=stored||{};
    const now=Date.now();
    const cache=stored.lastUpdateResult;
    const validCache=cache&&validVersion(cache.version);
    if(!force){
      if(validCache && now-Number(cache.checkedAt)>=0 && now-Number(cache.checkedAt)<UPDATE_CHECK_INTERVAL_MS)
        return {...cache,cached:true,baseVersion:UPSTREAM_BASE_VERSION};
      if(now-Number(stored.lastUpdateAttemptTs)>=0&&now-Number(stored.lastUpdateAttemptTs)<UPDATE_RETRY_MS)
        return {ok:false,cached:!!validCache,last:validCache?cache:null,error:stored.lastUpdateError||'Следующая проверка по расписанию.'};
    }
    await storageSet('local',{lastUpdateAttemptTs:now});
    let result=null,rawError='';
    try{
      const manifest=await fetchJSON(RAW_MANIFEST_URL);
      if(!validVersion(manifest?.version))throw Error('В manifest.json нет корректной версии.');
      result={ok:true,version:manifest.version,source:'manifest.json',checkedAt:Date.now()};
    }catch(e){rawError=failText(e);}
    if(!result){
      if(Number(stored.githubRetryUntil)>Date.now())throw Error('GitHub API временно ограничен. manifest.json: '+rawError);
      try{
        const manifest=await fetchJSON(MANIFEST_API,{'Accept':'application/vnd.github.raw+json'});
        if(!validVersion(manifest?.version))throw Error('В manifest.json нет корректной версии.');
        result={ok:true,version:manifest.version,source:'GitHub API',checkedAt:Date.now()};
      }catch(e){
        if(e.retryUntil)await storageSet('local',{githubRetryUntil:e.retryUntil});
        throw Error('manifest.json: '+rawError+' / GitHub API: '+failText(e));
      }
    }
    result.baseVersion=UPSTREAM_BASE_VERSION;
    await storageSet('local',{lastUpdateResult:result,lastUpdateCheckTs:result.checkedAt,lastUpdateError:''});
    const current=UPSTREAM_BASE_VERSION;
    if(compareVersions(result.version,current)>0&&stored.lastNotifiedVersion!==result.version){
      try{
        await apiCall(chrome.notifications,'create',UPDATE_NOTIFICATION,{
          type:'basic',iconUrl:'icons/logo48.png',title:'Lan-Search: обновление исходного проекта',
          message:'Версия исходного проекта '+result.version+'. Сборка LanVNC обновляется отдельно.',
          buttons:[{title:'Открыть GitHub'},{title:'Позже'}]
        });
        await storageSet('local',{lastNotifiedVersion:result.version,updateNotificationShown:true});
      }catch(e){console.warn('Lan-Search: уведомление:',failText(e));}
    }
    return result;
  }catch(e){
    const error=failText(e);
    try{await storageSet('local',{lastUpdateError:error});}catch(_){}
    const last=stored.lastUpdateResult;
    return {ok:false,error,last:last&&validVersion(last.version)?last:null};
  }
}
// Read device map snapshots only from tabs of the task page's own origin.
// This is local browser messaging: no requests to the LANGame server.
chrome.runtime.onMessage.addListener((m,s,reply)=>{
  if(m?.type!=='lgsTaskMapRead')return;
  let u;
  try{u=new URL(s.url||s.tab?.url);}catch(_){reply({snapshots:[]});return;}
  if(s.id!==chrome.runtime.id||!s.tab||s.frameId!==0||!/^https?:$/.test(u.protocol)||!/(?:^|\/)pc_tasks(?:\/|$)/.test(u.pathname)){
    reply({snapshots:[]});return;
  }
  (async()=>{
    const tabs=await apiCall(chrome.tabs,'query',{url:u.origin+'/*'});
    const maps=(tabs||[]).filter(t=>{
      try{const v=new URL(t.url);return v.origin===u.origin&&/(?:^|\/)all_clubs_pc(?:\/|$)/.test(v.pathname)&&t.id!==s.tab.id;}catch(_){return false;}
    }).slice(0,6);
    const snapshots=await Promise.all(maps.map(t=>apiCall(chrome.tabs,'sendMessage',t.id,{type:'lgsTaskMapSnapshot'},{frameId:0}).catch(()=>null)));
    return {snapshots:snapshots.filter(v=>v?.origin===u.origin&&Array.isArray(v.items))};
  })().then(reply,()=>reply({snapshots:[]}));
  return true;
});

// Explicit manual refresh shares the same worker, throttling and fallback.
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message?.type!=='lgsCheckUpdates')return;
  if(sender?.id!==chrome.runtime.id||sender.tab){reply({ok:false,error:'Недопустимый источник.'});return;}
  checkForUpdates(true).then(reply,e=>reply({ok:false,error:failText(e)}));
  return true;
});

// Обработчик уведомлений
if(chrome.notifications?.onButtonClicked)chrome.notifications.onButtonClicked.addListener((notificationId,buttonIndex)=>{
  if(notificationId!==UPDATE_NOTIFICATION)return;
  (async()=>{
    if(buttonIndex===0)await apiCall(chrome.tabs,'create',{url:'https://github.com/c1osed1/LanSearch'});
    await apiCall(chrome.notifications,'clear',notificationId);
  })().catch(e=>console.warn('Lan-Search: уведомление:',failText(e)));
});

// После установки — тёмная тема + Новый UI + скрытие шума на ПК по умолчанию
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason !== 'install') return;

  chrome.storage.sync.get([
    'theme', 'newUi', 'newUiAllClubsPc',
    'hideCheckboxes', 'hideComments', 'hideRemoteDownload'
  ], (result) => {
    const err=chrome.runtime.lastError;
    if(err)return;
    result=result||{};
    const defaults = {};
    if (result.theme === undefined) defaults.theme = 'dark';
    if (result.newUi === undefined) defaults.newUi = true;
    if (result.newUiAllClubsPc === undefined) defaults.newUiAllClubsPc = true;
    if (result.hideCheckboxes === undefined) defaults.hideCheckboxes = true;
    if (result.hideComments === undefined) defaults.hideComments = true;
    if (result.hideRemoteDownload === undefined) defaults.hideRemoteDownload = true;
    if (Object.keys(defaults).length) {
      storageSet('sync',defaults).catch(e=>console.warn('Lan-Search: настройки:',failText(e)));
    }
  });
});

// /all_clubs_pc/: нативный обход bsConfirm — locale.skipOneConfirm (MAIN world)
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'lgsSetSkipOneConfirm') return;
  const tabId = sender.tab && sender.tab.id;
  if (!tabId) {
    sendResponse({ ok: false });
    return false;
  }
  const enabled = !!message.enabled;
  apiCall(chrome.scripting,'executeScript',{
    target: { tabId },
    world: 'MAIN',
    args: [enabled],
    func: (en) => {
      const apply = () => {
        try {
          if (window.locale) window.locale.skipOneConfirm = !!en;
        } catch (_) {}
      };
      apply();
      if (en) {
        if (!window.__lgsSkipConfirmTimer) {
          window.__lgsSkipConfirmTimer = setInterval(apply, 1500);
        }
      } else if (window.__lgsSkipConfirmTimer) {
        clearInterval(window.__lgsSkipConfirmTimer);
        window.__lgsSkipConfirmTimer = null;
      }
    }
  }).then(() => sendResponse({ ok: true }), () => sendResponse({ ok: false }));
  return true;
});


// Ленивая подгрузка xlsx.mini.min.js только при импорте Excel-файла (экономит ~273 КБ на каждой странице)
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || message.type !== 'lgsLoadXlsx') return;
  const tabId = sender.tab && sender.tab.id;
  if (!tabId) {
    sendResponse({ ok: false, error: 'no_tab' });
    return false;
  }
  apiCall(chrome.scripting,'executeScript',{
    target: { tabId },
    files: ['scripts/vendor/xlsx.mini.min.js']
  }).then(() => sendResponse({ ok: true }))
    .catch((err) => sendResponse({ ok: false, error: String(err && err.message || err) }));
  return true;
});

function ensureUpdateAlarm(){
  if(alarmInFlight)return alarmInFlight;
  if(!chrome.alarms?.get||!chrome.alarms?.create)return Promise.resolve();
  alarmInFlight=(async()=>{
    try {
      const existing=await apiCall(chrome.alarms,'get',UPDATE_CHECK_ALARM);
      if(!existing){
        // create() historically returned void; await its Promise only when present.
        const r=chrome.alarms.create(UPDATE_CHECK_ALARM,{periodInMinutes:360});
        if(r&&typeof r.then==='function')await r;
      }
    } catch(e){console.warn('Lan-Search: проверка по расписанию недоступна.',failText(e));}
  })().finally(()=>{alarmInFlight=null;});
  return alarmInFlight;
}

chrome.runtime.onInstalled.addListener(() => {
  ensureUpdateAlarm();
  checkForUpdates(false);
});

chrome.runtime.onStartup.addListener(() => {
  ensureUpdateAlarm();
  checkForUpdates(false);
});

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === UPDATE_CHECK_ALARM) {
      checkForUpdates(false);
    }
  });
}

// Страхуем будильник и проверяем обновления с учётом 6-часового троттлинга
// Native messages are accepted only from our own top-level card script.
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (m?.type !== 'lanvnc.open' || !s || s.id !== chrome.runtime.id || !s.tab || s.frameId !== 0) return;
  let u; try {u=new URL(s.url||s.tab?.url);} catch(_){reply({status:"Недопустимый адрес страницы."});return;}
  if (!/^https?:$/.test(u.protocol) || !/\/all_clubs_pc(?:\/|$)/.test(u.pathname) ||
      !Number.isInteger(m.port) || m.port<1 || m.port>9999 || !Number.isSafeInteger(m.number) || m.number<0 || m.number>2147483647 || typeof m.ip !== 'string' ||
      !/^(?:\d{1,3}\.){3}\d{1,3}$/.test(m.ip) ||
      m.ip.split('.').some(v => +v > 255 || String(+v) !== v) || +m.ip.split('.')[0]===0 || +m.ip.split('.')[0]>=224 || m.ip.startsWith('127.')) {
    reply({status:'Проверьте страницу, IP и номер ПК.'}); return;
  }
  (async () => {
    let result;
    try {
      result = await apiCall(chrome.runtime,'sendNativeMessage','ru.lansearch.lanvnc',{ip:m.ip,port:m.port,number:m.number,shared:m.shared===true});
    } catch (e) {
      if (!/not found|не найден/i.test(failText(e))) throw e;
      result = {status:'missing'};
    }
    if(result?.status==='invalid')return {status:'Обновите модуль повторным запуском LanSearch EXE или проверьте порт.'};
    if(!result || typeof result.status!=='string')return {status:'Мост LanVNC не вернул статус. Повторно запустите установщик.'};
    return result;
  })().then(reply, e=>reply({status:String(e.message || e)}));
  return true;
});

// Startup work starts after listener registration.
ensureUpdateAlarm();
checkForUpdates(false);

// ——— Плавающая панель вместо системного popup на страницах Langame ———
// На подходящих вкладках у кнопки расширения нет popup, поэтому срабатывает onClicked
// и в страницу вставляется закруглённая панель (panel.js). На остальных вкладках
// (msgtp, global, chrome://, чужие сайты) остаётся обычный popup.html.
const PANEL_HOSTS=['langame.com','langame.ru','langame.net','langame.org','cls.com','cls.ru','cls.net','cls.org','cls.expert',
  'langamesoft.ru','langamesoftware.ru','langamecloud.ru','langamesftw.ru','langame-pr.ru','langamepro.ru',
  'langame.global','langame-soft.ru','langame-server.ru','f5center.com'];
function supportsPanel(url){
  try{
    const u=new URL(url||'');
    if(u.protocol!=='http:'&&u.protocol!=='https:')return false;
    if(isLanSearchExcludedUrl(url))return false;
    const h=u.hostname.toLowerCase();
    return PANEL_HOSTS.some(d=>h===d||h.endsWith('.'+d));
  }catch(_){return false;}
}
function syncActionForTab(tab){
  if(!tab||typeof tab.id!=='number'||tab.id<0)return;
  apiCall(chrome.action,'setPopup',{tabId:tab.id,popup:supportsPanel(tab.url)?'':'popup.html'}).catch(()=>{});
}
function syncAllTabs(){
  apiCall(chrome.tabs,'query',{}).then(tabs=>(tabs||[]).forEach(syncActionForTab)).catch(()=>{});
}
async function togglePanel(tab){
  if(!tab||typeof tab.id!=='number')return;
  if(!globalThis.LanSearchAuth||!globalThis.LanSearchAuth.isUnlocked()){
    try{
      await apiCall(chrome.action,'setPopup',{tabId:tab.id,popup:'popup.html'});
      await apiCall(chrome.action,'openPopup',{windowId:tab.windowId});
    }catch(_){}
    return;
  }
  const send=()=>apiCall(chrome.tabs,'sendMessage',tab.id,{type:'lgsTogglePanel'},{frameId:0});
  try{
    const r=await send();
    if(r&&r.ok)return;
    throw Error('no panel');
  }catch(_){
    try{
      // Вкладка открыта до обновления расширения: подгружаем панель вручную.
      await apiCall(chrome.scripting,'executeScript',{target:{tabId:tab.id},files:['panel.js']});
      const r=await send();
      if(r&&r.ok)return;
    }catch(__){}
    // Последний запасной вариант — обычное окно popup.
    try{
      await apiCall(chrome.action,'setPopup',{tabId:tab.id,popup:'popup.html'});
      await apiCall(chrome.action,'openPopup',{windowId:tab.windowId});
    }catch(___){}
  }
}
if(chrome.action?.onClicked)chrome.action.onClicked.addListener(togglePanel);
if(chrome.tabs?.onUpdated)chrome.tabs.onUpdated.addListener((id,change,tab)=>{
  if(change.url||change.status==='loading'||change.status==='complete')syncActionForTab(tab);
});
if(chrome.tabs?.onActivated)chrome.tabs.onActivated.addListener(info=>{
  apiCall(chrome.tabs,'get',info.tabId).then(syncActionForTab).catch(()=>{});
});
chrome.runtime.onInstalled.addListener(syncAllTabs);
chrome.runtime.onStartup.addListener(syncAllTabs);
syncAllTabs();
