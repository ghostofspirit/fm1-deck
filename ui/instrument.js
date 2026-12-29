'use strict';
// This journal records observed outcomes. Files found on disk are snapshots,
// never evidence of a past installation. No raw device serials are stored.
const historyKey='deck.history.v1';
function historyRows(){
 try{
  const log=JSON.parse(localStorage.getItem(historyKey)||'[]');
  return Array.isArray(log)?log.filter(e=>e&&['installed','restored','unchanged','captured','incomplete'].includes(e.action)&&Number.isFinite(e.time)).slice(0,200):[];
 }catch{return []}
}
function recordAction(action,from,to,saved=null,unit=''){
 const e={action,from,to,time:Date.now(),unit:saved?.unit||unit||'',file:saved?.file,sha:saved?.sha};
 try{localStorage.setItem(historyKey,JSON.stringify([e,...historyRows()].slice(0,200)))}
 catch{el('feedback').textContent=t('historyStorage')}
}
function matchingCopy(event,rows,unit){
 if(!event.file||!event.sha||!event.unit||event.unit!==unit)return null;
 return rows.find(r=>!r.bad&&r.file===event.file&&r.sha===event.sha&&r.unit===unit)||null;
}
function recentSnapshots(rows,unit){
 const states=new Map();
 for(const row of rows){
  if(row.bad||!unit||row.unit!==unit)continue;
  const key=String(row.firmware||'').trim().toLowerCase();
  if(!key||key==='unknown'||key==='none')continue;
  if(!states.has(key))states.set(key,row);
 }
 return [...states.values()];
}
function currentTitle(){
 const f=currentRelease(),version=f&&currentVersion(f);
 return f&&version?f.name+' '+version:connectedId||t('deviceOffline');
}
function instrumentButton(container,label,handler,primary=false){
 const btn=document.createElement('button');btn.textContent=label;btn.onclick=handler;
 if(primary)btn.className='on';
 container.append(btn);return btn;
}
async function showInstrument(){
 const key=unitKey||activeProfile?.unit||'',socket=socketKey,identity=connectedId;
 const live=!!(socket&&identity?.startsWith('FM-1_'));
 const f=currentRelease();
 modal(t('instrument'),'<div id="instrument"></div>');
 const box=el('instrument');
 const profile=activeProfile?.name||'M-VAVE FM-1';
 box.innerHTML='<div class="synthCard"><small>'+esc(live?t('connected')+identity:t('deviceOffline'))+'</small><h2>'+esc(profile)+'</h2>'+
 '<p>'+esc(live?currentTitle():t('normalMode'))+'</p><div class="line" id="synthActions"></div></div>'+
 '<div class="line synthTools"></div><div id="states"></div><div id="activity"></div>';
 const actions=el('synthActions');
 instrumentButton(actions,'Flash ID · '+(flashChip||t('notRead'))+(activeProfile&&!directChip?' · '+t('fromProfile'):''),()=>chipPanel());
 if(f&&hasUpdate(f))instrumentButton(actions,t('updateNow')+' → '+f.version,()=>f.stock?showFactory():show(f),true);
 if(live&&feluccaLiveAvailable()){
  const info=document.createElement('div');actions.after(info);
  const check=instrumentButton(actions,t('liveProjects'),async()=>{
   check.disabled=true;
   try{await readProjects(info)}finally{check.disabled=false}
  });
  check.id='liveProjects'; info.id='liveInfo';
 }
 const tools=box.querySelector('.synthTools');
 instrumentButton(tools,t('backupMenu'),showBackups);
 instrumentButton(tools,t('diagnostics'),diagnostics);
 if(live)instrumentButton(tools,t('backupCreate'),async()=>{
  try{const dir=(await call('backups')).dir;if(box.isConnected&&socket===socketKey)readerDialog('backup',null,dir)}
  catch(e){if(box.isConnected)el('states').textContent=translateMessage(e)}
 });
 let rows=[],dir='';
 try{({rows,dir}=await call('backups'))}
 catch(e){if(box.isConnected)el('states').textContent=translateMessage(e)}
 if(!box.isConnected||socket!==socketKey||identity!==connectedId)return;
 const states=el('states'),activity=el('activity');
 const latest=recentSnapshots(rows,key);
 const heading=document.createElement('h3');heading.textContent=t('states');states.append(heading);
 const help=document.createElement('p');
 help.textContent=!key?t('noUnit'):latest.length?t('switchHelp'):t('noSnapshots');states.append(help);
 for(const row of latest){
  const entry=document.createElement('div');entry.className='stateRow';
  entry.innerHTML='<div><b>'+esc(row.firmware)+'</b><small>'+esc(savedAt(row))+'</small></div>';
  if(live)instrumentButton(entry,t('reviewRestore'),()=>readerDialog('restore',row,dir));
  states.append(entry);
 }
 activity.innerHTML='<h3>'+t('recentActions')+'</h3>';
 const actionsLog=historyRows().filter(e=>!key||e.unit===key||!e.unit);
 if(!actionsLog.length){const p=document.createElement('p');p.textContent=t('noActivity');activity.append(p)}
 for(const e of actionsLog){
  const row=document.createElement('div');row.className='stateRow';
  const date=new Date(e.time).toLocaleString(language==='ru'?'ru-RU':'en-GB');
  const label=[e.from,e.to].filter(Boolean).join(' → ');
  row.innerHTML='<div><small>'+esc(date)+' · '+t(e.action)+(!e.unit?' · '+t('unlinked'):'')+'</small>'+esc(label)+'</div>';
  const before=matchingCopy(e,rows,key);
  if(live&&before&&['installed','restored'].includes(e.action))instrumentButton(row,t('rollback'),()=>readerDialog('restore',before,dir));
  activity.append(row);
 }
}
el('passport').onclick=showInstrument;
async function diagnostics(){
 modal(t('diagnostics'),'<div id="report" role="status">'+t('checking')+'</div>');
 const box=el('report');
 try{
  const result=await call('connection_report');
  if(!box.isConnected)return;
  const midi=connectedId?.startsWith('FM-1_');
  const label=result.loaders>1?'severalLoaders':result.loaders?'loaderFound':midi?'normalLink':connectedId?.startsWith('ota-')?'bootExit':'missingLink';
  box.innerHTML='<p>'+t('passive')+'</p><div class="snapshotContents">'+
   '<div><span>MIDI</span><b>'+esc(connectedId||t('notRead'))+'</b></div>'+
   '<div><span>'+t('usbLoader')+'</span><b>'+result.loaders+'</b></div>'+
   '<div><span>M-Flasher · '+(result.flatpak?'Flatpak':'Linux')+'</span><b>'+t(result.reader?'available':'notRead')+'</b></div></div>'+
   '<p>'+t(label)+'</p>'+(result.loaders>result.available||!result.reader?'<p>'+t(result.flatpak?'usbAccess':'readerAccess')+'</p>':'')+
   '<p>'+t('interrupted')+'</p><div class="line"></div>';
  const buttons=box.querySelector('.line');
  instrumentButton(buttons,t('rescanLink'),async()=>{await scan(true);if(box.isConnected)diagnostics()},true);
  if(midi&&!result.loaders)instrumentButton(buttons,t('backupMenu'),showBackups);
  buttons.insertAdjacentHTML('beforeend',link('https://github.com/jvitkauskas/m-flasher',t('readerGuide')));
 }catch(err){box.textContent=translateMessage(err)}
}

