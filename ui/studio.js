'use strict';
// No transport from this panel to the physical synth. The worker only receives
// the package bytes and control changes. One audio graph exists at a time.
let session=null,engineBytes;
const soundCache=new Map(),fetchingSounds=new Map();
const physicalKeys='AWSEDFTGYHUJKOLP'.split('').map(l=>'Key'+l).concat('Semicolon','Quote');
const matrix={KeyZ:0,KeyX:1,Space:12,Digit1:2,Digit2:3,Digit3:4,Digit4:5,Digit5:6,Digit6:7,Digit7:8,Digit8:9,Digit9:10,Digit0:11};
function studioEligible(f){
 return !!f&&!f.editorOnly&&!f.stock&&canFlash(f);
}
function playAction(f,featured=false){
 if(!studioEligible(f))return link(f.play,t(featured?'play':'demo'),featured?'on':'');
 return '<a data-studio="'+esc(f.id)+'" href="#studio" class="playLocal '+(featured?'on':'')+'">'+t('play')+'</a>';
}
function endSound(s=session){
 if(!s||s!==session)return;
 session=null;
 clearInterval(s.timer);clearTimeout(s.timeout);
 if(s.flash?.dirty){
  s.flash.settle?.(true);
  el('feedback').textContent=t('memoryStale');
 }
 s.cleanup?.();s.worker?.terminate();s.ctx?.close().catch(()=>{});
 if(s.events)call('studio_input',{session:s.id,name:null,events:s.events}).catch(()=>{});
 s.preview?.reset();
}
async function previewBytes(f,s){
 if(f.bytes)return f.bytes;
 const r=f.savedOffline?f:hubRecord(f)||f;
 if(soundCache.has(r.sha256))return soundCache.get(r.sha256);
 s.digest=r.sha256;
 if(!fetchingSounds.has(r.sha256)){
  if(fetchingSounds.size>=3)throw '@deck:busy';
  const progress=new window.__TAURI__.core.Channel();
  progress.onmessage=pct=>{
   if(session?.digest===r.sha256&&session.stage==='fetch')session.report(pct);
  };
  fetchingSounds.set(r.sha256,call('preview_package',{id:r.id,digest:r.sha256,version:r.version,progress}).finally(()=>fetchingSounds.delete(r.sha256)));
 }
 const bytes=new Uint8Array(await fetchingSounds.get(r.sha256));
 if(soundCache.size>=3)soundCache.delete(soundCache.keys().next().value);
 soundCache.set(r.sha256,bytes);
 return bytes;
}
function monitorBuffer(s,ctx,data){
 // The monitor and WAV tap must receive the same mixed samples.
 s.mix?.(data);
 const buffer=ctx.createBuffer(2,data.left.length,44100);
 buffer.copyToChannel(data.left,0);buffer.copyToChannel(data.right,1);
 return buffer;
}
async function startSound(f,ui,button,preview,mode){
 endSound();
 const s=session={id:String(performance.now()),button,pending:0,peak:0,time:0};
 if(button){s.preview=preview||cardPreview(button,f);s.run=testRun(mode||testMode(f))}
 const stage=(name,label,shortLabel)=>{
  if(session!==s)return;
  s.stage=name;
  if(ui)ui.status(name,label);
  else s.preview.status(name,label,shortLabel);
 };
 s.report=pct=>{
  if(!Number.isInteger(pct)||pct<0||pct>100||pct<(s.pct||0))return;
  s.pct=pct;
  if(ui)ui.progress(pct);
  else s.preview.progress(pct);
 };
 function fail(error){
  if(session!==s)return;
  const reason=String(error).startsWith('@deck:')?translateMessage(error):
   t(s.stage==='audio'?'soundBlocked':s.stage==='fetch'?'unavailable':'noEmulation');
  if(button)s.preview.problem(reason,error);
  else{
   stage('error',reason);
   if(staleRelease(error)){
    ui.retry.textContent=t('refreshCard');
    ui.retry.onclick=()=>refreshCard(f);
   }
  }
  const next=s.preview?.next;
  endSound(s);
  if(next)next();
 }
 try{
  stage('audio',t('audioOpening'),'listenAudio');
  const ctx=s.ctx=new AudioContext({sampleRate:44100,latencyHint:'interactive'});
  const gain=s.gain=ctx.createGain();gain.gain.value=ui?Number(ui.level.value)/100:.24;
  gain.connect(ctx.destination);
  const resumed=ctx.resume();
  s.timeout=setTimeout(()=>fail('timeout'),15000);
  await resumed;
  clearTimeout(s.timeout);
  if(session!==s)return;
  const local=f.bytes||f.savedOffline||soundCache.has((hubRecord(f)||f).sha256);
  stage('fetch',t(local?'openingSound':'loadingSound'),local?'listenOpen':'listenFetch');
  const [wasm,bytes]=await Promise.all([engineBytes||call('studio_engine'),previewBytes(f,s)]);
  if(session!==s)return;
  stage('boot',t('soundLoading'),'listenBoot');
  const sectors=ui?await loadMemory(s,f,bytes):null;
  if(session!==s)return;
  engineBytes=wasm;
  const url=URL.createObjectURL(new Blob(['('+fmWorker.toString()+')('+saveCodec.changedSectors.toString()+');'],{type:'text/javascript'}));
  try{s.worker=new Worker(url)}finally{URL.revokeObjectURL(url)}
  s.send=m=>{if(session===s)s.worker.postMessage(m)};
  s.timeout=setTimeout(()=>fail('timeout'),12000);
  s.worker.onerror=()=>fail('worker');
  function pump(){
   if(session!==s||ctx.state!=='running')return;
   if(s.pending<3 && s.time+s.pending*1024/44100<ctx.currentTime+.059){
    s.pending++;s.send({render:true});
   }
  }
  s.worker.onmessage=({data})=>{
   if(session!==s)return;
   if(data.error)return fail(data.error);
   if(data.ready){s.timer=setInterval(pump,9);pump();return}
   if(s.flash)memoryUpdate(s,data);
   s.pending--;
   if(!s.playing&&data.ms>(mode||f.id==='jiant'?2700:900)){
    clearTimeout(s.timeout);s.playing=true;
    if(button){s.peak=0;s.run.base=data.ms}
    else{ui.bind(s);stage('ready',t('soundReady'));rememberPlay(f)}
   }
   if(button&&s.playing){
    testTick(s,data.ms);
    if(session!==s)return;
   }
   const buffer=monitorBuffer(s,ctx,data);
   const src=ctx.createBufferSource();src.buffer=buffer;src.connect(gain);
   s.time=Math.max(ctx.currentTime+.006,s.time);
   src.start(s.time);s.time+=buffer.duration;
   for(let i=0;i<data.left.length;i++)s.peak=Math.max(s.peak,Math.abs(data.left[i]),Math.abs(data.right[i]));
   if(button&&s.playing&&!s.heard&&s.peak>0.0005){
    s.heard=true;stage('note',t(s.run.mode),s.run.mode);rememberPlay(f);
   }
   if(ui)ui.paint(data);
   pump();
  };
  s.send({boot:bytes,engine:wasm,sectors});
 }catch(e){fail(e)}
}
// Reserve the stats strip while a preview is active. The action buttons never move.
function cardPreview(button,f){
 const article=button.closest('article');
 const state=article.querySelector('.listenState');
 const name=button.getAttribute('aria-label'),title=button.title;
 article.querySelector('.listenProblem')?.remove();
 button.setAttribute('aria-pressed','true');
 button.textContent=t('stopSound');
 const action=label=>{
  button.title=label;
  button.setAttribute('aria-label',label+' · '+f.name);
 };
 action(t('listenCancel'));
 return {
  status(stage,label,key){
   button.dataset.stage=stage;
   state.title=label;
   state.textContent=t(key);
   state.style.removeProperty('--progress');
   if(stage==='note')action(t('stopSound'));
  },
  progress(pct){
   state.textContent=t('listenFetch')+' '+pct+'%';
   state.style.setProperty('--progress',pct+'%');
  },
  problem(reason,error){
   const note=document.createElement('div');
   note.className='listenProblem';note.setAttribute('role','status');
   note.textContent=reason;
   if(staleRelease(error))instrumentButton(note,t('refreshCard'),()=>refreshCard(f));
   article.append(note);
  },
  reset(){
   delete button.dataset.stage;
   button.textContent=t('hear');
   button.title=title;
   button.setAttribute('aria-label',name);
   button.setAttribute('aria-pressed','false');
   state.textContent='';state.title='';
   state.style.removeProperty('--progress');
  }
 };
}
function listenButton(a,f){
 if(!studioEligible(f))return;
 const play=a.querySelector('.playLocal');
 const state=document.createElement('div');state.className='listenState';
 state.setAttribute('role','status');state.setAttribute('aria-atomic','true');
 a.querySelector('.stats').append(state);
 const b=document.createElement('button');b.className='listen';b.textContent=t('hear');
 b.title=t('testHelp')+' · '+t(testMode(f));b.setAttribute('aria-label',t('hear')+' · '+f.name);b.setAttribute('aria-pressed','false');
 b.onclick=()=>session?.button===b?endSound():startSound(f,null,b);
 play.before(b);
}
function openStudio(f,selection){
 const queue=shopList(f,selection);
 const keys='FX SEL ENV LFO EDIT GLO HOME SAVE ARP SEQ PLAY REC'.split(' ');
 const pad=(id,label,style='')=>'<button type="button" class="pad" data-note="'+id+'" '+style+' aria-label="'+esc(label||'Key '+id)+'">'+esc(label)+'</button>';
 const piano=(ids,black)=>ids.map((n,i)=>{
  const id=n+14,k=physicalKeys[id-21];
  const key=k==='Semicolon'?';':k==='Quote'?"'":k?.slice(3)||'';
  const col=black?[0,1,2,4,5,7,8,9,11,12,14][i]*2+2:i*2+1;
  return pad(id,key,'data-column="'+col+'"');
 }).join('');
 const knob=(id,name)=>'<label>'+name+'<input type="range" min="-60" max="60" value="0" data-encoder="'+id+'"></label>';
 modal(t('shop'),`<div id="studio">
  ${headMarkup(f,queue)}
  ${recMarkup()}
  ${rackMarkup()}
  <div class="studioStage">
   <div id="soundLoad">
    <div class="soundSignal" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div id="soundStep" role="status" aria-atomic="true"></div>
    <div class="soundMeter" hidden>
     <progress id="soundProgress" max="100" aria-labelledby="soundStep"></progress><span aria-hidden="true"></span>
    </div>
    <button id="retryAudio" class="on" hidden>${t('tryAgain')}</button>
   </div>
   <div class="virtualBody" inert>
   <div class="upperPanel">
    <div class="encBank">${knob(0,'SELECT')}${knob(6,'PRESETS')}${knob(1,'ALGORITHM')}<div>${pad(0,'OCT−')}${pad(1,'OCT+')}</div></div>
    <canvas id="lcd" width="240" height="240" aria-label="FM-1 LCD"></canvas>
    <div><div class="macroBank">${[2,3,4,5].map(i=>knob(i,'K'+(i-1))).join('')}</div>
    <div class="fxBank">${keys.map((label,i)=>pad(i+2,label)).join('')}</div></div>
   </div>
   <div class="piano blackKeys">${piano([1,3,5,8,10,13,15,17,20,22,25],true)}</div>
   <div class="piano">${piano([0,2,4,6,7,9,11,12,14,16,18,19,21,23,24,26],false)}</div>
  </div>
  </div>
  <div class="soundBottom line"><span>${t('shopKeys')}</span>
   <button id="guide">${t('shopPanel')}</button>
   <label>MIDI <select id="keyboard"><option value="">${t('midiOff')}</option></select></label></div>
  <div class="guideLine" hidden><div id="controlHint"></div><div id="manual"></div></div>
  <div id="midiHint" role="status"></div>
  <div id="studioTools"></div>
  <div class="shopFoot">${t('shopLimit')} · fm1-emu © Joakim Eriksson ${f.play?link(f.play,t('webDemo')):''}</div></div>`);
 const box=el('studio'),inputs=el('keyboard');
 const source=f.savedOffline?hub.find(item=>item.sha256===f.sha256)||f:f;
 box.tabIndex=-1;box.focus({preventScroll:true});
 const tape=recorder(f,box);
 const subtitle=document.createElement('small');subtitle.className='shopSub';
 subtitle.textContent=queue.length>1?t('shopMove'):t('shopVirtual');
 el('close').before(subtitle);
 bindShop(f,queue,box,source);
 box.querySelector('.virtualBody').dataset.finish=passportFinish();
 for(const key of box.querySelectorAll('[data-column]'))key.style.gridColumn=key.dataset.column+' / span 2';
 const cv=el('lcd').getContext('2d'),img=cv.createImageData(240,240);
 const pads=[...box.querySelectorAll('[data-note]')],leds=pads.map(p=>+p.dataset.note);
 const panel=box.querySelector('.virtualBody'),overlay=el('soundLoad'),step=el('soundStep');
 const meter=el('soundProgress'),badge=el('soundStatus');
 const ui={level:el('soundLevel'),retry:el('retryAudio'),
  status(state,label){
   const ready=state==='ready',failed=state==='error';
   box.dataset.state=state;
   panel.inert=!ready;
   panel.setAttribute('aria-busy',String(!ready&&!failed));
   inputs.disabled=!ready;
   box.querySelector('.rack').inert=!ready;
   overlay.hidden=ready;
   step.textContent=ready?'':label;
   badge.textContent=ready?label:'';
   ui.retry.hidden=!failed;
   meter.parentElement.hidden=true;
   meter.value=0;
   if(failed){
    inputs.value='';
    el('midiHint').textContent='';
   }
  },
  progress(pct){
   if(pct<meter.value)return;
   meter.parentElement.hidden=false;
   meter.value=pct;
   meter.nextElementSibling.textContent=pct+'%';
  },
  paint(data){
   tape.feed(data);
   const {lcd,leds:values}=data;
   if(lcd){
    const rgba=img.data;
    let j=0;
    for(const word of lcd){
     rgba[j++]=(word>>11)*255/31;rgba[j++]=((word>>5)&63)*255/63;
     rgba[j++]=(word&31)*255/31;rgba[j++]=255;
    }
    cv.putImageData(img,0,0);
   }
   if(values)pads.forEach((pad,i)=>pad.classList.toggle('glow',values[leds[i]]>.025));
  },
  bind(s){
   tape.ready();
   s.queue=queue;
   const rack=bindRack(s,f,box,tape);
   bindMemory(s,f,box);
   const held=new Map();
   const note=(src,id)=>{
    const old=held.get(src);if(id===old)return;
    held.delete(src);
    if(old!=null&&![...held.values()].includes(old)){
     rack.key(old,false);s.send({key:old,on:false});pads.find(p=>+p.dataset.note===old)?.classList.remove('pressed');
    }
    if(id!=null){
     if(![...held.values()].includes(id)){rack.key(id,true);s.send({key:id,on:true})}
     held.set(src,id);pads.find(p=>+p.dataset.note===id)?.classList.add('pressed');
    }
   };
   const down=e=>{
    if(rack.down(e))return;
    if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('select, input, textarea, [contenteditable]'))return;
    const i=physicalKeys.indexOf(e.code);
    const id=i>=0?21+i:matrix[e.code];
    if(id==null||e.code==='Space'&&e.target.closest('button,summary'))return;
    e.preventDefault();if(!e.repeat)note(e.code,id);
   };
   const up=e=>note(e.code);
   const release=()=>{for(const key of held.keys())note(key)};
   window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',release);
   s.cleanup=()=>{rack.close();tape.close();release();window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',release)};
   for(const p of pads){
    p.onpointerdown=e=>{p.setPointerCapture(e.pointerId);e.preventDefault();note(e.pointerId,+p.dataset.note)};
    p.onpointerup=p.onpointercancel=p.onlostpointercapture=e=>note(e.pointerId);
    p.onclick=e=>{if(e.detail===0){note(p,+p.dataset.note);setTimeout(()=>note(p),180)}};
   }
   for(const r of box.querySelectorAll('[data-encoder]')){
    let prior=0;r.value='0';
    r.followMidi=value=>{r.value=String(value);prior=+r.value};
    r.oninput=()=>{s.send({knob:+r.dataset.encoder,delta:+r.value-prior});prior=+r.value};
    r.onchange=()=>{r.value='0';prior=0};
   }
   ui.level.oninput=()=>s.gain.gain.setTargetAtTime(+ui.level.value/100,s.ctx.currentTime,.015);
   inputs.onchange=async()=>{
    selectedKeyboard=inputs.value;
    if(document.activeElement===inputs)box.focus({preventScroll:true});
    s.events=new window.__TAURI__.core.Channel();
    const channel=s.events;
    channel.onmessage=midi=>{if(session===s&&s.events===channel)rack.midi(midi)};
    rack.keyboard(inputs.value);
    for(let i=0;i<16;i++)s.send({midi:[176+i,123,0]});
    try{
     await call('studio_input',{session:s.id,name:inputs.value||null,events:s.events});
     if(session===s)el('midiHint').textContent=inputs.value?t('midiHint'):'';
    }catch{if(session===s){selectedKeyboard='';inputs.value='';el('midiHint').textContent=t('midiGone')}}
   };
   available.then(rows=>{
    if(session!==s||!selectedKeyboard)return;
    if(rows.includes(selectedKeyboard)){
     inputs.value=selectedKeyboard;inputs.onchange();
    }else{selectedKeyboard='';el('midiHint').textContent=t('midiGone')}
   });
  }};
 inputs.disabled=true;
 const available=call('midi_inputs').then(rows=>{
  for(const name of rows)inputs.add(new Option(name,name));return rows;
 }).catch(()=>{inputs.title=t('midiGone');return []});
 ui.retry.onclick=()=>{inputs.value='';inputs.disabled=true;ui.retry.hidden=true;startSound(f,ui)};
 startSound(f,ui);
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[data-studio]');
 if(!a)return;
 e.preventDefault();e.stopImmediatePropagation();
 const f=hub.find(x=>x.id===a.dataset.studio);if(f)openStudio(f);
},true);
window.addEventListener('pagehide',()=>endSound());
