'use strict';
Object.assign(messages,{
 recentSounds:['Недавно слушали','Recently played'],
 myNotes:['Мои заметки','My notes'],
 myNote:['Заметка','Note'],
 noteHint:['Что запомнилось в этой прошивке?','What stood out about this firmware?'],
 noteLocal:['Только на этом компьютере','Only on this computer'],
 noteSaved:['Сохранено на этом компьютере','Saved on this computer'],
 noteError:['Не удалось сохранить заметку. Скопируйте текст перед закрытием.','Could not save your note. Copy it before closing.'],
 recentEmpty:['Попробуйте «Звук» или «Играть» в каталоге. Здесь появятся последние 30 инструментов.','Choose Listen or Play on a card. Your last 30 instruments will appear here.'],
 notesEmpty:['В карточке прошивки откройте «Заметка». Здесь можно будет найти её по тексту.','Choose Note on a firmware card. Find your notes here by typing any part of the text.'],
 clearRecent:['Очистить историю','Clear history'],
 clearConfirm:['Очистить список прослушанного?','Clear recent plays?'],
 hubNews:['Изменения в каталоге','Catalog changes'],
 hubNew:['Новинки','New'],
 hubNewVersion:['Новые версии','Version changes'],
 hubNewBuild:['Заменённые файлы','Replaced files'],
 hubLeft:['Убраны из каталога','Removed'],
 hubSame:['Каталог проверен, изменений нет','Catalog checked, no changes'],
 hubDelta:['Что изменилось · {n}','What changed · {n}'],
 hubStarred:['В избранном','In favorites'],
 listMissing:['Сейчас нет в каталоге','Currently unlisted'],
 reviewAll:['Проверить все копии','Check all backups'],
 auditTitle:['Проверка резервных копий','Backup check'],
 auditIntro:['Сверяем размер, данные устройства и SHA-256. Файлы и синт останутся без изменений.','Check file sizes, device data and SHA-256. Your files and synth stay untouched.'],
 auditPass:['Целые копии','Intact'],
 auditBad:['Проблемы','Issues'],
 auditMatch:['Этот FM-1','This FM-1'],
 auditUnknown:['Для сравнения нужен ID синта','Device ID needed to compare'],
 auditProfile:['Совпадает с профилем','Matches saved profile'],
 auditUnit:['Синт и чип совпадают','Device and chip match'],
 auditMismatch:['Другой синт или чип','Different device or chip'],
 auditOK:['Целостность проверена','Integrity verified'],
 auditHint:['Совпадение с профилем предварительное. Перед записью Deck заново проверит сам синт.','A profile match is provisional. Deck checks the physical device again before writing.'],
 missingMeta:['Не хватает файла .json с тем же именем','Matching .json file missing'],
 missingImage:['Не хватает файла .bin с тем же именем','Matching .bin file missing'],
 imageSize:['Образ недоступен или его размер отличается от 1 МиБ','Image unavailable or not 1 MiB'],
 copyHash:['SHA-256 образа отличается от указанной в .json','Image SHA-256 differs from the .json file'],
 copyMeta:['Проверьте .json, модель и идентификаторы','Check the .json file, model and identifiers'],
 keepSuccess:['Пакет сохранён в «Офлайн»','Package saved to Offline'],
 keepFailure:['Прошивка установлена. Сохранить пакет на компьютере не удалось.','Installed successfully. The offline copy could not be saved.'],
 customLocal:['Локальный файл','Local file'],
 jiantAdvice:['Для своего веб-установщика автор JIANT советует при переходе с другой сторонней прошивки сначала вернуться на заводскую V15 или V16. Сохраните проекты и резервную копию.','For the JIANT web installer, the author recommends returning to stock V15 or V16 first when switching from other custom firmware. Save your projects and a backup.']
});

