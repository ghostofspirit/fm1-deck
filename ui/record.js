'use strict';
Object.assign(messages,{
 wavRecord:['Запись WAV','Record WAV'], wavStop:['Сохранить WAV','Save WAV'],
 wavSaved:['Сохранено','Saved'], wavLoading:['Сохраняем WAV…','Saving WAV…'],
 wavLast:['Последние {n} с','Last {n} s'], wavFolder:['Папка записей','Recordings folder'],
 wavOpenError:['Папка записей находится в «Загрузки → FM1-Recordings».','Find your files in Downloads → FM1-Recordings.'],
 wavHelp:['Сохранить последние 30 секунд звука виртуального синта или всё с запуска, если прошло меньше.','Save the last 30 seconds from the virtual instrument or the available audio since startup.'],
 wavStopHint:['Смена инструмента или закрытие панели завершит запись.','Switching or closing the instrument ends this take.'],
 wavError:['Не удалось сохранить WAV. Проверьте свободное место и доступ к папке FM1-Recordings.','Could not save WAV. Check free space and access to FM1-Recordings.'],
 wavNone:['Запись слишком короткая','Recording too short']
});
const waveRate=44100;
// Interleaved 16-bit stereo, independent of the listening volume slider.
class RollingAudio {
 constructor(seconds=30,rate=waveRate){
  this.buffer=new Int16Array(seconds*rate*2);this.count=0;this.head=0;
 }
 push(block){
  const n=this.buffer.length;
  if(block.length>=n){this.buffer.set(block.subarray(block.length-n));this.head=0;this.count=n;return}
  const split=Math.min(n-this.head,block.length);
  this.buffer.set(block.subarray(0,split),this.head);
  if(split<block.length)this.buffer.set(block.subarray(split));
  this.head=(this.head+block.length)%n;
  this.count=Math.min(n,this.count+block.length);
 }
 read(){
  const data=new Int16Array(this.count);
  if(this.count<this.buffer.length)data.set(this.buffer.subarray(0,this.count));
  else{
   data.set(this.buffer.subarray(this.head));data.set(this.buffer.subarray(0,this.head),this.count-this.head);
  }
  return data;
 }
}
function pcmSample(n){return Math.max(-32768,Math.min(32767,Math.round(n*32768)))}
function stereoPCM(left,right){
 const out=new Int16Array(2*left.length);
 for(let i=0;i<left.length;i++){out[i*2]=pcmSample(left[i]);out[i*2+1]=pcmSample(right[i])}
 return out;
}
function takeId(f,clip){
 const date=new Date(),two=x=>String(x).padStart(2,'0');
 const title=String(f.id||f.name).replace(/[^a-zA-Z0-9_-]+/g,'-').slice(0,32);
 const stamp=[date.getFullYear(),two(date.getMonth()+1),two(date.getDate()),'-',two(date.getHours()),two(date.getMinutes()),two(date.getSeconds())].join('');
 return [title||'audio',stamp,clip?'clip':'take',crypto.getRandomValues(new Uint32Array(1))[0].toString(16)].join('-');
}
function sendPCM(id,pcm,offset,final){
 return call('wav_chunk',new Uint8Array(pcm.buffer,pcm.byteOffset,pcm.byteLength),{headers:{'x-take':id,'x-offset':String(offset),'x-final':final?'1':'0'}});
}
const recMarkup=()=>`<div class="tape">
 <button id="recordWav" disabled><i aria-hidden="true"></i><span>${t('wavRecord')}</span></button>
 <time id="recTime">00:00</time><canvas id="scope" width="640" height="60" aria-hidden="true"></canvas>
 <button id="clipWav" disabled title="${t('wavHelp')}">${t('wavLast',{n:30})}</button>
 <button id="wavFolder" aria-label="${t('wavFolder')}" title="${t('wavFolder')}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M2.5 18V5h7l2 2H21v4M3 19l2-8h17l-2 8Z"/></svg></button>
 </div><div id="recInfo" role="status"></div>`;
