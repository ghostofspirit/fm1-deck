const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto').webcrypto;
const context = vm.createContext({messages:{}, dialog:{addEventListener(){}}, crypto,
  btoa, atob, TextEncoder, assert});
const run = source => vm.runInContext(source,context);
for (const name of ['memory','pads','rack','audition']) {
  run(fs.readFileSync(__dirname+'/../ui/'+name+'.js','utf8'));
}
run(`(async()=>{
  // The actual worker receives the function source, without its outer scope.
  const scan=(0,eval)('('+saveCodec.changedSectors.toString()+')');
  const flash=new Uint8Array(1<<20), base=flash.slice();
  flash[42]=255;flash[flash.length-1]=127;
  const sectors=scan(base,flash);
  assert.deepEqual(sectors.map(s=>s.at),[0,255*4096]);
  assert.equal(saveCodec.packSectors(sectors).length,8200);
  assert.deepEqual(scan(flash,flash),[]);
  assert.throws(()=>scan(base.subarray(1),flash));
  const pkg=flash.slice(0,1000),hash=await saveCodec.packageHash(pkg);
  const record={package:pkg,hash,name:'Тест',sectors};
  const text=saveCodec.exportSave(record),data=await saveCodec.importSave(text);
  assert.equal(saveCodec.exportSave(data),text);
  const separate=saveCodec.exportSave({...record,byo:true});
  await assert.rejects(saveCodec.importSave(separate));
  assert.equal((await saveCodec.importSave(separate,async()=>pkg)).hash,hash);
  await assert.rejects(saveCodec.importSave(separate,async()=>new Uint8Array(1000)));
  const bad=JSON.parse(text);
  bad.sectors[1].at=0;
  await assert.rejects(saveCodec.importSave(JSON.stringify(bad)));
  bad.sectors[1].at=15;
  await assert.rejects(saveCodec.importSave(JSON.stringify(bad)));
  assert.equal((await importVirtual({size:text.length,text:async()=>text},pkg)).importKey.startsWith('copy:'),true);

  const p=finishPhrase([[0,{key:19,on:true}],[30,{midi:[147,64,100]}]],12000);
  assert.equal(validPhrase(p),true);
  assert.deepEqual(p.events.slice(2),[[12000,{key:19,on:false}],[12000,{midi:[131,64,0]}]]);
  assert.equal(validPhrase({...p,duration:12001}),false);
  assert.equal(validPhrase({duration:60,events:[[0,{midi:[240,12,247]}]]}),false);
  assert.equal(finishPhrase([[0,{midi:[144,60,10]}],[20,{midi:[144,60,0]}]],30).events.length,2);
  assert.equal(midiPreset('akai')['note:10:39'],11);
  assert.equal(midiPreset('korg')['cc:1:16'],0);
  assert.deepEqual(midiPreset('none'),{});

  const pad={pcm:new Int16Array(512).fill(16384),playing:true,pos:0,volume:1,loop:false};
  const l=new Float32Array(300),r=new Float32Array(300);
  mixPads(l,r,[pad]);assert.equal(l[100],.5);assert.equal(r[299],0);
  assert.equal(pad.playing,false);assert.equal(pad.pos,0);
  pad.playing=pad.loop=true;l.fill(.9);r.fill(0);
  mixPads(l,r,[pad]);assert.equal(l[100],1);assert.equal(r[100],.5);assert.equal(pad.pos,88);
  assert.throws(()=>measureTake([0],[0]));
  assert.equal(measureTake([.25],[.25]).level,.4);
  const peak=new Float32Array(1000);peak[123]=1;
  assert.equal(measureTake(peak,peak).level,.94);
  const order=[1,2,3], blind=shuffled(order);
  assert.notEqual(blind,order);assert.deepEqual(blind.sort(),order);
})()`).catch(error=>{console.error(error);process.exitCode=1});
