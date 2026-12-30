'use strict';
let playerMode=false;
const el=id=>document.getElementById(id), base='https://thefirmwarehub.com/', dialog=el('detail');
const esc=x=>String(x??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const link=(url,title,cl='')=>/^https:\/\//i.test(url)?'<a target="_blank" rel="noopener noreferrer" class="'+cl+'" href="'+esc(url)+'">'+title+'</a>':'';
const categories=new Set(['synth','groove','drums','chords','tracker','other','dev','gen','sampler','game']);
const genre=f=>[].concat(f.kind).map(k=>categories.has(k)?t(k):k).join(' · ');
const pic=f=>{
 const url=f.card?new URL(f.card,base).href:f.page?'':base+'img/w0/'+encodeURIComponent(f.id)+'.webp';
 return '<img src="placeholder.svg" alt="'+esc(f.name)+'" '+(url?'data-src="'+esc(url)+'"':'')+'>';
};
const maker=f=>f.repo?link('https://github.com/'+f.repo,esc(f.author||f.repo)):esc(f.author);
const demo=f=>playAction(f,true);
const favs=new Set(JSON.parse(localStorage.fm1fav||'[]'));
let data=[],list=[],num=0,slide=0,stamp='',scanning=false;
function heart(f){return favs.has(f.id)?'♥':'♡'}
function toggle(f){if(favs.has(f.id))favs.delete(f.id);else favs.add(f.id);localStorage.fm1fav=JSON.stringify([...favs]);if(el('fav').classList.contains('on'))render();else document.querySelectorAll('article .heart').forEach((b,i)=>b.textContent=heart(list[i]))}
const metric=n=>Number.isFinite(n)?n.toLocaleString(language==='ru'?'ru-RU':'en-US'):'—';
const stats=f=>'<div class="stats"><b title="'+t('installTip')+'">↓ '+metric(f.installs)+t('installUnit')+'</b><b title="'+t('stars')+'">★ '+metric(f.stars)+'</b></div>';
function feature(){
 const f=data[slide];el('hero').innerHTML='<div><small>'+t('pick')+'　 /　 '+esc(genre(f))+'</small><h1>'+esc(f.name)+'</h1><p>'+esc(f.what?.slice(0,175))+(f.what?.length>175?'…':'')+'</p><div class="line">'+demo(f)+'<button>'+t('details')+'</button><button aria-label="'+t('back')+'">←</button><button aria-label="'+t('forward')+'">→</button></div></div>'+pic(f);covers(el('hero'));
 enterView(el('hero'));
 el('hero').querySelectorAll('button').forEach((b,i)=>b.onclick=()=>{if(!i)return show(f);slide=(slide+(i===1?-1:1)+data.length)%data.length;feature()});
}
function render(){
 if(session?.button)endSound();
 const q=el('query').value.trim().toLowerCase(),k=el('kind').value;
 list=data.filter(f=>(!k||[].concat(f.kind).includes(k))&&(!el('demo').classList.contains('on')||f.play||studioEligible(f))&&(!el('fav').classList.contains('on')||favs.has(f.id))&&[f.name,f.author,f.what,f.product,genre(f),personalNotes.get(f.id)?.text||""].join(' ').toLowerCase().includes(q));
 if(el('sort').selectedIndex===1)list.sort((a,b)=>String(b.date||'').localeCompare(a.date||''));
 if(el('sort').selectedIndex===3)list.sort((a,b)=>String(b.added||b.date||'').localeCompare(a.added||a.date||''));
 if(el('sort').selectedIndex===2)list.sort((a,b)=>(b.stars??-1)-(a.stars??-1));
 el('hero').hidden=!!q||!!k||el('fav').classList.contains('on')||el('demo').classList.contains('on');
 watch.disconnect();covers(el('hero'));
 if(el('compatible').getAttribute('aria-pressed')==='true'){
  list=list.filter(f=>support(f)==='both'||support(f)==='fits');
  el('hero').hidden=true;
 }
 el('count').textContent=t('count',{n:list.length,total:data.length})+(stamp?'　 /　 '+stamp:'');
 el('grid').textContent=list.length?'':t('empty');
 num=0;more()
}
function more(){
 for(const f of list.slice(num,num+24)){
 const a=document.createElement('article');
 const upgrade=hasUpdate(f);
 a.innerHTML='<button>'+pic(f)+'<span>'+esc(f.name)+'</span><small>'+esc(genre(f))+'</small></button><button class="heart" aria-label="'+t('favorite')+'">'+heart(f)+'</button><small>'+maker(f)+'</small>'+versionBadge(f)+badge(f)+stats(f)+'<div class="actions">'+playAction(f)+(playerMode||!canFlash(f)?'<button class="overview">'+t('details')+'</button>':'<button class="flash" title="'+t('prepareTip')+'">'+t(upgrade?'updateNow':'flash')+'</button>')+'</div>';
 a.firstChild.onclick=()=>show(f);listenButton(a,f);
 a.querySelector('.heart').onclick=()=>toggle(f);
 if(!playerMode&&canFlash(f))a.querySelector('.flash').onclick=()=>prepareFlash(f);
 else a.querySelector('.overview').onclick=()=>show(f);
 el('grid').append(a);num++
 }covers(el('grid'));el('more').hidden=num>=list.length
}
el('more').onclick=more;
for(const k of categories)el('kind').add(new Option(t(k),k));
for(const id of ['query','kind','sort'])el(id).oninput=render;
for(const id of ['demo','fav'])el(id).onclick=e=>{e.currentTarget.classList.toggle('on');render()};


document.addEventListener('click',e=>{
 const a=e.target.closest('a');if(!a)return;e.preventDefault();
 call('external',{url:a.href}).catch(err=>el('feedback').textContent=translateMessage(err));
});
let hub=[],hubStamp='',editorRows=[],source='hub',loading=false;
async function load(next,refresh=false,onProgress){
 if(loading)return;
 loading=true;
 const note=el('feedback');
 note.textContent=refresh?t('updating'):t('opening');
 const controls=document.querySelectorAll('#sources button');
 controls.forEach(b=>b.disabled=true);
 try{
  if(next==='hub'){
   const progress=new window.__TAURI__.core.Channel();
   progress.onmessage=pct=>{
    if(!loading||!refresh)return;
    note.textContent=t('updating')+' '+pct+'%';
    onProgress?.(note.textContent);
   };
   const c=JSON.parse(await call('catalog',{refresh,progress}));
   const rows=c.firmwares.filter(f=>f.devices?.includes('m-vave-fm-1'));
   if(!rows.length)throw Error(t('emptyCatalog'));
   if(refresh&&hub.length){
    lastChanges={when:c.updated,items:catalogDiff(hub,rows)};
    saveShelf('news',lastChanges);
    for(const id of compareSet.keys()){
     const updated=rows.find(f=>f.id===id);
     if(updated)compareSet.set(id,updated);
     else compareSet.delete(id);
    }
    paintCompare();
   }
   hub=rows;hubStamp=c.updated;
  }else if(!editorRows.length||refresh){
   editorRows=parseEditor(await call('editor',{refresh}));
  }
  if(next!==source){
   el('sort').selectedIndex=next==='hub'?0:2;
   el('kind').value='';
  }
  source=next;
  data=(source==='hub'?[...hub]:enrich(editorRows.filter(f=>f.id!=='editor-stock'),hub)).sort((a,b)=>(b.installs??-1)-(a.installs??-1));
  stamp=source==='hub'?hubStamp:'FM1 Editor';
  for(const b of document.querySelectorAll('[data-source]'))b.setAttribute('aria-pressed',String(b.dataset.source===source));
  slide=0;feature();render();showDevice();
  newsLink();
  note.textContent=refresh?t(next==='hub'&&!lastChanges?.items?.length?'hubSame':'updated'):'';
  return true;
 }catch(e){note.textContent=translateMessage(e);return false}
 finally{loading=false;controls.forEach(b=>b.disabled=false)}
}
for(const b of document.querySelectorAll('[data-source]'))b.onclick=()=>load(b.dataset.source);
el('news').onclick=()=>showNews();
el('refresh').onclick=()=>load(source,true);

function staleRelease(err){
 return ['@deck:changed','@deck:missing','@deck:packageReplaced','@deck:packageGone'].includes(String(err));
}
// Refresh only by request. A changed file always gets a fresh review, never an automatic retry.
async function refreshCard(f){
 modal(f.name,'<p id="refreshStatus" role="status"></p>');
 const line=el('refreshStatus');
 line.textContent=t('updating');
 const old=hubRecord(f);
 const ok=!loading&&await load('hub',true,text=>line.textContent=text);
 if(!line.isConnected||!dialog.open)return;
 if(!ok){
  line.textContent=el('feedback').textContent||t('offline');
  instrumentButton(dialog,t('tryAgain'),()=>refreshCard(f));
  return;
 }
 const matches=hub.filter(record=>record.id===f.id);
 if(matches.length!==1){line.textContent=t(matches.length?'ambiguous':'missing');return}
 const fresh=matches[0];
 show(fresh);
 if(old?.version===fresh.version&&old.sha256&&fresh.sha256&&old.sha256!==fresh.sha256){
  const change=document.createElement('p');
  change.className='digest';
  change.textContent=t('replacedHash')+' · SHA-256 '+old.sha256.slice(0,8)+'… → '+fresh.sha256.slice(0,8)+'…';
  el('notice').before(change);
 }
}

let statusKey='connect',lastMidiError='';
function status(s,on=false){el('lamp').classList.toggle('lit',on);el('status').textContent=s}
let prev=null, connectedId=null, flashChip='';
function support(f){
 const chip=f.editorOnly?null:hubRecord(f)?.chip;
 if(chip==='new')return 'both';
 if(chip==='old')return flashChip==='0x856014'?'fits':flashChip==='0xB36014'?'incompatible':'earlyOnly';
 if(chip==='any'&&flashChip==='0x856014')return 'fits';
 return 'uncertain';
}
function badge(f){
 if(playerMode)return '';
 const kind=support(f);
 return '<small class="support '+kind+'">'+t(kind)+'</small>';
}
el('compatible').onclick=e=>{
 const btn=e.currentTarget,active=btn.getAttribute('aria-pressed')!=='true';
 btn.setAttribute('aria-pressed',String(active));btn.classList.toggle('on',active);render();
};
function showDevice(){
 syncAccent();
 const button=el('current');
 button.hidden=true;
 el('chip').hidden=false;
 el('chip').textContent='Flash ID · '+(flashChip||t('notRead'))+(activeProfile&&!directChip?' · '+t('fromProfile'):'');
 if(!connectedId)return;
 status(t('connected')+connectedId,true);
 const f=currentRelease();
 if(!f)return;
 const version=currentVersion(f);
 const newer=hasUpdate(f);
 button.textContent=(newer?'↑ ':'')+f.name+(version?' '+version:'')+(newer?' → '+f.version:'');
 button.classList.toggle('upgrade',newer);
 button.title=t(newer?'newer':version?'match':'versionUnknown');
 button.onclick=f.stock?showFactory:()=>show(f);button.hidden=false;
}
async function scan(force=false){
 if(playerMode||scanning||transferring||preparing)return;scanning=true;let changed=true;
 try{
 const names=await call('detect',{list:true});
 if(!force&&names===prev){changed=false;return}
 prev=names;
 connectedId=null;resetProfile();
 showDevice();
 if(!names){statusKey='connect';return status(t(statusKey))}
 statusKey='checkingDevice';status(t(statusKey));
 const id=await call('detect',{list:false});
 identify(id);showDevice();
 }catch(e){
  if(e==='@deck:busy'){prev=null;changed=false;return}
  // A second instance may own the transport during a reboot. Invalidate
  // the old identity and retry on the next poll even on the same USB port.
  if(e==='@deck:otherInstance'){prev=null;changed=!!connectedId}
  resetProfile();connectedId=null;showDevice();statusKey='error';lastMidiError=e;status('MIDI · '+translateMessage(e))
 }
 finally{
  scanning=false;
  if(changed&&dialog.open){
   if(el('audit'))el('audit').dispatchEvent(new Event('connectionchange'));
   else if(el('restoreReport'))el('restoreReport').dispatchEvent(new Event('connectionchange'));
   else if(el('profilePanel'))chipPanel();
   else if(el('playWait'))guideNext();
  }else if(changed&&el('devicePage').open)showInstrument();
  const state=[connectedId,flashChip,installedVersion].join('|');
  if(data.length&&scan.last!==state){scan.last=state;render()}
 }
}
let transferring=false;
el('usb').onclick=()=>scan(true);
