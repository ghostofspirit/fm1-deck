'use strict';
let profiles=[],activeProfile,directChip,unitKey,socketKey,serialKey;
try{
 const rows=JSON.parse(localStorage.getItem('deck.instruments')||'[]');
 profiles=rows.filter(p=>typeof p?.name==='string'&&/^0x[0-9A-F]{6}$/.test(p.chip));
}catch{}
function resetProfile(){
 activeProfile=null;
 flashChip=directChip=unitKey=socketKey=serialKey='';
}
resetProfile();
function identify(response){
 resetProfile();
 [connectedId,directChip='',unitKey='',socketKey='',serialKey='']=response.split('|');
 // A live answer always wins. Never replace a different known serial by port.
 if(unitKey)activeProfile=profiles.find(p=>p.unit===unitKey);
 else if(serialKey)activeProfile=profiles.find(p=>p.serial===serialKey);
 if(!activeProfile&&!unitKey&&socketKey)
  activeProfile=profiles.find(p=>p.socket===socketKey&&(!serialKey||!p.serial));
 if(directChip&&activeProfile?.chip!==directChip)activeProfile=null;
 flashChip=directChip||activeProfile?.chip||'';
}
function updateProfiles(savedNow=false){
 localStorage.setItem('deck.instruments',JSON.stringify(profiles));
 flashChip=directChip||activeProfile?.chip||'';
 showDevice();if(data.length)render();chipPanel(savedNow);
}
function selectProfile(p,pin,savedNow=false){
 for(const other of profiles){
  if(pin&&socketKey&&other.socket===socketKey)other.socket='';
  if(serialKey&&other.serial===serialKey)other.serial='';
 }
 if(serialKey)p.serial=serialKey;
 if(pin)p.socket=socketKey;
 activeProfile=p;
 updateProfiles(savedNow);
}
function chipPanel(savedNow=false){
 const current=savedNow?'readerSaved':directChip?'chipRead':activeProfile?'usingProfile':'chipMissing';
 modal('Flash ID · '+(flashChip||t('notRead')), `
 <div id="profilePanel">
 <p class="chipSummary"><img src="dont-panic.png" alt="" width="90" height="90"><span>${t(current)} ${activeProfile?esc(activeProfile.name):''}</span></p>
 <div id="instruments"></div>
 <div class="line"><button class="on" id="readChip">${t('scanChip')}</button>
 ${connectedId?.startsWith('FM-1_')&&socketKey?'<button id="bootInfo">'+t('readerTitle')+'</button>':''}</div>
 ${connectedId&&!directChip?'<button id="manualInfo">'+t('readerManual')+'</button>':''}
 <h3>${t('chipAbout')}</h3><p>${t('chipHistory')}</p>
 <h3>${t('chipRisk')}</h3><p>${t('chipImpact')}</p><p>${t('filterHelp')}</p>
 <details><summary>${t('learnChip')}</summary><p>${t('chipSteps')}</p><p>${t('profileHelp')}</p></details>
 </div>`);
 if(el('bootInfo'))el('bootInfo').onclick=readerDialog;
 if(el('manualInfo'))el('manualInfo').onclick=manualReader;
 const box=el('instruments');
 el('readChip').onclick=()=>{if(scanning)return;el('readChip').disabled=true;scan(true)};
 if(directChip){
  box.innerHTML='<label>'+t('synthName')+'<input id="synthName" maxlength="32"></label>'+
   (socketKey?'<label class="legacy"><input type="checkbox" id="pinPort"> '+t('pinPort')+'</label>':'')+
   '<p>'+t('profileHelp')+'</p><button id="keepChip">'+t('keepChip')+'</button>';
  el('synthName').value=activeProfile?.name||'FM-1 #'+(profiles.length+1);
  if(el('pinPort'))el('pinPort').checked=!!activeProfile&&activeProfile.socket===socketKey;
  el('keepChip').onclick=()=>{
   const p=activeProfile||{};
   if(unitKey)profiles=profiles.filter(x=>x.unit!==unitKey);
   if(!profiles.includes(p))profiles.push(p);
   Object.assign(p,{name:el('synthName').value.trim()||'FM-1',unit:unitKey,chip:directChip,socket:''});
   selectProfile(p,!!el('pinPort')?.checked,true);
  };
 }
 if(!directChip&&profiles.length){
  const help=document.createElement('p');help.textContent=t('profileHelp');box.append(help);
 }
 for(const p of profiles){
  const row=document.createElement('div');row.className='stockRow';
  const label=document.createElement('div');label.textContent=(activeProfile===p?'✓ ':'')+p.name+' · '+p.chip;row.append(label);
  function action(key,fn){
   const b=document.createElement('button');b.textContent=t(key);b.onclick=fn;row.append(b);
  }
  if(connectedId&&!directChip){
   if(activeProfile!==p)action('useSynth',()=>selectProfile(p,false));
   if(socketKey&&p.socket!==socketKey)action('linkPort',()=>selectProfile(p,true));
   if(p.socket&&p.socket===socketKey)action('unlinkPort',()=>{p.socket='';if(activeProfile===p&&!serialKey)activeProfile=null;updateProfiles()});
  }
  action('forgetSynth',e=>{
   const b=e.currentTarget;b.textContent=t('confirmForget');
   b.onclick=()=>{profiles=profiles.filter(x=>x!==p);if(activeProfile===p)activeProfile=null;updateProfiles()};
  });
  box.append(row);
 }
}
el('chip').onclick=()=>chipPanel();

