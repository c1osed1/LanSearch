(() => {
  'use strict';
  if (!/(?:^|\/)pc_tasks(?:\/|$)/.test(location.pathname)) return;
  const rowSelector = ':is(#dataTable,table.dataTable,table.table) tbody tr';
  const norm = v => String(v ?? '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g,' ');
  const flag = v => v === true || norm(v) === 'true' || norm(v) === 'on' ||
    (typeof v !== 'boolean' && /^\d+$/.test(norm(v)) && Number(v) > 0);
  const knownFalse = v => v === false || ['false','0','off'].includes(norm(v));
  function stateText(v) {
    const s = norm(v).replace(/[_.-]+/g,' ').replace(/\s+/g,' ').trim();
    if (/^(?:тех(?:нический)?\s*(?:режим|время)?|technical(?: mode| time)?|tech(?: mode| time)?|teh(?: mode| time)?)$/.test(s)) return 'tech';
    if (/^(?:(?:ручная\s+|руч\s*)?раз(?:б)?лок(?:ирован(?:а|о)?|ировка)?|manual unlock(?:ed)?|unlocked|unlock)$/.test(s)) return 'unlocked';
    if (/^(?:занят|свободен|спит|сон|оф+лайн|заблокирован|соединение|неизвестно|busy|free|sleep(?:ing)?|offline|locked|online|connecting)$/.test(s)) return 'other';
    return '';
  }
  function statusCell(row) {return row.cells?.[0] || null;}
  function rowState(row) {
    const cell = statusCell(row);
    if (!cell) return '';
    // Prefer actual state text/metadata over a generic color class.
    for (const value of [cell.textContent,cell.getAttribute('data-status'),cell.getAttribute('data-pc-status'),cell.getAttribute('title'),cell.getAttribute('aria-label'),row.getAttribute('data-status'),row.getAttribute('data-pc-status')]) {
      const result=stateText(value);
      if(result) return result==='other'?'':result;
    }
    if ([row,cell].some(el=>el.matches('.bg-orange,.bg-unlocked,.bg-unlock,.status-unlock,.status-unlocked,.status-manual-unlock,.status-manual_unlock'))) return 'unlocked';
    if ([row,cell].some(el=>el.matches('.bg-primary,.table-primary,.bg-info,.table-info,.bg-blue,.bg-tech,.bg-technical,.bg-teh,.status-tech,.status-technical,.status-teh'))) return 'tech';
    return '';
  }
  const fallback = new WeakMap();
  const uuid = value => String(value??'').match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|\b[a-f0-9]{32}\b/i)?.[0].replaceAll('-','').toLowerCase() || '';
  const rowUuid = row => uuid(row.querySelector('td[data-uuid], [data-uuid]')?.getAttribute('data-uuid')) || uuid(row.id);
  const rowName=row=>norm(row.cells?.[1]?.textContent||row.querySelector('td[data-sort]')?.textContent);
  const rowClub=row=>idOf(row.closest?.('[data-club-id]')?.getAttribute('data-club-id'))||clubHint();
  const rowKey=row=>rowUuid(row)||(rowName(row)?'name:'+rowClub(row)+':'+rowName(row):'');
  function eligible(row){return !!rowKey(row)&&isBlank(row);}

  function isBlank(row) {
    const cell=statusCell(row);
    return !!cell && !norm(cell.textContent) && !rowState(row) && ![row,cell].some(el=>el.matches('.bg-success,.bg-warning,.bg-danger,.bg-dark,.bg-dark-light,.bg-secondary,.table-success,.table-warning,.table-dark,.table-secondary'));
  }
  function paint(row) {
    if (!row?.isConnected || !row.matches(rowSelector)) return;
    if (!row.matches('tr[id^="pcID-"]') && !row.querySelector('td[data-uuid],input.el_pc') && !(rowName(row)&&row.querySelector('input[type="checkbox"]'))) return;
    const cell=statusCell(row);
    let state=rowState(row);
    const cached=fallback.get(row);
    if(!state && isBlank(row) && cached?.key===rowKey(row) && cached.expires>Date.now()){
      state=cached.state;
      if(cell.getAttribute('data-lgs-task-label')!==cached.label)cell.setAttribute('data-lgs-task-label',cached.label);
    }else{
      fallback.delete(row);
      if(cell?.hasAttribute('data-lgs-task-label'))cell.removeAttribute('data-lgs-task-label');
    }
    if(state){if(row.dataset.lgsTaskState!==state)row.dataset.lgsTaskState=state;}
    else if(row.hasAttribute('data-lgs-task-state'))delete row.dataset.lgsTaskState;
  }

  // Existing WebSocket data plus read-only status enrichment for blank rows.
  function fromData(data) {
    const status=norm(data.status_pc ?? data.pc_status ?? data.status_name ?? data.status_text ?? data.statusText ?? (typeof data.status==='string'?data.status:'')).replace(/[_.-]+/g,' ');
    if(['offline','офлайн','оффлайн'].includes(status))return {text:'Офлайн',cls:'bg-dark-light'};
    if(['sleep','sleeping','asleep','спит','сон'].includes(status))return {text:'Спит',cls:'bg-dark-light'};
    const explicit=stateText(status);
    if(/^(?:ручная разблокировка|manual unlock(?:ed)?)$/.test(status)||[data.ManualUnlock,data.manual_unlock,data.manualUnlock,data.is_manual_unlock].some(flag))return {text:'Разблокирован',cls:'bg-orange'};
    if(explicit==='tech'||[data.tehnicalTime,data.technicalTime,data.technical_time,data.tehnical_time,data.tech_time,data.is_technical,data.technical_mode].some(flag))return {text:'Тех.режим',cls:'bg-primary'};
    const guest=data.guest_id??data.guestId;
    const lock=data.isLock??data.is_lock;
    if(guest!==null&&guest!==undefined&&norm(guest)!==''&&Number.isFinite(Number(guest))){
      if(Number(guest)>0)return {text:'Занят',cls:'bg-warning'};
      if(Number(guest)===0&&flag(lock))return {text:'Свободен',cls:'bg-success'};
      if(Number(guest)===0&&knownFalse(lock))return {text:'Разблокирован',cls:'bg-orange'};
    }
    if(status==='busy'||status==='занят')return {text:'Занят',cls:'bg-warning'};
    if(status==='free'||status==='свободен')return {text:'Свободен',cls:'bg-success'};
    return null;
  }
  function applyData(data,row) {
    if(!row?.matches(rowSelector))return false;
    const next=fromData(data);
    if(!next)return true; // incomplete message; retain the state already on the page
    const cell=statusCell(row);
    if(!cell)return true;
    if(cell.textContent.trim()!==next.text)cell.textContent=next.text;
    for(const c of [...row.classList]){
      if(c===next.cls)continue;
      if(/^bg-/.test(c)||/^table-(?:primary|info|warning|success|danger|secondary|dark)$/.test(c)||/^status-(?:tech|technical|teh|unlock|unlocked|manual[-_]unlock)$/.test(c))row.classList.remove(c);
    }
    row.classList.add(next.cls);
    paint(row);
    return true;
  }
  globalThis.lgsApplyTaskStatus=applyData;
  // The actual device DTO may contain either camelCase or snake_case fields.
  // Read only exact UUID matches, never infer from a name or checkbox.
  function special(data) {
    for(const entry of [data,data?.config,data?.pc_data,data?.status,data?.state,data?.device_status]){
      if(!entry||typeof entry!=='object')continue;
      const result=fromData(entry);
      if(result?.cls==='bg-orange')return 'unlocked';
      if(result?.cls==='bg-primary')return 'tech';
      if(result)return 'other';
    }
    return '';
  }
  function cardState(form) {
    const status=form.querySelector('[data-type="status"]');
    const timelock=norm(form.querySelector('.timeLock')?.textContent);
    if(timelock.includes('ручная разблокировка')||norm(status?.textContent)==='ручная разблокировка')return 'unlocked';
    if(stateText(status?.textContent)==='tech'||/тех(?:нический)?[. ]*(?:режим|время)/.test(timelock))return 'tech';
    if(['other','unlocked'].includes(stateText(status?.textContent)))return 'other';
    return '';
  }
  function cardUuid(form) {
    return uuid(form.getAttribute('data-uuid'))||uuid(form.id)||
      uuid(form.querySelector('[onclick*="StartRemote"]')?.getAttribute('onclick'))||
      uuid(form.querySelector('[data-uuid]')?.getAttribute('data-uuid'));
  }
  const timeLimit = async (fn,limit=8000) => {
    const control=new AbortController();
    const timer=setTimeout(()=>control.abort(),limit);
    try{return await fn(control.signal);}finally{clearTimeout(timer);}
  };
  const idOf = value => /^[1-9]\d*$/.test(String(value??''))?String(value):'';
  function clubHint() {
    return idOf(document.querySelector('select[name="club_id"],select#club_id,select.club_id')?.value)||
      idOf(new URLSearchParams(location.search).get('club_id'));
  }
  function exactIndex(items) {
    const index=new Map(),duplicate=new Set();
    for(const item of items||[]){
      const key=uuid(item?.UUID||item?.uuid);
      if(!key)continue;
      if(index.has(key))duplicate.add(key);
      index.set(key,item);
    }
    for(const key of duplicate)index.delete(key);
    return index;
  }
  let refreshBusy=false, mapRetryAt=0, apiRetryAt=0, lastClubHint="", cachedClub="";
  const clubByUuid=new Map();
  let searchCursor=0, refreshTimer=0, lastAttempt=0;
  const gateRoot=document.documentElement;
  let gateActive=!!gateRoot?.classList.contains('lgs-task-initializing');
  let gateQuiet=0,gateDeadline=0,gateSignature='';
  const MIN_REFRESH=60000;
  async function enrich() {
    if(refreshBusy||document.hidden)return;
    const rows=[...document.querySelectorAll(rowSelector)].filter(r=>r.isConnected&&eligible(r));
    if(!rows.length)return;
    refreshBusy=true;
    const wanted=new Set(rows.map(rowUuid).filter(Boolean)),resolved=new Map(),clubs=new Set();
    const hint=clubHint();
    if(hint!==lastClubHint){lastClubHint=hint;mapRetryAt=0;apiRetryAt=0;cachedClub="";clubByUuid.clear();}
    if(hint||cachedClub)clubs.add(hint||cachedClub);
    for(const key of wanted)if(clubByUuid.has(key))clubs.add(clubByUuid.get(key));
    let budget=4;
    const read=(path,query)=>{
      if(budget--<=0||document.hidden)throw Error('Status refresh budget');
      return timeLimit(signal=>globalThis.lgsLanVncRead(path,query,signal));
    };
    try {
      const cache=globalThis.lgsTaskMapCache;
      if(cache){
        try{
          const snapshots=await cache.get();
          for(const row of rows){
            const identity={uuid:rowUuid(row),name:rowName(row),club:rowClub(row)};
            const states=new Set(snapshots.map(s=>cache.match(identity,s.items)).filter(Boolean));
            if(states.size===1)resolved.set(rowKey(row),[...states][0]);
          }
        }catch(_){}
      }
      // Only missing UUIDs require a server lookup; local snapshots do not
      // generate HTTP traffic, including when a map is open in another tab.
      // First read the same-origin map itself. Never execute scripts or insert
      // fetched HTML in the current document. Exact UUID prevents cross-club mixups.
      if([...wanted].some(key=>!resolved.has(key))&&Date.now()>=mapRetryAt)try {
        const url=new URL('/all_clubs_pc/',location.origin);
        if(hint)url.searchParams.set('club_id',hint);
        const html=await timeLimit(async signal=>{
          const response=await fetch(url.href,{credentials:'same-origin',signal,cache:'no-store'});
          return response.ok&&new URL(response.url).origin===location.origin?await response.text():'';
        });
        if(html){
          const template=document.createElement('template');template.innerHTML=html;
          const cards=template.content.querySelectorAll('form.pc');
          const seen=new Set(),duplicates=new Set();
          for(const form of cards){
            const key=cardUuid(form);
            if(!wanted.has(key))continue;
            if(seen.has(key))duplicates.add(key);
            seen.add(key);
            const state=cardState(form);
            if(state)resolved.set(key,state);
          }
          for(const key of duplicates)resolved.delete(key);
          if(!seen.size)mapRetryAt=Date.now()+180000;
          else if(!resolved.size)mapRetryAt=Date.now()+60000;
        }else mapRetryAt=Date.now()+180000;
      }catch(_){mapRetryAt=Date.now()+180000;}
      // Fall back to the existing, authorized read-only API when cards are
      // rendered by JavaScript or the map does not contain this club.
      if([...wanted].some(key=>!resolved.has(key))&&Date.now()>=apiRetryAt&&typeof globalThis.lgsLanVncRead==='function'){
        try{
          if(!clubs.size){
            const active=await read('/clubs/active');
            if(active?.items?.length===1){const id=idOf(active.items[0].id);if(id){clubs.add(id);cachedClub=id;}}
          }
          if(!clubs.size){
            const list=await read('/clients/devices/list',{page:1,onpage:100});
            for(const [key,item] of exactIndex(list?.items))if(wanted.has(key)&&!resolved.has(key)){
              const id=idOf(item.club_id);if(id){clubs.add(id);clubByUuid.set(key,id);}
              const state=special(item);if(state)resolved.set(key,state);
            }
          }
          // Limit requests for large installations. No mass per-PC polling.
          for(const id of [...clubs].slice(0,4)){
            const data=await read('/clients/all_clubs_pc/clubs/'+id+'/devices');
            for(const [key,item] of exactIndex(data?.item?.devices))if(wanted.has(key)&&!resolved.has(key)){
              const state=special(item);if(state)resolved.set(key,state);
            }
          }
          // If the device list is paginated, resolve a bounded number of exact
          // UUIDs individually, using the same read-only search as LanVNC.
          const missing=[...wanted].filter(key=>!resolved.has(key)&&!clubByUuid.has(key));
          const unresolved=missing.length?[missing[searchCursor++%missing.length]]:[];
          for(const key of unresolved){
            const dashed=key.replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
            const list=await read('/clients/devices/list',{search:dashed,page:1,onpage:100});
            const item=exactIndex(list?.items).get(key);
            if(!item)continue;
            let state=special(item);
            const id=idOf(item.club_id);if(id)clubByUuid.set(key,id);
            if(!state&&id&&!clubs.has(id)){
              clubs.add(id);
              const details=await read('/clients/all_clubs_pc/clubs/'+id+'/devices');
              for(const [other,device] of exactIndex(details?.item?.devices))if(wanted.has(other)&&!resolved.has(other)){
                const found=special(device);if(found)resolved.set(other,found);
              }
              state=resolved.get(key);
            }
            if(state)resolved.set(key,state);
          }
        }catch(e){if(e?.status===401||e?.status===403||/token_master_api/.test(String(e?.message)))apiRetryAt=Date.now()+180000;}
      }
      for(const row of rows){
        const key=rowKey(row),state=resolved.get(key);
        if(!row.isConnected||!isBlank(row))continue;
        if(state==='tech'||state==='unlocked')fallback.set(row,{key,state,label:state==='tech'?'Тех.режим':'Разблокирован',expires:Date.now()+90000});
        else if(state==='other'||!fallback.get(row)||fallback.get(row).expires<=Date.now())fallback.delete(row);
        paint(row);
      }
    }finally{refreshBusy=false;lastAttempt=Date.now();scheduleRefresh(MIN_REFRESH);}
  }
  function scheduleRefresh(delay=1200){
    if(gateActive||document.hidden||refreshBusy||refreshTimer)return;
    if(![...document.querySelectorAll(rowSelector)].some(r=>r.isConnected&&eligible(r)))return;
    refreshTimer=setTimeout(()=>{refreshTimer=0;if(!gateActive)enrich();},Math.max(delay,MIN_REFRESH-(Date.now()-lastAttempt)));
  }
  scheduleRefresh();
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){clearTimeout(refreshTimer);refreshTimer=0;}
    else scheduleRefresh(0);
  });

  if(globalThis.lgsTaskMapCache&&typeof chrome!=='undefined'&&chrome.storage?.onChanged){
    chrome.storage.onChanged.addListener((changes,area)=>{
      if(area!=='local'||document.hidden||gateActive)return;
      const snap=changes[globalThis.lgsTaskMapCache.key]?.newValue;
      if(!snap||snap.schema!==2||snap.origin!==location.origin||!Array.isArray(snap.items))return;
      for(const row of document.querySelectorAll(rowSelector)){
        if(!eligible(row))continue;
        const state=globalThis.lgsTaskMapCache.match({uuid:rowUuid(row),name:rowName(row),club:rowClub(row)},snap.items);
        if(state==='tech'||state==='unlocked')fallback.set(row,{key:rowKey(row),state,label:state==='tech'?'Тех.режим':'Разблокирован',expires:Date.now()+90000});
        else if(state==='other')fallback.delete(row);
        paint(row);
      }
    });
  }
  // Only the initial render is gated. Reuse the existing row observer;
  // no polling or extra observer. A bounded deadline keeps controls usable.
  function revealTasks(){
    if(!gateActive)return;
    gateActive=false;
    clearTimeout(gateQuiet);clearTimeout(gateDeadline);
    gateRoot.classList.remove('lgs-task-initializing');
    scheduleRefresh(0);
  }
  function checkInitialRows(){
    if(!gateActive)return;
    let total=0,native=0,confirmed=0;
    for(const row of document.querySelectorAll(rowSelector)){
      if(!row.matches('tr[id^="pcID-"]')&&!row.querySelector('td[data-uuid],input.el_pc')&&!(rowName(row)&&row.querySelector('input[type="checkbox"]')))continue;
      total++;
      if(stateText(statusCell(row)?.textContent)||rowState(row)||(!norm(statusCell(row)?.textContent)&&!isBlank(row))){native++;confirmed++;}
      else if(fallback.get(row)?.expires>Date.now())confirmed++;
    }
    // A genuine batch must have arrived. Blank special-state rows can remain
    // blank natively; enrichment handles those independently.
    const signature=total+':'+native+':'+confirmed;
    if(signature===gateSignature)return;
    gateSignature=signature;
    clearTimeout(gateQuiet);gateQuiet=0;
    if(total&&native>0&&confirmed>=Math.ceil(total*.9))gateQuiet=setTimeout(revealTasks,300);
  }
  if(gateActive)gateDeadline=setTimeout(revealTasks,4500);
  const dirty=new Set();
  let pending=false;
  function enqueue(row) {
    if(!row || !row.matches(rowSelector))return;
    dirty.add(row);
    if(!pending){
      pending=true;requestAnimationFrame(()=>{
        pending=false;
        for(const r of dirty)paint(r);
        dirty.clear();checkInitialRows();scheduleRefresh();
      });
    }
  }
  document.querySelectorAll(rowSelector).forEach(enqueue);
  const tableObserver=new MutationObserver(records=>{
    for(const rec of records){
      const el=rec.target.nodeType===1?rec.target:rec.target.parentElement;
      const row=el?.closest('tr');
      if(row&& (rec.type==='attributes'&&el===row || statusCell(row)?.contains(el)))enqueue(row);
      if(rec.type==='childList'){
        for(const added of rec.addedNodes){
          if(added.nodeType!==1)continue;
          if(added.matches(rowSelector))enqueue(added);
          for(const r of added.querySelectorAll(rowSelector))enqueue(r);
          if(row&&added===statusCell(row))enqueue(row);
        }
      }
    }
  });
  const tableOptions={subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','data-status','data-pc-status','title','aria-label']};
  let tableRoot=document.querySelector?.('#dataTable')||document.querySelector?.('table.dataTable')||document.body;
  tableObserver.observe(tableRoot,tableOptions);
  if(document.querySelector&&tableRoot!==document.body)new MutationObserver(()=>{
    if(tableRoot.isConnected)return;
    const next=document.querySelector('#dataTable')||document.querySelector('table.dataTable')||document.body;
    if(next!==tableRoot){
      tableObserver.disconnect();tableRoot=next;tableObserver.observe(tableRoot,tableOptions);
      document.querySelectorAll(rowSelector).forEach(enqueue);
    }
  }).observe(document.body,{childList:true,subtree:true});

})();
