'use strict';
Object.assign(messages,{
 autoDeck:['Обновлять Deck автоматически','Update Deck automatically'],
 autoDeckHint:['Раз в день Deck проверит GitHub. Локальная версия обновится к следующему запуску. Для RPM и Flatpak подтвердите установку в системе. Прошивка синта останется прежней.','Checks GitHub daily. Local installs update for next launch. Confirm RPM and Flatpak installation in the system installer. Synth firmware stays unchanged.'],
 useAccent:['Акцент в цвет прошивки','Match accent to firmware'],
 useAccentHint:['При подключении меняется цвет кнопок. Основа темы остаётся вашей.','Buttons change colour on connection. Your base theme stays in place.'],
 badUpdate:['Не удалось проверить пакет обновления. Откройте страницу релиза.','Cannot verify the update package. Open the release page.'],
 loadPackage:['Скачать и проверить','Download and verify'],
 deckReady:['Обновить Deck','Update Deck'],
 deckPrepared:['Пакет проверен','Package verified'],
 deckRestart:['Готово. Новая версия запустится при следующем открытии Deck.','Done. Open Deck again to run the new version.'],
 deckInstall:['Открыть установщик','Open installer'],
 installerMissing:['Не удалось открыть установщик. Скачайте пакет со страницы релиза.','Cannot open the installer. Get the package from the release page.'],
 installerOpen:['Завершите установку в системном окне.','Finish installation in the system window.'],
 deckDownloading:['Загружаем и проверяем пакет…','Downloading and checking the package…'],
 deckAutoReady:['Готово обновление Deck','Deck update ready']
});
let updateInfo=null,checkingDeck=false;
function renderUpdate(){
 const box=el('deckRelease'),u=updateInfo,main=el('prefs');
 box.replaceChildren();
 const badge=el('updateBadge');
 badge.hidden=!u?.newer||u.done==='installerOpen';
 badge.title=t(u?.done==='deckRestart'?'deckRestart':'deckAutoReady')+' '+(u?.version||'');
 main.title=badge.hidden?t('settings'):badge.title;
 if(!u)return;
 box.textContent=u.error||u.busy&&t(u.busy)||u.done&&t(u.done)||
  (u.stale?t('staleNotes')+' · ':'')+t(u.newer?'newer':'publishedVersion')+' · '+u.version;
 if(!u.done&&!u.busy){
  if(u.newer&&!u.stale){
   if(u.package)box.append(document.createElement('br'),t('deckPrepared')+' · '+u.package.name);
   const actions=document.createElement('span');actions.className='line';
   instrumentButton(actions,t(u.package?(u.package.local?'deckReady':'deckInstall'):'loadPackage'),()=>prepareDeck(u,!!u.package),true);
   box.append(actions);
  }
  box.insertAdjacentHTML('beforeend',link('https://github.com/ghostofspirit/fm1-deck/releases/latest',t('releasePage')));
 }
}
async function prepareDeck(u,apply){
 if(u!==updateInfo||u.busy||transferring||preparing)return;
 u.busy=apply?'checking':'deckDownloading';u.error='';
 el('deckCheck').disabled=true;renderUpdate();
 try{
  const result=await call('deck_update',{tag:u.version,apply,localOnly:!!u.package?.local});
  if(apply)u.done=u.package.local?'deckRestart':'installerOpen';
  else u.package=result;
 }catch(e){u.error=translateMessage(e);if(apply)u.package=null}
 finally{u.busy='';el('deckCheck').disabled=false;renderUpdate()}
}
async function checkDeck(){
 if(checkingDeck||transferring||preparing||el('deckCheck').disabled)return;
 checkingDeck=true;el('deckCheck').disabled=true;
 updateInfo={busy:'checking'};renderUpdate();
 try{
  const r=await call('release_details',{id:null,refresh:true});
  const u=updateInfo={version:r.version,stale:r.stale,newer:newerVersion(r.version,r.current)};
  if(!r.stale){
   try{localStorage.setItem('deck.lastCheck',JSON.stringify({time:Date.now(),version:r.version,current:r.current}))}catch{}
   if(u.newer&&saved.autoDeck){
    await prepareDeck(u,false);
    if(u.package?.local&&saved.autoDeck&&(!settings.open||draft.autoDeck))await prepareDeck(u,true);
   }
  }
 }catch(e){updateInfo={error:translateMessage(e)}}
 finally{checkingDeck=false;el('deckCheck').disabled=false;renderUpdate()}
}
function autoCheck(){
 if(!saved.autoDeck||checkingDeck||updateInfo?.busy||updateInfo?.done||transferring||preparing)return;
 let last;
 try{last=JSON.parse(localStorage.getItem('deck.lastCheck'))}catch{}
 const elapsed=Date.now()-last?.time;
 if(elapsed>=0&&elapsed<86400000&&last.current===document.querySelector('header small').textContent){
  if(!updateInfo&&newerVersion(last.version,last.current)){
   updateInfo={version:last.version,newer:true};renderUpdate();
  }
  return;
 }
 checkDeck();
}
el('deckCheck').onclick=()=>checkDeck();