function manualReader(){
 const socket=socketKey,device=connectedId;
 modal(t('readerManual'),'<p>'+t('readerManualHint')+'</p><input id="manualChip" placeholder="0x…" aria-label="Flash ID" maxlength="8"><label>'+t('synthName')+'<input id="synthName" maxlength="32" value="FM-1"></label><label class="legacy"><input id="pinPort" type="checkbox"> '+t('pinPort')+'</label><p>'+t('profileHelp')+'</p><button disabled id="saveManual">'+t('keepChip')+'</button>');
 const input=el('manualChip'),button=el('saveManual');
 input.oninput=()=>button.disabled=!/^(0x)?(856014|b36014)$/i.test(input.value.trim());
 button.onclick=()=>{
  if(button.disabled||socket!==socketKey||device!==connectedId||directChip)return;
  const p={name:el('synthName').value.trim()||'FM-1',chip:'0x'+input.value.trim().slice(-6).toUpperCase()};
  profiles.push(p);selectProfile(p,el('pinPort').checked,true);
 };
}
async function readerDialog(){
 const socket=socketKey,expected=connectedId,button=el('bootInfo');
 button.disabled=true;
 try{await call('reader_ready')}
 catch(err){
  if(el('bootInfo')!==button)return;
  modal(t('readerTitle'),'<p>'+esc(translateMessage(err))+'</p><button id="backChip">'+t('done')+'</button>');
  el('backChip').onclick=()=>chipPanel();return;
 }
 if(el('bootInfo')!==button||!dialog.open)return;
 modal(t('readerTitle'),'<p>'+t('readerIntro')+'</p><p>'+t('readerDetail')+'</p><div class="line"><button class="on" id="readStart">'+t('readerStart')+'</button><button id="backChip">'+t('cancel')+'</button></div>');
 el('backChip').onclick=()=>chipPanel();
 el('readStart').onclick=async()=>{
  if(transferring||preparing)return;
  if(scanning||socketKey!==socket||connectedId!==expected)return chipPanel();
  transferring=true;
  modal(t('readerTitle'),'<progress id="progress" max="4" value="1"></progress><p role="status" id="readStatus">'+t('readerWait')+'</p>');
  el('close').disabled=true;
  const progress=new window.__TAURI__.core.Channel();
  progress.onmessage=key=>{
   if(!el('readStatus'))return;
   el('progress').value=key==='readerReturn'?3:key==='readerCheck'?2:1;
   el('readStatus').textContent=t(key);
  };
  try{
   const {chip,unit}=await call('read_flash_id',{socket,expected,progress});
   identify([expected,chip,unit,socket,serialKey].join('|'));
   prev=await call('detect',{list:true});
   showDevice();if(data.length)render();chipPanel(savedNow);
   el('profilePanel').querySelector('.chipSummary span').textContent=t('readerOK');
  }catch(err){
   prev=null;
   modal(t('readerTitle'),'<p>'+esc(translateMessage(err))+'</p><p>'+t('readerRecovery')+'</p><button id="backChip">'+t('done')+'</button>');
   el('backChip').onclick=()=>chipPanel();
  }finally{transferring=false;el('close').disabled=false}
 };
}
