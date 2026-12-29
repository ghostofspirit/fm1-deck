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
  info.textContent='Felucca '+state.version+' · '+state.bpm+' BPM · '+(filled?t('liveUsed',{slots:filled}):t('liveEmpty'));
  box.replaceChildren(info);
  const comparison=liveComparison(record,state);
  if(comparison){
   const note=document.createElement('p');
   note.textContent=t(comparison);box.append(note);
  }
 }catch(e){if(box.isConnected)box.textContent=t('liveUnavailable')+' '+translateMessage(e)}
 finally{scanning=false}
}
