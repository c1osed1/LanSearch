(() => {
  'use strict';
  const page = () => /\/all_clubs_pc(?:\/|$)/.test(location.pathname);
  if(!page()) return;
  let enabled = false;
  let busy = false, toast, timer;
  function note(message, ms=6000) {
    clearTimeout(timer);
    toast?.remove();
    toast = document.createElement('div');
    toast.setAttribute('role','status');
    toast.style.cssText='position:fixed;bottom:20px;right:20px;z-index:2147483647;max-width:360px;background:#192030;color:white;font:14px/1.45 system-ui;border-left:4px solid #35cdbb;border-radius:8px;padding:14px 18px;box-shadow:0 6px 26px #0005';
    toast.textContent=message;
    document.body.append(toast);
    timer=setTimeout(()=>toast.remove(),ms);
  }
  const norm = x => String(x??'').trim().toLowerCase().replace(/\s+/g,' ');
  const positive = x => /^[1-9]\d*$/.test(String(x)) ? String(x) : '';
  const uuidOf = x => norm(x).match(/[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}|\b[a-f0-9]{32}\b/)?.[0].replaceAll('-','') || '';
  const flagOn=x=>x===true||x===1||norm(x)==='true'||norm(x)==='1';
  function televisionDevice(value) {
    // Match TV as a device-name/type token (TV, TV 01, TV02, Smart TV),
    // not as an arbitrary substring in ordinary PC or club names.
    const s=norm(value).normalize('NFKC');
    return /(?:^|[^\p{L}\p{N}])(?:tv|тv|тв|телевизор|television)(?=$|[^\p{L}])/u.test(s);
  }
  function serviceDevice(value) {
    if(televisionDevice(value))return true;
    const s=norm(value).normalize('NFKC').replace(/[^a-zа-яё0-9]/g,'');
    return /terminal|терминал|admin(?:istrator)?(?:pc|пк)|(?:pc|пк)admin|админ(?:истратор)?(?:пк|pc)|(?:пк|pc)админ|^(?:admin|админ|administrator|администратор)\d*$/.test(s);
  }
  function playerCard(f) {
    const label=f.querySelector('.pc_name,.lan-search-pc-number')?.textContent.trim();
    if(!label || serviceDevice(label))return false;
    const d=f.dataset;
    if([f.id,f.className,d.deviceType,d.pcType,d.type,d.kind].some(serviceDevice))return false;
    if([d.isTerminal,d.isAdminPc,d.isAdmin,d.isTv,d.isPs].some(flagOn))return false;
    return !f.querySelector('.terminal,.admin_pc,.admin-pc,[data-terminal-id],[data-is-terminal="1"],[data-is-admin-pc="1"],[data-device-type="terminal" i],[data-device-type="admin_pc" i],input[name="terminal_id"],.tv,.tv-card,.pc-tv,[data-is-tv="1"],[data-is-tv="true" i],[data-is-ps="1"],[data-is-ps="true" i],[data-device-type="tv" i],[data-pc-type="tv" i],[data-type="tv" i]');
  }
  function context(f) {
    const name=f.querySelector('.pc_name,.lan-search-pc-number')?.textContent.trim() || '';
    const uuid=uuidOf(f.querySelector('[onclick*="StartRemote"]')?.getAttribute('onclick')) ||
      uuidOf(f.dataset.uuid) || uuidOf(f.id) || uuidOf(f.querySelector('[data-uuid]')?.dataset.uuid);
    const id=positive(f.closest('[data-club-id]')?.dataset.clubId) || positive(f.querySelector('[name="club_id"]')?.value);
    const selection=positive(document.querySelector('select[name="club_id"],select#club_id,select.club_id')?.value) ||
      positive(new URLSearchParams(location.search).get('club_id'));
    return {name,uuid,id,selection};
  }
  function ipv4(x) {
    const ip=String(x??'').trim();
    return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(ip) && ip.split('.').every(v=>+v<=255 && String(+v)===v)
      && +ip.split('.')[0]>0 && +ip.split('.')[0]<224 && !ip.startsWith('127.') ? ip : '';
  }
  async function api(path,query) {
    if(typeof globalThis.lgsLanVncRead!=='function') throw Error('Обновите страницу для загрузки LANGame API.');
    let t;
    try {
      return await Promise.race([globalThis.lgsLanVncRead(path,query),
        new Promise((_,reject)=>{t=setTimeout(()=>reject(Error('LANGame API не ответил вовремя.')),8500)})]);
    } finally {clearTimeout(t);}
  }
  function activeClub(clubs) {
    const labels=new Set([...document.querySelectorAll('a,button,[data-club],[data-club-id],[role="tab"]')]
      .filter(el=>!el.closest('form.pc') && el.getClientRects().length &&
        (el.matches('.active,.selected,.btn-success,.btn-outline-success,[aria-selected="true"],[aria-pressed="true"],[aria-current="page"]') ||
         el.parentElement?.matches('li.active')))
      .map(el=>norm(el.textContent)));
    const found=clubs.filter(c=>norm(c.name) && labels.has(norm(c.name)));
    return found.length===1 ? positive(found[0].id) : '';
  }
  async function resolveTarget(ctx) {
    const {name,uuid,id,selection}=ctx;
    if(!name && !uuid) throw Error('Карточка не содержит имени или UUID.');
    let denied=false;
    const read=async (path,query)=>{
      try {return await api(path,query);}
      catch(e) {
        if(e.status===401 || /token_master_api/.test(e.message)) throw Error('Обновите страницу и войдите в LANGame.');
        if(e.status===403) denied=true;
        return null;
      }
    };
    const [active,list]=await Promise.all([
      read('/clubs/active'),
      read('/clients/devices/list',{search:name||uuid,onpage:100,page:1})
    ]);
    const clubs=Array.isArray(active?.items)?active.items:[];
    const tab=activeClub(clubs);
    const hint=id || tab || selection || (clubs.length===1 ? positive(clubs[0].id):'');
    const matches=d=>uuid ? uuidOf(d.UUID||d.uuid)===uuid : name && norm(d.name)===norm(name);
    let rows=(list?.items||[]).filter(matches);
    if(!uuid && hint) rows=rows.filter(d=>positive(d.club_id)===hint);
    if(!uuid && Number(list?.pagination?.last_page)>1) rows=[];
    if(rows.length>1) throw Error('Найдено несколько ПК. Откройте карточку в конкретном филиале.');
    let row=rows[0], club=positive(row?.club_id);
    if(!club && hint) {
      const data=await read('/clients/all_clubs_pc/clubs/'+hint+'/devices');
      const devices=(data?.item?.devices||[]).filter(matches);
      if(devices.length===1) {row=devices[0];club=hint;}
    }
    if(!club) throw Error(denied?'Нет доступа к списку устройств LANGame.':'Не удалось сопоставить карточку с клубом через API.');
    if((id && club!==id) || (tab && tab!==club) || (name && row.name && norm(row.name)!==norm(name)))
      throw Error('Данные карточки и клуба расходятся. Обновите страницу.');
    if([row.name,row.device_type,row.type].some(serviceDevice))throw Error('LanVNC доступен только для игровых ПК.');
    if([row.is_ps,row.is_tv].some(flagOn)) throw Error('Выбрано устройство ТВ.');
    const info=clubs.find(c=>positive(c.id)===club);
    // The device-list DTO may omit remote_port. Read the actual card data before guessing.
    const all=await read('/clients/all_clubs_pc/clubs/'+club+'/devices');
    const exact=(all?.item?.devices||[]).filter(matches);
    if(exact.length>1)throw Error('Неоднозначная карточка ПК.');
    if(exact.length===1) row={...row,...exact[0],remote_port:exact[0].remote_port??row.remote_port};
    if([row.name,row.device_type,row.pc_type,row.type,row.kind].some(serviceDevice)||[row.is_ps,row.is_tv].some(flagOn))
      throw Error('LanVNC доступен только для игровых ПК.');
    const digits=(name||row.name||'').match(/\d+/g)||[];
    const n=/^\d+$/.test(row.pc_number)?Number(row.pc_number):digits.length===1?Number(digits[0]):0;
    const hasPort=row.remote_port!=null && String(row.remote_port).trim()!=='';
    const port=hasPort?Number(row.remote_port):5900+n;
    if(!Number.isInteger(port)||port<1||port>65535||(!hasPort&&(!Number.isSafeInteger(n)||n<1)))
      throw Error('В API отсутствует корректный порт ПК.');
    if(port>9999)throw Error('Порт '+port+' требует новой версии ядра LanVNC (до 65535).');
    const details= (!ipv4(info?.external_ip)||!info)? (await read('/clubs/'+club+'/info'))?.item?.club:null;
    const candidates=[ipv4(info?.external_ip),positive(details?.id)===club?ipv4(details.external_ip):'',ipv4(info?.external_ip2)].filter(Boolean);
    let ip='',shared=false;
    for(const candidate of new Set(candidates)) {
      const peers=clubs.filter(c=>positive(c.id)!==club && [ipv4(c.external_ip),ipv4(c.external_ip2)].includes(candidate));
      if(!peers.length){ip=candidate;break;}
      // For a shared address, require explicit distinct ports in every other club.
      if(!hasPort)continue;
      let conflict=false;
      for(const peer of peers){
        const id=positive(peer.id);
        const data=id?await read('/clients/all_clubs_pc/clubs/'+id+'/devices'):null;
        const devices=data?.item?.devices;
        if(!Array.isArray(devices)||devices.some(d=>!Number.isInteger(Number(d.remote_port))||Number(d.remote_port)<1||Number(d.remote_port)===port)){conflict=true;break;}
      }
      if(!conflict){ip=candidate;shared=true;break;}
    }
    if(!ip)throw Error(candidates.length?'Не удалось подтвердить уникальность порта у филиалов с общим IP.':'У клуба нет доступного IPv4 в LANGame API.');
    return {ip,port,pc:n>0?String(n):String(port),club,label:info?.name||club,shared,number:n};
  }
  async function open(f,b) {
    if(busy) return note('Дождитесь завершения запуска LanVNC.');
    busy=true; b.setAttribute('aria-disabled','true');
    try {
      const ctx=context(f);
      const valid=()=> enabled && playerCard(f) && f.isConnected && page() && JSON.stringify(context(f))===JSON.stringify(ctx);
      note('LanVNC · определяю клуб и ПК…',10000);
      const {ip,pc,port,label,number,shared}=await resolveTarget(ctx);
      if(!valid()) return note('Карточка изменилась. Выберите ПК повторно.');
      const r=await chrome.runtime.sendMessage({type:'lanvnc.open',ip,port,number,shared});
      if(r?.status==='sent') return note('LanVNC · '+label+' · ПК '+pc+' · запрос отправлен',3000);
      if(r?.status==='missing') return note('Модуль LanVNC недоступен. Проверьте установку общего пакета Lan-Search.',9000);
      note('LanVNC · '+(r?.status || 'Нет ответа от модуля.'),10000);
    } catch(e) {note('LanVNC · '+e.message,10000);}
    finally {busy=false;b.setAttribute('aria-disabled','false');}
  }
  // Only collapse empty layout elements between the actions and the readings.
  // Leave form controls, live text, disk information and telemetry untouched.
  function compact(f,button) {
    const gaps=new Set();
    const telemetry=f.querySelector('.pc-telemetry');
    if(button && telemetry && !button.contains(telemetry)) {
      let a=button;
      while(a && a!==f && !a.parentElement?.contains(telemetry)) a=a.parentElement;
      if(a && a!==f) {
        for(let el=a.nextElementSibling;el && !el.contains(telemetry);el=el.nextElementSibling) {
          if(!el.matches('br,div,span,p') || el.textContent.trim() ||
             el.matches('[role],[tabindex],[onclick],[data-type],.dropdown-menu,.pc_info,.disk-info') ||
             el.querySelector('input,button,select,textarea,a,img,svg,i,canvas,[role],[onclick],[tabindex],[data-type],.pc-telemetry,.dropdown-menu')) continue;
          if(el.matches('br') || !el.children.length ||
             [...el.querySelectorAll('*')].every(x=>x.matches('div,span,br'))) gaps.add(el);
        }
      }
    }
    for(const old of f.querySelectorAll('.lgs-vnc-spacer')) if(!gaps.has(old))old.classList.remove('lgs-vnc-spacer');
    for(const gap of gaps) if(!gap.classList.contains('lgs-vnc-spacer'))gap.classList.add('lgs-vnc-spacer');
  }
  // One sample per layout/theme cycle. No forced style reads for status updates.
  let appearance=null, styleDirty=true;
  const props=['font-family','font-size','font-weight','line-height','letter-spacing'];
  const surface=['background-color','background-image','border-radius','border-color','border-width','border-style','height','min-height','padding','margin','color'];
  function sample() {
    const grid=document.documentElement.classList.contains('lgs-new-ui-pc');
    const usable=el=>el && !el.matches('.lgs-pc-ico-btn') && el.offsetWidth && el.offsetHeight;
    const forms=[...document.querySelectorAll('form.pc')].filter(playerCard);
    const tech=grid?null:forms.map(f=>f.querySelector('[data-type="startTehTime"],.teh_time_ullock')).find(usable);
    const manage=grid?null:forms.map(f=>f.querySelector('.lan-search-manage-btn,.connect_pc')).find(usable);
    const out={};
    if(tech){const cs=getComputedStyle(tech);for(const k of surface)out[k]=cs.getPropertyValue(k);}
    if(manage||tech){const cs=getComputedStyle(manage||tech);for(const k of props)out[k]=cs.getPropertyValue(k);}
    // The grid uses text buttons here, never the 28px icon-only controls.
    if(out['font-size']==='0px')delete out['font-size'];
    return out;
  }
  const dirty=new Set();
  const owned=new WeakMap();
  function remove(f){
    for(const b of f.querySelectorAll('.lgs-lanvnc'))b.remove();
    for(const gap of f.querySelectorAll('.lgs-vnc-spacer'))gap.classList.remove('lgs-vnc-spacer');
    owned.delete(f);
  }
  function update(f) {
    if(!f.isConnected)return;
    if(!enabled||!playerCard(f)){remove(f);return;}
    const anchor=f.querySelector('.lgs-pc-actions')||f.querySelector('.lan-search-manage-btn')||f.querySelector('.connect_pc,[onclick*="StartRemote"]');
    const box=f.querySelector('.lan-search-pc-container,.mb-3.border.border-dark')||f;
    let b=owned.get(f);
    if(!b||!b.isConnected){
      for(const old of f.querySelectorAll('.lgs-lanvnc'))old.remove();
      b=document.createElement('a');
      b.className='lgs-lanvnc';
      b.tabIndex=0;
      b.setAttribute('role','button');
      b.setAttribute('aria-disabled','false');
      b.textContent='LanVNC';
      b.title='Открыть сеанс LanVNC';
      b.style.setProperty('--lgs-vnc-mark','url("'+chrome.runtime.getURL('icons/langame.png')+'")');
      const activate=e=>{
        e.preventDefault();e.stopImmediatePropagation();
        if(e.isTrusted&&enabled&&playerCard(f)&&page()&&!busy)open(f,b);
      };
      b.addEventListener('click',activate);
      b.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' ')activate(e);});
      owned.set(f,b);
    }
    if(anchor&&!anchor.closest('.dropdown-menu')){
      if(anchor.nextElementSibling!==b)anchor.after(b);
    }else if(!b.isConnected)box.append(b);
    for(const k of [...props,...surface]){
      const val=appearance?.[k];
      if(val&&b.style.getPropertyValue(k)!==val)b.style.setProperty(k,val,'important');
      else if(!val&&b.style.getPropertyValue(k))b.style.removeProperty(k);
    }
    compact(f,b);
  }
  let pending=false;
  function flush(){
    pending=false;
    if(!enabled){for(const f of document.querySelectorAll('form.pc'))remove(f);dirty.clear();return;}
    const full=styleDirty;
    if(full){appearance=sample();styleDirty=false;for(const f of document.querySelectorAll('form.pc'))dirty.add(f);}
    for(const f of dirty)update(f);
    dirty.clear();
    if(full)for(const el of document.querySelectorAll('.lgs-lanvnc:not(form.pc *)'))el.remove();
  }
  function enqueue(){if(!pending){pending=true;requestAnimationFrame(flush);}}
  function refresh(){styleDirty=true;enqueue();}
  const labelSelector='.pc_name,.lan-search-pc-number';
  const cardObserver=new MutationObserver(records=>{
    if(!enabled)return;
    for(const r of records){
      const el=r.target.nodeType===1?r.target:r.target.parentElement;
      const f=el?.closest('form.pc');
      if(f&& (r.type==='attributes'||el.closest(labelSelector)||el.closest('.lgs-vnc-spacer')))dirty.add(f);
      if(r.type!=='childList')continue;
      for(const node of [...r.addedNodes,...r.removedNodes]){
        if(node.nodeType!==1)continue;
        if(node.matches('form.pc')){if(node.isConnected){dirty.add(node);if(!appearance||!Object.keys(appearance).length)styleDirty=true;}}
        for(const card of node.querySelectorAll('form.pc'))if(card.isConnected)dirty.add(card);
        if(f&&(!appearance||!Object.keys(appearance).length)&&node.matches('.lan-search-manage-btn,.connect_pc,[data-type="startTehTime"]'))styleDirty=true;
        if(f&&(node.matches('.lgs-lanvnc,.lgs-pc-actions,.lan-search-manage-btn,.connect_pc, .pc_name,.pc-telemetry, .row, button')||node.querySelector('.lgs-lanvnc,.lgs-pc-actions,.lan-search-manage-btn,.pc_name,.pc-telemetry')))dirty.add(f);
      }
    }
    if(dirty.size||styleDirty)enqueue();
  });
  let cardRoot=document.getElementById?.('layoutStatusPC')||document.body;
  const cardOptions={childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['data-device-type','data-pc-type','data-terminal-id','data-is-terminal','data-is-admin-pc','data-is-admin','data-is-tv','data-is-ps','data-type','data-kind']};
  cardObserver.observe(cardRoot,cardOptions);
  if(document.getElementById)new MutationObserver(()=>{
    if(cardRoot!==document.body&&cardRoot.isConnected)return;
    const next=document.getElementById('layoutStatusPC')||document.body;
    if(next!==cardRoot){cardObserver.disconnect();cardRoot=next;cardObserver.observe(cardRoot,cardOptions);if(enabled)refresh();}
  }).observe(document.body,{childList:true,subtree:true});
  const themeKey=()=>[document.documentElement.getAttribute?.('data-theme'),...['lgs-amoled','lgs-new-ui','lgs-new-ui-pc'].map(k=>document.documentElement.classList.contains(k))].join('|');
  let lastTheme=themeKey();
  const themeObserver=new MutationObserver(()=>{const key=themeKey();if(key!==lastTheme){lastTheme=key;refresh();}});
  for(const el of [document.documentElement,document.body])themeObserver.observe(el,{attributes:true,attributeFilter:['class','data-theme']});
  let resizeTimer;
  window.addEventListener('resize',()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(refresh,120);},{passive:true});
  let changed=false;
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='sync'||!changes.lanVncButton)return;
    changed=true;enabled=changes.lanVncButton.newValue!==false;refresh();
  });
  chrome.storage.sync.get({lanVncButton:true},data=>{
    if(changed)return;enabled=data?.lanVncButton!==false;refresh();
  });
})();
