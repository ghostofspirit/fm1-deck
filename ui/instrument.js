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
const finishes=['lagoon','amber','iris','graphite'];
function passportFinish(){
 try{
  const saved=localStorage.getItem('deck.finish');
  if(finishes.includes(saved))return saved;
 }catch{}
 return finishes[0];
}
function paintFinish(box,id){
 if(!finishes.includes(id)||box.dataset.finish===id)return;
 const photo=box.querySelector('.instrumentPhoto');
 if(photo.naturalWidth&&matchMedia('(prefers-reduced-motion: no-preference)').matches){
  const previous=photo.cloneNode();
  previous.classList.add('previousFinish');
  photo.after(previous);
  previous.animate([{opacity:1},{opacity:0}],{duration:280,easing:'ease-out'}).onfinish=()=>previous.remove();
 }
 box.dataset.finish=id;
 photo.src='fm1-'+id+'.webp';
 box.querySelector('.finishName').textContent=t(id);
 for(const button of box.querySelectorAll('[data-color]'))
  button.setAttribute('aria-pressed',String(button.dataset.color===id));
}
function passportIcon(name){
 const paths={
  close:'M6 6l12 12M6 18 18 6',
  arrow:'m9 6 6 6-6 6',
  create:'M12 3v18M3 12h18',
  archive:'M3 7v12a1 1 0 0 0 1 1h16a1 1 0 0 0 1-1V8H3V5a1 1 0 0 1 1-1h5l3 3h8a1 1 0 0 1 1 1M9 12h6',
  pulse:'M2 12h5l3-9 4 18 3-9h5',
  projects:'M3 10v4m4-8v12m5-15v18m5-13v8m4-6v4',
  states:'m2 7 10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5',
  history:'M3 4v5h5M3 9a9 9 0 1 1 0 6M12 7v5l3 2'
 };
 return '<svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>';
}
function passportWaves(){
 const paths=Array.from({length:18},(_,i)=>
  '<path d="M0 '+(256+i*4)+' C290 '+(248-i*10)+' 297 '+(14+i*18)+' 550 '+(141+i*10)+' S870 '+(407-i*15)+' 1100 '+(10+i*8)+'"/>');
 return '<svg class="soundlines" viewBox="0 0 1100 360" preserveAspectRatio="none" aria-hidden="true">'+paths.join('')+'</svg>';
}
function passportCover(box,live,f){
 const title=activeProfile?.name||'FM-1';
 const model=title.toUpperCase()==='FM-1'?'M-VAVE':'M-VAVE FM-1';
 const status=live?t('connected')+connectedId:t('deviceOffline');
 const chip=(flashChip||t('notRead'))+(activeProfile&&!directChip?' · '+t('fromProfile'):'');
 const size=title.length>16?'long':title.length>6?'medium':'';
 box.innerHTML=`
  <div class="studio">
   ${passportWaves()}
   <div class="identity">
    <div class="maker">${model}<span>/</span>${t('passportTitle')}</div>
    <h2 class="${size}">${esc(title)}</h2>
    <div class="deviceLink${live?' live':''}">${esc(status)}</div>
    <div class="instrumentInfo">
     <div><small>${t('runningFirmware')}</small><div>${esc(live?currentTitle():'—')}</div></div>
     <button id="passportChip"><small>Flash ID</small><span>${esc(chip)}${passportIcon('arrow')}</span></button>
    </div>
    <div class="finishes" role="group" aria-label="${t('bodyColor')}"><span class="finishName"></span></div>
   </div>
   <div class="photoStage"><img class="instrumentPhoto" alt="" draggable="false"></div>
  </div>
  <div class="synthTools" id="synthActions"></div><div id="liveInfo" role="status"></div>
  <div class="passportLog">
   <div><h3>${passportIcon('states')}${t('states')}</h3><div id="states"></div></div>
   <div><h3>${passportIcon('history')}${t('recentActions')}</h3><div id="activity"></div></div>
  </div>`;
 el('passportChip').onclick=()=>chipPanel();
 const palette=box.querySelector('.finishes');
 for(const id of finishes){
  const button=document.createElement('button');
  button.dataset.color=id;
  button.title=t('bodyColor')+' · '+t(id);
  button.setAttribute('aria-label',t(id));
  button.onclick=()=>{
   paintFinish(box,id);
   try{localStorage.setItem('deck.finish',id)}
   catch{el('liveInfo').textContent=t('finishStorage')}
  };
  palette.insertBefore(button,palette.lastElementChild);
 }
 paintFinish(box,passportFinish());
 if(live&&f&&hasUpdate(f))
  instrumentButton(box.querySelector('.instrumentInfo'),t('updateNow')+' → '+f.version,()=>f.stock?showFactory():show(f),true);
}
function passportTools(box,live,socket,identity){
 const tools=el('synthActions');
 function tool(icon,label,handler,primary=false){
  const button=instrumentButton(tools,t(label),handler,primary);
  button.insertAdjacentHTML('afterbegin',passportIcon(icon));
  return button;
 }
 if(live)tool('create','backupCreate',async()=>{
  try{
   const {dir}=await call('backups');
   if(box.isConnected&&socket===socketKey&&identity===connectedId&&!dialog.open)readerDialog('backup',null,dir);
  }catch(e){if(box.isConnected)el('liveInfo').textContent=translateMessage(e)}
 },true);
 tool('archive','backupMenu',showBackups);
 if(live&&feluccaLiveAvailable()){
  const info=el('liveInfo');
  const check=tool('projects','liveProjects',async()=>{
   check.disabled=true;
   try{await readProjects(info)}finally{check.disabled=false}
  });
  check.id='liveProjects';
 }
 tool('pulse','recovery',diagnostics,!live).id='recovery';
}
async function showInstrument(){
 const key=unitKey||activeProfile?.unit||'',socket=socketKey,identity=connectedId;
 const live=!!(socket&&identity?.startsWith('FM-1_'));
 const page=el('devicePage'),box=document.createElement('div');
 const prevFocus=page.contains(document.activeElement)?document.activeElement.id:'';
 const scroll=page.open?page.scrollTop:0;
 const close=document.createElement('button');
 close.id='closePassport';close.title=t('close');close.setAttribute('aria-label',t('close'));
 close.innerHTML=passportIcon('close');close.onclick=()=>page.close();
 box.id='instrument';
 page.replaceChildren(close,box);page.setAttribute('aria-label',t('passportTitle'));
 passportCover(box,live,currentRelease());
 passportTools(box,live,socket,identity);
 if(!page.open)page.showModal();
 else if(document.hasFocus())(el(prevFocus)||close).focus({preventScroll:true});
 const states=el('states'),activity=el('activity');
 let rows=[],dir='',error='';
 try{({rows,dir}=await call('backups'))}
 catch(e){error=translateMessage(e)}
 if(!page.open||!box.isConnected||socket!==socketKey||identity!==connectedId)return;
 const latest=recentSnapshots(rows,key);
 if(error||!latest.length){
  const help=document.createElement('p');
  help.textContent=error||t(key?'noSnapshots':'noUnit');states.append(help);
 }
 for(const row of latest){
  const entry=document.createElement('div');entry.className='stateRow';
  entry.innerHTML='<div><b>'+esc(row.firmware)+'</b><small>'+esc(savedAt(row))+'</small></div>';
  if(live&&fitsSynth(row,key,flashChip))instrumentButton(entry,t(row.firmware.replace(/ v/i,' ').toLowerCase()===currentTitle().toLowerCase()?'reviewRestore':'resumeState'),()=>readerDialog('restore',row,dir));
  states.append(entry);
 }
 if(latest.length)states.insertAdjacentHTML('beforeend','<details><summary>'+t('restoreHelp')+'</summary><p>'+t('switchHelp')+'</p></details>');
 const actionsLog=historyRows().filter(e=>!key||e.unit===key||!e.unit);
 if(!actionsLog.length){const p=document.createElement('p');p.textContent=t('noActivity');activity.append(p)}
 for(const e of actionsLog){
  const row=document.createElement('div');row.className='stateRow';
  const date=new Date(e.time).toLocaleString(language==='ru'?'ru-RU':'en-GB');
  const label=e.from===e.to?e.from:[e.from,e.to].filter(Boolean).join(' → ');
  row.innerHTML='<div><small>'+esc(date)+(!e.unit?' · '+t('unlinked'):'')+'</small><b>'+t(e.action)+'</b> '+esc(label)+'</div>';
  const before=matchingCopy(e,rows,key);
  if(live&&before&&['installed','restored'].includes(e.action))instrumentButton(row,t('rollback'),()=>readerDialog('restore',before,dir));
  activity.append(row);
 }
 page.scrollTop=scroll;
}
el('devicePage').onclose=()=>{if(!el('devicePage').open)el('devicePage').replaceChildren()};
el('passport').onclick=showInstrument;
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
function differentProjects(record,state){
 const projects=record.content?.projects,crc=state.checksums;
 if(!Array.isArray(crc)||crc.length!==4||!Array.isArray(projects)||projects.length!==4)return null;
 const valid=n=>Number.isInteger(n)&&n>=0&&n<=0xffffffff;
 if(projects.some(p=>p!==null&&!valid(p?.crc))||crc.some(n=>n!==null&&!valid(n)))return null;
 return projects.flatMap((p,i)=>(p?.crc??null)===crc[i]?[]:[slotLetter(i)]);
}
// Compare only saved A–D and U01–U32. Felucca's live project is not the
// autosave on flash, and its settings and samples are outside this preview.
function restoreChanges(record,state){
 const result={add:[],replace:[],remove:[],unknown:[]};
 const classify=(label,from,to)=>{
  if(from!==to)result[from===null?'add':to===null?'remove':'replace'].push(label);
 };
 if(differentProjects(record,state)===null)result.unknown.push('A–D');
 else record.content.projects.forEach((p,i)=>classify(slotLetter(i),state.checksums[i],p?.crc??null));
 const digest=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
 const list=record.content?.presets;
 if(record.content?.partial!==false||!Array.isArray(list)||!Array.isArray(state.presets)||state.presets.length!==32||
    state.presets.some(v=>v!==null&&!digest(v))||
    list.some(p=>!Number.isInteger(p.slot)||p.slot<1||p.slot>32||!digest(p.digest))||
    new Set(list.map(p=>p.slot)).size!==list.length){
  result.unknown.push('U01–U32');
 }else{
  const target=new Map(list.map(p=>[p.slot,p.digest]));
  state.presets.forEach((v,i)=>classify('U'+String(i+1).padStart(2,'0'),v,target.get(i+1)??null));
 }
 return result;
}
function previewRestore(input,record,link){
 const area=document.createElement('details'),label=document.createElement('summary');
 area.className='checkArea';label.textContent=t('restoreChanges');area.append(label);
 const warning=document.createElement('p'),output=document.createElement('div');
 warning.textContent=t('checkStops');area.append(warning);
 const button=instrumentButton(area,t('checkNow'),async()=>{
  if(scanning||transferring||preparing)return;
  const reason=reportCanCheck(record,link);
  if(reason){output.textContent=t(reason);return}
  button.disabled=true;
  input.value='';input.oninput();input.disabled=true;
  try{
   const state=await readProjects(output,record,true);
   if(!state||!area.isConnected||liveComparison(record,state)==='liveVersionDiff')return;
   const changes=restoreChanges(record,state);
   const detail=document.createElement('div');detail.className='snapshotContents';
   for(const [key,slots] of Object.entries(changes)){
    if(!slots.length)continue;
    const line=document.createElement('div'),names=document.createElement('b');
    names.textContent=slots.join(', ');line.append(t('change_'+key),names);detail.append(line);
   }
   if(!detail.childElementCount)detail.textContent=t('vaultEqual');
   const note=document.createElement('p');note.textContent=t('previewLimit');
   output.replaceChildren(detail,note);
  }finally{button.disabled=input.disabled=false}
 });
 area.append(output);input.closest('label').before(area);
}
function projectHelp(box){
 const more=document.createElement('details'),label=document.createElement('summary'),steps=document.createElement('ol');
 label.textContent=t('saveProjectHelp');
 for(const key of ['projectStep1','projectStep2','projectStep3']){
  const li=document.createElement('li');li.textContent=t(key);steps.append(li);
 }
 more.append(label,steps);box.append(more);
}
async function readProjects(box,record=null,contents=false){
 const socket=socketKey,expected=connectedId;
 if(!feluccaLiveAvailable()){box.textContent=t('liveUnavailable');return}
 if(scanning){box.textContent=t('busy');return}
 scanning=true;box.setAttribute('role','status');box.textContent=t('checking');
 try{
  const state=await call(contents?'felucca_project_checksums':'felucca_status',{socket,expected});
  if(!box.isConnected)return;
  if(socket!==socketKey||expected!==connectedId){box.textContent=t('connectionChanged');return}
  const filled=state.used.map((used,i)=>used?slotLetter(i):'').filter(Boolean).join(', ');
  const info=document.createElement('p');
  const comparison=liveComparison(record,state);
  info.textContent='Felucca '+state.version+' · '+state.bpm+' BPM';
  if(comparison!=='liveSlotsDiff')info.textContent+=' · '+(filled?t('liveUsed',{slots:filled}):t('liveEmpty'));
  box.replaceChildren(info);
  if(!record)projectHelp(box);
  if(contents&&comparison!=='liveVersionDiff'){
   const diff=differentProjects(record,state);
   const detail=document.createElement('p');
   detail.textContent=diff===null?t('liveNoCompare'):diff.length?t('projectsDifferent',{slots:diff.join(', ')}):t('projectsEqual');
   box.append(detail);
   const changes=restoreChanges(record,state);
   const slots=[...changes.add,...changes.replace,...changes.remove].filter(k=>k.startsWith('U'));
   const presets=document.createElement('p');
   presets.textContent=t('userPresets')+' · '+(changes.unknown.includes('U01–U32')?t('unreadable'):slots.length?t('vaultDiff')+' '+slots.join(', '):t('vaultSame'));
   box.append(presets);
  }else if(comparison){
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
 const compare=document.createElement('details');
 const label=document.createElement('summary'),warning=document.createElement('p');
 label.textContent=t('checkContents');warning.textContent=t('checkStops');
 compare.append(label,warning);
 const verifyNow=instrumentButton(compare,t('checkNow'),async()=>{
  if(scanning||transferring||preparing)return;
  compare.open=false;
  await verify(true);
 });
 compare.hidden=true;
 area.append(live,hint,compare);
 box.append(area);
 const cached=cachedSlots(previous,record);
 const generation=prev;
 let sawChange=false;
 async function verify(contents=false){
  if(!area.isConnected||check.disabled)return;
  check.disabled=verifyNow.disabled=true;
  try{
   hint.hidden=compare.hidden=true;
   const reason=reportCanCheck(record,link);
   if(reason){live.textContent=t(reason);return}
   const state=await readProjects(live,record,contents);
   if(!state||!area.isConnected)return;
   const comparison=liveComparison(record,state);
   compare.hidden=['liveVersionDiff','liveNoCompare'].includes(comparison);
   // Only give power-off instructions on a successfully completed restore.
   // An arbitrary backup comparison is never evidence of a recent write.
   if(!previous||comparison==='liveVersionDiff')return;
   const diff=contents?differentProjects(record,state):null;
   const stale=diff?diff.length>0:comparison==='liveSlotsDiff';
   const sameOccupancy=!diff&&cached.length&&!sawChange&&comparison!=='liveNoCompare';
   hint.hidden=!(stale||sameOccupancy);
   if(!hint.hidden){
    const title=document.createElement('b');
    title.textContent=t(sawChange?'checkOnDevice':'coldTitle');
    const text=document.createElement('p');
    text.textContent=t(sawChange?'coldStillDifferent':'coldSteps');
    hint.replaceChildren(title,text);
   }
  }finally{check.disabled=verifyNow.disabled=false}
 }
 box.addEventListener('connectionchange',()=>{
  sawChange=sawChange||generation!==prev;
  if(!connectedId){
   compare.hidden=true;live.textContent=t('reconnectForCheck');
   hint.hidden=true;
   return;
  }
  verify();
 });
 return verify;
}
