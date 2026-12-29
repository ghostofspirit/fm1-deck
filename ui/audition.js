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
function comparisonPlayer(rows,box){
 const root=document.createElement('div');root.className='ear';
 root.innerHTML=`<div class="line"><h3>${t('hearTogether')}</h3>
  <select aria-label="${t('testChoice')}"><option value="toneTest">${t('toneTest')}</option><option value="beatTest">${t('beatTest')}</option></select>
  <button class="on">${t('hearAll')}</button></div><div class="earKeys"></div><p role="status"></p>`;
 box.before(root);
 const selector=root.querySelector('select'),group=root.querySelector('.earKeys'),all=root.querySelector('button'),status=root.querySelector('p');
 const buttons=[],available=rows.filter(studioEligible),skipped=new Set();
 const hint=t(available.length===rows.length?'auditionTip':'compareLimited');
 status.textContent=hint;
 function play(f,sequence){
  const b=buttons[rows.indexOf(f)];
  if(session?.button===b){endSound();return}
  endSound();
  if(!root.isConnected)return;
  b.setAttribute('aria-pressed','true');all.textContent=t('stopSound');
  b.removeAttribute('title');delete b.dataset.failed;
  let error=false;
  const preview={
   status(stage,label){status.textContent=f.name+' · '+label},
   progress(pct){status.textContent=f.name+' · '+t('listenFetch')+' '+pct+'%'},
   problem(msg){
    error=true;skipped.add(f.name);b.title=msg;b.dataset.failed='true';
    status.textContent=f.name+' · '+msg;
   },
   reset(){
    b.setAttribute('aria-pressed','false');all.textContent=t('hearAll');
    if(!error)status.textContent=hint;
   },
   next(){
    const next=available[available.indexOf(f)+1];
    if(sequence&&next&&root.isConnected)play(next,true);
    else if(sequence)status.textContent=skipped.size?t('compareSkipped',{names:[...skipped].join(', ')}):t('compareDone');
   }
  };
  startSound(hubRecord(f)||f,null,b,preview,selector.value);
 }
 for(const [i,f] of rows.entries()){
  const b=instrumentButton(group,'',()=>play(f,false));buttons.push(b);
  b.innerHTML='<b>'+String.fromCharCode(65+i)+'</b>'+esc(f.name);
  b.disabled=!studioEligible(f);b.setAttribute('aria-pressed','false');
 }
 all.disabled=!available.length;selector.disabled=!available.length;
 all.onclick=()=>{skipped.clear();if(buttons.includes(session?.button))endSound();else play(available[0],true)};
 selector.onchange=()=>endSound();
}
