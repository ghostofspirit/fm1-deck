'use strict';
function keepButton(f,compact=false){
 const r=hubRecord(f);
 const b=document.createElement('button');
 b.className='keepRelease';
 b.textContent=compact?'↓':t('keepRelease');
 b.title=t('keepRelease')+' · '+r.name+' '+r.version;
 b.setAttribute('aria-label',b.title);
 b.onclick=async()=>{
  if(b.disabled)return;
  b.disabled=true;b.textContent=t('download')+'…';
  const progress=new window.__TAURI__.core.Channel();
  progress.onmessage=m=>{
   if(!b.isConnected||!b.disabled)return;
   const [stage,pct]=m.split(':');
   b.textContent=t(stage==='catalog'?'checkingCatalog':stage==='verify'?'checking':'download')+
    (pct&&stage!=='archive'?' '+pct+'%':'');
  };
  try{
   await call('keep_release',{id:r.id,digest:r.sha256||'',version:r.version,progress});
   b.textContent='✓ '+t('library');
   b.onclick=showLibrary;
  }catch(e){
   b.textContent=t('tryAgain');
   if(staleRelease(e)){b.textContent=t('refreshCard');b.onclick=()=>refreshCard(f)}
   const note=document.createElement('p');note.textContent=translateMessage(e);b.after(note);
  }
  finally{b.disabled=false}
 };
 return b;
}
async function showLibrary(){
 modal(t('library'),'<p>'+t('libraryHelp')+'</p><div id="libraryRows">'+t('checking')+'</div>');
 const box=el('libraryRows');
 try{
  const rows=await call('list_releases');
  if(!box.isConnected)return;
  box.textContent=rows.length?'':t('libraryEmpty');
  for(const row of rows.sort((a,b)=>String(a.name).localeCompare(String(b.name))||String(b.version).localeCompare(String(a.version),undefined,{numeric:true}))){
   const entry=document.createElement('div');entry.className='stateRow';
   entry.innerHTML='<div><b>'+esc(row.bad?t('corruptRelease'):(row.id==='local-fwsc'?t('customLocal')+' · '+row.product:row.name+' '+row.version))+'</b>'+
     (row.bad?'':'<small>'+esc(row.product)+' · '+metric(row.size)+t('bytes')+'</small>')+
     '<details class="proof"><summary>SHA-256</summary><p class="digest">'+esc(row.sha256)+'</p></details></div>';
   if(!row.bad){
    if(!row.stock)instrumentButton(entry,t('play'),()=>openStudio({...row,savedOffline:true}));
    const blocked=restricted(row.product);
    if(!playerMode)instrumentButton(entry,blocked?t('blockedChip'):t('flash'),()=>prepareFlash(row,null,true),!blocked).disabled=!!blocked;
   }
   const remove=instrumentButton(entry,t('removeLocal'),()=>{
    remove.textContent=t('confirmRemove');
    remove.onclick=async()=>{
     remove.disabled=true;
     try{await call('forget_release',{digest:row.sha256});if(entry.isConnected)showLibrary()}
     catch(e){remove.disabled=false;remove.textContent=translateMessage(e)}
    };
   });
   box.append(entry);
  }
 }catch(e){if(box.isConnected)box.textContent=translateMessage(e)}
}
el('library').onclick=showLibrary;
