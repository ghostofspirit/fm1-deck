const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const storage=new Map();
const ctx=vm.createContext({
 window:{},messages:{},t:k=>k,localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
 dialog:{addEventListener(){}},el:()=>({}),endSound:s=>s.ended=true
});
const js=s=>vm.runInContext(s,ctx);
for(const file of ['record','audition','shelf','shop'])js(fs.readFileSync(__dirname+'/../ui/'+file+'.js','utf8'));

// Stereo pairs stay together when the last 30 s wrap inside an audio block.
const ring=js('new RollingAudio()');
const capacity=30*44100*2;
assert.equal(ring.read().length,0);
const samples=Int16Array.from({length:capacity+1808},(_,i)=>(i%30000)-15000);
for(let pos=0;pos<samples.length;pos+=2048)ring.push(samples.subarray(pos,pos+2048));
const clip=ring.read();
assert.equal(clip.length,capacity);
assert.equal(Buffer.compare(Buffer.from(clip.buffer),Buffer.from(samples.buffer,1808*2)),0);
ring.push(new Int16Array(capacity+2));
assert.equal(ring.read()[0],0);
assert.notEqual(clip[0],0);
assert.deepEqual([...ctx.stereoPCM([-1.5,.5,1.3],[1,-.5,0])],[-32768,32767,16384,-16384,32767,0]);

assert.equal(ctx.testMode({kind:['dev','drums']}),'beatTest');
assert.equal(ctx.testMode({kind:'synth'}),'toneTest');
assert.equal(ctx.testMode({kind:'groove'}),'transportTest');
const keys=[];
let failed=0,next=0;
const seq={run:ctx.testRun('transportTest'),send:m=>keys.push(m),preview:{problem:()=>failed++,next:()=>next++}};
seq.run.base=100;
ctx.testTick(seq,100);
assert.equal(keys[0].key,12);
ctx.testTick(seq,2500);
assert.equal(seq.run.mode,'toneTest');
ctx.testTick(seq,4600);
assert.equal(failed,1);assert.equal(next,1);assert.equal(seq.ended,true);
for(const on of keys.filter(k=>k.on))assert(keys.some(k=>!k.on&&on.key===k.key));

const a={id:'a',version:'1',sha256:'11111111'},b={...a,id:'b'},c={...a,id:'c'};
const changes=ctx.catalogDiff([a,b,c],[{...a,version:'2'},{...b,sha256:'22222222'},{...a,id:'d'}]);
assert.deepEqual(Array.from(changes,d=>d.type),['hubNewVersion','hubNewBuild','hubNew','hubLeft']);
assert.equal(ctx.catalogDiff([a],[{...a,installs:43}]).length,0);
const row={unit:'one',chip:'a'};
assert.equal(ctx.auditStatus(row,'one','a',false),'auditUnit');
assert.equal(ctx.auditStatus(row,'one','a',true),'auditProfile');
assert.equal(ctx.auditStatus(row,null,'a',true),'auditUnknown');
assert.equal(ctx.auditStatus(row,'two','a',true),'auditMismatch');
assert.equal(ctx.auditStatus({...row,bad:true,reason:'copyHash'},'one','a',false),'copyHash');

for(let i=0;i<32;i++)ctx.rememberPlay({id:'i'+i,name:'instrument #'+i});
ctx.rememberPlay({id:'i4',name:'updated'});
ctx.rememberPlay({name:'private-local.fwsc',bytes:[1]});
ctx.rememberPlay({id:'local-fwsc',name:'private'});
const recent=JSON.parse(storage.get('deck.recent'));
assert.equal(recent.length,30);
assert.equal(recent[0].name,'updated');
assert.equal(new Set(recent.map(r=>r.id)).size,30);
assert(!storage.get('deck.recent').includes('private'));
const instrument={id:'jiant',version:'V10.9.62',repo:'juanjiant-bit/JIANT'};
assert(ctx.matchingGuide(instrument));
assert.equal(ctx.matchingGuide({...instrument,repo:'other/JIANT'}),null);
assert.equal(ctx.matchingGuide({...instrument,version:'11.0'}),null);
console.log('Audio buffer, audition, changes, backup report, recents and control guides passed.');

const transitions=[];
ctx.call=async(cmd,args)=>transitions.push([cmd,args.pending,args.failed]);
const endTake=ctx.beginAudio(),endClip=ctx.beginAudio();
endClip(false);
assert.equal(transitions.length,1);
endTake(true);endTake(false);
assert.deepEqual(transitions,[['wav_activity',true,false],['wav_activity',false,true]]);
