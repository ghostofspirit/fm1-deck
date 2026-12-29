'use strict';
Object.assign(messages,{
 resumeState:['Вернуться','Resume'],
 savedMusic:['Вернуть вместе с проектами?','Bring your projects back too?'],
 useState:['Вернуть сохранённое состояние','Restore saved state'],
 newInstall:['Установить только прошивку','Install firmware only'],
 saveFirst:['1. Сохраним текущее состояние','1. Save current state'],
 loadNext:['2. Вернём прошивку и проекты','2. Bring back firmware and projects'],
 saveHint:['Сначала сохраните проект на FM-1. Перед восстановлением Deck сделает проверенную копию текущей памяти.','Save your project on the FM-1 first. Deck will create and verify a fresh backup before restoring.'],
 installHint:['Установка без возврата проектов из копии. На следующем шаге можно проверить файл и параметры записи.','Install without restoring projects from the backup. Review the file and write options in the next step.'],
 recovery:['Восстановление','Recovery'],
 recoveryTitle:['Помощь с восстановлением','Recovery assistant'],
 recoveryLink:['Подключение','Connection'], recoveryBackup:['Копия','Backup'], recoveryReview:['Проверка','Review'],
 recoveryChoose:['Выбрать копию','Choose backup'],
 recoveryPick:['Выберите проверенную копию этого синта. Перед записью вы увидите её содержимое и сможете отменить восстановление.','Choose a verified backup for this synth. Review its contents before deciding whether to restore.'],
 recoveryEmpty:['В этой папке нет проверенных копий для данного FM-1. Выберите другую папку с вашими файлами .bin и .json.','No verified backups for this FM-1 in this folder. Select another folder containing your .bin and .json files.'],
 recoveryProfile:['Сначала определите Flash ID и сохраните профиль этого синта, чтобы отобрать его копии.','Read the Flash ID and save this synth’s profile first to match its backups.'],
 recoveryAgain:['← К подключению','← Back to connection'],
 recoveryOta:['Ответил MIDI-загрузчик. Если запись завершена и в меню есть Boot app, выберите его и проверьте подключение снова. После сбоя записи оставьте питание включённым.','The MIDI loader responded. If writing finished and the menu offers Boot app, select it and recheck. Keep power connected after an interrupted write.'],
 recoveryMore:['Сведения о подключении','Connection details'],
 recoveryStop:['Пока оставьте питание и USB подключёнными.','Keep power and USB connected for now.'],
 recoveryRead:['Определить Flash ID','Read Flash ID']
});
function releaseLabel(name,version){
 const v=String(version||'').trim().match(/^v?(\d+(?:\.\d+){0,3})$/i);
 if(!v||!name)return '';
 return (name.trim().toLowerCase()+' '+v[1]);
}
function snapshotMatches(r,f){
 if(f.stock)return !!f.product&&r.firmware===f.product;
 const parsed=/^(.+?)\s+v?(\d+(?:\.\d+){0,3})$/i.exec(r.firmware||'');
 return !!(parsed&&releaseLabel(parsed[1],parsed[2])===releaseLabel(f.name,f.version));
}
function fitsSynth(r,unit,chip){
 return !!unit&&!!r.sha&&!r.bad&&r.unit===unit&&(!chip||r.chip===chip);
}
async function offerState(f,offline,token){
 const unit=unitKey||activeProfile?.unit,socket=socketKey,identity=connectedId;
 if(!unit||!socket||!identity?.startsWith('FM-1_')||!releaseLabel(f.name,f.version))return false;
 const active=currentRelease();
 if(active&&f.id===active.id&&releaseLabel(f.name,currentVersion(active))===releaseLabel(f.name,f.version))return false;
 const {rows,dir}=await call('backups');
 if(!dialog.open||token!==flow)return true;
 const copy=rows.find(r=>fitsSynth(r,unit,flashChip)&&snapshotMatches(r,f));
 if(!copy)return false;
 preparing=false;
 const valid=()=>socket===socketKey&&identity===connectedId&&unit===(unitKey||activeProfile?.unit);
 if(!valid()){modal(t('resumeState'),'<p>'+t('connectionChanged')+'</p>');return true}
 modal(t('savedMusic'),'<div class="stateChoice"><small>'+t('saveFirst')+'</small><h3>'+esc(currentTitle())+'</h3><p>'+t('saveHint')+'</p><small>'+t('loadNext')+'</small><h3>'+esc(copy.firmware)+'</h3><p>'+esc(savedAt(copy))+'</p><button class="on" id="resume">'+t('useState')+'</button></div><p>'+t('installHint')+'</p><button id="cleanInstall">'+t('newInstall')+'</button>');
 el('resume').onclick=()=>valid()?readerDialog('restore',copy,dir):diagnostics();
 el('cleanInstall').onclick=()=>valid()?prepareFlash(f,null,offline,true):diagnostics();
 return true;
}
function recoveryProgress(step){
 return '<div class="recoverSteps">'+['recoveryLink','recoveryBackup','recoveryReview'].map((key,i)=>'<span '+(i===step?'aria-current="step"':'')+'>'+(i<step?'✓':i+1)+' · '+t(key)+'</span>').join('')+'</div>';
}
async function diagnostics(){
 modal(t('recoveryTitle'),recoveryProgress(0)+'<div id="report" role="status">'+t('checking')+'</div>');
 const box=el('report');
 try{
  await scan(true);
  if(!box.isConnected)return;
  const r=await call('connection_report');
  if(!box.isConnected)return;
  const midi=connectedId?.startsWith('FM-1_')&&socketKey;
  const label=r.loaders>1?'severalLoaders':r.loaders?'loaderFound':midi?'normalLink':connectedId?.startsWith('ota-')?'recoveryOta':'missingLink';
  const unit=unitKey||activeProfile?.unit;
  const linked=midi&&!r.loaders&&r.reader;
  const socket=socketKey,identity=connectedId;
  box.innerHTML=(r.loaders?'<b>'+t('recoveryStop')+'</b>':'')+'<p>'+t(label)+'</p>'+
    (linked&&!unit?'<p>'+t('recoveryProfile')+'</p>':'')+
    (r.loaders>r.available||!r.reader?'<p>'+t(r.flatpak?'usbAccess':'readerAccess')+'</p>':'')+
    '<div class="line"></div><details class="proof" '+(!linked?'open':'')+'><summary>'+t('recoveryMore')+'</summary><div class="snapshotContents">'+
    '<div><span>MIDI</span><b>'+esc(connectedId||t('notRead'))+'</b></div>'+
    '<div><span>'+t('usbLoader')+'</span><b>'+r.loaders+'</b></div>'+
    '<div><span>M-Flasher · '+(r.flatpak?'Flatpak':'Linux')+'</span><b>'+t(r.reader?'available':'notRead')+'</b></div></div><p>'+t('passive')+'</p></details>'+
    '<p>'+t('interrupted')+'</p>'+link('https://github.com/jvitkauskas/m-flasher',t('readerGuide'));
  const buttons=box.querySelector('.line');
  if(linked)instrumentButton(buttons,t(unit?'recoveryChoose':'recoveryRead'),()=>unit?chooseRecovery(unit,socket,identity):chipPanel(),true).id='chooseRecovery';
  instrumentButton(buttons,t('rescanLink'),diagnostics,!linked);
 }catch(e){if(box.isConnected){box.textContent=translateMessage(e);instrumentButton(box,t('rescanLink'),diagnostics)}}
}
async function chooseRecovery(unit,socket,identity){
 const connected=()=>unit===(unitKey||activeProfile?.unit)&&socket===socketKey&&identity===connectedId;
 if(!connected())return diagnostics();
 modal(t('recoveryTitle'),recoveryProgress(1)+'<div id="rescueList" role="status">'+t('checking')+'</div>');
 const box=el('rescueList');
 try{
  const {rows,dir}=await call('backups');
  if(!box.isConnected)return;
  if(!connected())return diagnostics();
  const candidates=rows.filter(r=>fitsSynth(r,unit,flashChip));
  box.innerHTML='<p>'+t(candidates.length?'recoveryPick':'recoveryEmpty')+'</p>';
  for(const copy of candidates){
   const row=document.createElement('div');row.className='stateRow';
   row.innerHTML='<div><b>'+esc(copy.firmware)+'</b><small>'+esc(savedAt(copy))+'</small></div>';
   const review=instrumentButton(row,t('recoveryReview'),async()=>{
    if(!connected())return diagnostics();
    await readerDialog('restore',copy,dir);
    if(el('restoreConfirm')){
     dialog.firstElementChild.insertAdjacentHTML('afterend',recoveryProgress(2));
     el('backChip').onclick=()=>chooseRecovery(unit,socket,identity);
    }
   });
   review.setAttribute('aria-label',t('recoveryReview')+' '+copy.firmware+' '+savedAt(copy));
   box.append(row);
  }
  instrumentButton(box,t('backupFolder'),async()=>{
   try{if(await call('choose_folder')&&box.isConnected)chooseRecovery(unit,socket,identity)}
   catch(e){box.append(translateMessage(e))}
  });
 }catch(e){box.textContent=translateMessage(e)}
 instrumentButton(box,t('recoveryAgain'),diagnostics);
}
