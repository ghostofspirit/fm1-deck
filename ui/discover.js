'use strict';
// Saved picks are catalog IDs. A comparison is deliberately transient.
const compareSet=new Map();
let collections=[];
try{
 const stored=JSON.parse(localStorage.getItem('deck.collections')||'[]');
 if(Array.isArray(stored))collections=stored.filter(c=>c&&typeof c.name==='string'&&Array.isArray(c.ids));
}catch{}
function saveCollections(){
 try{localStorage.setItem('deck.collections',JSON.stringify(collections))}
 catch{el('feedback').textContent=t('historyStorage')}
}
function showCollections(f=null){
 modal(t('collections'),'<p id="collectionHelp"></p><form class="line" id="newCollection"><input maxlength="50" required id="collectionName"><button class="on">'+t('createCollection')+'</button></form><div id="shelves"></div>');
 shelfTabs(f);
 el('collectionHelp').textContent=f?t('chooseCollection')+' · '+f.name:t('collectionAbout');
 const name=el('collectionName');
 name.placeholder=t('collectionName');
 name.setAttribute('aria-label',name.placeholder);
 el('newCollection').onsubmit=e=>{
  e.preventDefault();
  const title=name.value.trim();
  if(!title||collections.some(c=>c.name.toLowerCase()===title.toLowerCase())){name.setCustomValidity(t('duplicateCollection'));name.reportValidity();return}
  collections.unshift({name:title,ids:f?[f.id]:[]});saveCollections();showCollections(f);
 };
 name.oninput=()=>name.setCustomValidity('');
 for(const c of collections){
  const row=document.createElement('div');row.className='stateRow';
  row.innerHTML='<div>'+esc(c.name)+' <small>'+c.ids.length+'</small></div>';
  if(f){
   const b=instrumentButton(row,'',()=>{
    c.ids=c.ids.includes(f.id)?c.ids.filter(id=>id!==f.id):[...c.ids,f.id];saveCollections();paint();
   });
   function paint(){const selected=c.ids.includes(f.id);b.textContent=t(selected?'inCollection':'addCollection');b.setAttribute('aria-pressed',String(selected));b.classList.toggle('on',selected)}
   paint();
  }else{
   instrumentButton(row,t('viewCollection'),()=>viewCollection(c));
   const b=instrumentButton(row,t('removeLocal'),()=>{
    b.textContent=t('deleteCollection');b.onclick=()=>{collections=collections.filter(other=>other!==c);saveCollections();showCollections()};
   });
  }
  el('shelves').append(row);
 }
 if(f)instrumentButton(el('shelves'),t('backToCard'),()=>show(f));
}
async function viewCollection(c){
 modal(c.name,'<div id="collectionItems"></div>');
 const box=el('collectionItems');
 instrumentButton(box,t('collections'),()=>showCollections());
 if(!c.ids.length){const p=document.createElement('p');p.textContent=t('collectionAbout');box.append(p)}
 const rows=new Map([...enrich(editorRows,hub),...hub,...data].map(f=>[f.id,f]));
 for(const id of c.ids){
  const f=rows.get(id),item=document.createElement('div');item.className='stateRow';
  item.innerHTML='<div>'+esc(f?.name||id)+'<small>'+esc(f?.version||t('openSource'))+'</small></div>';
  if(f)instrumentButton(item,t('details'),()=>show(f));
  instrumentButton(item,t('removeLocal'),()=>{c.ids=c.ids.filter(x=>x!==id);saveCollections();viewCollection(c)});
  box.append(item);
 }
}
function compareAction(f,button){
 if(compareSet.has(f.id))compareSet.delete(f.id);
 else if(compareSet.size<3)compareSet.set(f.id,f);
 else return showComparison();
 paintCompare();
 if(button)styleCompare(f,button);
}
function styleCompare(f,button){
 const yes=compareSet.has(f.id);
 button.textContent=t(yes?'compared':'addCompare');
 button.setAttribute('aria-pressed',String(yes));
}
function paintCompare(){
 const b=el('compare');
 b.textContent=t('compare')+(compareSet.size?' · '+compareSet.size+'/3':'');
 b.classList.toggle('on',!!compareSet.size);
}
function showComparison(){
 const rows=[...compareSet.values()];
 modal(t('compare'),'<p>'+t(rows.length<2?'compareHelp':'compareInfo')+'</p><div id="comparison"></div>');
 const box=el('comparison');
 const actions=document.createElement('div');actions.className='line compareActions';box.before(actions);
 if(rows.length<3)instrumentButton(actions,t('addInstrument'),()=>chooseInstrument(true),!rows.length);
 const active=playableRows(rows);
 if(active.length)instrumentButton(actions,t('shop'),()=>openStudio(active[0],active));
 if(!rows.length)return;
 comparisonPlayer(rows,box);
 const table=document.createElement('table');
 const heading=document.createElement('tr');heading.append(document.createElement('th'));
 for(const f of rows){
  const th=document.createElement('th');
  instrumentButton(th,f.name,()=>show(f));
  instrumentButton(th,'×',()=>{compareAction(f);showComparison()}).setAttribute('aria-label',t('removeLocal')+' '+f.name);
  heading.append(th);
 }
 table.append(heading);
 const facts=new Map(rows.map(f=>[f,featureFacts(f)]));
 for(const [label,fn] of [
  ['releaseVersion',f=>f.version],['compareGenre',genre],
  ...['polyphony','tracks','sequencer','fxList'].map(key=>[key,f=>facts.get(f)[key]]),
  ['authorName',f=>f.author],
  ['compatibility',f=>t(support(f))],['compareInstalls',f=>metric(f.installs)],
  ['compareStars',f=>metric(f.stars)],['publishedOn',f=>f.date],['packageSize',f=>hubRecord(f)?.size&&!f.editorOnly?metric(hubRecord(f).size)+t('bytes'):null],
  ['compareDemo',f=>f.play||studioEligible(f)?t('available'):null],['editorLink',f=>hubRecord(f)?.editor?t('available'):null],
  ['description',f=>f.what]
 ]){
  const tr=document.createElement('tr');const th=document.createElement('th');th.textContent=t(label);tr.append(th);
  for(const f of rows){const td=document.createElement('td');td.textContent=fn(f)||'—';tr.append(td)}
  table.append(tr);
 }
 box.append(table);
 if(rows.some(canonicalFelucca))box.insertAdjacentHTML('afterend',link('https://github.com/hugelton/Felucca/tree/v1.8.6/firmware/src',t('fSource')));
}
function detailTools(f){
 const row=el('detailTools'),source=f.editorOnly?f:hubRecord(f)||f;
 instrumentButton(row,t('collections'),()=>showCollections(f));
 el('notice').after(notePanel(f));
 const compare=instrumentButton(row,'',()=>compareAction(f,compare));styleCompare(f,compare);
 if(source.editor)row.insertAdjacentHTML('beforeend',link(source.editor,t('editorLink')));
 if(source.video)row.insertAdjacentHTML('beforeend',link(source.video,t('watchDemo')));
 if(source.cheat)row.insertAdjacentHTML('beforeend',link(source.cheat,t('cheatSheet')));
 if(f.what){
  const translated=document.createElement('div');
  translated.className='translation';translated.setAttribute('role','status');
  const translate=instrumentButton(row,t('translateHere'),async()=>{
   if(translated.dataset.ready){
    translated.hidden=!translated.hidden;translate.textContent=t(translated.hidden?'translateHere':'hideTranslation');return;
   }
   translate.disabled=true;translated.textContent=t('translating');
   try{
    translated.textContent=await call('translate_description',{text:f.what,language});
    translated.dataset.ready='true';translate.textContent=t('hideTranslation');
   }catch(e){translated.textContent=translateMessage(e)}
   finally{translate.disabled=false}
  });
  translate.title=t('translatorHelp');
  el('descriptionText').after(translated);
 }
 if(source.repo&&source.tag&&!f.editorOnly){
  const notes=document.createElement('details');notes.className='notes';
  notes.innerHTML='<summary>'+t('changes')+' · '+esc(source.version)+'</summary><div></div>';
  row.before(notes);
  const target=notes.lastChild;
  async function loadNotes(refresh){
   target.textContent=t('checking');
   try{
    const result=await call('release_details',{id:source.id,refresh});
    target.textContent=(result.stale?t('staleNotes')+'\n':'')+(result.body||t('noNotes'));
   }catch(e){target.textContent=translateMessage(e)}
   instrumentButton(target,t('refresh'),()=>loadNotes(true));
  }
  notes.ontoggle=()=>{if(notes.open&&!target.textContent)loadNotes(false)};
 }
}
el('collections').onclick=()=>showCollections();
el('compare').onclick=showComparison;
function setView(mode){
 el('grid').classList.toggle('rows',mode==='rows');
 el('viewMode').setAttribute('aria-pressed',String(mode==='rows'));
 el('viewMode').textContent=t(mode==='rows'?'tiles':'compactList');
}
el('viewMode').onclick=()=>{
 const next=el('grid').classList.contains('rows')?'grid':'rows';
 setView(next);localStorage.setItem('deck.view',next);
};
document.addEventListener('keydown',e=>{
 if(e.defaultPrevented||transferring||preparing||dialog.open||el('devicePage').open||el('settings').open||e.metaKey||e.altKey||e.ctrlKey||e.shiftKey||e.target.closest('input,textarea,select,button,[contenteditable]'))return;
 if(e.code==='Slash'){e.preventDefault();el('query').focus()}
 if(e.code==='KeyL')el('viewMode').click();
 if(e.code==='KeyF')el('fav').click();
 if(!playerMode&&e.code==='KeyB')showBackups();
 if(e.code==='F11'){e.preventDefault();call('fullscreen').catch(err=>el('feedback').textContent=translateMessage(err))}
});
