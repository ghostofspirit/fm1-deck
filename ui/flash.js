'use strict';
let preparing=false, flow=0;
const factoryReleases=['16','15','14','09'].map(v=>({id:'stock'+v,name:'M-VAVE FM-1',version:'V'+v,product:'FM-1_0'+v,stock:true}));
const hubRecord=f=>f.stock?f:hub.find(row=>row.id===f.id);
function canFlash(f){
 if(f.stock)return true;
 const r=hubRecord(f);
 return !f.editorOnly&&r?.chip==='new'&&r.beta===false&&!r.format&&!r.loader&&r.pkg?.endsWith('.fwsc')&&!!r.sha256;
}
function factoryCard(){
 const a=document.createElement('article');
 a.className='factory';
 a.innerHTML='<button><div class="machine" aria-hidden="true"><div class="synth"><b>FM-1</b><i></i><i></i><i></i><i></i><i></i><i></i><div class="keys"></div></div></div><span>'+t('factory')+'</span><small>'+t('factoryTag')+'</small><div class="factoryVersions">V16 / V15 / V14 / V09</div><div class="factoryAction">'+t('versions')+'　→</div></button>';
 a.firstChild.onclick=showFactory;
 el('grid').append(a);
}
function modal(title,content){
 if(el("file"))document.body.append(el("file"));
 dialog.innerHTML='<div class="line"><strong>'+esc(title)+'</strong><button id="close">'+t('close')+'</button></div>'+content;
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0;
 el('close').onclick=()=>dialog.close();
 covers(dialog);
}
dialog.addEventListener('close',()=>{
 if(!dialog.open){if(el("file"))document.body.append(el("file"));flow++;preparing=false;dialog.replaceChildren()}
});
dialog.oncancel=e=>{if(transferring)e.preventDefault()};
function showFactory(){
 modal(t('factory'),'<p>'+t('factoryDesc')+'</p>'+factoryReleases.map(f=>
  '<div class="stockRow"><div><strong>'+f.version+'</strong><small>'+t(f.id==='stock16'?'factoryLatest':f.id==='stock09'?'archive09':f.id==='stock14'?'legacy':'factoryOriginal')+' · '+f.product+'</small></div><button class="fileChoice">'+t('fileChoice')+'</button><button class="on webChoice">'+t('portalChoice')+'</button></div>'
 ).join('')+'<p>'+link('https://www.m-vave.com/product?id=fm-1',t('vendor')+' ↗')+'</p>');
 dialog.querySelectorAll('.stockRow').forEach((row,i)=>{
  row.querySelector('.webChoice').onclick=()=>prepareFlash(factoryReleases[i]);
  row.querySelector('.fileChoice').onclick=()=>chooseFile(factoryReleases[i]);
 });
}
function show(f){
 const options=f.editorOnly?'':('<div id="options" class="line">'+(canFlash(f)?'<button class="on" id="portal">'+t('portalChoice')+'</button>':'')+'<button id="local">'+t('fileChoice')+'</button></div>');
 modal(f.name,'<p>'+maker(f)+' · '+esc(f.version)+' · '+esc(f.lic||genre(f))+'</p>'+pic(f)+stats(f)+options+
  '<p id="notice">'+t(f.editorOnly?'notVerified':canFlash(f)?'explain':'unsupported')+'</p><p>'+esc(f.what)+'</p><div class="line">'+demo(f)+link(f.release,t('release'))+link(f.page||base+'#fw-'+encodeURIComponent(f.id),f.page?'FM1 Editor':'Hub')+'<button id="save" aria-label="'+t('favorite')+'">'+heart(f)+'</button></div>');
 el('save').onclick=()=>{toggle(f);el('save').textContent=heart(f)};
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
el('fromFile').onclick=()=>chooseFile();
function progressStep(step,message){
 const bar=el('progress');
 bar.value=step;
 for(const [i,node] of [...el('steps').children].entries()){
  node.classList.toggle('active',i===step);
  node.classList.toggle('passed',i<step);
 }
 el('notice').textContent=translateMessage(message);
}
async function prepareFlash(f,file=null){
 if(preparing||transferring)return;
 preparing=true;
 const token=++flow;
 const current=()=>dialog.open&&token===flow;
 const steps=[file?'localSource':'download','check','confirmation','writing','restart'];
 modal(f?f.name+' '+(f.version||''):t('fromFile'),
  '<div class="fileSource"></div><progress id="progress" max="5" value="0"></progress><div id="steps">'+steps.map(k=>'<span>'+t(k)+'</span>').join('')+'</div><p role="status" id="notice"></p><div id="approval"></div>');
 dialog.querySelector('.fileSource').textContent=file?file.name:f.stock?t('factoryTag'):'The Firmware Hub';
 const approval=el('approval');
 try{
  let job;
  if(file){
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
    if(event.startsWith('archive:')){
     const bytes=Number(event.split(':')[1]);
     progressStep(0,t('archiveDownload')+' · '+metric(bytes)+t('bytes'));
     el('progress').value=bytes/(4*1024*1024);
    }else progressStep(event==='verify'?1:0,t(event==='verify'?'checking':'startDownload'));
   };
   job=await call('prepare',{id:record.id,digest:record.sha256||'',version:record.version,progress});
  }
  if(!current())return;
  progressStep(2,t('verified')+metric(job.size)+t('bytes'));
  if(job.issue){
   approval.textContent=job.name+' '+job.version+' · '+translateMessage(job.issue);
   return;
  }
  approval.innerHTML='<strong>'+esc(job.name)+' '+esc(job.version)+'</strong><p>'+esc(job.before)+' → '+esc(job.product)+'</p>'+
    '<p>'+t('risk')+(job.stock?' '+t('bootNotice'):'')+'</p>'+
    (job.product==='FM-1_009'?'<p>'+t('chipUnknown')+'</p><label>'+t('flashLabel')+'<input id="flashId" autocomplete="off" spellcheck="false" maxlength="8"></label>':'')+
    (job.legacy?'<label class="legacy"><input id="legacy" type="checkbox"> '+t('chipConfirm')+'</label>':'')+'<label>'+t('prompt')+'<input id="confirm" autocomplete="off" spellcheck="false"></label><button disabled id="write">'+t('write')+'</button>';
  const input=el('confirm'),write=el('write');
  input.oninput=()=>write.disabled=input.value!==t('word')||(job.legacy&&!el('legacy').checked)||(job.product==='FM-1_009'&&!/^(0x)?856014$/i.test(el('flashId').value));
  if(el('flashId'))el('flashId').oninput=input.oninput;
  if(job.legacy)el('legacy').onchange=input.oninput;
  write.onclick=()=>writeFlash(job,input.value,approval);
 }catch(err){
  if(current()){
   el('notice').textContent=translateMessage(err);
   el('progress').classList.add('stopped');
   approval.innerHTML='<p>'+t('notInstalled')+'</p><button id="retry">'+t('tryAgain')+'</button>';
   el('retry').onclick=()=>file?chooseFile(f):prepareFlash(f);
  }
 }finally{if(current())preparing=false}
}
async function writeFlash(job,confirmation,approval){
 const flashId=el('flashId')?.value||'';
 if(job.product==='FM-1_009'&&!/^(0x)?856014$/i.test(flashId))return;
 const legacyConfirmed=!!el('legacy')?.checked;
 if(transferring||preparing||confirmation!==t('word')||(job.legacy&&!legacyConfirmed))return;
 transferring=true;
 const progress=new window.__TAURI__.core.Channel();
 progress.onmessage=message=>{
  if(transferring)progressStep(message==='@deck:reboot'?4:3,message);
 };
 approval.textContent=t('wait');
 el('close').disabled=true;
 progressStep(3,t('recheck'));
 try{
  const id=await call('install',{ticket:job.ticket,confirmation,legacyConfirmed,flashId,progress});
  progressStep(5,t('completed')+id+'.');
  approval.replaceChildren();
 }catch(err){
  el('notice').textContent=t('unconfirmed')+translateMessage(err);
  approval.textContent=t('retryWarning');
 }finally{
  transferring=false;el('close').disabled=false;scan(true);
 }
}
