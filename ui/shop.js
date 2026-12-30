'use strict';
Object.assign(messages,{
 openStudioFile:['Открыть .fwsc или .fm1save','Open .fwsc or .fm1save'],
 shop:['Музыкальный магазин','Music store'],
 shopAbout:['Выберите инструмент и играйте. Меняйте прошивки стрелками ← →. Всё происходит в эмуляторе.','Choose an instrument to play. Use ← → to change firmware in the emulator. Your synth stays untouched.'],
 shopAll:['Все','All'],shopRecent:['Недавние','Recent'],shopSet:['Для сравнения','Comparison'],
 shopNext:['Следующий инструмент','Next instrument'],shopPrev:['Предыдущий инструмент','Previous instrument'],
 shopChoose:['Выбрать','Browse'],shopMore:['Показать ещё','Show more'],
 shopMove:['← → сменить инструмент','← → change instrument'],
 shopVirtual:['Только эмулятор','Virtual only'],
 shopPanel:['Подсказки','Control guide'],shopTips:['Наведите курсор на кнопку или регулятор. Можно также перейти к нему с помощью Tab.','Hover a control or focus it with Tab to see its function.'],
 shopDocs:['Руководство автора','Author’s guide'],
 shopBasic:['Показаны обозначения панели. Назначение зависит от прошивки.','Panel labels only. Actual functions depend on this firmware.'],
 shopKey:['Клавиша {n} · нажмите мышью или на клавиатуре','Key {n} · click or use your keyboard'],
 shopKnob:['Перетащите для поворота. Отпустите и потяните ещё раз, чтобы продолжить.','Drag to turn. Release and drag again to keep turning.'],
 shopPad:['Нажмите или удерживайте эту кнопку на экране.','Click or hold this on-screen button.'],
 shopListen:['Выбрать для сравнения','Select for comparison'],
 shopPick:['Отметьте до трёх инструментов и нажмите «Сравнить».','Pick up to three instruments, then choose Compare.'],
 shopFull:['Выбраны три инструмента. Уберите один в разделе «Сравнить».','Three selected. Remove one in Compare to add another.'],
 shopKeys:['A S D F — ноты · Z X — октава','A S D F notes · Z X octave'],
 shopLimit:['Виртуальный синт · данные остаются на компьютере','Virtual synth · data stays on this computer'],
 shopOffline:['Сохранить для установки без сети','Keep for offline use'],
 shopEmpty:['Чтобы добавить инструмент, нажмите на сердце в каталоге или в магазине.','Use the heart on a card or in the store to add an instrument.']
});
let monitorLevel=24,selectedKeyboard='',guideVisible=false;
function playableRows(rows){
 const seen=new Set(),out=[];
 for(const item of rows){
  if(!item||seen.has(item.id)||!studioEligible(item))continue;
  const f=hubRecord(item)||item;seen.add(f.id);out.push(f);
 }
 return out;
}
function shopList(f,selection){
 if(f.bytes||f.savedOffline)return [f];
 const pool=playableRows(selection||list);
 if(pool.some(item=>item.id===f.id))return pool;
 return [f,...playableRows(hub).filter(item=>item.id!==f.id)];
}
function chooseInstrument(forCompare=false){
 modal(t(forCompare?'shopListen':'shop'),`<p class="shopAbout">${t(forCompare?'shopPick':'shopAbout')}</p><div class="line shopSearch"><input type="search" id="soundFind"><button class="on" id="compareNow" hidden></button><button id="openVirtual">${t('openVirtual')}</button><input id="virtualFile" type="file" accept=".fwsc,.fm1save" hidden></div>
 <div class="deckTabs" id="shopTabs"></div><div id="fileStatus" role="status"></div><div id="tryList"></div><button hidden id="showMoreSound">${t('shopMore')}</button>`);
 const box=el('tryList'),search=el('soundFind'),file=el('virtualFile'),more=el('showMoreSound');
 let selection=[],count=0,mode='shopAll';
 const all=playableRows(hub).sort((a,b)=>(b.installs||0)-(a.installs||0));
 const index=new Map(all.map(f=>[f.id,f]));
 search.placeholder=t('search');search.setAttribute('aria-label',t('search'));
 const apply=el('compareNow');
 apply.hidden=!forCompare;
 apply.onclick=showComparison;
 el('openVirtual').hidden=forCompare;
 el('openVirtual').textContent=t('openStudioFile');
 el('openVirtual').onclick=()=>file.click();
 function mark(){
  if(!forCompare)return;
  apply.textContent=t('compare')+' · '+compareSet.size+'/3';
  for(const tile of box.children){
   const selected=compareSet.has(tile.dataset.instrument);
   tile.setAttribute('aria-pressed',String(selected));
   tile.disabled=!selected&&compareSet.size>=3;
  }
 }
 file.onchange=async()=>{
  const item=file.files?.[0];if(!item)return;
  try{
   if(/\.fm1save$/i.test(item.name)){
    const copy=await importVirtual(item);
    if(file.isConnected)openStudio(copy);return;
   }
   if(!/\.fwsc$/i.test(item.name)||item.size<960||item.size>16000000)throw Error();
   const bytes=new Uint8Array(await item.arrayBuffer());
   if(file.isConnected)openStudio({name:item.name,bytes});
  }catch{if(file.isConnected)el('fileStatus').textContent=t(/\.fm1save$/i.test(item.name)?'memoryInvalid':'noEmulation')}
 };
 function append(){
  for(const f of selection.slice(count,count+30)){
   const tile=instrumentButton(box,'',()=>{
    if(!forCompare)return openStudio(f,selection);
    compareAction(f);mark();
   });
   tile.dataset.instrument=f.id;
   tile.innerHTML=pic(f)+'<div>'+esc(f.name)+'<small>'+esc(f.version)+' · '+esc(genre(f))+'</small></div>';
   count++;
  }
  more.hidden=count>=selection.length;mark();covers(box);
 }
 more.onclick=append;
 function refresh(){
  for(const b of el('shopTabs').children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
  const q=search.value.toLowerCase().trim();
  const pool=mode==='favorite'?all.filter(f=>favs.has(f.id)):
   mode==='shopRecent'?recentlyPlayed.map(r=>index.get(r.id)).filter(Boolean):
   mode==='shopSet'?playableRows([...compareSet.values()]):all;
  selection=pool.filter(f=>[f.name,f.author,genre(f),personalNotes.get(f.id)?.text||''].join(' ').toLowerCase().includes(q));
  box.replaceChildren();count=0;
  el('fileStatus').textContent=selection.length?'':t(q?'empty':mode==='shopRecent'?'recentEmpty':mode==='favorite'?'shopEmpty':mode==='shopSet'?'compareHelp':'empty');
  append();
 }
 for(const key of ['shopAll','favorite','shopRecent',...(forCompare?[]:['shopSet'])]){
  const b=instrumentButton(el('shopTabs'),t(key),()=>{mode=key;refresh()});b.dataset.mode=key;
 }
 search.oninput=refresh;refresh();search.focus();
}
function headMarkup(f,queue){
 const index=queue.findIndex(i=>i.id===f.id),arrows=queue.length>1;
 return `<div class="playhead">
  <div class="switcher" ${arrows?'':'hidden'}><button id="prevSound" title="${t('shopPrev')}" aria-label="${t('shopPrev')}">←</button>
   <output>${index+1} / ${queue.length}</output><button id="nextSound" title="${t('shopNext')}" aria-label="${t('shopNext')}">→</button></div>
  <div class="soundTitle"><h2 title="${esc(f.name)}">${esc(f.name)} <small>${esc(f.version)}</small></h2><span id="soundStatus" role="status"></span></div>
  <button id="shopHeart" aria-label="${t('favorite')}" title="${t('favorite')}" ${!f.id||f.id==='local-fwsc'?'hidden':''}></button>
  <button id="chooseSound">${t('shopChoose')}</button>
  <label class="volume">${t('level')}<input id="soundLevel" type="range" min="0" max="75" value="${monitorLevel}"></label>
 </div>`;
}
// Firmware-specific notes are scoped to a matching author and release family.
// Unrecognised firmware only gets a panel legend and the author's link, if any.
const guides={
 felucca:['hugelton/felucca',/^v?1\.8\./i,'https://github.com/hugelton/Felucca/wiki/Controls',{
  HOME:['Переключает главный экран, микшер и темп. Удержание открывает меню.','Cycle through home, mixer and clock. Hold for the menu.'],
  SEQ:['Шаги, детали и автоматизация. Удерживайте для инструментов секвенсора.','Cycle through steps, detail and automation. Hold for sequencer tools.'],
  REC:['Подготовить дорожку к записи нот. Для аудио используйте «Запись WAV».','Arm this track for notes. Use Record WAV for audio.'],
  SAVE:['Выбор звука, паттерна или проекта. Удержание отменяет действие.','Access sounds, patterns and projects. Hold to undo.'],
  GLO:['Страница песни. Удерживайте для управления дорожками.','Open the song page. Hold for track controls.'],
  LFO:['Настройка низкочастотных генераторов и маршрутов модуляции.','Adjust low-frequency oscillators and modulation routing.'],
  EDIT:['Настройки голоса и движка выбранной дорожки.','Edit the voice and engine for this track.'],
  ENV:['Настройки огибающих.','Edit envelopes.'],ARP:['Настройки арпеджиатора.','Edit the arpeggiator.'],
  FX:['Эффекты и обработка звука.','Adjust effects and processing.'],
  SEL:['Выбор лада и тональности.','Set the key and scale.'],
  'OCT+':['На экране подтверждения принимает действие.','Accept an action in confirmation dialogs.'],
  'OCT−':['На экране подтверждения возвращает назад.','Go back in confirmation dialogs.']
 }],
 jiant:['juanjiant-bit/jiant',/^v?10\./i,'https://juanjiant-bit.github.io/JIANT/',{
  SELECT:['Переключает страницы текущего раздела.','Move between pages in the current group.'],
  PRESETS:['Выберите звук. Удерживайте EDIT, чтобы менять движки.','Browse sounds. Hold EDIT to switch engines.'],
  ALGORITHM:['Выберите дорожку для редактирования.','Select the track to edit.'],
  K1:['Выбор шага, такта или слота зависит от текущей страницы.','Choose a step, bar or slot depending on the page.'],
  HOME:['Обзор дорожек и активности движков.','See track and engine activity.'],
  REC:['Удерживайте для отмены, ещё раз — для повтора.','Hold to undo, then hold again to redo.'],
  EDIT:['Удерживайте и двигайте PRESETS для выбора движка.','Hold and move PRESETS to choose an engine.']
 }],
 sloop:['isod89/sloop-fm1',/^v?2\./i,'https://github.com/isod89/sloop-fm1',{
  HOME:['На странице TRACKS открывает визуализатор.','Open the visualizer from TRACKS.'],
  SEL:['Настройки тональности и лада.','Set key and scale.'],
  SAVE:['Удерживайте и выбирайте секции для цепочки паттернов.','Hold and select sections to chain patterns.'],
  K4:['Удерживая шаг, сдвиньте его во времени.','Hold a step and adjust its timing.'],
  ALGORITHM:['При удержании шага выбирает параметр для этого шага.','With a step held, select a parameter to lock.']
 }],
 skiff:['illuminus5/skiff',/^v?2\./i,'https://github.com/illuminus5/skiff',{
  HOME:['Удерживайте, чтобы увидеть карту управления текущей страницей.','Hold to see a control map for the current page.'],
  SEL:['Третье нажатие открывает FOLLOW для связи дорожек.','Press three times to open FOLLOW and link tracks.'],
  PRESETS:['Перебирайте звуки выбранного типа.','Browse presets of the selected type.'],
  SAVE:['HOME + SAVE сохраняет последний сыгранный цикл на дорожке.','HOME + SAVE captures the last played loop on the track.']
 }]
};
function matchingGuide(f){
 const g=guides[f.id];
 return Array.isArray(g)&&g[0]===f.repo?.toLowerCase()&&g[1].test(f.version)?g:null;
}
function setupGuide(f,box){
 const doc=matchingGuide(f),guide=box.querySelector('#controlHint'),btn=box.querySelector('#guide');
 const linkBox=box.querySelector('#manual');
 linkBox.innerHTML=link(doc?.[2]||f.cheat,t('shopDocs')+' ↗');
 const instructions=()=>{guide.textContent=t(doc?'shopTips':'shopBasic')};
 function display(){
  btn.setAttribute('aria-pressed',String(guideVisible));
  guide.parentElement.hidden=!guideVisible;instructions();
 }
 for(const node of box.querySelectorAll('.pad,[data-encoder]')){
  const index=Number(node.dataset.note),key=index>=14;
  const name=key?(node.textContent||'FM-1'):node.dataset.encoder!=null?node.parentElement.firstChild.textContent:node.textContent;
  const specific=doc?.[3][name]?.[language==='ru'?0:1];
  const text=key?t('shopKey',{n:index-13}):specific||t(node.dataset.encoder!=null?'shopKnob':'shopPad');
  const label=name+' · '+text;
  node.title=label;
  node.addEventListener('focus',()=>guide.textContent=label);
  node.addEventListener('pointerenter',()=>guide.textContent=label);
 }
 btn.onclick=()=>{guideVisible=!guideVisible;display()};
 display();
}
function bindShop(f,queue,box,guideSource=f){
 const idx=queue.findIndex(item=>item.id===f.id);
 function move(dir){
  if(queue.length<2||!box.isConnected)return;
  openStudio(queue[(idx+dir+queue.length)%queue.length],queue);
 }
 el('prevSound').onclick=()=>move(-1);
 el('nextSound').onclick=()=>move(1);
 el('chooseSound').onclick=()=>chooseInstrument();
 const favorite=el('shopHeart');
 const paintHeart=()=>{favorite.textContent=heart(f);favorite.setAttribute('aria-pressed',String(favs.has(f.id)))};
 favorite.onclick=()=>{toggle(f);paintHeart()};paintHeart();
 el('soundLevel').addEventListener('input',e=>monitorLevel=Number(e.target.value));
 const helper=el('studioTools');
 if(f.id&&f.id!=='local-fwsc'){
  const notes=notePanel(f);helper.append(notes);
  if(!f.savedOffline){
   const compare=instrumentButton(helper,'',()=>{
    if(!compareSet.has(f.id)&&compareSet.size===3){el('midiHint').textContent=t('shopFull');return}
    compareAction(f,compare);
   });
   styleCompare(f,compare);
   const keep=keepButton(f);keep.title=t('shopOffline');keep.setAttribute('aria-label',keep.title);helper.append(keep);
  }
 }
 box.closest('dialog').onkeydown=e=>{
  if(!box.isConnected||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||e.target.closest('input,textarea,select,[contenteditable]'))return;
  if(e.code==='ArrowLeft'||e.code==='ArrowRight'){
   e.preventDefault();if(!e.repeat)move(e.code==='ArrowRight'?1:-1);
  }
 };
 setupGuide(guideSource,box);
}
el('emulator').onclick=()=>chooseInstrument();
dialog.addEventListener('close',()=>{if(!dialog.open)selectedKeyboard=''})
