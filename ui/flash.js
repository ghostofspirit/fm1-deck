'use strict';
let preparing=false, flow=0;
const factoryReleases=['16','15','14','09'].map(v=>({id:'stock'+v,name:'M-VAVE FM-1',version:'V'+v,product:'FM-1_0'+v,stock:true}));
const hubRecord=f=>f.stock?f:hub.find(row=>row.id===f.id);
function canFlash(f){
 if(f.stock)return true;
 const r=hubRecord(f);
 return !f.editorOnly&&r?.chip==='new'&&r.beta===false&&!r.format&&!r.loader&&r.pkg?.endsWith('.fwsc')&&!!r.sha256;
}
el('factory').onclick=showFactory;
function restricted(product){
 return ['FM-1_009','FM-1_014'].includes(product)&&flashChip&&flashChip!=='0x856014';
}
function enterView(node){
 if(node?.animate&&matchMedia('(prefers-reduced-motion: no-preference)').matches){
  node.animate([{opacity:.55,transform:'translateY(5px)'},{opacity:1,transform:'translateY(0)'}],{duration:165,easing:'ease-out'});
 }
}
function modal(title,content){
 dialog.onkeydown=null;endSound();
 if(el("file"))document.body.append(el("file"));
 dialog.innerHTML='<div class="line"><strong>'+esc(title)+'</strong><button id="close">'+t('close')+'</button></div>'+content;
 if(!dialog.open)dialog.showModal();
 if(!transferring)enterView(dialog);
 dialog.scrollTop=0;
 el('close').onclick=()=>dialog.close();
 covers(dialog);
}
dialog.addEventListener('close',()=>{
 if(!dialog.open){dialog.onkeydown=null;endSound();if(el("file"))document.body.append(el("file"));flow++;preparing=false;dialog.replaceChildren();
  // Returning from profiles, backups or an operation may change the device and history.
  if(el('devicePage').open)showInstrument();
 }
});
dialog.oncancel=e=>{if(transferring)e.preventDefault()};
function showFactory(){
 modal(t('factory'),'<p>'+t('factoryDesc')+'</p>'+factoryReleases.map(f=>
  '<div class="stockRow"><div><strong>'+f.version+(f.product===connectedId?' · '+t('installedVersion'):hasUpdate(f)?' · '+t('newer'):'')+'</strong><small>'+t(f.id==='stock16'?'factoryLatest':f.id==='stock09'?'archive09':f.id==='stock14'?'legacy':'factoryOriginal')+' · '+f.product+(restricted(f.product)?' · '+t('blockedChip'):'')+'</small></div><button class="fileChoice">'+t('fileChoice')+'</button><button class="on webChoice">'+t('portalChoice')+'</button></div>'
 ).join('')+'<p>'+link('https://www.m-vave.com/product?id=fm-1',t('vendor')+' ↗')+'</p>');
 dialog.querySelectorAll('.stockRow').forEach((row,i)=>{
  const keep=keepButton(factoryReleases[i],true);row.append(keep);
  if(restricted(factoryReleases[i].product))row.querySelectorAll('button').forEach(b=>b.disabled=true);
  row.querySelector('.webChoice').onclick=()=>prepareFlash(factoryReleases[i]);
  row.querySelector('.fileChoice').onclick=()=>chooseFile(factoryReleases[i]);
 });
}
function show(f){
 const options=playerMode||f.editorOnly?'':('<div id="options" class="line">'+(canFlash(f)?'<button class="on" id="portal">'+t(hasUpdate(f)?'updateNow':'portalChoice')+'</button>':'')+'<button id="local">'+t('fileChoice')+'</button></div>');
 modal(f.name,'<p>'+maker(f)+' · '+esc(f.version)+' · '+esc(f.lic||genre(f))+'</p>'+versionBadge(f,true)+pic(f)+badge(f)+stats(f)+options+
  '<p id="notice">'+t(f.editorOnly?'notVerified':canFlash(f)?'explain':'unsupported')+'</p><p id="descriptionText">'+esc(f.what)+'</p><div class="line" id="detailTools"></div><div class="line">'+demo(f)+link(f.release,t('release'))+link(f.page||base+'#fw-'+encodeURIComponent(f.id),f.page?'FM1 Editor':'Hub')+'<button id="save" aria-label="'+t('favorite')+'">'+heart(f)+'</button></div>');
 detailTools(f);
 el('save').onclick=()=>{toggle(f);el('save').textContent=heart(f)};
 if(playerMode){el('notice').hidden=true;if(canFlash(f))el('detailTools').append(keepButton(f))}
 if(el('portal'))el('options').append(keepButton(f));
 if(el('portal'))el('portal').onclick=()=>prepareFlash(f);
 if(el('local'))el('local').onclick=()=>chooseFile(f);
}
function chooseFile(f=null){
 const file=el('file');
 file.value='';
 file.onchange=()=>{if(file.files[0])prepareFlash(f,file.files[0])};
 // Keep the file picker inside the active modal's interaction scope.
 if(dialog.open)dialog.append(file);
 file.click();
}
el('fromFile').onclick=()=>{
 modal(t('fromFile'),'<p>'+t('fileHelp')+'</p><button class="on" id="browse">'+t('browse')+' .fwsc</button>');
 el('browse').onclick=()=>chooseFile();
};
function progressStep(step,message){
 const bar=el('progress');
 bar.value=step;
 for(const [i,node] of [...el('steps').children].entries()){
  node.classList.toggle('active',i===step);
  node.classList.toggle('passed',i<step);
 }
 el('notice').textContent=translateMessage(message);
}
async function prepareFlash(f,file=null,offline=false,skipState=false){
 if(preparing||transferring)return;
 preparing=true;
 const token=++flow;
 const current=()=>dialog.open&&token===flow;
 const steps=[offline?'library':file?'localSource':'download','check','confirmation','writing','restart'];
 modal(f?f.name+' '+(f.version||''):t('fromFile'),
  '<div class="fileSource"></div><progress id="progress" max="5" value="0"></progress><div id="steps">'+steps.map(k=>'<span>'+t(k)+'</span>').join('')+'</div><p role="status" id="notice"></p><div id="approval"></div>');
 dialog.querySelector('.fileSource').textContent=offline?t('library'):file?file.name:f.stock?t('factoryTag'):'The Firmware Hub';
 const approval=el('approval');
 try{
  if(f&&!file&&!skipState){
   progressStep(0,t('checking'));
   if(await offerState(f,offline,token))return;
   if(!current())return;
  }
  let job;
  if(offline){
   progressStep(1,t('offlineMatch'));
   job=await call('prepare_saved',{digest:f.sha256});
  }else if(file){
   if(file.size>16000000)throw Error(t('tooBig'));
   progressStep(0,t('readFile'));
   const buf=await file.arrayBuffer();
   if(!current())return;
   progressStep(1,t('offlineMatch'));
   job=await call('prepare_file',new Uint8Array(buf),{headers:{'x-deck-id':f?.id||''}});
  }else{
   const record=hubRecord(f);
   const progress=new window.__TAURI__.core.Channel();
   progressStep(0,t(f.stock?'preparingStock':'checkingCatalog'));
   progress.onmessage=event=>{
    if(!current()||!preparing)return;
    if(/^(catalog|download):[0-9]+$/.test(event)){
     const [kind,pct]=event.split(':');
     progressStep(0,t(kind==='catalog'?'checkingCatalog':'startDownload')+' '+pct+'%');
     el('progress').value=kind==='catalog'?0:Number(pct)/100;
    }else if(event.startsWith('archive:')){
     const bytes=Number(event.split(':')[1]);
     progressStep(0,t('archiveDownload')+' · '+metric(bytes)+t('bytes'));
     el('progress').value=bytes/(4*1024*1024);
    }else progressStep(event==='verify'?1:0,t(event==='verify'?'checking':'startDownload'));
   };
   job=await call('prepare',{id:record.id,digest:record.sha256||'',version:record.version,progress});
  }
  if(!current())return;
  if(restricted(job.product))throw Error(t('blockedChip'));
  progressStep(2,(job.custom?t('structureOK'):t('verified'))+metric(job.size)+t('bytes'));
  if(job.custom){
   const info=document.createElement('p');
   info.className='digest';info.textContent=job.product+' · SHA-256 '+job.digest;
   approval.before(info);
  }
  if(job.issue){
   approval.textContent=job.name+' '+job.version+' · '+translateMessage(job.issue);
   return;
  }
  const currentFw=currentRelease();
  const actual=currentFw&&job.before===connectedId&&currentVersion(currentFw);
  const from=actual?currentFw.name+' '+actual:job.before;
  const to=job.custom?job.product:job.name+' '+job.version;
  job.from=from;job.to=to;
  approval.innerHTML='<strong>'+esc(from)+' → '+esc(to)+'</strong>'+
    (job.custom?'<label class="legacy"><input id="custom" type="checkbox"> '+t('trustFile')+'</label>':'')+
    '<div class="backupOption"><label class="legacy"><input id="autoBackup" type="checkbox" checked> '+t('autoCopy')+'</label><small id="backupHint">'+t('autoHelp')+'</small></div>'+
    '<p>'+t('risk')+(job.stock?' '+t('bootNotice'):'')+'</p>'+
    (job.product==='FM-1_009'&&!directChip?'<p>'+t('chipUnknown')+'</p><label>'+t('flashLabel')+'<input id="flashId" autocomplete="off" spellcheck="false" maxlength="8"></label>':'')+
    (job.legacy?'<label class="legacy"><input id="legacy" type="checkbox"> '+t('chipConfirm')+'</label>':'')+'<label id="wordPrompt" hidden>'+t('prompt')+'<input id="confirm" autocomplete="off" spellcheck="false"></label><button disabled id="write">'+t('write')+'</button>';
  if(f?.id==='jiant'&&job.before!==job.product&&!factoryReleases.some(v=>v.product===job.before)){
   const tip=document.createElement('p');tip.className='authorAdvice';tip.textContent=t('jiantAdvice')+' ';
   tip.insertAdjacentHTML('beforeend',link('https://juanjiant-bit.github.io/JIANT/',t('shopDocs')));
   approval.prepend(tip);
  }
  const input=el('confirm'),write=el('write');
  const copies=document.createElement('button');
  copies.textContent=t('backupFolder');
  copies.onclick=async()=>{
   copies.disabled=true;
   try{if(await call('choose_folder'))copies.textContent=t('folderChosen')}
   catch(err){el('notice').textContent=translateMessage(err)}
   finally{copies.disabled=false}
  };
  el('backupHint').after(copies);
  const backupBox=el('autoBackup');
  const update=actual&&!job.custom&&currentFw.product===job.product&&currentFw.name===job.name&&newerVersion(job.version,actual);
  backupBox.onchange=()=>{
   const required=job.needsWord!==false||!backupBox.checked;
   el('wordPrompt').hidden=!required;
   input.disabled=!required;
   input.value='';
   input.oninput();
   copies.hidden=!backupBox.checked;
   write.textContent=t(update?'updateNow':'flash');
   el('backupHint').textContent=t(backupBox.checked?'autoHelp':'noCopy');
  };
  input.oninput=()=>write.disabled=(!input.disabled&&input.value!==t('word'))||(job.legacy&&!el('legacy').checked)||(job.custom&&!el('custom').checked)||(job.product==='FM-1_009'&&!directChip&&!/^(0x)?856014$/i.test(el('flashId').value));
  backupBox.onchange();
  if(el('flashId'))el('flashId').oninput=input.oninput;
  if(job.custom)el('custom').onchange=input.oninput;
  if(job.legacy)el('legacy').onchange=input.oninput;
  write.onclick=()=>writeFlash(job,input.value,approval);
 }catch(err){
  if(current()){
   el('notice').textContent=translateMessage(err);
   el('progress').classList.add('stopped');
   approval.innerHTML='<p>'+t('notInstalled')+'</p><button id="retry">'+t('tryAgain')+'</button>';
   if(f&&!file&&!offline&&staleRelease(err)){
    el('retry').textContent=t('refreshCard');
    el('retry').onclick=()=>refreshCard(f);
   }else el('retry').onclick=()=>file?chooseFile(f):prepareFlash(f,null,offline);
  }
 }finally{if(current())preparing=false}
}
async function writeFlash(job,confirmation,approval){
 const customConfirmed=!!el('custom')?.checked;
 if((job.custom&&!customConfirmed)||restricted(job.product))return;
 const flashId=directChip||el('flashId')?.value||'';
 if(job.product==='FM-1_009'&&!/^(0x)?856014$/i.test(flashId))return;
 const legacyConfirmed=!!el('legacy')?.checked;
 const autoBackup=el('autoBackup').checked;
 if(transferring||preparing||((job.needsWord!==false||!autoBackup)&&confirmation!==t('word'))||(job.legacy&&!legacyConfirmed))return;
 transferring=true;
 let started=false,copy='';
 const progress=new window.__TAURI__.core.Channel();
 progress.onmessage=message=>{
  if(!transferring)return;
  if(message.startsWith('backupOK:')){
   copy=t('copyDone')+' · '+message.slice(9);
   approval.textContent=copy;
  }else if(message==='flashBegin'){
   started=true;progressStep(3,t('recheck'));
  }else if(!started){
   progressStep(2,t(message==='readerCheck'?'backupCheck':message));
  }else progressStep(message==='@deck:reboot'?4:3,message);
 };
 approval.textContent=t('wait');
 el('close').disabled=true;
 progressStep(autoBackup?2:3,t(autoBackup?'autoCopy':'recheck'));
 try{
  const {id,saved,kept}=await call('install',{ticket:job.ticket,confirmation,legacyConfirmed,flashId,customConfirmed,autoBackup,progress});
  recordAction('installed',saved?.firmware||job.from,job.to,saved,unitKey);
  progressStep(5,t('completed')+id+'.');
  approval.textContent=[copy,t(kept?'keepSuccess':'keepFailure')].filter(Boolean).join(' · ');
 }catch(err){
  if(started)recordAction('incomplete',job.from,job.to,null,unitKey);
  el('notice').textContent=(started?t('unconfirmed'):'')+translateMessage(err);
  approval.textContent=(copy?copy+' · ':'')+t(started?'retryWarning':autoBackup?'copyFailed':'notInstalled');
  instrumentButton(approval,t('recoveryTitle'),diagnostics);
 }finally{
  transferring=false;el('close').disabled=false;scan(true);
 }
}