// Include concurrent retrospective clips and the final batch on instrument changes.
const pendingAudio=new Set();
let audioFailed=false;
function beginAudio(){
 if(!pendingAudio.size){
  audioFailed=false;
  call('wav_activity',{pending:true,failed:false}).catch(()=>{});
 }
 const key={};pendingAudio.add(key);
 return failed=>{
  if(!pendingAudio.delete(key))return;
  audioFailed||=!!failed;
  if(!pendingAudio.size)call('wav_activity',{pending:false,failed:audioFailed}).catch(()=>{});
 };
}
window.finishDeckRecording=()=>{
 const active=el('recordWav');
 if(active?.getAttribute('aria-pressed')==='true')active.click();
};
function recorder(f,box){
 const ring=new RollingAudio(),history=new Float32Array(100);
 const record=box.querySelector('#recordWav'),clip=box.querySelector('#clipWav'),timer=box.querySelector('time');
 const meter=box.querySelector('#scope').getContext('2d'),info=box.querySelector('#recInfo');
 let take=null,frames=0,painted=0,lastPeak=0,enabled=false,closing=false;
 const accent=getComputedStyle(box).getPropertyValue('--accent').trim()||'#83d7ca';
 function message(text){
  if(box.isConnected)info.textContent=text;
  else if(el('recInfo'))el('recInfo').textContent=text;
  else (el('fileStatus')||el('feedback')).textContent=text;
 }
 const saved=path=>message(t('wavSaved')+' · '+path.replaceAll(String.fromCharCode(92),'/').split('/').pop());
 box.querySelector('#wavFolder').onclick=()=>call('recordings_folder').catch(()=>message(t('wavOpenError')));
 function paint(){
  const samples=take?take.samples:ring.count/2;
  const seconds=Math.floor(samples/waveRate);
  const two=x=>String(x).padStart(2,'0');
  timer.textContent=two(Math.floor(seconds/60))+':'+two(seconds%60);
  history.copyWithin(0,1);history[history.length-1]=lastPeak;lastPeak=0;
  meter.clearRect(0,0,640,60);meter.fillStyle=take?'#ee625a':accent;
  for(let i=0;i<history.length;i++){
   const h=Math.min(29,1+Math.sqrt(history[i])*36);
   meter.globalAlpha=h>1.3?.95:.33;meter.fillRect(i*6.4,30-h,4,h*2);
  }
 }
 function update(){
  record.disabled=!enabled||closing;
  record.setAttribute('aria-pressed',String(!!take));
  record.lastChild.textContent=t(take?'wavStop':'wavRecord');
  timer.title=t(take?'wavRecord':'wavHelp');
  record.title=t('wavStopHint');
  paint();
 }
 function flush(job,final){
  const batch=new Int16Array(job.pending);
  let p=0;
  for(const block of job.blocks){batch.set(block,p);p+=block.length}
  job.pending=0;job.blocks=[];
  const pos=job.offset;job.offset+=batch.byteLength;
  job.queue=job.queue.then(async()=>{
   if(job.failed)return;
   try{
    const path=await sendPCM(job.id,batch,pos,final);
    if(final)saved(path);
   }catch{
    job.failed=true;job.finish(true);message(t('wavError'));
    if(take===job){take=null;update()}
   }
  });
  return job.queue;
 }
 function stop(){
  if(!take)return;
  const job=take;take=null;
  if(!job.samples){job.finish(true);message(t('wavNone'));update();return}
  closing=true;update();message(t('wavLoading'));
  flush(job,true).finally(()=>{job.finish(job.failed);closing=false;update()});
 }
 record.onclick=()=>{
  if(take)return stop();
  take={id:takeId(f,false),finish:beginAudio(),samples:0,offset:0,pending:0,blocks:[],queue:Promise.resolve()};
  message(t('wavStopHint'));update();
 };
 clip.onclick=async()=>{
  if(!ring.count)return;
  const finish=beginAudio();let failed=false;
  clip.disabled=true;message(t('wavLoading'));
  try{saved(await sendPCM(takeId(f,true),ring.read(),0,true))}
  catch{failed=true;message(t('wavError'))}
  finally{finish(failed);clip.disabled=!enabled}
 };
 return {
  clip(){return ring.read()},
  ready(){enabled=true;clip.disabled=!ring.count;update()},
  close(){enabled=false;clip.disabled=true;stop();update()},
  feed({left,right}){
   if(!enabled)return;
   const pcm=stereoPCM(left,right);ring.push(pcm);
   if(!frames)clip.disabled=false;
   frames+=left.length;
   if(take){
    if(take.pending>=16384)flush(take,false);
    take.blocks.push(pcm);take.pending+=pcm.length;take.samples+=left.length;
    if(take.samples>=waveRate*60*60*6)stop();
   }
   for(let i=0;i<pcm.length;i++)lastPeak=Math.max(lastPeak,Math.abs(pcm[i])/32768);
   if(frames-painted>=3072){painted=frames;paint()}
  }
 };
}