// Live MIDI checks are intentionally limited to Felucca's read-only queries.
// Occupancy and tempo are separate from the flash verification result.
function slotLetter(i){return 'ABCD'[i]}
function feluccaLiveAvailable(){
 return !!socketKey&&connectedId?.startsWith('FM-1_')&&/^1\.8\.[56]$/.test(installedVersion)&&/felucca/i.test((prev||'').split('|')[0]);
}
function liveComparison(record,state){
 if(!record)return '';
 if(String(record.firmware).toLowerCase()!=='felucca v'+state.version)return 'liveVersionDiff';
 const projects=record.content?.projects;
 if(!Array.isArray(projects)||projects.length!==4||projects.some(p=>p?.unknown))return 'liveNoCompare';
 if(projects.some((p,i)=>!!p!==state.used[i]))return 'liveSlotsDiff';
 if(!record.content.autosave?.bpm)return 'liveSlotsOnly';
 return state.bpm===record.content.autosave.bpm?'liveMatch':'liveTempoDiff';
}
async function readProjects(box,record=null){
 const socket=socketKey,expected=connectedId;
 if(!feluccaLiveAvailable()){box.textContent=t('liveUnavailable');return}
 if(scanning){box.textContent=t('busy');return}
 scanning=true;box.setAttribute('role','status');box.textContent=t('checking');
 try{
  const state=await call('felucca_status',{socket,expected});
  if(!box.isConnected)return;
  if(socket!==socketKey||expected!==connectedId){box.textContent=t('connectionChanged');return}
  const filled=state.used.map((used,i)=>used?slotLetter(i):'').filter(Boolean).join(', ');
  const info=document.createElement('p');
  const comparison=liveComparison(record,state);
  info.textContent='Felucca '+state.version+' · '+state.bpm+' BPM';
  if(comparison!=='liveSlotsDiff')info.textContent+=' · '+(filled?t('liveUsed',{slots:filled}):t('liveEmpty'));
  box.replaceChildren(info);
  if(comparison){
   const projects=record.content?.projects;
   if(comparison==='liveSlotsDiff'){
    const detail=document.createElement('div');detail.className='snapshotContents';
    for(const [label,used] of [['backupSlots',projects.map(Boolean)],['currentSlots',state.used]]){
     const line=document.createElement('div'),slots=document.createElement('b');
     slots.textContent=slotList(used);line.append(t(label),slots);detail.append(line);
    }
    box.append(detail);
   }
   const note=document.createElement('p');
   note.textContent=t(comparison);box.append(note);
  }
  return state;
 }catch(e){if(box.isConnected)box.textContent=t('liveUnavailable')+' '+translateMessage(e)}
 finally{scanning=false}
}

