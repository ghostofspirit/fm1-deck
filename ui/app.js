'use strict';
const el=id=>document.getElementById(id), base='https://thefirmwarehub.com/', dialog=el('detail');
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const link=(url,title,cl='')=>/^https:\/\//i.test(url)?'<a target="_blank" rel="noopener noreferrer" class="'+cl+'" href="'+esc(url)+'">'+title+'</a>':'';
const labels={synth:'Синтезаторы',groove:'Грувбоксы',drums:'Ударные',chords:'Аккорды',tracker:'Трекеры',other:'Другие',dev:'Разработка',gen:'Генеративные',sampler:'Сэмплеры',game:'Игры'};
const genre=f=>[].concat(f.kind).map(k=>labels[k]||k).join(' · ');
const pic=f=>{
 const url=f.card?new URL(f.card,base).href:f.page?'':base+'img/w0/'+encodeURIComponent(f.id)+'.webp';
 return '<img alt="'+esc(f.name)+'" '+(url?'data-src="'+esc(url)+'"':'class="missing"')+'>';
};
const maker=f=>f.repo?link('https://github.com/'+f.repo,esc(f.author||f.repo)):esc(f.author);
const demo=f=>link(f.play,'▶ Играть','on');
const favs=new Set(JSON.parse(localStorage.fm1fav||'[]'));
let data=[],list=[],num=0,slide=0,stamp='',scanning=false;
function heart(f){return favs.has(f.id)?'♥':'♡'}
function toggle(f){if(favs.has(f.id))favs.delete(f.id);else favs.add(f.id);localStorage.fm1fav=JSON.stringify([...favs]);if(el('fav').classList.contains('on'))render();else document.querySelectorAll('article .heart').forEach((b,i)=>b.textContent=heart(list[i]))}
const metric=n=>Number.isFinite(n)?n.toLocaleString('ru-RU'):'—';
const stats=f=>'<div class="stats"><b title="Установки по данным The Firmware Hub">↓ '+metric(f.installs)+' уст.</b><b title="Звёзды GitHub">★ '+metric(f.stars)+'</b></div>';
function feature(){
 const f=data[slide];el('hero').innerHTML='<div><small>ВЫБОР DECK　 /　 '+esc(genre(f))+'</small><h1>'+esc(f.name)+'</h1><p>'+esc(f.what?.slice(0,175))+(f.what?.length>175?'…':'')+'</p><div class="line">'+demo(f)+'<button>Подробнее</button><button aria-label="Назад">←</button><button aria-label="Вперёд">→</button></div></div>'+pic(f);covers(el('hero'));
 el('hero').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{if(!i)return show(f);slide=(slide+(i===1?-1:1)+data.length)%data.length;feature()});
}
function render(){
 const q=el('query').value.trim().toLowerCase(),k=el('kind').value;
 list=data.filter(f=>(!k||[].concat(f.kind).includes(k))&&(!el('demo').classList.contains('on')||f.play)&&(!el('fav').classList.contains('on')||favs.has(f.id))&&[f.name,f.author,f.what,f.product,genre(f)].join(' ').toLowerCase().includes(q));
 if(el('sort').selectedIndex===1)list.sort((a,b)=>String(b.date||'').localeCompare(a.date||''));
 if(el('sort').selectedIndex===2)list.sort((a,b)=>(b.stars??-1)-(a.stars??-1));
 el('hero').hidden=!!q||!!k||el('fav').classList.contains('on')||el('demo').classList.contains('on');
 el('count').textContent='Найдено '+list.length+' из '+data.length+(stamp?'　 /　 '+stamp:'');
 watch.disconnect();covers(el('hero'));
 el('grid').textContent=list.length?'':'Здесь пока пусто. Попробуйте изменить фильтры.';num=0;more()
}
function more(){
 for(const f of list.slice(num,num+24)){
 const a=document.createElement('article');
 a.innerHTML='<button>'+pic(f)+'<span>'+esc(f.name)+'</span><small>'+esc(genre(f))+'</small></button><button class="heart" aria-label="Избранное">'+heart(f)+'</button><small>'+maker(f)+'</small>'+stats(f)+'<div class="actions">'+link(f.play,'▶ Демо')+(f.editorOnly?link(f.page,'Описание'):'<button class="flash" title="Подготовить прошивку с портала">Прошить</button>')+'</div>';
 a.firstChild.onclick=()=>show(f);
 a.querySelector('.heart').onclick=()=>toggle(f);
 if(!f.editorOnly)a.querySelector('.flash').onclick=()=>show(f,true);
 el('grid').append(a);num++
 }covers(el('grid'));el('more').hidden=num>=list.length
}
el('more').onclick=more;
for(const k in labels)el('kind').add(new Option(labels[k],k));
for(const id of ['query','kind','sort'])el(id).oninput=render;
for(const id of ['demo','fav'])el(id).onclick=e=>{e.currentTarget.classList.toggle('on');render()};


