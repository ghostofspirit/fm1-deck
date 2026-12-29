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
 s.cleanup?.();s.worker?.terminate();s.ctx?.close().catch(()=>{});
 if(s.events)call('studio_input',{session:s.id,name:null,events:s.events}).catch(()=>{});
 if(s.button&&s.message&&el('feedback').textContent===s.message)el('feedback').textContent='';
 if(s.button){s.button.textContent=t('hear');s.button.setAttribute('aria-pressed','false')}
}
async function previewBytes(f,s,show){
 if(f.bytes)return f.bytes;
 const r=f.savedOffline?f:hubRecord(f)||f;
 if(soundCache.has(r.sha256))return soundCache.get(r.sha256);
 s.digest=r.sha256;
 s.report=pct=>show(t('download')+' · '+pct+'%');
 if(!fetchingSounds.has(r.sha256)){
  if(fetchingSounds.size>=3)throw '@deck:busy';
  const progress=new window.__TAURI__.core.Channel();
  progress.onmessage=pct=>{if(session?.digest===r.sha256)session.report(pct)};
  fetchingSounds.set(r.sha256,call('preview_package',{id:r.id,digest:r.sha256,version:r.version,progress}).finally(()=>fetchingSounds.delete(r.sha256)));
 }
 const bytes=new Uint8Array(await fetchingSounds.get(r.sha256));
 if(soundCache.size>=3)soundCache.delete(soundCache.keys().next().value);
 soundCache.set(r.sha256,bytes);
 return bytes;
}
async function startSound(f,ui,button){
 endSound();
 const s=session={id:String(performance.now()),button,pending:0,peak:0,time:0};
 const hint=ui?.hint||el('feedback');
 const set=text=>{if(session===s)hint.textContent=s.message=text};
 if(button){
  button.textContent=t('stopSound');button.setAttribute('aria-pressed','true');
 }
 function fail(error){
  if(session!==s)return;
  set(String(error).startsWith('@deck:')?translateMessage(error):t('noEmulation'));
  s.message='';
  if(ui)ui.retry.hidden=false;
  endSound(s);
 }
 try{
  set(t('soundLoading'));
  const ctx=s.ctx=new AudioContext({sampleRate:44100,latencyHint:'interactive'});
  const gain=s.gain=ctx.createGain();gain.gain.value=ui?Number(ui.level.value)/100:.24;
  gain.connect(ctx.destination);
  const resumed=ctx.resume();
  s.timeout=setTimeout(()=>fail('timeout'),15000);
  await resumed;
  clearTimeout(s.timeout);
  if(session!==s)return;
  const [wasm,bytes]=await Promise.all([engineBytes||call('studio_engine'),previewBytes(f,s,set)]);
  if(session!==s)return;
  set(t('soundLoading'));engineBytes=wasm;
  const url=URL.createObjectURL(new Blob(['('+fmWorker.toString()+')();'],{type:'text/javascript'}));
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
   s.pending--;
   if(!s.playing&&data.ms>900){
    clearTimeout(s.timeout);s.playing=true;
    if(button){s.send({key:21,on:true});set(f.name+' · '+t('oneNote'))}
    else set(t('virtualOnly'));
   }
   if(button&&s.playing&&data.ms>1800&&!s.released){s.released=true;s.send({key:21,on:false})}
   if(button&&data.ms>2700){set(s.peak>0.0005?'':t('pressPlay'));s.message='';endSound(s);return}
   const buffer=ctx.createBuffer(2,1024,44100);
   buffer.copyToChannel(data.left,0);buffer.copyToChannel(data.right,1);
   const src=ctx.createBufferSource();src.buffer=buffer;src.connect(gain);
   s.time=Math.max(ctx.currentTime+.006,s.time);
   src.start(s.time);s.time+=buffer.duration;
   for(const v of data.left)s.peak=Math.max(s.peak,Math.abs(v));
   if(ui)ui.paint(data);
   pump();
  };
  if(ui)ui.bind(s);
  s.send({boot:bytes,engine:wasm});
 }catch(e){fail(e)}
}
function listenButton(a,f){
 if(!studioEligible(f))return;
 const play=a.querySelector('.playLocal');
 const b=document.createElement('button');b.className='listen';b.textContent=t('hear');
 b.title=t('oneNote');b.setAttribute('aria-label',t('hear')+' · '+f.name);b.setAttribute('aria-pressed','false');
 b.onclick=()=>session?.button===b?endSound():startSound(f,null,b);
 play.before(b);
}
function chooseInstrument(){
 modal(t('emulator'),'<p>'+t('virtualHelp')+'</p><div class="line"><input type="search" id="soundFind"><button id="openVirtual">'+t('openVirtual')+'</button><input id="virtualFile" type="file" accept=".fwsc" hidden></div><p id="fileStatus" role="status"></p><div id="tryList"></div>');
 const box=el('tryList'),search=el('soundFind'),file=el('virtualFile');
 search.placeholder=t('search');search.setAttribute('aria-label',t('search'));
 el('openVirtual').onclick=()=>file.click();
 file.onchange=async()=>{
  const item=file.files?.[0];if(!item)return;
  if(!/\.fwsc$/i.test(item.name)||item.size<960||item.size>16000000){el('fileStatus').textContent=t('noEmulation');return}
  const bytes=new Uint8Array(await item.arrayBuffer());
  if(file.isConnected)openStudio({name:item.name,bytes});
 };
 search.oninput=()=>{
  const q=search.value.trim().toLowerCase();
  const options=hub.filter(f=>studioEligible(f)&&f.name.toLowerCase().includes(q));
  box.textContent=options.length?'':t('empty');
  for(const f of options.slice(0,40)){
   const tile=instrumentButton(box,'',()=>openStudio(f));
   tile.innerHTML=pic(f)+'<div>'+esc(f.name)+'<small>'+esc(f.version)+' · '+esc(genre(f))+'</small></div>';
  }
  covers(box);
 };
 search.oninput();search.focus();
}
function openStudio(f){
 const keys='FX SEL ENV LFO EDIT GLO HOME SAVE ARP SEQ PLAY REC'.split(' ');
 const pad=(id,label,style='')=>'<button type="button" class="pad" data-note="'+id+'" '+style+' aria-label="'+esc(label||'Key '+id)+'">'+esc(label)+'</button>';
 const piano=(ids,black)=>ids.map((n,i)=>{
  const id=n+14,k=physicalKeys[id-21];
  const key=k==='Semicolon'?';':k==='Quote'?"'":k?.slice(3)||'';
  const col=black?[0,1,2,4,5,7,8,9,11,12,14][i]*2+2:i*2+1;
  return pad(id,key,'data-column="'+col+'"');
 }).join('');
 const knob=(id,name)=>'<label>'+name+'<input type="range" min="-60" max="60" value="0" data-encoder="'+id+'"></label>';
 modal(t('emulator'),`<div id="studio">
  <div class="playhead line"><div><h2>${esc(f.name)} <small>${esc(f.version)}</small></h2><span role="status" id="soundStatus"></span></div>
   <label>${t('level')}<input id="soundLevel" type="range" min="0" max="75" value="24"></label>
   <button id="retryAudio" hidden>${t('tryAgain')}</button>
   <button id="chooseSound">${t('another')}</button></div>
  <div class="virtualBody">
   <div class="upperPanel">
    <div class="encBank">${knob(0,'SELECT')}${knob(6,'PRESETS')}${knob(1,'ALGORITHM')}<div>${pad(0,'OCT−')}${pad(1,'OCT+')}</div></div>
    <canvas id="lcd" width="240" height="240" aria-label="FM-1 LCD"></canvas>
    <div><div class="macroBank">${[2,3,4,5].map(i=>knob(i,'K'+(i-1))).join('')}</div>
    <div class="fxBank">${keys.map((label,i)=>pad(i+2,label)).join('')}</div></div>
   </div>
   <div class="piano blackKeys">${piano([1,3,5,8,10,13,15,17,20,22,25],true)}</div>
   <div class="piano">${piano([0,2,4,6,7,9,11,12,14,16,18,19,21,23,24,26],false)}</div>
  </div>
  <div class="soundBottom line"><span>${t('keysHint')}</span>
  <label>MIDI <select id="keyboard"><option value="">${t('midiOff')}</option></select></label></div>
  <div id="midiHint" role="status"></div>
  <small>${t('volatile')} · fm1-emu © Joakim Eriksson</small>
  ${f.play?link(f.play,t('webDemo')):''}</div>`);
 const box=el('studio'),inputs=el('keyboard');
 box.querySelector('.virtualBody').dataset.finish=passportFinish();
 for(const key of box.querySelectorAll('[data-column]'))key.style.gridColumn=key.dataset.column+' / span 2';
 const cv=el('lcd').getContext('2d'),img=cv.createImageData(240,240);
 const pads=[...box.querySelectorAll('[data-note]')],leds=pads.map(p=>+p.dataset.note);
 const ui={hint:el('soundStatus'),level:el('soundLevel'),retry:el('retryAudio'),
  paint({lcd,leds:values}){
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
   const held=new Map();
   const note=(src,id)=>{
    const old=held.get(src);if(id===old)return;
    held.delete(src);
    if(old!=null&&![...held.values()].includes(old)){
     s.send({key:old,on:false});pads.find(p=>+p.dataset.note===old)?.classList.remove('pressed');
    }
    if(id!=null){
     if(![...held.values()].includes(id))s.send({key:id,on:true});
     held.set(src,id);pads.find(p=>+p.dataset.note===id)?.classList.add('pressed');
    }
   };
   const down=e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||e.target.closest('select, input'))return;
    const i=physicalKeys.indexOf(e.code);
    const id=i>=0?21+i:matrix[e.code];
    if(id==null||e.code==='Space'&&e.target.closest('button'))return;
    e.preventDefault();if(!e.repeat)note(e.code,id);
   };
   const up=e=>note(e.code);
   const release=()=>{for(const key of held.keys())note(key)};
   window.addEventListener('keydown',down);window.addEventListener('keyup',up);window.addEventListener('blur',release);
   s.cleanup=()=>{release();window.removeEventListener('keydown',down);window.removeEventListener('keyup',up);window.removeEventListener('blur',release)};
   for(const p of pads){
    p.onpointerdown=e=>{p.setPointerCapture(e.pointerId);e.preventDefault();note(e.pointerId,+p.dataset.note)};
    p.onpointerup=p.onpointercancel=p.onlostpointercapture=e=>note(e.pointerId);
    p.onclick=e=>{if(e.detail===0){note(p,+p.dataset.note);setTimeout(()=>note(p),180)}};
   }
   for(const r of box.querySelectorAll('[data-encoder]')){
    let prior=0;r.value='0';
    r.oninput=()=>{s.send({knob:+r.dataset.encoder,delta:+r.value-prior});prior=+r.value};
    r.onchange=()=>{r.value='0';prior=0};
   }
   ui.level.oninput=()=>s.gain.gain.setTargetAtTime(+ui.level.value/100,s.ctx.currentTime,.015);
   inputs.disabled=false;
   inputs.onchange=async()=>{
    s.events=new window.__TAURI__.core.Channel();
    s.events.onmessage=midi=>s.send({midi});
    for(let i=0;i<16;i++)s.send({midi:[176+i,123,0]});
    try{
     await call('studio_input',{session:s.id,name:inputs.value||null,events:s.events});
     if(session===s)el('midiHint').textContent=inputs.value?t('midiHint'):'';
    }catch{if(session===s){inputs.value='';el('midiHint').textContent=t('midiGone')}}
   };
  }};
 inputs.disabled=true;
 call('midi_inputs').then(rows=>{for(const name of rows)inputs.add(new Option(name,name))}).catch(()=>inputs.title=t('midiGone'));
 el('chooseSound').onclick=chooseInstrument;
 ui.retry.onclick=()=>{inputs.value='';inputs.disabled=true;ui.retry.hidden=true;startSound(f,ui)};
 startSound(f,ui);
}
document.addEventListener('click',e=>{
 const a=e.target.closest('a[data-studio]');
 if(!a)return;
 e.preventDefault();e.stopImmediatePropagation();
 const f=hub.find(x=>x.id===a.dataset.studio);if(f)openStudio(f);
},true);
el('emulator').onclick=chooseInstrument;
window.addEventListener('pagehide',()=>endSound());
