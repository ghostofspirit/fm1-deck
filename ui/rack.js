'use strict';
Object.assign(messages,{
 phraseTitle:['Моя фраза','My phrase'],phraseStart:['Записать фразу','Record phrase'],
 phraseArmed:['Сыграйте первую ноту на панели, клавиатуре или по MIDI.','Play your first note on the panel, keyboard or MIDI input.'],
 phraseFinish:['Завершить','Finish'],phraseCancel:['Отмена','Cancel'],phraseListen:['Послушать','Listen'],
 phraseCompare:['Сравнить на слух','Compare by ear'],phraseEmpty:['До 12 секунд нот. Одна партия прозвучит на разных прошивках.','Record up to 12 seconds of notes. Hear the same part on different instruments.'],
 phraseSaved:['Фраза сохранена на этом компьютере','Phrase saved on this computer'],
 phraseMemory:['Фраза доступна до выхода из Deck','Phrase available until Deck closes'],
 phraseSize:['Ноты · {n} · {s} с','Notes · {n} · {s} s'],phraseClear:['Удалить фразу','Clear phrase'],
 phraseWait:['Идёт запись','Recording'],phraseUpdated:['Выбрана ваша фраза. Добавьте инструменты для сравнения.','Your phrase is selected. Pick instruments to compare.'],
 learnStart:['Назначить','Learn'],learnOff:['Без назначений','No mapping'],
 learnReady:['Поверните ручку MIDI-контроллера.','Turn a knob on your MIDI controller.'],
 learnPad:['Нажмите MIDI-клавишу или пэд.','Press a MIDI key or pad.'],
 learnClear:['Снять назначение','Unassign'],learnTarget:['Назначение','Target'],learnProfile:['Профиль','Profile'],
 learnConnect:['Выберите MIDI-вход под клавиатурой синта.','Select a MIDI input below the instrument.'],
 learnHelp:['Выберите регулятор и нажмите «Назначить». Профиль запомнится для этого MIDI-входа.','Select a control and click Learn. The profile is saved for this input.'],
 learnPort:['Выбрать MIDI-вход','Choose MIDI input'],learnCustom:['Свои назначения','Custom mapping'],
 learnLost:['Не удалось сохранить назначения на диске.','Could not save this controller profile.'],
 learnKnob:['Ручка','Knob'],learnDefaults:['Профиль изменяет текущие назначения.','Selecting a profile replaces current mappings.'],
 learnReplace:['Применить профиль','Apply profile'],learnFree:['Не назначено','Unassigned'],
 lastTake:['Сохранить предыдущий звук','Save previous audio'],playMix:['Микс','Mix']
});
const bankNames={pads:'padsTitle',phrase:'phraseTitle',learn:'MIDI Learn',memory:'memoryTitle'};
let rackTab='',lastPhrase=null,phraseSelected=false;
function validPhrase(p){
 return p&&Number.isFinite(p.duration)&&p.duration>0&&p.duration<=12000&&Array.isArray(p.events)&&
 p.events.length>0&&p.events.length<=640&&p.events.every(e=>{
  if(!Array.isArray(e)||!Number.isFinite(e[0])||e[0]<0||e[0]>p.duration)return false;
  const m=e[1];
  if(!m||typeof m!=='object')return false;
  if(m.midi)return Object.keys(m).length===1&&Array.isArray(m.midi)&&m.midi.length===3&&
   m.midi.every((n,i)=>Number.isInteger(n)&&n>=0&&(i?n<128:n>=128&&n<160));
  return Object.keys(m).length===2&&Number.isInteger(m.key)&&m.key>=14&&m.key<=40&&typeof m.on==='boolean';
 });
}
try{const p=JSON.parse(localStorage.getItem('deck.phrase'));if(validPhrase(p))lastPhrase=p}catch{}
function rackMarkup(){
 return '<div class="rack" inert><div class="rackRow">'+Object.entries(bankNames).map(([id,k])=>
  '<button data-bank="'+id+'" aria-controls="bank-'+id+'" aria-expanded="false"'+(id==='memory'?' id="memoryState"':'')+'>'+(id==='learn'?k:t(k))+'</button>'
 ).join('')+'<span id="flashInfo" role="status"></span></div>'+
 Object.keys(bankNames).map(id=>'<div class="bank" id="bank-'+id+'" hidden></div>').join('')+'</div>';
}
const noteStart=m=>m.midi?m.midi[0]>>4===9&&m.midi[2]>0:m.on;
function phraseText(p){
 return t('phraseSize',{n:p.events.filter(e=>noteStart(e[1])).length,s:(p.duration/1000).toFixed(1)});
}
// Always append releases, even when the 12 s deadline cuts through held notes.
function finishPhrase(events,duration){
 const held=new Map();
 for(const [,m] of events){
  const k=m.midi?'m'+(m.midi[0]&15)+'/'+m.midi[1]:m.key;
  if(noteStart(m))held.set(k,m);else held.delete(k);
 }
 for(const m of held.values())events.push([duration,m.midi?{midi:[128+(m.midi[0]&15),m.midi[1],0]}:{key:m.key,on:false}]);
 return {events,duration};
}
function bindPhrase(s,f,box){
 const host=box.querySelector('#bank-phrase');
 host.innerHTML='<div class="line"></div><p role="status"></p>';const bar=host.firstChild,hint=host.lastChild;
 let capture=null,timer,playing=false,callbacks=[];
 const record=instrumentButton(bar,'',()=>{
  if(capture)return finish();
  capture={events:[],start:null};
  timer=setInterval(()=>{if(capture.start!=null){if(elapsed()>=12000)return finish();paint()}},100);
  paint();box.focus({preventScroll:true});
 },true);
 const listen=instrumentButton(bar,t('phraseListen'),()=>{
  if(playing)return stop();
  playing=true;paint();
  for(const [ms,m] of lastPhrase.events)callbacks.push(setTimeout(()=>s.send(m),ms));
  callbacks.push(setTimeout(stop,lastPhrase.duration+100));
 });
 const next=instrumentButton(bar,t('phraseCompare'),()=>{
  phraseSelected=true;
  if(f.id&&f.id!=='local-fwsc'&&!f.savedOffline&&!compareSet.has(f.id)&&compareSet.size<3)compareAction(f);
  if(compareSet.size<2)chooseInstrument(true);else showComparison();
 });
 const clear=instrumentButton(bar,t('phraseClear'),()=>{
  lastPhrase=null;phraseSelected=false;try{localStorage.removeItem('deck.phrase')}catch{}paint();
 });
 function stop(){
  if(!playing)return;
  playing=false;callbacks.forEach(clearTimeout);callbacks=[];
  for(const [,m] of lastPhrase.events)if(!noteStart(m))s.send(m);
  paint();
 }
 const elapsed=()=>Math.min(12000,Math.round(performance.now()-capture.start));
 function finish(){
  clearInterval(timer);
  if(capture.start==null){capture=null;paint();return}
  lastPhrase=finishPhrase(capture.events,Math.max(100,elapsed()));
  capture=null;phraseSelected=true;
  paint();
  try{localStorage.setItem('deck.phrase',JSON.stringify(lastPhrase));hint.textContent+=' · '+t('phraseSaved')}
  catch{hint.textContent+=' · '+t('phraseMemory')}
 }
 function paint(){
  record.textContent=t(!capture?'phraseStart':capture.start==null?'phraseCancel':'phraseFinish');
  record.disabled=playing;record.dataset.record=String(!!capture);
  listen.hidden=next.hidden=clear.hidden=!!capture||!lastPhrase;
  listen.textContent=t(playing?'stopSound':'phraseListen');clear.disabled=next.disabled=playing;
  hint.textContent=capture?(capture.start==null?t('phraseArmed'):t('phraseWait')+' · '+(elapsed()/1000).toFixed(1)+' / 12 s'):
   lastPhrase?phraseText(lastPhrase):t('phraseEmpty');
  box.querySelector('[data-bank=phrase]').dataset.live=String(!!capture||playing);
 }
 paint();
 return {
  note(m){
   if(!capture||m.key!=null&&m.key<14)return;
   if(capture.start==null){if(!noteStart(m))return;capture.start=performance.now()}
   capture.events.push([elapsed(),m]);
   if(capture.events.length>=256)finish();
  },close(){if(capture)finish();stop()}
 };
}
// Absolute CC knobs, then four note triggers, keyed by port, channel and source.
const controlNames=['K1','K2','K3','K4','SELECT','PRESETS','ALGORITHM','MASTER'];
const controlIds=[2,3,4,5,0,6,1];
function midiPreset(key){
 const out={};
 const start=key==='akai'?70:key==='korg'?16:null;
 if(start!=null)for(let i=0;i<8;i++)out['cc:1:'+(start+i)]=i;
 if(key==='akai')for(let i=0;i<4;i++)out['note:10:'+(36+i)]=i+8;
 return out;
}
function bindLearn(s,box,pads,phrase){
 const host=box.querySelector('#bank-learn');
 host.innerHTML='<div class="line"></div><p role="status"></p>';
 const bar=host.firstChild,hint=host.lastChild;
 const port=instrumentButton(bar,t('learnPort'),()=>{const k=el('keyboard');k.scrollIntoView({block:'nearest'});k.focus()});
 const profile=document.createElement('select'),target=document.createElement('select');bar.append(profile,target);
 profile.ariaLabel=t('learnProfile');target.ariaLabel=t('learnTarget');
 for(const [k,v] of [['custom',t('learnCustom')],['akai','Akai MPK mini 3 · CC 70–77'],['korg','nanoKONTROL2 · CC 16–23'],['none',t('learnOff')]])profile.add(new Option(v,k));
 const names=controlNames.concat([1,2,3,4].map(i=>t('padSelect')+' '+i));
 names.forEach((v,i)=>target.add(new Option(v,i)));
 let name='',learn=false,map={},last={},activeProfile='custom';
 const storageKey=()=> 'deck.mapping.1:'+name;
 const apply=instrumentButton(bar,t('learnReplace'),()=>{map=midiPreset(profile.value);activeProfile=profile.value;save()});
 const arm=instrumentButton(bar,'',()=>{learn=!learn;paint()},true);
 const clear=instrumentButton(bar,t('learnClear'),()=>{forget();activeProfile='custom';save()});
 function forget(){for(const k in map)if(map[k]===+target.value)delete map[k]}
 function save(){
  learn=false;last={};paint();
  try{localStorage.setItem(storageKey(),JSON.stringify({map,activeProfile}))}catch{hint.textContent=t('learnLost')}
 }
 function paint(){
  port.hidden=!!name;
  for(const x of [target,profile,arm,clear])x.hidden=!name;
  profile.value=activeProfile;
  apply.hidden=true;
  names.forEach((n,i)=>{
   const src=Object.keys(map).find(k=>map[k]===i);
   target.options[i].textContent=n+(src?' · '+src.toUpperCase().replaceAll(':',' '):'');
  });
  const bound=Object.values(map).includes(+target.value);
  clear.hidden=!name||!bound||learn;arm.textContent=t(learn?'phraseCancel':'learnStart');
  hint.textContent=t(!name?'learnConnect':learn?+target.value<8?'learnReady':'learnPad':'learnHelp');
 }
 target.onchange=()=>{learn=false;paint()};
 profile.onchange=()=>{
  learn=false;
  if(profile.value==='custom'){activeProfile='custom';paint();return}
  apply.hidden=false;hint.textContent=t('learnDefaults');arm.textContent=t('learnStart');
 };
 function keyboard(v){
  name=v;map={};last={};learn=false;activeProfile='custom';
  try{
   const stored=JSON.parse(localStorage.getItem(storageKey()));
   if(stored?.map&&Object.entries(stored.map).every(([k,n])=>/^(cc|note):\d+:\d+$/.test(k)&&Number.isInteger(n)&&n>=0&&n<=11)){
    map=stored.map;activeProfile=stored.activeProfile;
   }
  }catch{}
  paint();
 }
 keyboard('');
 function midi(bytes){
  const [type,n,v]=bytes,kind=type>>4,note=kind===8||kind===9;
  if(kind!==11&&!note)return s.send({midi:bytes});
  const key=(note?'note':'cc')+':'+((type&15)+1)+':'+n;
  if(learn&&!host.hidden&&((note&&kind===9&&v>0&&+target.value>=8)||(!note&&+target.value<8&&n<120))){
   forget();map[key]=+target.value;activeProfile='custom';save();last[key]=v;return;
  }
  const action=map[key];
  if(action==null){
   if(note)phrase.note({midi:[...bytes]});
   s.send({midi:bytes});return;
  }
  if(action>=8){if(kind===9&&v>0)pads.hit(action-8);return}
  if(action===7){
   const level=el('soundLevel');level.value=String(Math.round(v*75/127));
   level.dispatchEvent(new Event('input'));
  }else{
   const knob=controlIds[action],input=box.querySelector('[data-encoder="'+knob+'"]');
   const delta=v-(last[key]??v);
   input.followMidi(v-64);
   if(delta)s.send({knob,delta});
  }
  last[key]=v;
 }
 return {keyboard,midi,cancel(){learn=false;paint()}};
}
function bindRack(s,f,box,tape){
 const pads=bindPads(s,f,box),phrase=bindPhrase(s,f,box),learn=bindLearn(s,box,pads,phrase);
 const tabs=box.querySelectorAll('[data-bank]');
 const prev=box.querySelector('#bank-memory');
 if(previousClip){
  const clip=previousClip;
  const prior=instrumentButton(prev,t('lastTake')+' · '+clip.f.name,()=>saveClip(clip.pcm,clip.f,el('recInfo')));
  prior.className='lastClip';
 }
 function show(key){
  rackTab=key;
  for(const tab of tabs){
   const open=key===tab.dataset.bank;
   tab.setAttribute('aria-expanded',String(open));
   box.querySelector('#bank-'+tab.dataset.bank).hidden=!open;
  }
  if(key!=='learn')learn.cancel();
 }
 for(const tab of tabs)tab.onclick=()=>show(rackTab===tab.dataset.bank?'':tab.dataset.bank);
 show(rackTab);
 return {
  key:(key,on)=>phrase.note({key,on}),midi:learn.midi,keyboard:learn.keyboard,
  down(e){
   if(e.shiftKey&&!e.ctrlKey&&!e.metaKey&&!e.altKey&&/^Digit[1-4]$/.test(e.code)&&!e.target.closest('input,textarea,select')){
    e.preventDefault();if(!e.repeat)pads.hit(+e.code.slice(-1)-1);return true;
   }
   return false;
  },
  close(){phrase.close();pads.close();const pcm=tape.clip();if(pcm.length)previousClip={f:{name:f.name,id:f.id},pcm}}
 };
}
dialog.addEventListener('close',()=>{
 if(!dialog.open){rackTab='';for(const p of padBank){p.playing=false;p.pos=0}}
});
