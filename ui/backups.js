'use strict';
function savedAt(row){
 const value=String(row.saved||'');
 const match=/^(\d{4})(\d\d)(\d\d)-(\d\d)(\d\d)(\d\d)$/.exec(value);
 if(!match)return row.file;
 const [,y,m,d,h,min,s]=match;
 return (language==='ru'?d+'.'+m+'.'+y:y+'-'+m+'-'+d)+' · '+h+':'+min+':'+s;
}
function backupContents(row){
 const c=row.content;
 if(!c)return '';
 const project=(title,p)=>'<div><span>'+esc(title)+'</span><b>'+(!p?t('slotEmpty'):p.unknown?t('unreadable'):(p.name?esc(p.name)+' · ':'')+p.bpm+' BPM')+'</b></div>';
 return '<div class="snapshotContents">'+project(t('autosave'),c.autosave)+c.projects.map((p,i)=>project(t('projectSlot')+' '+slotLetter(i),p)).join('')+
 '<div><span>'+t('userPresets')+'</span><b>'+c.presets.length+(c.partial?' · '+t('partialBank'):'')+'</b></div>'+
 c.presets.map(p=>'<div><span>U'+String(p.slot).padStart(2,'0')+'</span><b>'+esc(p.name)+'</b></div>').join('')+'</div>';
}
function snapshotDetail(row){
 return '<strong>'+esc(row.firmware)+'</strong><p>'+esc(savedAt(row))+' · '+esc(row.chip)+'</p>'+backupContents(row)+
 '<details class="proof"><summary>'+t('proof')+'</summary><p class="digest">'+esc(row.file)+'<br>SHA-256 '+esc(row.sha)+'</p></details>';
}
function backupRow(row,ready){
 const item=document.createElement('div');
 item.className='backupRow';
 const mismatch=!!(unitKey&&row.unit!==unitKey||directChip&&row.chip!==directChip);
 const head=document.createElement('div');
 head.className='line';
 head.innerHTML='<div><strong>'+esc(row.bad?row.file:row.firmware||row.file)+'</strong><small>'+esc(row.bad?t(row.reason||'badBackup'):savedAt(row)+' · '+row.chip)+'</small></div>';
 item.append(head);
 if(row.bad)return item;
 const details=document.createElement('details');
 details.innerHTML='<summary>'+t(row.content?'contents':'proof')+'</summary>'+backupContents(row)+'<p class="digest">'+esc(row.file)+'<br>SHA-256 '+esc(row.sha)+'</p>';
 if(row.content&&/^FELUCCA v1\.8\.[56]$/.test(row.firmware)){
  const tools=document.createElement('div');
  if(ready&&!mismatch&&feluccaLiveAvailable())makeCheckPanel(tools,row,{socket:socketKey,serial:serialKey});
  tools.append(exportPanel(row));
  details.insertBefore(tools,details.lastChild);
 }
 item.append(details);
 const review=document.createElement('button');
 review.textContent=t('reviewRestore');review.disabled=!ready||mismatch;
 review.onclick=()=>readerDialog('restore',row,row.dir);
 head.append(review);
 if(mismatch){const message=document.createElement('p');message.textContent=t('otherUnit');item.append(message)}
 return item;
}
async function showBackups(){
 modal(t('backupMenu'),'<p>'+t('backupWhy')+'</p><div id="backupList">'+t('checking')+'</div>');
 const box=el('backupList');
 try{
  const {dir,rows}=await call('backups');
  if(!box.isConnected)return;
  const ready=!!socketKey&&connectedId?.startsWith('FM-1_');
  box.innerHTML='<div class="line"><button class="on" id="makeCopy">'+t('backupCreate')+'</button><button id="folder">'+t('backupFolder')+'</button></div><p class="digest">'+esc(dir)+'</p>'+
   (ready?'':'<p>'+t('normalMode')+'</p>')+(rows.length?'':'<p>'+t('backupEmpty')+'</p>');
  instrumentButton(el('folder').parentElement,t('reviewAll'),checkCopies).id='checkCopies';
  el('makeCopy').disabled=!ready;
  el('makeCopy').onclick=()=>readerDialog('backup',null,dir);
  el('folder').onclick=async()=>{
   try{if(await call('choose_folder'))showBackups()}catch(e){if(box.isConnected)box.textContent=translateMessage(e)}
  };
  const groups=new Map();
  for(const row of rows){
   const key=row.bad?row.file:[row.unit,row.chip,row.sha].join('/');
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({...row,dir});
  }
  const usable=rows.filter(row=>!row.bad);
  if(usable.length>1||editableCopy(usable[0]))instrumentButton(el("folder").parentElement,t(usable.length>1?"vaultCompare":"vault"),()=>openVault(usable)).id="openVault";
  for(const [row,...duplicates] of groups.values()){
   const item=backupRow(row,ready);
   if(duplicates.length){
    const same=document.createElement('details');
    same.innerHTML='<summary>'+t('sameData',{n:duplicates.length})+'</summary>';
    for(const dup of duplicates)same.append(backupRow(dup,ready));
    item.append(same);
   }
   box.append(item);
  }
 }catch(e){box.textContent=translateMessage(e)}
}
el('backups').onclick=showBackups;
function exportPanel(row){
 const area=document.createElement('div');area.className='musicExport';
 const select=document.createElement('select');
 select.setAttribute('aria-label',t('activeSlot'));
 [row.content.autosave,...row.content.projects].forEach((project,i)=>{
  if(project?.bpm)select.add(new Option((i?t('projectSlot')+' '+slotLetter(i-1):t('autosave'))+' · '+project.bpm+' BPM',String(i)));
 });
 if(!select.options.length)return area;
 const intro=document.createElement('p');intro.textContent=t('exportInfo');
 const controls=document.createElement('div');controls.className='line';controls.append(select);
 const result=document.createElement('p');result.className='digest';result.setAttribute('role','status');
 const button=instrumentButton(controls,t('exportMusic'),async()=>{
  button.disabled=select.disabled=true;
  try{
   result.textContent=await call('export_music',{file:row.file,sha:row.sha,slot:Number(select.value)});
  }catch(e){result.textContent=translateMessage(e)}
  finally{button.disabled=select.disabled=false}
 });
 select.onchange=()=>result.textContent='';
 area.append(intro,controls,result);
 return area;
}

async function showRestoreReport(record,result,dir,link){
 const verified=t(result.sectors===0?'restoreSame':'restoreChecked',{n:result.sectors});
 modal(t('restoreReport'),'<div id="restoreReport"></div>');
 const box=el('restoreReport');
 box.innerHTML='<div class="synthCard"><small>'+esc(savedAt(record))+'</small><h2>'+esc(record.firmware)+'</h2><p>'+esc(verified)+'</p></div>';
 if(result.saved){
  const copy=document.createElement('details');copy.className='proof';
  const label=document.createElement('summary');label.textContent=t('beforeRestore')+' · '+savedAt(result.saved);
  const proof=document.createElement('p');proof.className='digest';
  proof.textContent=dir+'/'+result.saved.file+' · SHA-256 '+result.saved.sha;
  copy.append(label,proof);box.append(copy);
 }
 const supported=/^FELUCCA v1\.8\.[56]$/i.test(record.firmware);
 if(supported){
  const run=makeCheckPanel(box,record,link,result.saved);
  await run();
 }
}