function readShelf(key,fallback){
 try{return JSON.parse(localStorage.getItem('deck.'+key))??fallback}catch{return fallback}
}
function saveShelf(key,value){
 try{localStorage.setItem('deck.'+key,JSON.stringify(value));return true}
 catch{el('feedback').textContent=t('historyStorage');return false}
}
const personalNotes=new Map(Object.entries(readShelf('notes',{})).filter(([,n])=>typeof n?.text==='string'));
let recentlyPlayed=readShelf('recent',[]),lastChanges=readShelf('news',null);
if(!Array.isArray(recentlyPlayed))recentlyPlayed=[];
function rememberPlay(f){
 if(!f.id||f.id==='local-fwsc'||f.bytes)return;
 recentlyPlayed=[{id:f.id,name:f.name,version:f.version,sha256:f.sha256},...recentlyPlayed.filter(item=>item.id!==f.id)].slice(0,30);
 saveShelf('recent',recentlyPlayed);
}
function notePanel(f){
 const panel=document.createElement('details');
 panel.className='myNote';
 panel.innerHTML=`<summary></summary><textarea maxlength="1600" rows="3" aria-label="${t('myNote')}" placeholder="${t('noteHint')}"></textarea><div role="status"></div>`;
 const title=panel.firstChild,input=panel.querySelector('textarea'),hint=panel.lastChild;
 input.value=personalNotes.get(f.id)?.text||'';
 const label=()=>title.textContent=t('myNote')+(input.value.trim()?' · '+input.value.trim().split('\n')[0].slice(0,72):'');
 label();hint.textContent=t('noteLocal');
 input.oninput=()=>{
  if(input.value.trim())personalNotes.set(f.id,{id:f.id,name:f.name,text:input.value});
  else personalNotes.delete(f.id);
  label();
  hint.textContent=t(saveShelf('notes',Object.fromEntries(personalNotes))?'noteSaved':'noteError');
 };
 return panel;
}
function shelfTabs(f=null){
 if(f)return;
 const tabs=document.createElement('div');tabs.className='deckTabs';
 for(const key of ['collections','recentSounds','myNotes']){
  const b=instrumentButton(tabs,t(key),()=>key==='collections'?showCollections():showPersonal(key));
  b.setAttribute('aria-pressed',String((el('personal')?.dataset.tab||'collections')===key));
 }
 (el('personal')||el('collectionHelp')).before(tabs);
}
function showPersonal(tab){
 const notes=tab==='myNotes';
 modal(t('collections'),'<div id="personal"></div>');
 const box=el('personal');box.dataset.tab=tab;shelfTabs();
 const entries=notes?[...personalNotes.values()].reverse():recentlyPlayed;
 if(!entries.length){box.className='emptyShelf';box.textContent=t(notes?'notesEmpty':'recentEmpty');return}
 const items=new Map([...data,...hub].map(f=>[f.id,f]));
 const tools=document.createElement('div');tools.className='line';box.append(tools);
 const query=document.createElement('input');query.type='search';query.placeholder=t('search');
 query.setAttribute('aria-label',query.placeholder);tools.append(query);
 if(!notes){
  const clear=instrumentButton(tools,t('clearRecent'),()=>{
   if(!clear.dataset.armed){clear.textContent=t('clearConfirm');clear.dataset.armed='1';return}
   if(saveShelf('recent',[])){recentlyPlayed=[];showPersonal(tab)}
  });
 }
 const rows=document.createElement('div');box.append(rows);
 query.oninput=()=>{
  rows.replaceChildren();
  for(const entry of entries){
   const f=items.get(entry.id);
   if(![entry.name,entry.text,f?.name].join(' ').toLowerCase().includes(query.value.toLowerCase().trim()))continue;
   const row=document.createElement('div');row.className='stateRow';
   row.innerHTML='<div>'+esc(f?.name||entry.name)+'<small>'+esc(notes?entry.text:entry.version||'')+'</small></div>';
   if(f){
    if(studioEligible(f))instrumentButton(row,t('play'),()=>openStudio(hubRecord(f),entries.map(e=>items.get(e.id)).filter(studioEligible)));
    instrumentButton(row,t('details'),()=>{show(f);if(notes)dialog.querySelector('.myNote').open=true});
   }else{
    row.firstChild.appendChild(document.createElement('small')).textContent=t('listMissing');
    if(notes)row.append(notePanel(entry));
   }
   rows.append(row);
  }
  if(!rows.childElementCount)rows.textContent=t('empty');
 };
 query.oninput();
}
function catalogDiff(before,after){
 const old=new Map(before.map(f=>[f.id,f])),out=[];
 for(const item of after){
  const prev=old.get(item.id);old.delete(item.id);
  const type=!prev?'hubNew':prev.version!==item.version?'hubNewVersion':
   prev.sha256&&item.sha256&&prev.sha256!==item.sha256?'hubNewBuild':null;
  if(type)out.push({id:item.id,type,name:item.name,from:prev?.version,to:item.version,
   oldHash:prev?.sha256?.slice(0,8),newHash:item.sha256?.slice(0,8)});
 }
 for(const prev of old.values())out.push({id:prev.id,name:prev.name,from:prev.version,type:'hubLeft'});
 return out;
}
function newsLink(){
 const link=el('news');
 link.hidden=!lastChanges?.items?.length||source!=='hub';
 if(!link.hidden)link.textContent=t('hubDelta',{n:lastChanges.items.length});
}
function showNews(){
 if(!lastChanges?.items?.length)return;
 modal(t('hubNews'),'<p class="digest">'+esc(lastChanges.when)+'</p><div id="newsList"></div>');
 const box=el('newsList');
 for(const key of ['hubNewVersion','hubNewBuild','hubNew','hubLeft']){
  const group=lastChanges.items.filter(c=>c.type===key).sort((a,b)=>Number(favs.has(b.id))-Number(favs.has(a.id)));
  if(!group.length)continue;
  const details=document.createElement('details');details.className='newsGroup';
  details.open=box.childElementCount===0||group.some(c=>favs.has(c.id));
  const summary=document.createElement('summary');summary.textContent=t(key)+' · '+group.length;details.append(summary);
  for(const change of group){
   const row=document.createElement('div');row.className='stateRow';
   const versions=key==='hubNewBuild'?[change.to,change.oldHash+' → '+change.newHash].join(' · '):[change.from,change.to].filter(Boolean).join(' → ');
   row.innerHTML='<div>'+esc(change.name)+'<small>'+esc(versions)+(favs.has(change.id)?' · ♥ '+t('hubStarred'):'')+'</small></div>';
   const f=hub.find(x=>x.id===change.id);
   if(f)instrumentButton(row,t('details'),()=>show(f));
   details.append(row);
  }
  box.append(details);
 }
}
function auditStatus(row,unit,chip,profile){
 if(row.bad)return row.reason||'badBackup';
 if((chip&&chip!==row.chip)||(unit&&unit!==row.unit))return 'auditMismatch';
 if(!unit||!chip)return 'auditUnknown';
 return profile?'auditProfile':'auditUnit';
}
async function checkCopies(){
 modal(t('auditTitle'),'<p>'+t('auditIntro')+'</p><div id="audit" role="status">'+t('checking')+'</div>');
 const box=el('audit');
 try{
  const {rows,dir}=await call('backups');if(!box.isConnected)return;
  const count=rows.filter(r=>!r.bad).length;
  box.innerHTML=`<div class="auditTotal"><div>${t('auditPass')}<b>${count}</b></div><div>${t('auditBad')}<b>${rows.length-count}</b></div><div>${t('auditMatch')}<b id="matches"></b></div></div><p class="digest">${esc(dir)}</p>`;
  const report=document.createElement('div');box.append(report);
  const draw=()=>{
   const unit=unitKey||activeProfile?.unit;
   report.replaceChildren();let matches=0;
   for(const r of [...rows].sort((a,b)=>Number(!!b.bad)-Number(!!a.bad))){
    const status=auditStatus(r,unit,flashChip,!unitKey||!directChip);
    if(status==='auditUnit'||status==='auditProfile')matches++;
    const item=document.createElement('div');item.className='auditItem';
    item.dataset.bad=String(!!r.bad);
    item.innerHTML=`<b>${esc(r.bad?r.file:r.firmware||r.file)}</b><div>${r.bad?'':esc(savedAt(r))+' · '+esc(r.chip)+' · '+t('auditOK')+'<br>'}${esc(t(status))}</div>`;
    report.append(item);
   }
   el('matches').textContent=unit&&flashChip?matches:'—';
  };
  box.addEventListener('connectionchange',draw);draw();
  const note=document.createElement('p');note.textContent=t(rows.length?'auditHint':'backupEmpty');box.append(note);
 }catch(e){box.textContent=translateMessage(e)}
 if(!box.isConnected)return;
 const tools=document.createElement('div');tools.className='line';box.append(tools);
 instrumentButton(tools,t('backupMenu'),showBackups);
 instrumentButton(tools,t('rescanLink'),checkCopies);
}
