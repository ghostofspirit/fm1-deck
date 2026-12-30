'use strict';
Object.assign(messages,{
 padsTitle:['Лупер','Looper'],padDrop:['Записать','Record'],padEnd:['Завершить','Finish'],
 padHint:['Нажмите свободный пэд, сыграйте и нажмите его снова. Повторите на другой прошивке. Shift + 1–4 управляют пэдами.','Click an empty pad, play, then click it again. Layer another instrument on top. Shift + 1–4 trigger pads.'],
 padRec:['Пишется только текущий синт. «Запись WAV» сохраняет весь микс.','Capturing the current synth only. Record WAV saves the whole mix.'],
 padLoop:['Повтор','Loop'],padSingle:['Один раз','One shot'],padClear:['Очистить','Clear'],padSelect:['Пэд','Pad'],padRemoved:['Вернуть','Undo clear'],
 padImport:['Загрузить WAV','Load WAV'],padSave:['Сохранить пэд','Save pad'],padStop:['Остановить все','Stop all'],
 padError:['Выберите WAV длительностью до 30 с и размером до 32 МиБ.','Choose a WAV up to 30 seconds and 32 MiB.'],
 padOverwrite:['Заменить звук на пэде?','Replace pad sound?'],padLevel:['Уровень пэда','Pad level'],
 padTemporary:['Пэды доступны только до выхода. Сохраните нужные звуки в WAV.','Pads are temporary. Save sounds to WAV before quitting.'],
 padPrev:['Предыдущий звук','Previous sound'],padLive:['Играет','Playing'],padLaunch:['Пуск','Play']
});
const padBank=Array.from({length:4},()=>({pcm:null,playing:false,pos:0,volume:.7,loop:true,name:''}));
const padKeys=padBank.map((_,i)=>'pad:'+i);
let padFocus=0,padRestore,previousClip;
function restorePads(){
 return padRestore??=Promise.all(padKeys.map(async(k,i)=>{
  const v=await studioStore(k);
  if(v?.pcm instanceof Int16Array&&v.pcm.length>0&&v.pcm.length<=waveRate*60&&!(v.pcm.length%2)&&Number.isFinite(v.volume)){
   Object.assign(padBank[i],{pcm:v.pcm,name:String(v.name),loop:!!v.loop,volume:Math.min(1,Math.max(0,v.volume))});
  }
 })).then(()=>true,()=>false);
}
// Mix before the monitor fader so the WAV recorder hears the same layers.
// The pad recorder taps the dry input instead. Feedback never enters a new pad.
function mixPads(left,right,pads){
 for(const p of pads){
  if(!p.playing||!p.pcm)continue;
  const end=p.pcm.length;
  for(let i=0;i<left.length;i++){
   const ramp=Math.min(1,p.pos/128,(end-p.pos)/128)*p.volume/32768;
   left[i]+=ramp*p.pcm[p.pos++];right[i]+=ramp*p.pcm[p.pos++];
   if(p.pos===end){p.pos=0;if(!p.loop){p.playing=false;break}}
  }
 }
 for(let i=0;i<left.length;i++){
  left[i]=Math.max(-1,Math.min(1,left[i]));right[i]=Math.max(-1,Math.min(1,right[i]));
 }
}
async function saveClip(pcm,f,output){
 const end=beginAudio();
 try{
  const path=await sendPCM(takeId(f,true),pcm,0,true);
  output.textContent=t('wavSaved')+' · '+path.split(/[\\/]/).pop();end(false);
 }catch{end(true);output.textContent=t('wavError')}
}
function bindPads(s,f,box){
 const host=box.querySelector('#bank-pads');
 host.innerHTML='<div class="padGrid"></div><div class="line padTools"></div><p role="status"></p>';
 const grid=host.firstChild,bar=grid.nextSibling,hint=host.lastChild;
 const select=document.createElement('select');select.ariaLabel=t('padSelect');bar.append(select);
 const buttons=padBank.map((p,i)=>{
  select.add(new Option(t('padSelect')+' '+(i+1),i));
  const b=instrumentButton(grid,'',()=>hit(i));
  b.innerHTML='<b>0'+(i+1)+'</b><span></span><small></small><progress max="1" value="0"></progress>';
  b.disabled=true;return b;
 });
 const active=()=>padBank[padFocus];
 const flip=instrumentButton(bar,'',()=>{active().loop=!active().loop;save();paint()});
 const level=document.createElement('input');level.type='range';level.min='0';level.max='100';
 level.title=level.ariaLabel=t('padLevel');bar.append(level);
 level.oninput=()=>active().volume=+level.value/100;level.onchange=()=>save();
 let recording=null,ready=false,undo=null,lastPaint=0;
 function save(){
  const {pcm,volume,loop,name}=active();
  studioStore(padKeys[padFocus],pcm?{pcm,volume,loop,name}:null).catch(()=>{hint.textContent=t('padTemporary')});
 }
 const file=document.createElement('input');file.type='file';file.accept='.wav,audio/wav';file.hidden=true;host.append(file);
 const load=instrumentButton(bar,t('padImport'),()=>{
  if(active().pcm&&!load.dataset.confirm){load.dataset.confirm='yes';load.textContent=t('padOverwrite');return}
  file.click();load.textContent=t('padImport');delete load.dataset.confirm;
 });
 load.onblur=()=>{load.textContent=t('padImport');delete load.dataset.confirm};
 file.onchange=async()=>{
  const item=file.files?.[0],slot=padFocus;file.value='';if(!item)return;
  try{
   if(!/\.wav$/i.test(item.name)||item.size>32*1024*1024)throw Error();
   const raw=await item.arrayBuffer();
   if(new DataView(raw).getUint32(8)!==0x57415645)throw Error();
   const audio=await s.ctx.decodeAudioData(raw);
   if(!audio.length||audio.length>waveRate*30)throw Error();
   if(session!==s||slot!==padFocus||recording)return;
   replace(stereoPCM(audio.getChannelData(0),audio.getChannelData(audio.numberOfChannels>1?1:0)),item.name,false);
  }catch{hint.textContent=t('padError')}
 };
 const wav=instrumentButton(bar,t('padSave'),()=>saveClip(active().pcm,{id:'pad-'+(padFocus+1)},hint));
 const clear=instrumentButton(bar,t('padClear'),()=>{
  if(!active().pcm&&undo?.slot===padFocus){Object.assign(active(),undo.pad);undo=null}
  else{undo={pad:{...active(),playing:false,pos:0},slot:padFocus};Object.assign(active(),{pcm:null,name:'',pos:0,playing:false})}
  save();paint();
 });
 const stop=instrumentButton(bar,t('padStop'),()=>{finish();for(const p of padBank){p.pos=0;p.playing=false}paint()});
 select.onchange=()=>{padFocus=+select.value;paint()};
 function paint(){
  select.value=String(padFocus);const p=active();
  for(const [i,pad] of padBank.entries()){
   const b=buttons[i],rec=recording?.slot===i;
   b.disabled=!ready||!!recording&&!rec;
   b.dataset.selected=String(i===padFocus);b.dataset.record=String(rec);
   b.setAttribute('aria-pressed',String(rec||pad.playing));
   b.children[1].textContent=rec?t('padEnd'):pad.pcm?pad.name:'+ '+t('padDrop');
   b.children[2].textContent=rec?'REC':pad.pcm?(pad.playing?t('padLive'):t('padLaunch'))+' · '+(pad.pcm.length/(2*waveRate)).toFixed(1)+' s':'Shift + '+(i+1);
   b.lastChild.value=rec?recording.count/(waveRate*60):pad.pcm?pad.pos/pad.pcm.length:0;
  }
  select.disabled=load.disabled=flip.disabled=!ready||!!recording;
  wav.disabled=level.disabled=!p.pcm||!!recording;
  clear.disabled=!!recording||(!p.pcm&&undo?.slot!==padFocus);
  clear.textContent=t(p.pcm?'padClear':'padRemoved');flip.textContent=t(p.loop?'padLoop':'padSingle');
  flip.setAttribute('aria-pressed',String(p.loop));level.value=String(Math.round(p.volume*100));
  stop.disabled=!recording&&!padBank.some(p=>p.playing);
  box.querySelector('[data-bank=pads]').dataset.live=String(!stop.disabled);
 }
 function replace(pcm,name,playing){
  Object.assign(active(),{pcm,name,playing,pos:0});undo=null;save();paint();
 }
 function finish(){
  if(!recording)return;
  const {buf,count,slot}=recording;recording=null;padFocus=slot;
  if(count>=4410)replace(buf.slice(0,count),f.name,true);
  else paint();
  hint.textContent=t(count>=4410?'padHint':'wavNone');
 }
 function hit(i){
  if(!ready||recording&&i!==recording.slot)return;
  if(recording)return finish();
  padFocus=i;
  const p=active();
  if(p.pcm){p.playing=p.loop?!p.playing:true;p.pos=0}
  else{recording={slot:i,buf:new Int16Array(waveRate*60),count:0};hint.textContent=t('padRec')}
  paint();
 }
 paint();hint.textContent=t('padHint');
 restorePads().then(ok=>{ready=true;paint();if(!ok)hint.textContent=t('padTemporary')});
 s.mix=({left,right})=>{
  if(recording){
   const rec=recording;
   let pcm=stereoPCM(left,right).subarray(0,rec.buf.length-rec.count);
   rec.buf.set(pcm,rec.count);rec.count+=pcm.length;
   if(rec.count>=rec.buf.length)finish();
  }
  if(padBank.some(p=>p.playing)){
   const before=padBank.filter(p=>p.playing).length;
   mixPads(left,right,padBank);
   if(before!==padBank.filter(p=>p.playing).length)paint();
  }
  if(!host.hidden&&s.time-lastPaint>.055){
   lastPaint=s.time;
   if(recording)buttons[recording.slot].children[2].textContent='REC · '+(recording.count/88200).toFixed(1)+' s';
   for(const [i,p] of padBank.entries())buttons[i].lastChild.value=recording?.slot===i?recording.count/2646000:p.pcm?p.pos/p.pcm.length:0;
  }
 };
 return {hit,close:finish};
}