document.addEventListener('click',e=>{
 const a=e.target.closest('a');if(!a)return;e.preventDefault();
 call('external',{url:a.href}).catch(err=>el('feedback').textContent=String(err));
});
let hub=[],hubStamp='',editorRows=[],source='hub',loading=false;
async function load(next,refresh=false){
 if(loading)return;
 loading=true;
 const note=el('feedback');
 note.textContent=refresh?'Обновляю…':'Открываю…';
 const controls=document.querySelectorAll('#sources button');
 controls.forEach(b=>b.disabled=true);
 try{
  if(next==='hub'){
   const c=JSON.parse(await call('catalog',{refresh}));
   const rows=c.firmwares.filter(f=>f.devices?.includes('m-vave-fm-1'));
   if(!rows.length)throw Error('Каталог пуст');
   hub=rows;hubStamp=c.updated;
  }else if(!editorRows.length||refresh){
   editorRows=parseEditor(await call('editor',{refresh}));
  }
  if(next!==source){
   el('sort').selectedIndex=next==='hub'?0:2;
   el('kind').value='';
  }
  source=next;
  data=(source==='hub'?[...hub]:enrich(editorRows,hub)).sort((a,b)=>(b.installs??-1)-(a.installs??-1));
  stamp=source==='hub'?hubStamp:'FM1 Editor';
  for(const b of document.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===source));
  slide=0;feature();render();showDevice();
  note.textContent=refresh?'Обновлено':'';
 }catch(e){note.textContent=String(e)}
 finally{loading=false;controls.forEach(b=>b.disabled=false)}
}
for(const b of document.querySelectorAll('[data-source]'))b.onclick=()=>load(b.dataset.source);
el('refresh').onclick=()=>load(source,true);
load('hub');
function status(s,on=false){el('lamp').classList.toggle('lit',on);el('status').textContent=s}
let prev=null, connectedId=null;
function showDevice(){
 const button=el('current');
 button.hidden=true;
 if(!connectedId)return;
 status('Подключён · '+connectedId,true);
 const matches=hub.filter(f=>f.product===connectedId);
 if(matches.length!==1)return;
 const f=matches[0];
 button.textContent=f.name+' '+f.version+'';
 button.title='Совпадение по идентификатору в каталоге. Открыть карточку';
 button.onclick=()=>show(f);
 button.hidden=false;
}
async function scan(force=false){
 if(scanning||transferring)return;scanning=true;
 try{
 const names=await call('detect',{list:true});
 if(!force&&names===prev)return;
 prev=names;
 connectedId=null;
 showDevice();
 if(!names)return status('Подключите FM-1 по USB и включите питание');
 status('Запрашиваю версию…');
 const id=await call('detect',{list:false});
 connectedId=id;showDevice();
 }catch(e){connectedId=null;showDevice();status('MIDI · '+String(e))}
 finally{scanning=false}
}
let transferring=false;
el('usb').onclick=()=>scan(true);scan();setInterval(()=>scan(false),3500);
function show(f,prepare=false){
 dialog.innerHTML='<div class="line"><strong>'+esc(f.name)+'</strong><button id="close">Закрыть ×</button></div><p>'+maker(f)+' · '+esc(f.version)+' · '+esc(f.lic||genre(f))+'</p>'+stats(f)+(prepare?'':pic(f)+'<p>'+esc(f.what)+'</p>')+'<div class="line">'+demo(f)+link(f.release,'Релиз автора ↗')+link(f.page||base+'#fw-'+encodeURIComponent(f.id),f.page?'FM1 Editor':'Hub')+'<button id="save">'+heart(f)+'</button></div><div id="options"></div><p role="status" id="notice"></p><div id="approval"></div>';
 covers(dialog);
 if(!dialog.open)dialog.showModal();
 el('close').onclick=()=>dialog.close();el('save').onclick=()=>{toggle(f);el('save').textContent=heart(f)};
 dialog.scrollTop=0;
 const notice=el('notice'),approval=el('approval');
 const msg=t=>notice.textContent=String(t);
 if(f.editorOnly){
  msg('Для этой версии нет подтверждённого файла в Firmware Hub.');
  return;
 }
 const record=hub.find(h=>h.id===f.id);
 const eligible=record?.chip==='new'&&record.beta===false&&!record.format&&!record.loader&&record.pkg?.endsWith('.fwsc')&&record.sha256;
 el('options').innerHTML='<div class="line"><button class="on" id="portal">С портала</button><button id="local">Проверить файл</button></div><input hidden type="file" id="file" accept=".fwsc">';
 const portal=el('portal'),local=el('local'),file=el('file');
 portal.disabled=!eligible;
 msg(eligible?'Deck загрузит и проверит пакет. Запись потребует отдельного подтверждения.':'Прямая установка доступна только для стабильных .fwsc с поддержкой новой ревизии чипа.');
 if(prepare&&eligible)portal.focus();
 local.onclick=()=>file.click();
 file.onchange=async()=>{
  const selected=file.files[0];if(!selected)return;
  approval.replaceChildren();
  if(selected.size>16000000)return msg('Файл слишком большой');
  msg('Проверяю…');local.disabled=true;portal.disabled=true;
  try{msg(await call('verify',new Uint8Array(await selected.arrayBuffer()),{headers:{'x-deck-id':f.id}}))}
  catch(err){msg(err)}
  finally{local.disabled=false;portal.disabled=!eligible;file.value=''}
 };
 portal.onclick=async()=>{
  approval.replaceChildren();portal.disabled=true;local.disabled=true;
  msg('Сверяю релиз с The Firmware Hub, загружаю и проверяю пакет…');
  try{
   const job=await call('prepare',{id:record.id,digest:record.sha256,version:record.version});
   if(!dialog.open||!approval.isConnected)return;
   msg('Размер, модель и SHA-256 совпали · '+metric(job.size)+' байт');
   approval.innerHTML='<strong>'+esc(job.name)+' '+esc(job.version)+'</strong><p>'+esc(job.before)+' → '+esc(job.product)+'</p>'+
    '<p>Экспериментальная запись. Возможна потеря проектов и пресетов. Сохраните резервную копию заранее. Не отключайте USB и питание до завершения.</p>'+
    '<label>Введите ПРОШИТЬ для подтверждения<input id="confirm" autocomplete="off" spellcheck="false"></label><button disabled id="write">Записать на FM-1</button>';
   const input=el('confirm'),write=el('write');
   input.oninput=()=>write.disabled=input.value!=='ПРОШИТЬ';
   write.onclick=async()=>{
    if(transferring||input.value!=='ПРОШИТЬ')return;
    transferring=true;
    const progress=new window.__TAURI__.core.Channel();
    progress.onmessage=msg;
    const confirmation=input.value;
    approval.innerHTML='<p>Не отключайте питание и USB. Дождитесь ответа устройства.</p>';
    dialog.oncancel=e=>e.preventDefault();
    dialog.querySelectorAll('button').forEach(b=>b.disabled=true);
    dialog.querySelectorAll('a').forEach(a=>a.inert=true);
    msg('Повторная проверка устройства…');
    try{
     const id=await call('install',{ticket:job.ticket,confirmation,progress});
     msg('Передача завершена. После перезапуска FM-1 ответил '+id+'.');
     approval.replaceChildren();
    }catch(err){
     msg('Установка не подтверждена. '+err);
     approval.textContent='Не запускайте повторную запись, пока не проверите состояние устройства.';
    }finally{
     transferring=false;dialog.oncancel=null;el('close').disabled=false;
     dialog.querySelectorAll('a').forEach(a=>a.inert=false);scan(true);
    }
   };
   approval.scrollIntoView({block:'nearest'});
  }catch(err){msg(err)}
  finally{portal.disabled=false;local.disabled=false}
 };
}
