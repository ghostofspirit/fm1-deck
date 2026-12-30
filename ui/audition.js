'use strict';
Object.assign(messages,{
 hearTogether:['Сравнить на слух','Compare by ear'],
 auditionTip:['Одна фраза, одинаковые нажатия клавиш. Нажмите букву или послушайте все по очереди.','Each instrument gets the same key presses. Choose a letter or listen in order.'],
 hearAll:['Слушать по очереди','Play in order'],
 toneTest:['Ноты','Notes'], beatTest:['Ритм','Rhythm'], transportTest:['Секвенсор','Sequencer'],
 testChoice:['Проба звука','Sound test'],
 testHelp:['Проба по типу инструмента','Preview based on instrument type'],
 testSilent:['Нет звука. Попробуйте «Играть».','No sound. Try Play.'],
 compareLimited:['Проба доступна для прошивок со встроенной эмуляцией.','Only locally emulated firmware can be auditioned.'],
 addInstrument:['Выбрать инструменты','Pick instruments'],
 listenCancel:['Остановить пробу','Stop preview'],
 compareDone:['Сравнение завершено','Comparison complete'],
 compareSkipped:['Не прозвучали · {names}','No preview · {names}']
});
// Short keyboard exercises, scheduled against the virtual clock, never outgoing MIDI.
const testKeys={
 toneTest:[[0,21,305],[390,25,235],[700,28,270],[1060,33,420]],
 beatTest:[[0,14,92],[240,18,70],[480,16,112],[720,18,72],[840,14,80],[1080,16,90],[1320,18,80]],
 transportTest:[[0,12,120]]
};
function testMode(f){
 const kinds=[].concat(f.kind);
 if(kinds.includes('drums'))return 'beatTest';
 if(kinds.some(k=>['groove','tracker','gen'].includes(k)))return 'transportTest';
 return 'toneTest';
}
function testRun(mode){
 const events=testKeys[mode].flatMap(([at,key,duration])=>[[at,key,true],[at+duration,key,false]]).sort((a,b)=>a[0]-b[0]);
 return {mode,events,index:0,end:mode==='transportTest'?2350:1950};
}
function testTick(s,ms){
 const run=s.run,time=ms-run.base;
 while(run.index<run.events.length&&run.events[run.index][0]<=time){
  const [,key,on]=run.events[run.index++];s.send({key,on});
 }
 if(time<run.end)return;
 if(!s.heard&&!s.retried){
  s.retried=true;
  s.run=testRun(run.mode==='transportTest'?'toneTest':run.mode);
  s.run.base=ms;
  return;
 }
 if(!s.heard)s.preview.problem(t('testSilent'));
 const next=s.preview.next;
 endSound(s);
 if(next)next();
}
Object.assign(messages,{
 blindOn:['Вслепую','Blind test'],blindOff:['Показать названия','Reveal names'],
 blindHint:['Порядок перемешан. Нажмите букву или послушайте всё по очереди.','Shuffled. Choose a letter or play the instruments in order.'],
 equalize:['Выровнять громкость','Match levels'],equalHelp:['Выравнивание по среднему уровню сигнала с ограничением пиков.','Match RMS levels with a peak limit.'],
 ownHint:['Запишите фразу в музыкальном магазине и сравните её на разных инструментах.','Record a phrase in the music store to try it on different instruments.'],
 compareRender:['Готовим звук','Preparing audio'],playingTake:['Звучит','Playing'],
 ownStart:['Записать свою фразу','Record your phrase']
});
function measureTake(left,right){
 let power=0,peak=0;
 for(let i=0;i<left.length;i++){
  const a=left[i],b=right[i];
  peak=Math.max(peak,Math.abs(a),Math.abs(b));power+=a*a+b*b;
 }
 const rms=Math.sqrt(power/(2*left.length));
 if(!Number.isFinite(peak)||peak<.0005||!rms)throw Error('silent');
 return {left,right,level:Math.min(.1/rms,.94/peak,32)};
}
function auditionEvents(mode){
 if(mode==='phrase')return lastPhrase;
 const run=testRun(mode);
 return {duration:run.end-350,events:run.events.map(([at,key,on])=>[at,{key,on}])};
}
function shuffled(items){
 const arr=items.slice();
 for(let i=arr.length-1;i>0;i--){
  const n=crypto.getRandomValues(new Uint32Array(1))[0]%(i+1);
  [arr[i],arr[n]]=[arr[n],arr[i]];
 }
 return arr;
}
function comparisonPlayer(rows,box){
 const root=document.createElement('div');root.className='ear';
 const available=rows.filter(studioEligible);
 root.innerHTML=`<div class="line"><h3>${t('hearTogether')}</h3>
  <select aria-label="${t('testChoice')}"><option value="toneTest">${t('toneTest')}</option><option value="beatTest">${t('beatTest')}</option></select>
  <button class="on">${t('hearAll')}</button></div><div class="earKeys"></div>
  <div class="earOptions"><button class="eye" aria-pressed="false">${t('blindOn')}</button>
  <label title="${t('equalHelp')}"><input type="checkbox" checked>${t('equalize')}</label></div><p role="status"></p>`;
 box.before(root);
 const selector=root.querySelector('select'),group=root.querySelector('.earKeys'),all=root.querySelector('button'),status=root.querySelector('p');
 const eye=root.querySelector('.eye'),normalize=root.querySelector('input'),options=root.querySelector('.earOptions');
 if(lastPhrase){
  selector.add(new Option(t('phraseTitle')+' · '+phraseText(lastPhrase),'phrase'));
  if(phraseSelected)selector.value='phrase';
 }
 let blind=false,order=rows.slice();
 const cache=new Map(),buttons=new Map(),skipped=new Set();
 const hint=()=>t(blind?'blindHint':available.length===rows.length?'auditionTip':'compareLimited');
 const name=f=>blind?String.fromCharCode(65+order.indexOf(f)):f.name;
 const compose=instrumentButton(options,t('ownStart'),()=>{
  rackTab='phrase';openStudio(available[0],available);
 });
 compose.hidden=!available.length;compose.title=t('ownHint');
 const loading=(s,label)=>{if(session===s)status.textContent=name(s.f)+' · '+label};
 async function play(f,sequence){
  const button=buttons.get(f);
  if(session?.button===button){endSound();return}
  endSound();
  if(!root.isConnected)return;
  button.setAttribute('aria-pressed','true');all.textContent=t('stopSound');
  button.removeAttribute('title');delete button.dataset.failed;
  const s=session={button,f,stage:'fetch',report:pct=>loading(s,t('listenFetch')+' '+pct+'%')};
  s.cleanup=()=>{
   button.setAttribute('aria-pressed','false');all.textContent=t('hearAll');
   if(!s.done)status.textContent=hint();
  };
  function complete(problem){
   if(session!==s)return;
   if(problem){
    skipped.add(name(f));button.dataset.failed='true';
    button.title=problem;loading(s,problem);
   }else status.textContent=hint();
   s.done=true;endSound();
   const next=order.slice(order.indexOf(f)+1).find(studioEligible);
   if(sequence&&next&&root.isConnected)play(next,true);
   else if(sequence)status.textContent=skipped.size?t('compareSkipped',{names:[...skipped].join(', ')}):t('compareDone');
  }
  function listen(take){
   if(session!==s)return;
   clearTimeout(s.timeout);
   const buffer=s.ctx.createBuffer(2,take.left.length,44100);
   buffer.copyToChannel(take.left,0);buffer.copyToChannel(take.right,1);
   const src=s.ctx.createBufferSource(),gain=s.ctx.createGain();
   gain.gain.value=.24*(normalize.checked?take.level:1);
   src.buffer=buffer;src.connect(gain);gain.connect(s.ctx.destination);
   src.onended=()=>complete();s.playing=true;src.start();
   loading(s,t('playingTake'));
  }
  try{
   loading(s,t('compareRender'));
   const ctx=s.ctx=new AudioContext({sampleRate:44100,latencyHint:'interactive'});
   s.timeout=setTimeout(()=>complete(t('noEmulation')),45000);
   await ctx.resume();if(session!==s)return;
   if(cache.has(f))return listen(cache.get(f));
   const [wasm,bytes]=await Promise.all([engineBytes||call('studio_engine'),previewBytes(f,s)]);
   if(session!==s)return;
   engineBytes=wasm;s.stage='render';
   const url=URL.createObjectURL(new Blob(['('+fmWorker.toString()+')();'],{type:'text/javascript'}));
   try{s.worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
   s.worker.onerror=()=>complete(t('noEmulation'));
   s.worker.onmessage=({data})=>{
    if(session!==s)return;
    if(data.error)return complete(t('noEmulation'));
    if(data.pct!=null)return loading(s,t('compareRender')+' '+data.pct+'%');
    try{
     const take=measureTake(data.left,data.right);cache.set(f,take);
     s.worker.terminate();listen(take);
    }catch{complete(t('testSilent'))}
   };
   s.worker.postMessage({boot:bytes,engine:wasm,bounce:auditionEvents(selector.value)});
  }catch{complete(t('unavailable'))}
 }
 function paint(){
  group.replaceChildren();buttons.clear();
  for(const [i,f] of order.entries()){
   const b=instrumentButton(group,'',()=>play(f,false));buttons.set(f,b);
   b.innerHTML='<b>'+String.fromCharCode(65+i)+'</b>'+(blind?'':esc(f.name));
   b.disabled=!studioEligible(f);b.setAttribute('aria-pressed','false');
  }
  eye.textContent=t(blind?'blindOff':'blindOn');
  eye.setAttribute('aria-pressed',String(blind));
  root.classList.toggle('blind',blind);
  status.textContent=hint();
 }
 eye.disabled=available.length<2;
 eye.onclick=()=>{
  endSound();blind=!blind;
  if(blind)order=shuffled(available);
  // Preserve the shuffled letters on reveal, including for non-playable entries.
  else {
   order=order.concat(rows.filter(f=>!order.includes(f)));
   for(const tr of box.querySelectorAll('tr')){
    const cells=[...tr.children].slice(1);
    for(const f of order)tr.append(cells[rows.indexOf(f)]);
   }
   rows=order.slice();
  }
  paint();
 };
 all.disabled=!available.length;selector.disabled=!available.length;
 all.onclick=()=>{
  skipped.clear();
  if(session?.button)endSound();else play(order.find(studioEligible),true);
 };
 selector.onchange=()=>{endSound();cache.clear();status.textContent=hint();phraseSelected=selector.value==='phrase'};
 normalize.onchange=()=>endSound();
 paint();
}
