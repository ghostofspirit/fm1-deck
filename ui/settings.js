'use strict';
// Name, surface, panel, text, accent, secondary accent, color scheme.
const themes = {
 dark:['dark','101213','1d2022','f2f4ee','d4fc72','f1c990'],
 light:['light','f2f4f3','ffffff','15201a','266440','855427','light'],
 nord:['Nord','2e3440','3b4252','eceff4','88c0d0','ebcb8b'],
 dracula:['Dracula','20212c','282a36','f8f8f2','bd93f9','ff79c6'],
 mocha:['Mocha','181825','242438','cdd6f4','cba6f7','fab387'],
 tokyo:['Tokyo Night','16161e','222638','c0caf5','82aaff','73daca'],
 gruvbox:['Gruvbox','1d2021','32302f','ebdbb2','fabd2f','b8bb26'],
 pine:['Rosé Pine','191724','26233a','e0def4','ebbcba','9ccfd8'],
 forest:['Everforest','232a2e','303b40','d3c6aa','a7c080','e69875'],
 wave:['Synthwave','150e28','261844','fff1fe','ff86cc','56edff'],
 ocean:['Abyss','061c27','102f3c','dcf5fb','50e5cc','80bcff'],
 amber:['Amber CRT','15120c','272116','ffedcc','ffbc52','ffd693'],
 red:['Carbon','101013','222226','f4f3f5','ff8186','e4c4a0'],
 solar:['Solarized','eee8d5','fdf6e3','334f58','086e87','97532d','light'],
 latte:['Latte','e6e9ef','f9f9ff','36384d','7731af','995515','light'],
 mint:['Matcha','e4eee2','f8fcf0','1c382f','226345','89402d','light'],
 peach:['Apricot','f7e6da','fff7ef','49251d','a63226','714a16','light']
};
const settings=el('settings');
let saved={language:'auto',theme:'dark'},draft;
try{
 const prefs=JSON.parse(localStorage.getItem('deck.settings')||'{}');
 if(['ru','en','auto'].includes(prefs.language))saved.language=prefs.language;
 if(Object.hasOwn(themes,prefs.theme))saved.theme=prefs.theme;
 for(const key of ['useAccent','autoDeck'])if(prefs[key]===true)saved[key]=true;
}catch{}
function syncAccent(){
 const prefs=settings.open?draft:saved;
 const id=document.documentElement.dataset.theme||prefs.theme;
 const palette=themes[id];
 const f=prefs.useAccent&&currentRelease();
 let color=palette[4];
 if(f){
  const options=[['6fe6d5','086256'],['ffba88','90390c'],['c6afff','5f33a0'],['94d0ff','155383'],['ff9ec9','8c244c'],['d4ec8a','42610e']];
  const index=f.id==='felucca'?0:f.stock?3:Array.from(f.id).reduce((n,c)=>(n*31+c.codePointAt(0))%options.length,0);
  color=options[index][palette[6]==='light'?1:0];
 }
 document.documentElement.style.setProperty('--accent','#'+color);
}
function paint(id){
 const [,bg,panel,ink,accent,secondary,scheme]=themes[id];
 const root=document.documentElement;
 root.dataset.theme=id;
 for(const [key,value] of Object.entries({bg,panel,ink,accent,secondary}))root.style.setProperty('--'+key,'#'+value);
 root.style.colorScheme=scheme||'dark';syncAccent();
 for(const b of settings.querySelectorAll('[data-palette]'))b.setAttribute('aria-pressed',String(b.dataset.palette===id));
}
function swatches(){
 for(const [key,[name,bg,panel,ink,accent,secondary]] of Object.entries(themes)){
  const b=document.createElement('button');
  b.dataset.palette=key;
  for(const [k,v] of Object.entries({bg,panel,ink,accent,secondary}))b.style.setProperty('--chip-'+k,'#'+v);
  b.innerHTML='<i aria-hidden="true"><em></em><em></em><em></em><em></em><em></em></i><span></span>';
  const standard=key==='dark'||key==='light';
  if(standard)b.lastChild.dataset.i18n=key;
  else b.lastChild.textContent=name;
  b.onclick=()=>{draft.theme=key;paint(key);persist()};
  el(standard?'standard':'extra').append(b);
 }
}
function localize(choice){
 language=choice==='auto'?systemLanguage:choice;
 document.documentElement.lang=language;
 setView(localStorage.getItem('deck.view'));paintCompare();newsLink();
 renderUpdate();
 document.querySelectorAll('[data-i18n]').forEach(n=>n.textContent=t(n.dataset.i18n));
 el('language').options[0].textContent=t('system')+' · '+(systemLanguage==='ru'?'Русский':'English');
 el('dismiss').setAttribute('aria-label',t('done'));
 el('query').placeholder=t('search');
 el('query').setAttribute('aria-label',t('search'));
 for(const option of el('kind').options)if(option.value)option.textContent=t(option.value);
 showDevice();
 if(playerMode)status(t('playerBeta'));
 else if(!connectedId)status(statusKey==='error'?'MIDI · '+translateMessage(lastMidiError):t(statusKey));
 if(!loading)el('feedback').textContent='';
 if(data.length){
  const limit=num;
  feature();render();
  while(num<Math.min(limit,list.length))more();
 }
}
el('prefs').onclick=()=>{
 draft={...saved};
 el('language').value=saved.language;
 for(const key of ['useAccent','autoDeck']){
  const input=el(key);input.checked=!!draft[key];
  input.onchange=()=>{draft[key]=input.checked;syncAccent();persist()};
 }
 settings.showModal();settings.scrollTop=0;
};
el('language').onchange=e=>{draft.language=e.target.value;localize(draft.language);persist()};
function persist(){
 localStorage.setItem('deck.settings',JSON.stringify(draft));
}
el('cancel').onclick=()=>{
 draft={...saved};paint(saved.theme);localize(saved.language);persist();settings.close();
};
function finishSettings(){
 const enabled=draft.autoDeck&&!saved.autoDeck;
 saved={...draft};settings.close();
 if(enabled)checkDeck();
}
el('apply').onclick=el('dismiss').onclick=finishSettings;
settings.oncancel=e=>{e.preventDefault();finishSettings()};
async function startDeck(){
 swatches();paint(saved.theme);
 let mode=0;
 try{mode=await call('player_mode');playerMode=mode===1||mode===2}catch{}
 if(playerMode){
  document.documentElement.classList.add('playerOnly');
  messages.playerBeta=['Студия · без записи на синт','Studio · playback only'];
  messages.libraryHelp=['Здесь можно играть без сети. Сохраняйте инструменты из каталога.','Play offline here. Save instruments from the catalog.'];
  messages.libraryEmpty=['Откройте инструмент и сохраните его для игры без сети.','Open an instrument and save it for offline use.'];
  messages.shortcuts=['/ — поиск · L — вид · F — избранное · F11 — полный экран','/ search · L layout · F favorites · F11 full screen'];
  messages.keepRelease=['Сохранить для игры без сети','Save for offline play'];
  messages.shopOffline=messages.keepRelease;
  systemLanguage=/^ru\b/i.test(navigator.language)?'ru':'en';
 }else try{systemLanguage=await call('system_language')==='ru'?'ru':'en'}
 catch{systemLanguage=/^ru\b/i.test(navigator.language)?'ru':'en'}
 localize(saved.language);
 document.documentElement.classList.remove('starting');
 await load('hub');
 if(mode===2){
  let ok=false;
  try{
   const wasm=new Uint8Array(await call('studio_engine'));
   ok=!!document.querySelector('article .playLocal')&&!document.querySelector('article .flash')&&WebAssembly.validate(wasm);
   if(ok){chooseInstrument();ok=!!el('tryList')?.firstElementChild}
  }finally{await call('player_check',{ok})}
 }
 if(playerMode)return;
 scan();autoCheck();setInterval(autoCheck,3600000);setInterval(()=>scan(false),3500);
}
startDeck();
