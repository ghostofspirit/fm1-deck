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
function updateProfiles(){
 localStorage.setItem('deck.instruments',JSON.stringify(profiles));
 flashChip=directChip||activeProfile?.chip||'';
 showDevice();if(data.length)render();chipPanel();
}
function selectProfile(p,pin){
 for(const other of profiles){
  if(pin&&socketKey&&other.socket===socketKey)other.socket='';
  if(serialKey&&other.serial===serialKey)other.serial='';
 }
 if(serialKey)p.serial=serialKey;
 if(pin)p.socket=socketKey;
 activeProfile=p;
 updateProfiles();
}
function chipPanel(){
 const current=directChip?'chipRead':activeProfile?'usingProfile':'chipMissing';
 modal('Flash ID · '+(flashChip||t('notRead')), `
 <div id="profilePanel">
 <p class="chipSummary">${t(current)} ${activeProfile?esc(activeProfile.name):''}</p>
 <div id="instruments"></div>
 <div class="line"><button class="on" id="readChip">${t('scanChip')}</button></div>
 <h3>${t('chipAbout')}</h3><p>${t('chipHistory')}</p>
 <h3>${t('chipRisk')}</h3><p>${t('chipImpact')}</p><p>${t('filterHelp')}</p>
 <details><summary>${t('learnChip')}</summary><p>${t('chipSteps')}</p><p>${t('profileHelp')}</p></details>
 </div>`);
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
   selectProfile(p,!!el('pinPort')?.checked);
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
el('chip').onclick=chipPanel;
