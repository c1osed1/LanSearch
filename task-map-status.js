(() => {
  'use strict';
  const mapPage=/(?:^|\/)all_clubs_pc(?:\/|$)/.test(location.pathname);
  const taskPage=/(?:^|\/)pc_tasks(?:\/|$)/.test(location.pathname);
  if(!mapPage&&!taskPage)return;
  const key='lgsTaskMapV2:'+location.origin;
  const norm=v=>String(v??'').trim().toLowerCase().replace(/ё/g,'е').replace(/\s+/g,' ');
  const hex=v=>String(v??'').match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|\b[a-f0-9]{32}\b/i)?.[0].replaceAll('-','').toLowerCase()||'';
  const id=v=>/^[1-9]\d*$/.test(String(v??''))?String(v):'';
  const name=v=>norm(v).slice(0,100);
  const club=()=>id(document.querySelector('select[name="club_id"],select#club_id,input[name="club_id"]')?.value)||id(new URLSearchParams(location.search).get('club_id'));
  const api=(owner,method,...args)=>new Promise((resolve,reject)=>{
    try{
      const r=owner[method](...args,value=>{const e=chrome.runtime.lastError;e?reject(Error(e.message)):resolve(value)});
      if(r?.then)r.then(resolve,reject);
    }catch(e){reject(e);}
  });
  const stateOf=form=>{
    const status=form.querySelector('[data-type="status"]');
    const text=norm(status?.textContent);
    const lock=norm(form.querySelector('.timeLock')?.textContent);
    if(lock.includes('ручная разблокировка')||text==='ручная разблокировка')return 'unlocked';
    if(/тех(?:нический)?[. ]*(?:режим|время)/.test(text+' '+lock)||status?.matches('.bg-primary,.bg-info,.status-tech'))return 'tech';
    // A normal paid session also unlocks the PC; this is not manual unlock.
    if(/^(?:разблокирован(?:а|о)?|unlocked)$/.test(text))return 'other';
    if(/^(?:занят|свободен|спит|оф+лайн|соединение|заблокирован|offline|online|busy|free)$/.test(text))return 'other';
    return '';
  };
  const lastStates=new WeakMap();
  function snapshot(root=document){
    const c=club(),items=[];
    for(const form of root.querySelectorAll('form.pc')){
      const state=stateOf(form);lastStates.set(form,state);
      if(!state)continue;
      const uuid=hex(form.getAttribute('data-uuid'))||hex(form.id)||hex(form.querySelector('[data-uuid]')?.getAttribute('data-uuid'))||hex(form.querySelector('[onclick*="StartRemote"]')?.getAttribute('onclick'));
      const label=name(form.querySelector('.pc_name,.lan-search-pc-number')?.textContent);
      const clubId=id(form.closest('[data-club-id]')?.getAttribute('data-club-id'))||c;
      if(uuid||label)items.push({uuid,name:label,club:clubId,state});
      if(items.length>=2000)break;
    }
    return {schema:2,origin:location.origin,at:Date.now(),items};
  }
  function match(row,items){
    const valid=items.filter(x=>x&&['tech','unlocked','other'].includes(x.state));
    if(row.uuid){
      const exact=valid.filter(x=>x.uuid===row.uuid);
      if(exact.length)return new Set(exact.map(x=>x.state)).size===1?exact[0].state:'';
    }
    // A name alone is accepted only when unique and in the same known club,
    // or when it is a complete club-specific PC name (e.g. F34SEM, not "34").
    if(!row.name)return '';
    const sameName=valid.filter(x=>x.name===row.name&&(!row.club||!x.club||row.club===x.club));
    if(sameName.length!==1)return '';
    const item=sameName[0];
    if(row.uuid&&item.uuid&&row.uuid!==item.uuid)return '';
    if(row.club&&item.club&&row.club===item.club)return item.state;
    if(/^f\d{1,5}[a-zа-я]{2,12}$/i.test(row.name)&&(!row.club||!item.club||row.club===item.club))return item.state;
    return '';
  }
  if(taskPage){
    globalThis.lgsTaskMapCache={
      key,match,club,hex,name,
      async get(){
        let snapshots=[];
        try{
          const reply=await api(chrome.runtime,'sendMessage',{type:'lgsTaskMapRead'});
          snapshots=Array.isArray(reply?.snapshots)?reply.snapshots:[];
        }catch(_){}
        snapshots=snapshots.filter(v=>v?.schema===2&&v.origin===location.origin&&Array.isArray(v.items)&&v.items.length&&Date.now()-v.at>=0&&Date.now()-v.at<60000);
        if(snapshots.length)return snapshots;
        try{
          const saved=(await api(chrome.storage.local,'get',key))?.[key];
          if(saved?.schema===2&&saved.origin===location.origin&&Array.isArray(saved.items)&&Date.now()-saved.at>=0&&Date.now()-saved.at<120000)return [saved];
        }catch(_){}
        return [];
      }
    };
    return;
  }
  // Сайт пишет «Разблокирован» и при обычной сессии гостя. Если на карточке есть
  // сессия и это не ручная разблокировка и не тех. режим, показываем «Занят».
  const STATUS='[data-type="status"]';
  const SESSION='.timeLock,.remain,.fio';
  function hasSession(form){
    const all=sel=>[...form.querySelectorAll(sel)].map(el=>norm(el.textContent)).join(' ');
    return /[1-9]/.test(all('.remain'))||/\d{1,2}:\d{2}/.test(all('.timeLock'))||/[a-zа-я]{2}/.test(all('.fio'));
  }
  function setStatus(status,text){
    const walk=document.createTreeWalker(status,NodeFilter.SHOW_TEXT);
    for(let n=walk.nextNode();n;n=walk.nextNode())if(norm(n.data)){n.data=text;return;}
  }
  function fixStatus(form){
    const status=form?.querySelector(STATUS);
    if(!status)return;
    const text=norm(status.textContent);
    const ours=status.dataset.lgsSiteStatus;
    const unlockedText=/^разблокирован(?:а|о)?$/;
    if(!unlockedText.test(text)&&!(ours&&text==='занят')){
      if(ours)delete status.dataset.lgsSiteStatus; // сайт уже поставил другой статус
      return;
    }
    const lock=norm([...form.querySelectorAll('.timeLock')].map(el=>el.textContent).join(' '));
    const special=/ручн[а-я]* ?раз(?:б)?лок|тех(?:нический)?[. ]*(?:режим|время)/.test(lock);
    const busy=!special&&hasSession(form);
    if(busy&&unlockedText.test(text)){
      status.dataset.lgsSiteStatus=status.textContent.trim();
      setStatus(status,'Занят');
      if(status.classList.contains('status-connection'))status.classList.replace('status-connection','status-busy');
    }else if(!busy&&ours){
      // Сессия закончилась или включили ручную разблокировку: возвращаем слово сайта.
      delete status.dataset.lgsSiteStatus;
      setStatus(status,ours);
      if(status.classList.contains('status-busy'))status.classList.replace('status-busy','status-connection');
    }
  }
  globalThis.lgsFixPcStatus=fixStatus;
  for(const form of document.querySelectorAll('form.pc'))fixStatus(form);
  new MutationObserver(records=>{
    const forms=new Set();
    for(const r of records){
      const el=r.target.nodeType===1?r.target:r.target.parentElement;
      const form=el?.closest('form.pc');
      if(form){
        if(el.closest(STATUS+','+SESSION)||[...r.addedNodes,...r.removedNodes].some(n=>n.nodeType===1&&(n.matches(STATUS+','+SESSION)||n.querySelector(STATUS+','+SESSION))))forms.add(form);
      }else for(const n of r.addedNodes)if(n.nodeType===1){
        if(n.matches('form.pc'))forms.add(n);
        else for(const f of n.querySelectorAll('form.pc'))forms.add(f);
      }
    }
    for(const f of forms)fixStatus(f);
  }).observe(document.body,{childList:true,subtree:true,characterData:true});

  // No polling: a snapshot is taken only on load, real card status changes,
  // departure from the map, or an explicit local request from the task tab.
  let timer=0,previous='',lastWrite=0;
  let observedRoot=document.getElementById('layoutStatusPC')||document.body;
  function publish(force=false){
    clearTimeout(timer);timer=0;
    if(!force&&Date.now()-lastWrite<4000){timer=setTimeout(()=>publish(),4000-(Date.now()-lastWrite));return;}
    const value=snapshot(observedRoot.isConnected?observedRoot:document);
    if(!value.items.length)return;
    const signature=JSON.stringify(value.items);
    if(!force&&signature===previous)return;
    previous=signature;lastWrite=Date.now();
    api(chrome.storage.local,'set',{[key]:value}).catch(()=>{});
  }
  function schedule(){if(!timer)timer=setTimeout(()=>publish(),600);}
  const observer=new MutationObserver(records=>{
    for(const r of records){
      const el=r.target.nodeType===1?r.target:r.target.parentElement;
      const statusNode=el?.closest('.timeLock,[data-type="status"],.pc_name,.lan-search-pc-number');
      if(statusNode){
        const form=statusNode.closest('form.pc');
        if(form&&(statusNode.matches('.pc_name,.lan-search-pc-number')||lastStates.get(form)!==stateOf(form))){schedule();return;}
        continue;
      }
      if(r.type==='childList')for(const node of [...r.addedNodes,...r.removedNodes]){
        if(node.nodeType===1&&(node.matches('form.pc,.timeLock,[data-type="status"]')||node.querySelector('form.pc,.timeLock,[data-type="status"]'))){schedule();return;}
      }
    }
  });
  const options={childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['class']};
  observer.observe(observedRoot,options);
  if(observedRoot!==document.body)new MutationObserver(()=>{
    if(observedRoot.isConnected)return;
    observer.disconnect();observedRoot=document.getElementById('layoutStatusPC')||document.body;observer.observe(observedRoot,options);schedule();
  }).observe(document.body,{childList:true,subtree:true});
  chrome.runtime.onMessage.addListener((m,s,reply)=>{
    if(m?.type!=='lgsTaskMapSnapshot'||s?.id!==chrome.runtime.id)return;
    reply(snapshot(observedRoot.isConnected?observedRoot:document));
  });
  document.addEventListener('visibilitychange',()=>{if(document.hidden)publish(true);else schedule();});
  window.addEventListener('pagehide',()=>publish(true),{once:true});
  schedule();
})();
