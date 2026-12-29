'use strict';
Object.assign(messages,{
 polyphony:['Полифония','Polyphony'],tracks:['Дорожки','Tracks'],fxList:['Эффекты','Effects'],
 sequencer:['Секвенсор','Sequencer'],seqSteps:['{n} шагов','{n} steps'],
 fxPresent:['Есть','Included'],stepSeq:['Пошаговый','Step sequencer'],polyShared:['8 голосов на все дорожки','8 voices shared'],

 fSource:['Исходный код Felucca 1.8.6','Felucca 1.8.6 source']
});
function canonicalFelucca(f){
 return f.id==='felucca'&&f.repo?.toLowerCase()==='hugelton/felucca'&&/^v?1\.8\.6$/i.test(f.version);
}
function featureFacts(f){
 // Felucca v1.8.6 firmware/src/core.h (NPART, NVOICE, NSTEP), fx.c.
 if(canonicalFelucca(f))return {polyphony:t('polyShared'),tracks:4,fxList:'Chorus, Delay, Reverb',sequencer:t('seqSteps',{n:64})};
 const words='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen'.split(' ');
 const text=String(f.what||'').toLowerCase().replace(/[–‑—]/g,'-').replace(/\b[a-z]+\b/g,w=>words.indexOf(w)>0?String(words.indexOf(w)):w);
 // Ignore negated clauses and ambiguous quantities instead of inventing specs.
 const facts=text.split(/[.;\n]/).filter(s=>!/(?:\b(?:no|without|lacks|removed|not|unlike|planned|coming soon)\b|\d+\s*(?:to|-|\/)\s*\d+)/.test(s)).join('. ');
 function number(re){
  const values=new Set([...facts.matchAll(re)].map(m=>Number(m[1])));
  if(values.size===1)return [...values][0];
 }
 const tracks=number(/\b([1-9]\d?)[ -]tracks?\b/g);
 const polyphony=number(/\b([1-9]\d{0,2})[ -]voices?(?:[ -]polyphony)?\b/g)||
   number(/\bpolyphony\s*[:=]?\s*([1-9]\d{0,2})\b/g)||(/\b(?:monosynth|monophonic synth)\b/.test(facts)?1:null);
 const steps=number(/\b([1-9]\d{0,3})[ -]steps? (?:pattern |polyphonic |drum )?sequencer\b/g);
 const sequencer=steps?t('seqSteps',{n:steps}):/\bstep sequencer\b/.test(facts)?t('stepSeq'):/\bsequencers?\b/.test(facts)?t('fxPresent'):null;
 const effects=['Reverb','Delay','Chorus','Phaser','Flanger','Distortion','Overdrive','Bitcrusher','Compressor'].filter(name=>new RegExp('\\b'+name+'\\b','i').test(facts));
 const fxList=effects.length?effects.join(', '):/\b(?:effects|fx)\b/.test(facts)?t('fxPresent'):null;
 return {polyphony,tracks,sequencer,fxList};
}
