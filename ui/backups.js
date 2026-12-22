'use strict';
async function showBackups(){
 modal(t('backupMenu'),'<p>'+t('backupWhy')+'</p><div id="backupList">'+t('checking')+'</div>');
 const box=el('backupList');
 try{
  const {dir,rows}=await call('backups');
  if(!box.isConnected)return;
  const ready=!!socketKey&&connectedId?.startsWith('FM-1_');
  box.innerHTML='<div class="line"><button class="on" id="makeCopy">'+t('backupCreate')+'</button><button id="folder">'+t('backupFolder')+'</button></div><p class="digest">'+esc(dir)+'</p>'+
   (ready?'':'<p>'+t('normalMode')+'</p>')+(rows.length?'':'<p>'+t('backupEmpty')+'</p>');
  el('makeCopy').disabled=!ready;
  el('makeCopy').onclick=()=>readerDialog('backup',null,dir);
  el('folder').onclick=async()=>{
   try{if(await call('choose_folder'))showBackups()}catch(e){box.textContent=translateMessage(e)}
  };
  for(const row of rows){
   const item=document.createElement('div');item.className='stockRow';
   const mismatch=directChip&&unitKey&&row.unit!==unitKey;
   item.innerHTML='<div><strong>'+esc(row.file)+'</strong><small>'+esc(row.bad?t('badBackup'):mismatch?t('otherUnit'):row.chip+' · '+row.firmware)+'</small></div>';
   if(!row.bad){
    const digest=document.createElement('small');digest.className='digest';digest.textContent='SHA-256 '+row.sha;item.firstChild.append(digest);
    const review=document.createElement('button');review.textContent=t('reviewRestore');review.disabled=!ready||!!mismatch;
    review.onclick=()=>readerDialog('restore',row,dir);item.append(review);
   }
   box.append(item);
  }
 }catch(e){box.textContent=translateMessage(e)}
}
el('backups').onclick=showBackups;