// ED_PROJECT reports Felucca's RAM slots. Valid RAM records survive a soft
// restart, even if a different project was restored to the same flash slot.
function cachedSlots(before,after){
 const source=before?.content?.projects,target=after?.content?.projects;
 if(!source||!target)return [];
 return source.flatMap((p,i)=>{
  if(!p||p.unknown||target[i]?.unknown)return [];
  return !target[i]||p.crc!==target[i].crc?[slotLetter(i)]:[];
 });
}
function slotList(used){
 const slots=used.map((flag,i)=>flag?slotLetter(i):'').filter(Boolean);
 return slots.length?slots.join(', '):t('slotEmpty');
}
function reportCanCheck(record,link){
 if(!connectedId)return 'connect';
 if(link.socket&&link.socket!==socketKey||link.serial&&serialKey&&link.serial!==serialKey)return 'connectionChanged';
 const known=unitKey||activeProfile?.unit;
 if(known&&known!==record.unit||directChip&&directChip!==record.chip)return 'otherUnit';
 if(!feluccaLiveAvailable())return 'liveUnavailable';
 return '';
}
function makeCheckPanel(box,record,link,previous=null){
 const area=document.createElement('div');area.className='checkArea';
 const live=document.createElement('div');live.setAttribute('role','status');
 const hint=document.createElement('div');hint.className='coldHelp';hint.hidden=true;
 const check=instrumentButton(area,t('compareLive'),async()=>{
  if(scanning||transferring||preparing)return;
  await verify();
 });
 area.append(live,hint);
 box.append(area);
 const cached=cachedSlots(previous,record);
 const generation=prev;
 let sawChange=false;
 async function verify(){
  if(!area.isConnected||check.disabled)return;
  check.disabled=true;
  try{
   hint.hidden=true;
   const reason=reportCanCheck(record,link);
   if(reason){live.textContent=t(reason);return}
   const state=await readProjects(live,record);
   if(!state||!area.isConnected)return;
   const comparison=liveComparison(record,state);
   // Only give power-off instructions on a successfully completed restore.
   // An arbitrary backup comparison is never evidence of a recent write.
   if(!previous||comparison==='liveVersionDiff')return;
   const stale=comparison==='liveSlotsDiff';
   const sameOccupancy=cached.length&&!sawChange&&comparison!=='liveNoCompare';
   hint.hidden=!(stale||sameOccupancy);
   if(!hint.hidden){
    const title=document.createElement('b');
    title.textContent=t(sawChange?'checkOnDevice':'coldTitle');
    const text=document.createElement('p');
    text.textContent=t(sawChange?'coldStillDifferent':'coldSteps');
    hint.replaceChildren(title,text);
   }
  }finally{check.disabled=false}
 }
 box.addEventListener('connectionchange',()=>{
  sawChange=sawChange||generation!==prev;
  if(!connectedId){
   live.textContent=t('reconnectForCheck');
   hint.hidden=true;
   return;
  }
  verify();
 });
 return verify;
}
